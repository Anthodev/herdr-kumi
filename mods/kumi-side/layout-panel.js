// kumi: the Layout panel, a popup opened from the sidebar's top bar (or the palette's "Layout
// settings"). It picks the theme (Dark, Catppuccin, Light; Glass, made for macOS), the accent its
// family wears, whether the theme follows the system's appearance, the density, the kanji and the
// layout's other options. It writes settings.json (`appearance`, `layouts.<layout>.<option>`)
// and generates the themes that carry an accent or a custom Glass opacity (theme-variants.js),
// then runs app.theme, which records the choice in the layout's root `theme`. Its Updates section
// shows kumi-tabs' updater (shared `kumi.update`) and sets its mode (shared `kumi.updates`).
import { mkdir } from "fs/promises";
import { div, Background } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, closeOverlay, layout, layoutOptions, layouts, notify, openOverlay, props, readTextFile, run, settings, setShared, shared, themes, updates, window, writeTextFile } from "herdr";
import { button, iconButton, kanjiOn, keyCap, label, monoFont, paint, panelMetrics, popHead, rowName, segment, segments, sizes, sizesOf, toggle, veil } from "./eva.js";
import { PANEL_SETTINGS_KEY, panelEntries } from "./panel-settings.js";
import { glassOpacity, parseGlassOpacity, showGlassOpacity } from "./glass-opacity.js";
import { FAMILIES, MOCHA, OWN, accentChoice, accentColor, parseTheme, prepareVariant, themeBase, variantColors } from "./theme-variants.js";
import { iconPath } from "./menus.js";
import { findNode, sidebarWidthKey } from "./sidebar.js";
import { actionButtons, statusView } from "./update-dialog.js";
import { UPDATE_MODE_KEY, UPDATE_STATUS_KEY, effectiveMode, modeNote, readUpdate } from "./update-state.js";

/** @typedef {import("gpui-kit").Color} Color */

const GLASS_DARK = "kumi-glass-dark";
const GLASS_CATPPUCCIN = "kumi-glass-catppuccin";
const GLASS_LIGHT = "kumi-glass-light";
const HOME_LAYOUT = "herdr-kumi";
const GLASS_LAYOUT = "herdr-kumi-glass";
const GLASS_OPACITY = "kumi.glassOpacity";
const GLASS_OPACITY_CUSTOM = "kumi.glassOpacityCustom";
// kumi-tabs' copy of Kumi's own files (a gallery install copies only layouts/ and mods/).
const INSTALL = "mods/kumi-tabs/install";

const THEMES = [
  { name: "Dark", theme: "kumi-dark", dark: true, glass: false },
  { name: "Catppuccin", theme: "kumi-catppuccin", dark: true, glass: false },
  { name: "Light", theme: "kumi-light", dark: false, glass: false },
];
const GLASS = [
  { name: "Dark", theme: GLASS_DARK, dark: true, glass: true },
  { name: "Catppuccin", theme: GLASS_CATPPUCCIN, dark: true, glass: true },
  { name: "Light", theme: GLASS_LIGHT, dark: false, glass: true },
];

