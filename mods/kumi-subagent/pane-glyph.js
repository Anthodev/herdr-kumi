// kumi: the same pane badge in Spaces and in the tab strip.
import { div, image, svg } from "gpui-kit";
import { monoFont } from "./eva.js";

/** @param {import("herdr").Program | undefined} p
 * @param {import("gpui-kit").Color} color */
export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

/** @param {import("herdr").Program | undefined} program
 * @param {import("gpui-kit").Color} ink */
export function paneGlyph(t, program, ink, size) {
  const box = div().flex_none().size(size).flex().items_center().justify_center().border(1).border_color(t.raised);
  const pic = program?.shell ? null : programIcon(program, Math.round(size * 0.62), ink);
  if (pic) return box.child(pic);
  let mark = "·";
  if (program?.shell) mark = "$";
  else if (program?.name) mark = [...program.name][0].toUpperCase();
  return box.font_family(monoFont()).text_size(Math.max(8, size * 0.5)).font_semibold().text_color(ink).child(mark);
}
