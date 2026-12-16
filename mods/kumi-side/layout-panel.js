// kumi: the Layout panel, a popup opened from the sidebar's top bar (or the palette's "Layout
// settings"). It picks the theme (Dark, Catppuccin with one of its 14 accents, Light; Glass on
// macOS), whether the theme follows the system's appearance, the density, the kanji and the
// layout's other options. It writes settings.json (`appearance`, `layouts.<layout>.<option>`)
// and, for Catppuccin, themes/kumi-catppuccin.json (themes/catppuccin-mocha.json with the chosen
// accent), then runs app.theme, which records the choice in the layout's root `theme`.
import { div, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, layout, layoutOptions, props, readTextFile, run, settings, setShared, shared, themes, window, writeTextFile } from "herdr";
import { heading, kanji, kanjiOn, label, monoFont, paint, segment, sizes, toggle, veil } from "./eva.js";
import { icon } from "./menus.js";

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
  { key: "space_marks", label: "Space marks", jp: "標識", choices: [["color", "Color"], ["letter", "Letter"]] },
  { key: "helpers", label: "Helpers", jp: "補助", choices: [["show", "Show"], ["folded", "Folded"]] },
];

const settingsPath = () => `${appHome()}/settings.json`;
const isCatppuccin = name => name === CATPPUCCIN || name === CATPPUCCIN_BASE;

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
  const base = await readTextFile(`${appHome()}/themes/${CATPPUCCIN_BASE}.json`);
  if (!base) return;
  const data = parseObject(base);
  if (!data) return;
  data.colors = { ...data.colors, accent: MOCHA[accent] ?? MOCHA.lavender };
  const path = `${appHome()}/themes/${CATPPUCCIN}.json`;
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const old = await readTextFile(path);
  if (old !== text) await writeTextFile(path, text, old);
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

// The popup's size: eva.js's openLayoutPanel(), which any kumi mod can call.
export class LayoutPanel {
  constructor(cx) {
    // settings.json's `appearance`: "light" or "dark", null when the system's (loading: undefined).
    this.appearance = undefined;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(settingsPath());
        this.appearance = (text ? parseObject(text)?.appearance : null) ?? null;
      } catch { this.appearance = null; }
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  /** Shows a theme: Kumi or its Glass twin, the theme's half of the layout's theme, its appearance. */
  pick(entry, cx) {
    cx.spawn(async cx => {
      if (entry.theme === CATPPUCCIN) await writeCatppuccin(currentAccent());
      const name = shared("layout");
      const target = entry.glass ? GLASS_LAYOUT : HOME_LAYOUT;
      if ((name === HOME_LAYOUT || name === GLASS_LAYOUT) && name !== target) run("layout.switch", { name: target });
      run("app.theme", { name: entry.theme });
      if (typeof this.appearance === "string") await this.setAppearance(entry.dark ? "dark" : "light");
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

  card(v, entry, enabled) {
    const { t, s } = v;
    const on = v.current === entry.theme || (entry.theme === CATPPUCCIN && v.current === CATPPUCCIN_BASE);
    let tag = "";
    if (v.follow && entry.theme === v.day) tag = "DAY";
    if (v.follow && entry.theme === v.night) tag = "NIGHT";
    return v_flex().id(`theme-${entry.theme}`).flex_1().min_w(0).gap(5).p(4).pb(6).relative()
      .border(1).border_color(on ? t.accent : t.border).bg(t.chrome)
      .when(enabled, el => el.cursor_pointer().hover(st => st.border_color(on ? t.accent : t.raised))
        .on_click((_e, cx) => this.pick(entry, cx)))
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
    return v_flex().flex_none().gap(4).when(!isCatppuccin(v.current), el => el.opacity(0.45))
      .child(this.row(v, "Accent", "強調", label(accent, t.dim, s.label)))
      .child(swatches);
  }

  // Glass needs the window blur, which Kumi offers on macOS only: elsewhere the row stays, unlit.
  glassRow(v) {
    const { t, s } = v;
    const note = div().flex_1().min_w(0).text_size(s.mono - 1).text_color(t.dim)
      .child(v.mac ? "Desktop shows through, blurred" : "macOS only: window blur");
    return v_flex().flex_none().gap(4)
      .child(this.row(v, "Glass", "硝子", label("macOS", t.dim, s.label - 1)))
      .child(h_flex().flex_none().gap(6).items_center().when(!v.mac, el => el.opacity(0.45))
        .children(GLASS.map(entry => this.card(v, entry, v.mac))).child(note));
  }

  themeSection(v) {
    const { t } = v;
    const followRight = h_flex().gap(6).items_center()
      .when(v.follow, el => el.child(label(settings().dark ? "Night" : "Day", t.dim, v.s.label - 1)))
      .child(toggle(t, v.follow));
    return this.section(v)
      .child(this.row(v, "Theme", "配色", null))
      .child(h_flex().flex_none().gap(6).children(THEMES.map(entry => this.card(v, entry, true))))
      .child(this.accentRow(v))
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
    const declared = /** @type {{ options?: Record<string, unknown> }} */ (layout() ?? {}).options ?? {};
    return this.section(v).children(OPTIONS.filter(o => o.key in declared).map(o => this.optionRow(v, o)));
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
    const v = {
      t, s, mac: window()?.platform === "macos", follow: this.appearance === null,
      current: String(st.theme ?? ""), day: String(st.theme_light ?? ""), night: String(st.theme_dark ?? ""),
    };
    return v_flex().id("kumi-layout").size_full().bg(t.popover).border(1).border_color(t.raised)
      .text_size(s.text).text_color(t.foreground).overflow_y_scrollbar()
      .child(this.head(v)).child(this.themeSection(v)).child(this.densitySection(v))
      .child(this.optionSection(v)).child(this.foot(v));
  }
}
