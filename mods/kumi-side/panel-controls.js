// kumi: what the menu and the Panels dialog both draw of a side panel: its icon and its half.
import { image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { glyph } from "./eva.js";
import { halfMark } from "./half-mark.js";

/** @typedef {import("gpui-kit").Color} Color */

const ICON = 14;

/** What kumi-tabs draws for a panel without an icon: its title's first letter. */
function initialOf(title) {
  const first = [...String(title ?? "").trim()][0];
  return first ? first.toUpperCase() : "?";
}

/**
 * A panel's icon, tinted by the text color unless it is a picture, else its title's initial in a box.
 * @param {{ t: Record<string, Color>, s: { label: number } }} v @param {string | null} path @param {string} title @param {Color} ink @param {boolean} [tint]
 */
export function panelMark(v, path, title, ink, tint = true) {
  if (path) return (tint ? svg(path) : image(path)).size(ICON).flex_none();
  return glyph(v.t, initialOf(title), Math.round(v.s.label * 1.2), { ink });
}

/**
 * Where a panel opens: the side panel's column, with its upper or lower half filled.
 * @param {{ t: Record<string, Color> }} v @param {import("./panel-settings.js").PanelEntry} entry
 * @param {{ width: number, height: number, choose: (half: import("./panel-settings.js").PanelHalf, cx: import("gpui-kit").Context) => void }} o
 */
export function halfControl({ t }, entry, o) {
  const segment = (/** @type {import("./panel-settings.js").PanelHalf} */ half) => {
    const on = entry.half === half;
    return h_flex().id(`panel-${half}-${entry.id}`).w(o.width).h_full().flex_none().items_center().justify_center()
      .cursor_pointer().when(on, el => el.bg(t.selected)).when(!on, el => el.hover(st => st.bg(t.raised)))
      .tooltip(`Opens in the ${half} half`).accessibility_label(`${entry.title} opens in the ${half} half`)
      .on_click((_e, cx) => o.choose(half, cx))
      .child(halfMark(on ? t.accent : t.dim, half));
  };
  return h_flex().flex_none().h(o.height).border(1).border_color(t.raised).child(segment("upper")).child(segment("lower"));
}
