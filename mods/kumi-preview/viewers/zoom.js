// The −/100%/+ control the PDF and image viewers share. state.zoom is null
// for Fit (a click on the percentage returns there), else a scale.
import { div } from "gpui-kit";
import { theme } from "herdr";
import { segments } from "../eva.js";
import { figures, wellStep } from "./controls.js";
import { nextZoom } from "./zoom-steps.js";

/** `current`: the scale shown now, which Fit also has. */
export function zoomControl(state, current) {
  const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
  const step = (id, label, up) => wellStep(t, `zoom-${id}`, label, false, () => { state.zoom = nextZoom(current, up); });
  return figures(segments(t, [
    step("out", "−", false),
    div().id("zoom-fit").min_w(44).text_center().cursor_pointer().text_color(t.foreground).tooltip("Fit")
      .on_click((_e, cx) => { state.zoom = null; cx.notify(); }).child(state.zoom === null ? "Fit" : `${Math.round(current * 100)}%`),
    step("in", "+", true),
  ]));
}