// The layout options the panel sets, with short labels for its segmented controls.
const DENSITY = { key: "density", label: "Density", choices: [["normal", "Normal"], ["compact", "Compact"]] };
const OPTIONS = [
  { key: "pane_gaps", label: "Pane gaps", choices: [["off", "Off"], ["4", "4"], ["8", "8"], ["12", "12"]] },
  { key: "sidebar_button", label: "Sidebar button", choices: [["rail", "Rail"], ["hide", "Hide"]] },
  { key: "sidebar_icon_order", label: "Sidebar icon order", choices: [["default", "Default"], ["reverse", "Reverse"]] },
  { key: "space_marks", label: "Space marks", choices: [["color", "Color"], ["letter", "Letter"]] },
  { key: "helpers", label: "Sub-agents", choices: [["show", "Show"], ["folded", "Folded"]] },
];
// The Git section: where a space's branch goes.
const GIT_OPTIONS = [
  { key: "git_line", label: "Git line", choices: [["inline", "Inline"], ["below", "Below"]] },
  // Only while the git line is inline: below, the folder and the branch both show.
  { key: "inline_place", label: "Beside name", choices: [["branch", "Branch"], ["folder", "Folder"]],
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

/** The accent chosen for a theme's family, or the theme's own. @param {string} base */
function accentOf(base) {
  const { family } = parseTheme(base);
  return accentChoice(family, shared(FAMILIES[family].key));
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

// The cards are drawn from the same sources as the files, never from a previously generated theme.
/** @returns {Record<string, Color>} */
function themeColors(entry, opacity) {
  const { source } = parseTheme(entry.theme);
  const colors = themes().find(x => x.name === source)?.colors;
  if (!colors) return {};
  return /** @type {Record<string, Color>} */ (variantColors(entry.theme, colors, accentOf(entry.theme), opacity));
}

const FILES = { readTextFile, writeTextFile, mkdir: path => mkdir(path, { recursive: true }) };

async function prepareTheme(base, opacity) {
  try {
    return await prepareVariant(FILES, appHome(), base, accentOf(base), opacity);
  } catch (error) {
    notify({ title: "Kumi: the theme was left as it was", body: error instanceof Error ? error.message : String(error), level: "warning" });
    return null;
  }
}

// app.theme sets only one half. A Light or opacity click keeps the existing night palette.
async function prepareGlassThemes(opacity, entry = null) {
  const st = settings();
  const night = entry?.dark ? entry.theme : themeBase(st.theme_dark ?? st.theme);
  const pair = [night === GLASS_CATPPUCCIN ? GLASS_CATPPUCCIN : GLASS_DARK, GLASS_LIGHT];
  const names = await Promise.all(pair.map(base => prepareTheme(base, opacity)));
  return names.every(Boolean) ? names : null;
}

function applyThemes(names) {
  for (const name of names) run("app.theme", { name });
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

/** A small theme picture on its canvas: a sidebar, a terminal's lines, an agent that needs you. */
function swatch(tc, height, glass) {
  const bar = (w, c) => div().flex_none().h(2).w(w).bg(c);
  const light = String(tc.foreground ?? "").startsWith("#0");
  const wall = light ? Background.linear_gradient(120, "#b9a6ff", "#ffb38a") : Background.linear_gradient(120, "#7b3fe4", "#f06a3b");
  return h_flex().flex_none().w_full().h(height).relative().p(2).gap(2).bg(tc.canvas)
    .when(glass, el => el.child(paint(wall)))
    .child(v_flex().w("32%").h_full().p(3).gap(2).bg(tc.chrome)
      .child(bar("100%", tc.accent)).child(bar("100%", tc.dim)).child(bar("70%", tc.dim)).child(bar("85%", tc.dim)))
    .child(v_flex().relative().flex_1().min_w(0).h_full().p(4).gap(3).bg(tc.background)
      .child(bar("60%", veil(tc.foreground, "99"))).child(bar("42%", tc.accent)).child(bar("50%", veil(tc.foreground, "99")))
      .child(div().absolute().right(2).bottom(2).w(10).h(5).bg(tc.blocked)));
}

// The popup's size: eva.js's openLayoutPanel(), which any kumi mod can call, sums panelMetrics();
// a section or a row added to render() needs its height there too.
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
      const opacity = window()?.platform === "linux" ? glassOpacity(shared(GLASS_OPACITY)) : null;
      const names = entry.glass ? await prepareGlassThemes(opacity, entry) : [await prepareTheme(entry.theme, null)];
      if (!names?.[0]) return;
      if (target !== null) run("layout.switch", { name: target });
      applyThemes(names);
      if (typeof this.appearance === "string") await this.setAppearance(entry.dark ? "dark" : "light");
      if (target !== null) {
        // The layout switched to keeps its own widths; layout() shows it a moment later.
        const to = sizes(), from = sizesOf(to === sizesOf("compact") ? "normal" : "compact");
        await cx.sleep(300);
        this.fitWidths(from, to);
      }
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
        applyThemes(names);
      }
      if (opacity !== null) setShared(GLASS_OPACITY_CUSTOM, opacity);
      setShared(GLASS_OPACITY, opacity);
      cx.notify();
    });
  }

  // For the shown theme and its Glass or solid twin.
  accent(entry, name, cx) {
    setShared(FAMILIES[parseTheme(entry.theme).family].key, name);
    this.pick(entry, cx);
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
    if (key === "density") this.fitWidths(sizes(), sizesOf(value));
    cx.spawn(async cx => {
      await editJson(settingsPath(), d => {
        d.layouts = d.layouts ?? {};
        for (const name of optionLayouts()) d.layouts[name] = { ...d.layouts[name], [key]: value };
      });
      cx.notify();
    });
  }

  // The sidebar and the side panel are narrower in Compact. The density option can't `set` them,
  // Herdr would then refuse to fold or drag them: a width still at its default follows here, a
  // person's own stays.
  fitWidths(from, to) {
    // Folded, the sidebar has the rail's width: what it reopens at is remembered apart.
    if (shared(sidebarWidthKey()) === from.side) setShared(sidebarWidthKey(), to.side);
    for (const [id, key] of [["sidebar", "side"], ["panel", "panel"]]) {
      if (findNode(layout(), id)?.size?.px === from[key]) run("layout.resize", { id, px: to[key] });
    }
  }

  row(v, text, right) {
    const { t, m } = v;
    return h_flex().flex_none().h(m.line).gap(8).items_center().child(rowName(t, text))
      .child(div().flex_1()).when(Boolean(right), el => el.child(right));
  }

  section(v) {
    const { t, m } = v;
    return v_flex().flex_none().px(12).py(m.pad).gap(m.gap).border_t(1).border_color(t.border);
  }

  head(v) {
    const { t, s } = v;
    return popHead(t, "Layout settings", [
      div().flex_none().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim).child(String(shared("layout") ?? "")),
      iconButton(t, "layout-close", iconPath("x"), "Close").on_click(() => this.close()),
    ]);
  }

  card(v, entry) {
    const { t, s, m } = v;
    const on = themeBase(v.current) === entry.theme;
    let tag = "";
    if (v.follow && themeBase(v.day) === entry.theme) tag = "DAY";
    if (v.follow && themeBase(v.night) === entry.theme) tag = "NIGHT";
    return v_flex().id(`theme-${entry.theme}`).flex_1().min_w(0).h(m.card).relative()
      .border(on ? 2 : 1).border_color(on ? t.accent : t.raised).when(!on, el => el.p(1))
      .cursor_pointer().hover(st => st.border_color(on ? t.accent : t.dim))
      .on_click((_e, cx) => this.pick(entry, cx))
      .child(swatch(themeColors(entry, v.opacity), m.swatch, entry.glass))
      .child(h_flex().flex_1().px(5).items_center().child(label(entry.name, on ? t.foreground : t.muted, s.label - 1)))
      .when(Boolean(tag), el => el.child(div().absolute().top(3).right(3).px(3).bg(t.accent)
        .font_family(monoFont()).text_size(8).font_semibold().text_color(t.accent_foreground).child(tag)));
  }

  // The accent of the shown theme's family: the theme's own first where it has one, then
  // Catppuccin's fourteen, as this family shows them. Nothing for a theme that isn't Kumi's.
  accentRow(v, entry) {
    const { t, s } = v;
    const { family, source } = parseTheme(entry.theme);
    // What is on screen: Herdr's own theme menu can show the plain theme while an accent is remembered.
    const chosen = FAMILIES[family].own && !parseTheme(v.current)?.accent ? OWN : accentOf(entry.theme);
    const own = themes().find(x => x.name === source)?.colors.accent;
    const choices = Object.keys(MOCHA).map(name => [name, accentColor(family, name)]);
    if (FAMILIES[family].own) choices.unshift([OWN, own ?? t.accent]);
    const swatches = h_flex().flex_none().gap(3).w_full().children(choices.map(([name, c]) =>
      div().id(`accent-${name}`).flex_1().h(14).bg(/** @type {Color} */ (c)).border(2)
        .border_color(name === chosen ? t.foreground : /** @type {Color} */ (c)).when(name === OWN, el => el.mr(4))
        .tooltip(name === OWN ? "The theme's own" : name).cursor_pointer().on_click((_e, cx) => this.accent(entry, name, cx))));
    return [
      this.row(v, "Accent", div().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(chosen === OWN ? "theme's own" : chosen)),
      swatches,
    ];
  }

  glassOpacityRows(v) {
    const { t, s } = v;
    const controls = segments(t, [
      segment(t, "Default", v.opacity === null).id("glass-opacity-default").on_click((_e, cx) => this.resetGlassOpacity(cx)),
      segment(t, "Custom", v.opacity !== null).id("glass-opacity-custom").on_click((_e, cx) => this.applyCustomOpacity(cx)),
      h_flex().flex_none().items_center().h(s.seg).ml(4).px(4).border(1).border_color(this.opacityInvalid ? t.blocked : t.input)
        .child(Input.new(this.opacityInput).w(34).h_full().text_size(s.label).text_color(t.foreground))
        .child(label("%", t.muted, s.label)),
    ]);
    return [
      this.row(v, "Glass opacity", null),
      h_flex().flex_none().h(v.m.line).items_center().gap(8).child(controls)
        .when(this.opacityInvalid, el => el.child(label("Enter 0–100", t.muted, s.label))),
    ];
  }

  // Glass is made for macOS's window blur but open everywhere: elsewhere the blur, if any, comes
  // from the system or compositor.
  themeSection(v) {
    const { t, s } = v;
    const cards = list => h_flex().flex_none().w_full().gap(6).children(list.map(entry => this.card(v, entry)));
    const note = v.mac ? "Desktop shows through, blurred" : "Blur depends on your compositor";
    const followRight = h_flex().gap(8).items_center()
      .when(v.follow, el => el.child(label(settings().dark ? "Night" : "Day", t.dim, s.label - 1)))
      .child(toggle(t, v.follow));
    const base = themeBase(v.current), shown = [...THEMES, ...GLASS].find(entry => entry.theme === base);
    return this.section(v)
      .child(this.row(v, "Theme", null)).child(cards(THEMES))
      .child(this.row(v, "Glass", null).id("layout-glass").tooltip(note)).child(cards(GLASS))
      .children(shown ? this.accentRow(v, shown) : [])
      .children(showGlassOpacity(v, GLASS) ? this.glassOpacityRows(v) : [])
      .child(h_flex().id("layout-follow").flex_none().w_full().cursor_pointer().tooltip("Light by day, your dark theme by night")
        .on_click((_e, cx) => this.follow(cx)).child(div().flex_1().child(this.row(v, "Follow system", followRight))));
  }

  optionRow(v, o) {
    const value = String(layoutOptions()[o.key] ?? o.choices[0][0]);
    return this.row(v, o.label, segments(v.t, o.choices.map(([choice, text]) =>
      segment(v.t, text, value === choice).id(`opt-${o.key}-${choice}`)
        .on_click((_e, cx) => this.setOption(o.key, choice, cx)))));
  }

  densitySection(v) {
    const on = kanjiOn();
    return this.section(v).child(this.optionRow(v, DENSITY))
      .child(h_flex().id("layout-kanji").flex_none().w_full().cursor_pointer()
        .on_click((_e, cx) => this.setOption("kanji", !on, cx))
        .child(div().flex_1().child(this.row(v, "Kanji", toggle(v.t, on)))));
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
    const right = h_flex().flex_none().gap(8).items_center()
      .child(label(summary, t.dim, s.label - 1))
      .child(button(t, "Manage…").id("panels-manage").on_click(() => this.openPanels()));
    return this.section(v).child(this.row(v, "Panels", right));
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
      .child(this.row(v, "Updates", version))
      .child(statusView(v, u, "update-status"))
      .when(buttons.length > 0, el => el.child(h_flex().flex_none().h(v.m.line).gap(4).items_center().children(buttons)))
      .child(this.updateModeRow(v));
  }

  // Until one is chosen, the mode shown is the default (notify, off while Herdr's own updates are
  // off), and a line under it says so.
  updateModeRow(v) {
    const { t, s } = v;
    const effective = effectiveMode(shared(UPDATE_MODE_KEY), updates());
    const control = segments(t, UPDATE_MODE_CHOICES.map(c =>
      segment(t, c.text, effective.mode === c.mode).id(`update-mode-${c.mode}`).tooltip(c.tip)
        .on_click(() => setShared(UPDATE_MODE_KEY, { mode: c.mode }))));
    const note = modeNote(effective);
    return v_flex().flex_none().gap(v.m.gap)
      .child(this.row(v, "Mode", control))
      .when(Boolean(note), el => el.child(div().flex_none().h(s.row2).truncate().text_size(s.mono - 1).text_color(t.dim).child(note)));
  }

  foot(v) {
    const { t, s, m } = v;
    return h_flex().flex_none().h(m.foot).px(12).gap(6).items_center().border_t(1).border_color(t.border)
      .child(h_flex().id("layout-all").cursor_pointer().text_color(t.muted).hover(st => st.text_color(t.foreground))
        .on_click(() => { this.close(); run("app.settings", { section: "look" }); })
        .child(div().text_size(s.label).font_semibold().child("ALL SETTINGS ›")))
      .child(div().flex_1()).child(keyCap(t, "ESC"));
  }

  render(t) {
    const s = sizes();
    const st = settings();
    const platform = window()?.platform;
    const linux = platform === "linux";
    const v = {
      t, s, m: panelMetrics(s), linux, mac: platform === "macos", opacity: linux ? glassOpacity(shared(GLASS_OPACITY)) : null, follow: this.appearance === null,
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
