// Header controls the viewers share.
// kumi: drawn as Kumi's Console look (eva.js): plates and wells, square, sized by the density.
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import { iconButton as bareIcon, monoFont, segment, segments, sizes } from "../eva.js";
import { codeState } from "./text.js";

// kumi: what separates the plates: the canvas, or a hairline on Glass, whose canvas is transparent.
export const GAP = 2;
export const gapInk = (t) => (t.canvas?.slice(7) === "00" ? t.border : t.canvas);

/** kumi: a row of the chrome over a document: a plate, and the gap under it. */
export const plateRow = (t, id) => h_flex().id(id).flex_none().h(sizes().sec).px(sizes().pad).gap(8).items_center()
  .bg(t.chrome).border_b(GAP).border_color(gapInk(t)).text_size(sizes().label + 0.5).text_color(t.muted);

/** kumi: a step in a well (a page, a zoom); `off`: nothing further that way. */
export const wellStep = (t, id, label, off, run) => h_flex().id(id).w(sizes().compact ? 18 : 22).h(sizes().seg).flex_none().items_center().justify_center()
  .text_color(off ? t.dim : t.muted).when(off, (el) => el.opacity(0.5))
  .when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => { run(); cx.notify(); }))
  .child(label);

/** kumi: figures, in the terminals' font. */
export const figures = (el) => el.font_family(monoFont()).text_size(sizes().mono);

/** Options side by side, one of them on: [[id, label, on, action]]. */
export function segmented(options) {
  const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
  return segments(t, options.map(([id, label, on, action]) => segment(t, label, on).id(`kumi-preview-${id}`)
    .on_click((_e, cx) => { action(); cx.notify(); })));
}

/** Raw on: the file's source, made once into state.editor (the toggle and the "raw" command). */
export function rawOn(state, language) {
  state.raw = true;
  if (!state.editor) state.editor = codeState(state.text, language, state.cut);
}

/** "<view> | Raw": state.raw switches to the file's source. */
export const rawToggle = (state, view, language) => segmented([
  ["view", view, !state.raw, () => { state.raw = false; }],
  ["raw", "Raw", state.raw, () => rawOn(state, language)],
]);

/** An icon button from this mod's folder; `on` draws it pressed. */
export function iconButton(id, icon, tip, on, run) {
  const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
  return bareIcon(t, `kumi-preview-${id}`, `mods/kumi-preview/${icon}.svg`, tip, { on }).on_click((_e, cx) => { run(); cx.notify(); });
}
