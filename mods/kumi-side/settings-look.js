// kumi: the themes of the settings window (Appearance): the family's card, its accent, Glass and its
// opacity, and whether the theme follows the system's appearance. It generates the themes that carry an
// accent or a custom Glass opacity (theme-variants.js), then runs app.theme, which records the choice in
// the layout's root `theme`. Glass is a layout of its own: switching it closes this window, and what is
// left is done in the new layout (settings-resume.js).
import { mkdir } from "fs/promises";
import { div, svg, Background } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, layouts, notify, readTextFile, setShared, settings, shared, themes, window, writeTextFile } from "herdr";
import { label, monoFont, paint, segment, segments, veil } from "./eva.js";
import { glassOpacity, parseGlassOpacity, showGlassOpacity } from "./glass-opacity.js";
import { group, switchRow, words } from "./settings-parts.js";
import { applyThemes, parseObject, saveAppearance, settingsPath, switchLayout } from "./settings-resume.js";
import { FAMILIES, MOCHA, OWN, accentChoice, accentColor, parseTheme, prepareVariant, themeBase, variantColors } from "./theme-variants.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").Context} Context */
/** @typedef {import("./theme-variants.js").Family} Family */
/** @typedef {{ name: string, family: Family, theme: string, dark: boolean, glass: boolean }} ThemeEntry */
/** What the page shows: the theme on screen, the day and night ones, the choices. @typedef {{ current: string, day: string, night: string, follow: boolean, glass: boolean, opacity: number | null, linux: boolean }} Shown */
/** @typedef {import("./settings-parts.js").Draw & Shown} LookDraw */

export const HOME_LAYOUT = "herdr-kumi";
export const GLASS_LAYOUT = "herdr-kumi-glass";
const GLASS_CATPPUCCIN = "kumi-glass-catppuccin", GLASS_DARK = "kumi-glass-dark", GLASS_LIGHT = "kumi-glass-light";
const GLASS_OPACITY = "kumi.glassOpacity";
const GLASS_OPACITY_CUSTOM = "kumi.glassOpacityCustom";
const DEFAULT_OPACITY = 50;
const LUCIDE = "mods/kumi-side/icons/lucide";

/** @type {ThemeEntry[]} */
const SOLID = [
  { name: "Dark", family: "dark", theme: "kumi-dark", dark: true, glass: false },
  { name: "Catppuccin", family: "catppuccin", theme: "kumi-catppuccin", dark: true, glass: false },
  { name: "Light", family: "light", theme: "kumi-light", dark: false, glass: false },
];
/** @type {ThemeEntry[]} */
const GLASS = [
  { name: "Dark", family: "dark", theme: GLASS_DARK, dark: true, glass: true },
  { name: "Catppuccin", family: "catppuccin", theme: GLASS_CATPPUCCIN, dark: true, glass: true },
  { name: "Light", family: "light", theme: GLASS_LIGHT, dark: false, glass: true },
];

/** A family's theme, Glass or not. @param {Family} family @param {boolean} glass */
const entryOf = (family, glass) => /** @type {ThemeEntry} */ ((glass ? GLASS : SOLID).find(entry => entry.family === family));

/** The accent chosen for a theme's family, or the theme's own. @param {string} base */
function accentOf(base) {
  const { family } = parseTheme(base);
  return accentChoice(family, shared(FAMILIES[family].key));
}

/** The cards are drawn from the same sources as the files, never from a previously generated theme. @returns {Record<string, Color>} */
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

/** app.theme sets only one half. A Light or opacity click keeps the existing night palette. @param {number | null} opacity @param {ThemeEntry | null} [entry] */
async function prepareGlassThemes(opacity, entry = null) {
  const st = settings();
  const night = entry?.dark ? entry.theme : themeBase(st.theme_dark ?? st.theme);
  const pair = [night === GLASS_CATPPUCCIN ? GLASS_CATPPUCCIN : GLASS_DARK, GLASS_LIGHT];
  const names = await Promise.all(pair.map(base => prepareTheme(base, opacity)));
  return names.every(Boolean) ? names : null;
}

/** The Kumi layout to switch to for `entry`, when the active one is its other variant; else null. @param {ThemeEntry} entry */
function switchTarget(entry) {
  const name = shared("layout");
  const target = entry.glass ? GLASS_LAYOUT : HOME_LAYOUT;
  if ((name === HOME_LAYOUT || name === GLASS_LAYOUT) && name !== target) return target;
  return null;
}

