// Alt+Shift+T toggles the active local tab's shell. Each tab keeps its own parked
// process; splits share it and layout copies share the owner ledger, not the dialog.
//
// Props:
//   part: "head"   the dialog's header copy: the TERMINAL bar and its close button only.
//                  It never listens for commands, so a press while the dialog is open
//                  still reaches the layout copy below.
//
// The layout copy is a zero-size block at the layout root: always shown, never focused,
// listening for `kumi-quick-terminal.toggle`. The state machine is controller.js.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, machines, nextCommand, notify, openOverlay, panes, props, run, setShared, shared, spaces, terminalRows, terminals, theme } from "herdr";
import { floatingBackground, label, sizes } from "./eva.js";
import { createQuickTerminal, lookupLocalTerminal } from "./controller.js";

// The old singleton had no owner record. Never adopt or stop unrecorded terminals.
const OWNERS = "kumi-quick-terminal.tab-owners.v1";

/** @returns {Record<string, import("gpui-kit").Color>} */
function themeColors() {
  return /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
}

export default class QuickTerminal extends View {
  init(_props, cx) {
    this.head = props()?.part === "head";
    if (this.head || checking()) return;
    this.quick = createQuickTerminal({
      focused,
      spaces,
      panes,
      terminals,
      terminalRows,
      lookupTerminal: (address) => lookupLocalTerminal(exec, address),
      openOverlay,
      closeOverlay,
      notify,
      run,
      ready: () => machines().some((m) => m.name === null && m.layout === "ready"),
      load: () => shared(OWNERS),
      save: (owners) => setShared(OWNERS, owners),
      sleep: (ms) => cx.sleep(ms),
      frame: () => {
        const t = themeColors();
        return { background: floatingBackground(t, t.raised), border: t.accent, head: sizes().head };
      },
    });
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        // Drain commands while a park is pending, so every press captures its
        // origin immediately. The controller still serializes the transitions.
        if (command === "toggle") void this.quick.toggle();
      }
    });
  }

  close() {
    this.quick?.dispose();
  }

  render(cx) {
    if (this.head) return this.headBar();
    // Reading the inventory subscribes this zero-size block to tab changes.
    // Perform any cleanup outside render and recheck when the queue reaches it.
    if (this.quick?.needsRefresh() && !this.refreshing) {
      this.refreshing = true;
      cx.spawn(async () => {
        try {
          await this.quick.refresh();
        } finally {
          this.refreshing = false;
        }
      });
    }
    return div().size_full();
  }

  // The frame's bar: the accent label and a quiet × that closes this exact dialog.
  headBar() {
    const t = themeColors();
    const s = sizes();
    return h_flex().size_full().justify_between().items_center().px(s.pad)
      .border_b_1().border_color(t.border)
      .child(label("TERMINAL", t.accent, s.label))
      .child(div().id("kumi-quick-terminal-close").px(6).cursor_pointer().text_color(t.muted)
        .hover((el) => el.bg(t.hover).text_color(t.foreground)).child("×")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => {
          const id = props()?.overlay;
          if (id) closeOverlay(id);
        }));
  }
}
