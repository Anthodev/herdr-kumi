// kumi: the Layout panel, a popup opened from the sidebar's top bar (or the palette's "Layout
// settings"). It picks the theme (Dark, Catppuccin with one of its 14 accents, Light; Glass, made
// for macOS), whether the theme follows the system's appearance, the density, the kanji and the
// layout's other options. It writes settings.json (`appearance`, `layouts.<layout>.<option>`)
// and, for Catppuccin, themes/kumi-catppuccin.json (Catppuccin Mocha with the chosen accent),
// then runs app.theme, which records the choice in the layout's root `theme`. Its Updates section
// shows kumi-tabs' updater (shared `kumi.update`) and sets its mode (shared `kumi.updates`).
import { div, Background } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, layout, layoutOptions, layouts, notify, openOverlay, props, readTextFile, run, settings, setShared, shared, themes, updates, window, writeTextFile } from "herdr";
import { heading, kanji, kanjiOn, label, monoFont, paint, segment, sizes, toggle, veil } from "./eva.js";
import { PANEL_SETTINGS_KEY, panelEntries } from "./panel-settings.js";
import { glassOpacity, parseGlassOpacity, withGlassOpacity } from "./glass-opacity.js";
import { icon } from "./menus.js";
import { actionButtons, statusView } from "./update-dialog.js";
import { UPDATE_MODE_KEY, UPDATE_STATUS_KEY, effectiveMode, modeNote, readUpdate } from "./update-state.js";

/** @typedef {import("gpui-kit").Color} Color */

// Catppuccin Mocha's accents, in its own order.
export const MOCHA = Object.freeze({
  rosewater: "#f5e0dc", flamingo: "#f2cdcd", pink: "#f5c2e7", mauve: "#cba6f7", red: "#f38ba8",
  maroon: "#eba0ac", peach: "#fab387", yellow: "#f9e2af", green: "#a6e3a1", teal: "#94e2d5",
  sky: "#89dceb", sapphire: "#74c7ec", blue: "#89b4fa", lavender: "#b4befe",
});

const CATPPUCCIN = "kumi-catppuccin";
const CATPPUCCIN_BASE = "catppuccin-mocha";
const HOME_LAYOUT = "herdr-kumi";
const GLASS_LAYOUT = "herdr-kumi-glass";
const GLASS_OPACITY = "kumi.glassOpacity";
const GLASS_OPACITY_CUSTOM = "kumi.glassOpacityCustom";
// kumi-tabs' pristine copies of Kumi's themes and VERSION (a gallery install copies only layouts/
// and mods/): the derived themes are made from these and written to themes/.
const INSTALL = "mods/kumi-tabs/install";

const THEMES = [
  { name: "Dark", jp: "暗", theme: "kumi-dark", dark: true, glass: false },
  { name: "Catppuccin", jp: "猫", theme: CATPPUCCIN, dark: true, glass: false },
  { name: "Light", jp: "明", theme: "kumi-light", dark: false, glass: false },
];
const GLASS = [
  { name: "Dark", jp: "夜", theme: "kumi-glass-dark", dark: true, glass: true },
  { name: "Light", jp: "昼", theme: "kumi-glass-light", dark: false, glass: true },
];

// The layout options the panel sets, with short labels for its segmented controls.
const DENSITY = { key: "density", label: "Density", jp: "密度", choices: [["normal", "Normal"], ["compact", "Compact"]] };
const OPTIONS = [
  { key: "pane_gaps", label: "Pane gaps", jp: "間隔", choices: [["off", "Off"], ["4", "4"], ["8", "8"], ["12", "12"]] },
  { key: "sidebar_button", label: "Sidebar button", jp: "収納", choices: [["rail", "Rail"], ["hide", "Hide"]] },
  { key: "sidebar_icon_order", label: "Sidebar icon order", jp: "順序", choices: [["default", "Default"], ["reverse", "Reverse"]] },
  { key: "space_marks", label: "Space marks", jp: "標識", choices: [["color", "Color"], ["letter", "Letter"]] },
  { key: "helpers", label: "Sub-agents", jp: "補助", choices: [["show", "Show"], ["folded", "Folded"]] },
];
// The Git section: where a space's branch goes.
const GIT_OPTIONS = [
  { key: "git_line", label: "Git line", jp: "分岐", choices: [["inline", "Inline"], ["below", "Below"]] },
  // Only while the git line is inline: below, the folder and the branch both show.
  { key: "inline_place", label: "Beside name", jp: "併記", choices: [["branch", "Branch"], ["folder", "Folder"]],
    shown: () => layoutOptions().git_line !== "below" },
];
// The Updates section's mode: kumi-tabs' updater reads it from shared `kumi.updates`.
const UPDATE_MODE_CHOICES = [
  { mode: "notify", text: "Notify", tip: "Say when a version is out; update on your click" },
  { mode: "auto", text: "Auto", tip: "Download in the background, update at the next start" },
  { mode: "off", text: "Off", tip: "No automatic checks" },
];
/** @param {any[]} list */
const declaredOptions = list => {
  const declared = /** @type {{ options?: Record<string, unknown> }} */ (layout() ?? {}).options ?? {};
  return list.filter(o => o.key in declared && (!o.shown || o.shown()));
};

