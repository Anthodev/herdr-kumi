// kumi: the side panel's column with its upper or lower half filled, for the Panels dialog and a panel button's menu.
import { div } from "gpui-kit";

/** @param {import("gpui-kit").Color} ink @param {import("./panel-settings.js").PanelHalf} half */
export function halfMark(ink, half) {
  const fill = div().absolute().left(1).w(6).h(5).bg(ink);
  return div().relative().flex_none().w(10).h(14).border(1).border_color(ink)
    .child(half === "lower" ? fill.bottom(1) : fill.top(1));
}
