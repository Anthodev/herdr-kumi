// kumi: what the pages of the settings window are made of: groups, options as drawn tiles, switches.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { heading, label, segment, segments, toggle } from "./eva.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").NativeElement} El */
/** @typedef {import("gpui-kit").Context} Context */
/** What a render shares with its parts. @typedef {{ t: Record<string, Color>, s: ReturnType<typeof import("./eva.js").sizes>, m: ReturnType<typeof windowMetrics> }} Draw */

/** The settings window's own measures. @param {ReturnType<typeof import("./eva.js").sizes>} s */
export function windowMetrics(s) {
  if (s.compact) return { px: 11, group: 24, option: 50, thin: 27, tab: 25, foot: 24, bar: 28, row: 32, rowPad: 4, note: 10.5, tile: 66, small: 46, art: 0.8, card: 54, swatch: 20 };
  return { px: 14, group: 32, option: 64, thin: 36, tab: 34, foot: 30, bar: 36, row: 42, rowPad: 6, note: 12, tile: 78, small: 55, art: 1, card: 74, swatch: 24 };
}

/**
 * A titled group of a page. @param {Draw} v @param {string} title
 * @param {(El | null)[]} rows nulls left out @param {{ first?: boolean, right?: El }} [o]
 */
export function group(v, title, rows, o = {}) {
  const { t, s, m } = v;
  const head = h_flex().flex_none().h(m.group).gap(8).items_center().child(heading(t, title, { height: s.compact ? 14 : 17 }))
    .child(div().flex_1()).when(Boolean(o.right), el => el.child(/** @type {El} */ (o.right)));
  return v_flex().flex_none().w_full().px(m.px).when(!o.first, el => el.mt(s.compact ? 5 : 8).pt(s.compact ? 2 : 4).border_t(1).border_color(t.border))
    .child(head).children(/** @type {El[]} */ (rows.filter(Boolean)));
}

/** An option's name over what it changes. @param {Draw} v @param {string} name @param {string} text */
export function words({ t, s, m }, name, text) {
  return v_flex().flex_1().min_w(0).gap(s.compact ? 1 : 3)
    .child(div().text_size(s.text).font_medium().text_color(t.foreground).child(name))
    .child(note({ t, m }, text));
}

/** A quiet line that explains. @param {Pick<Draw, "t" | "m">} v @param {string} text */
export const note = ({ t, m }, text) => div().text_size(m.note).line_height(`${Math.round(m.note * 1.3)}px`).text_color(t.dim).child(text);

/**
 * An option that is on or off: the whole row is its switch.
 * @param {Draw} v @param {{ id: string, name: string, text: string, on: boolean, click: (cx: Context) => void }} o
 */
export function switchRow(v, o) {
  return h_flex().id(o.id).flex_none().w_full().min_h(v.m.thin).py(v.s.compact ? 2 : 4).gap(14).items_center().cursor_pointer()
    .accessibility_label(`${o.name}: ${o.on ? "on" : "off"}`)
    .on_click((_e, cx) => o.click(cx)).child(words(v, o.name, o.text)).child(toggle(v.t, o.on));
}

/**
 * One choice of an option: a small drawing over its label, raised over an accent line when chosen.
 * @param {Draw} v
 * @param {{ id: string, text: string, on: boolean, small: boolean, art: (ink: Color) => El, click?: (cx: Context) => void }} o no `click`: it can't be chosen now
 */
function tile(v, o) {
  const { t, s, m } = v;
  return v_flex().id(o.id).relative().flex_none().w(o.small ? m.small : m.tile).pt(s.compact ? 4 : 6).pb(s.compact ? 5 : 7)
    .gap(s.compact ? 3 : 5).items_center()
    .when(o.on, el => el.bg(t.raised).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
    .when(Boolean(o.click), el => el.cursor_pointer().on_click((_e, cx) => o.click?.(cx)))
    .child(o.art(o.on ? t.muted : t.dim)).child(label(o.text, o.on ? t.foreground : t.dim, s.label - 0.5));
}

/**
 * An option with its choices drawn. @param {Draw} v
 * @param {{ key: string, name: string, text: string, value: string, off?: boolean, choices: { value: string, text: string, art: (ink: Color) => El }[],
 *   choose: (value: string, cx: Context) => void }} o `off`: greyed, it changes nothing now
 */
export function tilesRow(v, o) {
  const { t, m, s } = v;
  const tiles = o.choices.map(choice => tile(v, { id: `opt-${o.key}-${choice.value}`, text: choice.text, on: o.value === choice.value,
    small: o.choices.length > 2, art: choice.art, click: o.off ? undefined : cx => o.choose(choice.value, cx) }));
  return h_flex().flex_none().w_full().min_h(m.option).py(s.compact ? 2 : 4).gap(14).items_center().when(Boolean(o.off), el => el.opacity(0.5))
    .child(words(v, o.name, o.text)).child(h_flex().flex_none().p(2).gap(2).bg(t.background).children(tiles));
}

/**
 * An option with its choices named, for those a drawing would not tell apart.
 * @param {Draw} v @param {{ key: string, name: string, text: string, value: string, choices: [string, string][], choose: (value: string, cx: Context) => void }} o
 */
export function segmentsRow(v, o) {
  const { t, m, s } = v;
  return h_flex().flex_none().w_full().min_h(m.thin).py(s.compact ? 2 : 4).gap(14).items_center().child(words(v, o.name, o.text))
    .child(segments(t, o.choices.map(([value, text]) => segment(t, text, o.value === value).id(`opt-${o.key}-${value}`).px(s.compact ? 5 : 7).on_click((_e, cx) => o.choose(value, cx)))));
}
