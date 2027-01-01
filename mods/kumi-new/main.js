// kumi: unlike new-menu, this can target an inactive space via props.space.
// kumi: a choice re-finds its space when pressed, not when drawn: gone since, it starts
// nothing (and makes no space in its place).
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, knownAgents, run, closeOverlay, props, shared, setShared } from "herdr";
import { glyph, heading, monoFont, popHead, sizes } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";

// new-menu's own cache: the last agents each machine reported, shown while they are checked again.
const KNOWN = "new-menu.agents";
const PAD = 4;

export default class NewInSpace extends View {
  init(_props, cx) {
    const space = spaces().find(s => s.id === props()?.space);
    const machine = space?.machine ?? null;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { .../** @type {Record<string, unknown>} */ (shared(KNOWN)), [where]: this.agents });
      } catch { this.failed = true; }
      cx.notify();
    });
  }

  // One choice: its logo on a plate (a shell's `$` has none), its name, its key.
  row(v, key, icon, name, argv, hint = "") {
    const { t, s } = v;
    return h_flex().id(`new-${key}`).h(v.line).px(s.pad + 2).gap(s.gap + 3).items_center().flex_none().cursor_pointer()
      .text_color(t.foreground).hover(h => h.bg(t.selected))
      .on_click(() => v.start(argv))
      .child(icon)
      .child(div().flex_1().min_w(0).truncate().child(name))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(hint));
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const s = sizes();
    const id = props()?.space;
    const space = spaces().find(sp => sp.id === id);
    const installed = this.agents.filter(a => a.installed);
    const start = argv => {
      closeOverlay(props().overlay);
      const now = spaces().find(sp => sp.id === id);
      if (!now) return;
      run("space.select", { id: now.id });
      run("tab.new", argv ? { space: now.id, argv } : { space: now.id });
    };
    const line = s.compact ? s.row + 2 : s.row;
    const v = { t, s, start, line };
    let note = null; // if/else rather than nested ternaries
    if (this.failed) note = "Could not check installed agents";
    else if (!this.agents.length) note = "Checking installed agents…";
    else if (!installed.length) note = "No agent installed";
    const rows = installed.length + (note ? 1 : 0);
    return v_flex().id("kumi-new").track_focus(this.handle).w_full().min_h(0)
      .h(Math.min(460, s.popup + 2 * PAD + line + s.sec + rows * line)).bg(t.popover).pb(PAD).text_size(s.text)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (agent) start(agent.run);
      })
      .child(popHead(t, "New", [div().min_w(0).truncate().text_size(s.mono).text_color(t.muted).child(space ? space.name : "")]))
      .child(div().flex_none().h(PAD))
      .child(this.row(v, "terminal", glyph(t, "$", s.glyph), "Terminal", null))
      .child(h_flex().h(s.sec).flex_none().px(s.pad + 2).gap(s.gap + 2).items_center()
        .child(heading(t, "Agents", { small: true, height: s.compact ? 12 : 14 }))
        .child(div().flex_1().h(1).bg(t.border)))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(installed.map((a, i) => this.row(v, a.key, paneGlyph(t, { ...a, agent: true }, "rest"), a.name, a.run, i < 9 ? String(i + 1) : "")))
        .when(Boolean(note), el => el.child(div().h(line).px(s.pad + 2).flex().items_center().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(note))));
  }
}
