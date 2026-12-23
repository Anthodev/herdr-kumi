// Asks before every match listed is replaced. Opened as a dialog with props { confirm: { title, detail,
// button, request } }: Enter confirms (leaves `request` for the panel, see ops.js), Esc cancels.
// Drawn like Herdr's own confirm, which can only run an app command.
// kumi: the Console look (eva.js), in its own square frame: it is opened with `frame: "none"`.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import * as ops from "./ops.js";
import { button, keyCap, popHead, sizes } from "./eva.js";

export default class Confirm {
  init(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    const p = props();
    closeOverlay(p.overlay);
    ops.request(p.confirm.request);
  }

  render() {
    // kumi: the theme's colors typed for `tsc`.
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = props() ?? {}, c = p.confirm ?? {};
    const z = sizes();
    return v_flex()
      .id("confirm")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        // Not the Enter that chose this in the menu, still held down.
        if (e.key === "enter") { if (!e.is_held) this.yes(); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .bg(t.popover)
      .border_1()
      .border_color(t.raised)
      .text_size(z.text)
      .child(popHead(t, "Replace", [keyCap(t, "ESC")]))
      .child(
        v_flex().flex_1().min_h(0).px(z.pad + 2).pt(12).gap(6)
          .child(div().flex_none().truncate().font_semibold().text_color(t.foreground).child(c.title ?? "Are you sure?"))
          .child(div().flex_1().min_h(0).text_size(z.text - 1).text_color(t.muted).child(c.detail ?? "")),
      )
      .child(
        h_flex().flex_none().justify_end().px(z.pad + 2).pb(12).gap(8)
          .child(button(t, "Cancel").id("no").on_click(() => closeOverlay(p.overlay)))
          .child(button(t, c.button ?? "Confirm", { primary: true }).id("yes").on_click(() => this.yes())),
      );
  }
}