/** A small theme picture on its canvas: a sidebar, a terminal's lines, an agent that needs you. @param {number} height */
function picture(tc, height, glass) {
  const bar = (/** @type {Color | string} */ w, /** @type {Color} */ c) => div().flex_none().h(2).w(/** @type {any} */ (w)).bg(c);
  const light = String(tc.foreground ?? "").startsWith("#0");
  const wall = light ? Background.linear_gradient(120, "#b9a6ff", "#ffb38a") : Background.linear_gradient(120, "#7b3fe4", "#f06a3b");
  return h_flex().flex_none().w_full().h(height).relative().p(2).gap(2).bg(tc.canvas)
    .when(glass, el => el.child(paint(wall)))
    .child(v_flex().w("32%").h_full().px(4).py(5).gap(4).bg(tc.chrome)
      .child(bar("100%", tc.accent)).child(bar("100%", tc.dim)).child(bar("70%", tc.dim)).child(bar("85%", tc.dim)))
    .child(v_flex().relative().flex_1().min_w(0).h_full().px(6).py(7).gap(5).bg(tc.background)
      .child(bar("60%", tc.muted)).child(bar("42%", tc.accent)).child(bar("50%", tc.muted))
      .child(div().absolute().right(3).bottom(3).w(12).h(6).bg(tc.blocked)));
}

/** @returns {Shown} */
function shownNow(follow) {
  const st = settings(), current = String(st.theme ?? ""), linux = window()?.platform === "linux";
  return {
    current, day: String(st.theme_light ?? ""), night: String(st.theme_dark ?? ""), follow, linux,
    glass: parseTheme(current)?.glass ?? shared("layout") === GLASS_LAYOUT,
    opacity: linux ? glassOpacity(shared(GLASS_OPACITY)) : null,
  };
}

