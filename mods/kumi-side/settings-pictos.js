// kumi: the small drawings of the settings window's options, by option and choice. Plain boxes in the
// tile's ink, what the choice changes in the accent: a path each would cost too much of a render.
import { div, svg } from "gpui-kit";
import { iconPath } from "./menus.js";
import { monoFont } from "./eva.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").NativeElement} El */
/** @typedef {{ box: (x: number, y: number, w: number, h: number, color?: Color, opacity?: number) => El,
 *   frame: (x: number, y: number, w: number, h: number, opacity: number) => El, icon: (path: string, x: number, y: number, size: number, color: Color) => El,
 *   text: (x: number, y: number, w: number, h: number, text: string, color: Color) => El, accent: Color, onAccent: Color, ink: Color, scale: number }} Pen */

const WIDTH = 52, HEIGHT = 30;
const LUCIDE = "mods/kumi-side/icons/lucide";
const [SLIDERS, FOLD] = ["mods/kumi-side/sliders.svg", "mods/kumi-side/fold.svg"];

/** Draws in a 52 by 30 box, `scale` times smaller. @param {Record<string, Color>} t @param {Color} ink @param {number} scale @returns {Pen} */
function pen(t, ink, scale) {
  const at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) =>
    div().absolute().left(x * scale).top(y * scale).w(w * scale).h(h * scale);
  return {
    ink, scale, accent: t.accent, onAccent: t.accent_foreground,
    box: (x, y, w, h, color = ink, opacity = 1) => at(x, y, w, h).bg(color).when(opacity < 1, el => el.opacity(opacity)),
    frame: (x, y, w, h, opacity) => at(x, y, w, h).border(1).border_color(ink).opacity(opacity),
    icon: (path, x, y, size, color) => svg(path).absolute().left(x * scale).top(y * scale).size(size * scale).text_color(color),
    text: (x, y, w, h, text, color) => at(x, y, w, h).flex().items_center().justify_center()
      .font_family(monoFont()).text_size(9 * scale).line_height(`${Math.round(h * scale)}px`).font_bold().text_color(color).child(text),
  };
}

/** Rows of text, the first one stronger. @param {Pen} p @param {number} count @param {number} step @param {number} height */
const lines = (p, count, step, height) =>
  Array.from({ length: count }, (_, i) => p.box(4, 4 + i * step, 44, height, p.ink, i ? 0.35 : 0.8));

/** Two panes, `gap` apart and `margin` from the edge. @param {Pen} p @param {number} gap @param {number} margin */
function panes(p, gap, margin) {
  const w = (40 - 2 * margin - gap) / 2;
  return [p.frame(4, 0, 44, 30, 0.35), ...[0, 1].map(n => p.box(6 + margin + n * (w + gap), 2 + margin, w, 26 - 2 * margin, p.ink, 0.55))];
}

/** An agent's row, its sub-agents hanging from it. @param {Pen} p */
const agent = p => [p.box(4, 5, 7, 6), p.box(14, 6, 32, 3, p.ink, 0.7)];

/** What follows a space's name: an icon and a word. @param {Pen} p @param {string} path */
const beside = (p, path) => [p.box(3, 13, 14, 3), p.icon(path, 20, 9, 12, p.accent), p.box(34, 13, 15, 3, p.accent)];

/** @type {Record<string, Record<string, (p: Pen) => El[]>>} */
const PICTOS = {
  density: { normal: p => lines(p, 3, 8, 5), compact: p => lines(p, 5, 5, 3) },
  pane_gaps: { off: p => panes(p, 1 / p.scale, 0), 4: p => panes(p, 2, 2), 8: p => panes(p, 4, 4), 12: p => panes(p, 6, 6) },
  sidebar_button: {
    rail: p => [p.frame(2, 2, 48, 26, 0.55), p.box(4, 4, 5, 22, p.accent)],
    hide: p => [p.frame(2, 2, 48, 26, 0.55), ...[0, 1, 2, 3, 4, 5].map(i => p.box(4, 4 + i * 4, 1, 2, p.accent))],
  },
  sidebar_icon_order: {
    default: p => [p.icon(SLIDERS, 6, 7, 17, p.accent), p.icon(FOLD, 30, 7, 17, p.ink)],
    reverse: p => [p.icon(FOLD, 6, 7, 17, p.ink), p.icon(SLIDERS, 30, 7, 17, p.accent)],
  },
  space_marks: {
    color: p => [p.box(6, 8, 3, 14, p.accent), p.box(9, 8, 14, 14, p.ink, 0.3), p.text(9, 8, 14, 14, "01", p.ink), p.box(28, 13, 18, 3, p.ink, 0.7)],
    letter: p => [p.box(6, 8, 3, 14, p.accent), p.text(9, 8, 14, 14, "A", p.ink), p.box(28, 13, 18, 3, p.ink, 0.7)],
  },
  helpers: {
    show: p => [...agent(p), p.box(7, 12, 1, 13, p.accent), p.box(7, 17, 6, 1, p.accent), p.box(7, 24, 6, 1, p.accent),
      p.box(15, 16, 24, 3, p.accent), p.box(15, 23, 28, 3, p.accent)],
    folded: p => [...agent(p), p.box(7, 12, 1, 5, p.accent), p.box(5, 17, 5, 5, p.accent)],
  },
  git_line: {
    inline: p => [p.box(4, 12, 6, 5, p.ink, 0.6), p.box(13, 13, 12, 3), p.box(28, 13, 11, 3, p.accent), p.box(43, 13, 5, 3, p.ink, 0.35)],
    below: p => [p.box(4, 8, 6, 5, p.ink, 0.6), p.box(13, 9, 12, 3), p.box(28, 9, 11, 3, p.ink, 0.35), p.box(43, 9, 5, 3, p.ink, 0.35), p.icon(`${LUCIDE}/git-branch.svg`, 12, 15, 9, p.accent), p.box(24, 18, 14, 3, p.accent)],
  },
  inline_place: { branch: p => beside(p, `${LUCIDE}/git-branch.svg`), folder: p => beside(p, iconPath("folder")) },
};

/**
 * The drawing of a choice, empty for one the layout has and this file doesn't know.
 * @param {{ t: Record<string, Color>, m: { art: number } }} v @param {string} key @param {string} value @param {Color} ink
 */
export function picto({ t, m }, key, value, ink) {
  const draw = PICTOS[key]?.[value];
  return div().relative().flex_none().w((key === "pane_gaps" ? 48 : WIDTH) * m.art).h(HEIGHT * m.art)
    .children(draw ? draw(pen(t, ink, m.art)) : []);
}