const settingsPath = () => `${appHome()}/settings.json`;
const isCatppuccin = name => name === CATPPUCCIN || name === CATPPUCCIN_BASE;
const isGlass = name => GLASS.some(entry => entry.theme === name);

/** The chosen Catppuccin accent (shared `kumi.accent`), lavender by default. */
export function currentAccent() {
  const name = shared("kumi.accent");
  return typeof name === "string" && name in MOCHA ? name : "lavender";
}

/** A JSON object from text; null when it isn't one (a file being written, a hand edit gone wrong). */
function parseObject(text) {
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

/** Rewrites a JSON file through `mutate` (false: leave it), read again if it changed meanwhile. */
async function editJson(path, mutate) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = await readTextFile(path);
    const data = text ? parseObject(text) : {};
    if (!data || mutate(data) === false) return;
    try {
      await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`, text);
      return;
    } catch { /* written meanwhile: read it again */ }
  }
}

/** themes/kumi-catppuccin.json: Catppuccin Mocha with `accent`. */
async function writeCatppuccin(accent) {
  const base = await readTextFile(`${appHome()}/${INSTALL}/themes/${CATPPUCCIN_BASE}.json`);
  if (!base) return;
  const data = parseObject(base);
  if (!data) return;
  data.colors = { ...data.colors, accent: MOCHA[accent] ?? MOCHA.lavender };
  const path = `${appHome()}/themes/${CATPPUCCIN}.json`;
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const old = await readTextFile(path);
  if (old !== text) await writeTextFile(path, text, old);
}

function glassThemeName(base, opacity) {
  return opacity === null ? base : `${base}-${opacity}`;
}

async function prepareGlassTheme(entry, opacity) {
  const name = glassThemeName(entry.theme, opacity);
  if (opacity === null) return name;
  const base = parseObject(await readTextFile(`${appHome()}/${INSTALL}/themes/${entry.theme}.json`));
  if (!base?.colors?.background || !base.colors.chrome) return null;
  const path = `${appHome()}/themes/${name}.json`;
  const text = `${JSON.stringify(withGlassOpacity(base, opacity), null, 2)}\n`;
  const old = await readTextFile(path);
  if (old !== text) await writeTextFile(path, text, old);
  return name;
}

async function prepareGlassThemes(opacity) {
  const names = await Promise.all(GLASS.map(entry => prepareGlassTheme(entry, opacity)));
  return names.every(Boolean) ? names : null;
}

function applyGlassThemes(names) {
  // app.theme sets only the light or dark half; keep both in sync with automatic appearance.
  for (const name of names) run("app.theme", { name });
}

/**
 * A theme's colors by name, for its card. Catppuccin falls back to the Mocha file and the accent.
 * @returns {Record<string, Color>}
 */
function themeColors(name) {
  const all = themes();
  const found = all.find(x => x.name === name);
  if (found) return /** @type {Record<string, Color>} */ (found.colors);
  const base = all.find(x => x.name === CATPPUCCIN_BASE)?.colors ?? {};
  return /** @type {Record<string, Color>} */ ({ ...base, accent: MOCHA[currentAccent()] });
}

/** The Kumi layout to switch to for `entry`, when the active one is its other variant; else null. */
function switchTarget(entry) {
  const name = shared("layout");
  const target = entry.glass ? GLASS_LAYOUT : HOME_LAYOUT;
  if ((name === HOME_LAYOUT || name === GLASS_LAYOUT) && name !== target) return target;
  return null;
}

/** The layouts an option is written for: Kumi and its Glass twin share their options. */
function optionLayouts() {
  const name = String(shared("layout") ?? HOME_LAYOUT);
  if (name === HOME_LAYOUT || name === GLASS_LAYOUT) return [HOME_LAYOUT, GLASS_LAYOUT];
  return [name];
}

/** A small theme picture: its sidebar, a terminal's lines, the four state colors. */
function swatch(tc, s, glass) {
  const bar = (w, c) => div().flex_none().h(2).w(w).bg(c);
  const states = h_flex().flex_none().gap(2)
    .children([tc.blocked, tc.done, tc.working, tc.idle].map(c => div().flex_1().h(3).bg(c)));
  const light = String(tc.foreground ?? "").startsWith("#0");
  const wall = light ? Background.linear_gradient(120, "#b9a6ff", "#ffb38a") : Background.linear_gradient(120, "#7b3fe4", "#f06a3b");
  return h_flex().flex_none().h(s.row + 16).relative().border(1).border_color(tc.border)
    .when(glass, el => el.child(paint(wall)))
    .child(v_flex().w(26).h_full().p(3).gap(3).bg(tc.chrome).border_r(1).border_color(tc.border)
      .child(bar(18, tc.accent)).child(bar(18, tc.raised)).child(bar(14, tc.raised)).child(bar(16, tc.raised)))
    .child(v_flex().flex_1().min_w(0).h_full().p(4).gap(4).bg(tc.background)
      .child(bar(26, tc.accent)).child(bar(40, veil(tc.foreground, "80"))).child(bar(22, veil(tc.foreground, "80")))
      .child(div().flex_1()).child(states));
}

// The popup's size: eva.js's openLayoutPanel(), which any kumi mod can call; a section added to
// render() needs its height there too.
export class LayoutPanel {
  constructor(cx) {
    this.version = "";
    this.opacityInvalid = false;
    if (window()?.platform === "linux") {
      const value = glassOpacity(shared(GLASS_OPACITY)) ?? glassOpacity(shared(GLASS_OPACITY_CUSTOM)) ?? 50;
      this.opacityInput = InputState.new({ value: String(value) });
      this.opacityInput.on("submit", (_e, cx) => this.applyCustomOpacity(cx));
      this.opacityInput.on("change", (_e, cx) => {
        if (!this.opacityInvalid) return;
        this.opacityInvalid = false;
        cx.notify();
      });
    }
    // settings.json's `appearance`: "light" or "dark", null when the system's (loading: undefined).
    this.appearance = undefined;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(settingsPath());
        this.appearance = (text ? parseObject(text)?.appearance : null) ?? null;
      } catch { this.appearance = null; }
      cx.notify();
      try {
        const version = (await readTextFile(`${appHome()}/${INSTALL}/VERSION`))?.trim() ?? "";
        if (/^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version)) {
          this.version = version;
          cx.notify();
        }
      } catch { /* No version without kumi-tabs' install copy. */ }
    });
  }

  close() { closeOverlay(props().overlay); }

  /** Shows a theme: Kumi or its Glass twin, the theme's half of the layout's theme, its appearance. */
  pick(entry, cx) {
    // kumi: layout.switch to a layout missing from layouts/ does nothing, and the theme would then
    // land on the other variant (a Glass theme on herdr-kumi): say so instead.
    const target = switchTarget(entry);
    if (target !== null && !layouts().includes(target)) {
      notify({ title: `Kumi: the ${target} layout is missing`, level: "warning",
        body: `layouts/${target}.json is not installed, so the theme was left as it was.` });
      return;
    }
    cx.spawn(async cx => {
      const useLinuxGlass = entry.glass && window()?.platform === "linux";
      const names = useLinuxGlass ? await prepareGlassThemes(glassOpacity(shared(GLASS_OPACITY))) : null;
      if (useLinuxGlass && !names) return;
      if (entry.theme === CATPPUCCIN) await writeCatppuccin(currentAccent());
      if (target !== null) run("layout.switch", { name: target });
      if (names) applyGlassThemes(names);
      else run("app.theme", { name: entry.theme });
      if (typeof this.appearance === "string") await this.setAppearance(entry.dark ? "dark" : "light");
      cx.notify();
    });
  }

  applyCustomOpacity(cx) {
    const opacity = parseGlassOpacity(this.opacityInput.value());
    if (opacity === null) {
      this.opacityInvalid = true;
      cx.notify();
      return;
    }
    this.opacityInput.set_value(String(opacity));
    this.setGlassOpacity(opacity, cx);
  }

  resetGlassOpacity(cx) {
    const previous = glassOpacity(shared(GLASS_OPACITY));
    if (previous !== null) setShared(GLASS_OPACITY_CUSTOM, previous);
    const value = previous ?? glassOpacity(shared(GLASS_OPACITY_CUSTOM)) ?? 50;
    this.opacityInput.set_value(String(value));
    this.setGlassOpacity(null, cx);
  }

  setGlassOpacity(opacity, cx) {
    this.opacityInvalid = false;
    cx.spawn(async cx => {
      if (shared("layout") === GLASS_LAYOUT) {
        const names = await prepareGlassThemes(opacity);
        if (!names) return;
        applyGlassThemes(names);
      }
      if (opacity !== null) setShared(GLASS_OPACITY_CUSTOM, opacity);
      setShared(GLASS_OPACITY, opacity);
      cx.notify();
    });
  }

  accent(name, cx) {
    setShared("kumi.accent", name);
    this.pick(THEMES[1], cx);
  }

  async setAppearance(value) {
    this.appearance = value;
    await editJson(settingsPath(), d => {
      if (value === null && !("appearance" in d)) return false;
      if (value !== null && d.appearance === value) return false;
      if (value === null) delete d.appearance;
      else d.appearance = value;
    });
  }

  follow(cx) {
    let next = null;
    if (this.appearance === null) next = settings().dark ? "dark" : "light";
    cx.spawn(async cx => { await this.setAppearance(next); cx.notify(); });
  }

  setOption(key, value, cx) {
    cx.spawn(async cx => {
      await editJson(settingsPath(), d => {
        d.layouts = d.layouts ?? {};
        for (const name of optionLayouts()) d.layouts[name] = { ...d.layouts[name], [key]: value };
      });
      cx.notify();
    });
  }

  row(v, text, jp, right) {
    const { t, s } = v;
    return h_flex().flex_none().min_h(s.row - 2).gap(6).items_center()
      .child(label(text, t.muted, s.label))
      .when(Boolean(jp) && kanjiOn(), el => el.child(kanji(jp, t.dim, s.label)))
      .child(div().flex_1()).when(Boolean(right), el => el.child(right));
  }

  section(v) {
    return v_flex().flex_none().px(10).py(8).gap(4).border_b(1).border_color(v.t.border);
  }

  head(v) {
    const { t, s } = v;
    return h_flex().flex_none().h(s.sec).pl(10).pr(4).gap(6).items_center().border_b(1).border_color(t.border)
      .child(heading(t, "Layout", "設定")).child(div().flex_1())
      .child(div().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(String(shared("layout") ?? "")))
      .child(h_flex().id("layout-close").size(s.row - 6).items_center().justify_center().text_color(t.dim)
        .hover(st => st.text_color(t.foreground)).cursor_pointer().tooltip("Close")
        .on_click(() => this.close()).child(icon("x", 13)));
  }

  card(v, entry) {
    const { t, s } = v;
    const name = entry.glass ? glassThemeName(entry.theme, v.opacity) : entry.theme;
    const on = v.current === name || v.current === entry.theme || (entry.theme === CATPPUCCIN && v.current === CATPPUCCIN_BASE);
    let tag = "";
    if (v.follow && (name === v.day || entry.theme === v.day)) tag = "DAY";
    if (v.follow && (name === v.night || entry.theme === v.night)) tag = "NIGHT";
    return v_flex().id(`theme-${entry.theme}`).flex_1().min_w(0).gap(5).p(4).pb(6).relative()
      .border(1).border_color(on ? t.accent : t.border).bg(t.chrome)
      .cursor_pointer().hover(st => st.border_color(on ? t.accent : t.raised))
      .on_click((_e, cx) => this.pick(entry, cx))
      .child(swatch(themeColors(entry.theme), s, entry.glass))
      .child(h_flex().gap(5).px(2).items_center().child(label(entry.name, on ? t.foreground : t.muted, s.label))
        .when(kanjiOn(), el => el.child(kanji(entry.jp, t.dim, s.label))))
      .when(Boolean(tag), el => el.child(div().absolute().top(8).right(8).px(3).py(1).bg(t.accent)
        .font_family(monoFont()).text_size(8).font_semibold().text_color(t.accent_foreground).child(tag)));
  }

  accentRow(v) {
    const { t, s } = v;
    const accent = currentAccent();
    const swatches = h_flex().flex_none().gap(3).w_full().children(Object.entries(MOCHA).map(([name, c]) =>
      div().id(`accent-${name}`).flex_1().h(16).bg(/** @type {Color} */ (c)).border(1)
        .border_color(name === accent ? t.foreground : veil(t.foreground, "00"))
        .tooltip(name).cursor_pointer().on_click((_e, cx) => this.accent(name, cx))));
    return v_flex().flex_none().gap(4)
      .child(this.row(v, "Accent", "強調", label(accent, t.dim, s.label)))
      .child(swatches);
  }

  // Glass is made for macOS's window blur but open everywhere: elsewhere the blur, if any, comes
  // from the system or compositor.
  glassRow(v) {
    const { t, s } = v;
    const note = div().flex_1().min_w(0).text_size(s.mono - 1).text_color(t.dim)
      .child(v.mac ? "Desktop shows through, blurred" : "Blur depends on your compositor");
    return v_flex().flex_none().gap(4)
      .child(this.row(v, "Glass", "硝子", null))
      .child(h_flex().flex_none().gap(6).items_center()
        .children(GLASS.map(entry => this.card(v, entry))).child(note))
      .when(v.linux && isGlass(v.current), el => el.child(this.glassOpacityRow(v)));
  }

  glassOpacityRow(v) {
    const { t, s } = v;
    const height = s.row - 8;
    const controls = h_flex().flex_none().items_center().p(2).gap(2).bg(t.chrome)
      .child(segment(t, "Default", v.opacity === null, height)
        .id("glass-opacity-default").on_click((_e, cx) => this.resetGlassOpacity(cx)))
      .child(segment(t, "Custom", v.opacity !== null, height)
        .id("glass-opacity-custom").on_click((_e, cx) => this.applyCustomOpacity(cx)))
      .child(h_flex().flex_none().items_center().h(height).px(4).border(1).border_color(t.border)
        .child(Input.new(this.opacityInput).w(34).h_full().text_size(s.label).text_color(t.foreground))
        .child(label("%", t.muted, s.label)));
    return v_flex().flex_none().gap(2)
      .child(this.row(v, "Glass opacity", "不透明度", null))
      .child(h_flex().flex_none().items_center().gap(6).child(controls)
        .when(this.opacityInvalid, el => el.child(label("Enter 0–100", t.muted, s.label))));
  }

  themeSection(v) {
    const { t } = v;
    const followRight = h_flex().gap(6).items_center()
      .when(v.follow, el => el.child(label(settings().dark ? "Night" : "Day", t.dim, v.s.label - 1)))
      .child(toggle(t, v.follow));
    return this.section(v)
      .child(this.row(v, "Theme", "配色", null))
      .child(h_flex().flex_none().gap(6).children(THEMES.map(entry => this.card(v, entry))))
      // kumi: a theme's own settings show only while it is chosen.
      .when(isCatppuccin(v.current), el => el.child(this.accentRow(v)))
      .child(this.glassRow(v))
      .child(h_flex().id("layout-follow").flex_none().w_full().cursor_pointer().tooltip("Light by day, your dark theme by night")
        .on_click((_e, cx) => this.follow(cx)).child(div().flex_1().child(this.row(v, "Follow system", "自動", followRight))));
  }

  optionRow(v, o) {
    const { t, s } = v;
    const value = String(layoutOptions()[o.key] ?? o.choices[0][0]);
    const control = h_flex().flex_none().p(2).gap(2).bg(t.chrome).children(o.choices.map(([choice, text]) =>
      segment(t, text, value === choice, s.row - 8).id(`opt-${o.key}-${choice}`)
        .on_click((_e, cx) => this.setOption(o.key, choice, cx))));
    return this.row(v, o.label, o.jp, control);
  }

  densitySection(v) {
    const on = kanjiOn();
    return this.section(v).child(this.optionRow(v, DENSITY))
      .child(h_flex().id("layout-kanji").flex_none().w_full().cursor_pointer()
        .on_click((_e, cx) => this.setOption("kanji", !on, cx))
        .child(div().flex_1().child(this.row(v, "Kanji", "漢字", toggle(v.t, on)))));
  }

  optionSection(v) {
    return this.section(v).children(declaredOptions(OPTIONS).map(o => this.optionRow(v, o)));
  }

  gitSection(v) {
    const rows = declaredOptions(GIT_OPTIONS);
    if (rows.length === 0) return null;
    return this.section(v).children(rows.map(o => this.optionRow(v, o)));
  }

  // kumi: one quiet Panels line — how many panels are shown and how many externals added,
  // from the settings alone (no catalog read here) — and a button to the managing dialog,
  // where the catalog is discovered as that panel opens.
  panelsSection(v) {
    const { t, s } = v;
    let shown = 0, added = 0;
    for (const entry of panelEntries(shared(PANEL_SETTINGS_KEY), [])) {
      if (!entry.enabled) continue;
      if (entry.kind === "builtin") shown++;
      else added++;
    }
    let summary = `${shown} shown`;
    if (added) summary += ` · ${added} added`;
    const manage = segment(t, "Manage…", false, s.row - 8).id("panels-manage")
      .on_click(() => this.openPanels());
    const right = h_flex().flex_none().gap(6).items_center()
      .child(label(summary, t.dim, s.label - 1)).child(manage);
    return this.section(v).child(this.row(v, "Panels", "面", right));
  }

  openPanels() {
    const s = sizes();
    openOverlay({ mod: "kumi-side", kind: "dialog", frame: "none",
      width: s.compact ? 384 : 448, height: s.compact ? 480 : 560, props: { panels: true } });
  }

  // kumi: the installed version, kumi-tabs' updater's status and buttons (its notes, conflicts and
  // new keys open the update dialog), and the mode. Its rows' room is in eva.js's openLayoutPanel().
  updatesSection(v) {
    const { t, s } = v;
    const u = readUpdate(shared(UPDATE_STATUS_KEY));
    const installed = this.version || u.installed;
    const version = installed
      ? div().font_family(monoFont()).text_size(s.mono).text_color(t.muted).child(`v${installed}`)
      : null;
    const buttons = actionButtons(v, u, "update");
    return this.section(v)
      .child(this.row(v, "Updates", "更新", version))
      .child(statusView(v, u, "update-status"))
      .when(buttons.length > 0, el => el.child(h_flex().flex_none().h(s.row - 2).gap(4).items_center().children(buttons)))
      .child(this.updateModeRow(v));
  }

  // Until one is chosen, the mode shown is the default (notify, off while Herdr's own updates are
  // off), and a line under it says so.
  updateModeRow(v) {
    const { t, s } = v;
    const effective = effectiveMode(shared(UPDATE_MODE_KEY), updates());
    const control = h_flex().flex_none().p(2).gap(2).bg(t.chrome).children(UPDATE_MODE_CHOICES.map(c =>
      segment(t, c.text, effective.mode === c.mode, s.row - 8).id(`update-mode-${c.mode}`).tooltip(c.tip)
        .on_click(() => setShared(UPDATE_MODE_KEY, { mode: c.mode }))));
    const note = modeNote(effective);
    return v_flex().flex_none().gap(4)
      .child(this.row(v, "Mode", "方式", control))
      .when(Boolean(note), el => el.child(div().flex_none().h(s.row2).text_size(s.mono - 1).text_color(t.dim).child(note)));
  }

  foot(v) {
    const { t, s } = v;
    return h_flex().flex_none().h(s.row + 2).px(10).gap(6).items_center()
      .child(h_flex().id("layout-all").cursor_pointer().text_color(t.muted).hover(st => st.text_color(t.foreground))
        .on_click(() => { this.close(); run("app.settings", { section: "look" }); })
        .child(label("All settings ›", t.muted, s.label)))
      .child(div().flex_1())
      .child(div().px(4).py(1).border(1).border_color(t.raised).font_family(monoFont()).text_size(9.5).text_color(t.dim).child("ESC"));
  }

  render(t) {
    const s = sizes();
    const st = settings();
    const platform = window()?.platform;
    const linux = platform === "linux";
    const v = {
      t, s, linux, mac: platform === "macos", opacity: linux ? glassOpacity(shared(GLASS_OPACITY)) : null, follow: this.appearance === null,
      current: String(st.theme ?? ""), day: String(st.theme_light ?? ""), night: String(st.theme_dark ?? ""),
    };
    const git = this.gitSection(v);
    return v_flex().id("kumi-layout").size_full().bg(t.popover).border(1).border_color(t.raised)
      .text_size(s.text).text_color(t.foreground).overflow_y_scrollbar()
      .child(this.head(v)).child(this.themeSection(v)).child(this.densitySection(v))
      .child(this.optionSection(v)).when(Boolean(git), el => el.child(git))
      .child(this.panelsSection(v)).child(this.updatesSection(v)).child(this.foot(v));
  }
}