export class Look {
  constructor(cx) {
    /** settings.json's `appearance`: null when it is the system's, undefined while it loads. @type {"light" | "dark" | null | undefined} */
    this.appearance = undefined;
    this.opacityInvalid = false;
    /** Whether the opacity field has the keyboard. */
    this.typing = false;
    if (window()?.platform === "linux") this.opacityField();
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(settingsPath());
        this.appearance = (text ? parseObject(text)?.appearance : null) ?? null;
      } catch { this.appearance = null; }
      cx.notify();
    });
  }

  opacityField() {
    const value = glassOpacity(shared(GLASS_OPACITY)) ?? glassOpacity(shared(GLASS_OPACITY_CUSTOM)) ?? DEFAULT_OPACITY;
    this.opacityInput = InputState.new({ value: String(value) });
    this.opacityInput.on("submit", (_e, cx) => this.applyCustomOpacity(cx));
    this.opacityInput.on("focus", () => { this.typing = true; });
    this.opacityInput.on("blur", () => { this.typing = false; });
    this.opacityInput.on("change", (_e, cx) => {
      if (!this.opacityInvalid) return;
      this.opacityInvalid = false;
      cx.notify();
    });
  }

  /** Shows a theme: Kumi or its Glass twin, the theme's half of the layout's theme, its appearance. @param {ThemeEntry} entry */
  pick(entry, cx) {
    // layout.switch to a layout missing from layouts/ does nothing, and the theme would then land on
    // the other variant (a Glass theme on herdr-kumi): say so instead.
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
      /** @type {"light" | "dark" | null} */
      let appearance = null;
      if (typeof this.appearance === "string") this.appearance = appearance = entry.dark ? "dark" : "light";
      if (target !== null) {
        switchLayout(cx, { layout: target, tab: "appearance", themes: names, appearance });
        return;
      }
      applyThemes(names);
      if (appearance !== null) await saveAppearance(appearance);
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
    const value = previous ?? glassOpacity(shared(GLASS_OPACITY_CUSTOM)) ?? DEFAULT_OPACITY;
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
    setShared(FAMILIES[entry.family].key, name);
    this.pick(entry, cx);
  }

  follow(cx) {
    /** @type {"light" | "dark" | null} */
    let next = null;
    if (this.appearance === null) next = settings().dark ? "dark" : "light";
    this.appearance = next;
    cx.spawn(async cx => { await saveAppearance(next); cx.notify(); });
  }

  /** The Glass or solid twin of what is shown; for a theme that isn't Kumi's, the family of its brightness. @param {Shown} v */
  toggleGlass(v, cx) {
    const family = parseTheme(v.current)?.family ?? (settings().dark ? "dark" : "light");
    this.pick(entryOf(family, !v.glass), cx);
  }

  /** @param {LookDraw} v @param {ThemeEntry} entry */
  card(v, entry) {
    const { t, s, m } = v;
    const is = (/** @type {string} */ name) => themeBase(name) === entry.theme;
    let when = "";
    if (v.follow && is(v.day)) when = "Day";
    if (v.follow && is(v.night)) when = "Night";
    const on = is(v.current) || when !== "", line = on ? t.accent : t.raised;
    const tag = h_flex().flex_none().gap(4).items_center().text_color(t.dim)
      .child(svg(`${LUCIDE}/${when === "Day" ? "sun" : "moon"}.svg`).size(11).flex_none()).child(div().text_size(m.note).child(when));
    return v_flex().id(`theme-${entry.family}`).flex_1().min_w(0).gap(6).pb(2).cursor_pointer().on_click((_e, cx) => this.pick(entry, cx))
      .child(div().flex_none().w_full().border(on ? 2 : 1).when(!on, el => el.p(1)).p(on ? 1 : 2).border_color(line)
        .hover(st => st.border_color(on ? t.accent : t.dim)).child(picture(themeColors(entry, v.opacity), m.card, entry.glass)))
      .child(h_flex().h(16).gap(6).items_center().child(div().text_size(s.text).text_color(on ? t.foreground : t.muted).child(entry.name))
        .child(div().flex_1()).when(when !== "", el => el.child(tag)));
  }

  /** @param {LookDraw} v */
  themeGroup(v) {
    return group(v, "Theme", [
      h_flex().flex_none().w_full().gap(8).children((v.glass ? GLASS : SOLID).map(entry => this.card(v, entry))),
      switchRow(v, { id: "layout-follow", name: "Follow system", text: "Light by day, your dark theme by night", on: v.follow, click: cx => this.follow(cx) }),
    ], { first: true });
  }

  /** One accent. The theme's own is half its color: it is no color of the list. @param {LookDraw} v @param {ThemeEntry} entry */
  swatch({ t, m }, entry, name, color, on) {
    const fill = div().relative().size_full();
    return div().id(`accent-${name}`).flex_none().size(m.swatch).p(3).border(1).border_color(on ? t.foreground : veil(t.foreground, "00"))
      .when(name === OWN, el => el.mr(4)).hover(st => st.border_color(on ? t.foreground : t.dim))
      .tooltip(name === OWN ? "The theme's own" : name).cursor_pointer().on_click((_e, cx) => this.accent(entry, name, cx))
      .child(name === OWN
        ? fill.child(paint(Background.linear_gradient(135, Background.stop(color, 0.5), Background.stop(veil(color, "00"), 0.5))))
        : fill.bg(color));
  }

  /**
   * The accent of the shown theme's family: the theme's own first where it has one, then Catppuccin's
   * fourteen, as this family shows them. Nothing for a theme that isn't Kumi's.
   * @param {LookDraw} v
   */
  accentGroup(v) {
    const { t, s } = v, parsed = parseTheme(v.current);
    if (!parsed) return null;
    const { family, source } = parsed, entry = entryOf(family, parsed.glass);
    // What is on screen: Herdr's own theme menu can show the plain theme while an accent is remembered.
    const chosen = FAMILIES[family].own && !parsed.accent ? OWN : accentOf(entry.theme);
    const own = themes().find(x => x.name === source)?.colors.accent;
    const choices = Object.keys(MOCHA).map(name => [name, accentColor(family, name)]);
    if (FAMILIES[family].own) choices.unshift([OWN, own ?? t.accent]);
    const name = chosen === OWN ? `${entry.name}'s own` : chosen[0].toUpperCase() + chosen.slice(1);
    return group(v, "Accent", [
      h_flex().flex_none().w_full().gap(4).pb(4).children(choices.map(([id, color]) => this.swatch(v, entry, id, /** @type {Color} */ (color), id === chosen))),
    ], { right: div().text_size(s.text).text_color(t.dim).child(name) });
  }

  /** @param {LookDraw} v */
  opacityRow(v) {
    const { t, s, m } = v;
    return h_flex().flex_none().w_full().min_h(m.thin).py(s.compact ? 2 : 4).gap(14).items_center()
      .child(words(v, "Glass opacity", this.opacityInvalid ? "Enter 0–100" : "How much of the desktop the plates hide"))
      .child(segments(t, [
        segment(t, "Default", v.opacity === null).id("glass-opacity-default").on_click((_e, cx) => this.resetGlassOpacity(cx)),
        segment(t, "Custom", v.opacity !== null).id("glass-opacity-custom").on_click((_e, cx) => this.applyCustomOpacity(cx)),
        // Its press stays here: the page's would take the keyboard back.
        h_flex().id("glass-opacity-field").flex_none().items_center().h(s.seg).ml(4).px(4).border(1).border_color(this.opacityInvalid ? t.blocked : t.input)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.opacityInput).w(34).h_full().font_family(monoFont()).text_size(s.mono).text_color(t.foreground))
          .child(label("%", t.muted, s.label)),
      ]));
  }

  /** @param {LookDraw} v */
  glassGroup(v) {
    return group(v, "Glass", [
      switchRow(v, { id: "layout-glass", name: "Translucent window", text: "Made for macOS; on Linux your compositor does the blur",
        on: v.glass, click: cx => this.toggleGlass(v, cx) }),
      showGlassOpacity(v, GLASS) ? this.opacityRow(v) : null,
    ]);
  }

  /** The page's groups about the theme. @param {import("./settings-parts.js").Draw} draw */
  groups(draw) {
    const v = { ...draw, ...shownNow(this.appearance === null) };
    return [this.themeGroup(v), this.accentGroup(v), this.glassGroup(v)].filter(Boolean);
  }
}
