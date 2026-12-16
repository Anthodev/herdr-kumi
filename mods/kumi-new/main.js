// kumi: unlike new-menu, this can target an inactive space via props.space.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, spaces, knownAgents, run, closeOverlay, props, shared, setShared } from "herdr";
import { heading, monoFont, sizes } from "./eva.js";

// new-menu's own cache: the last agents each machine reported, shown while they are checked again.
const KNOWN = "new-menu.agents";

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

  // One choice: a square glyph box with its icon, its name, its key.
  row(v, key, icon, name, argv, hint = "") {
    const { t, s } = v;
    return h_flex().id(`new-${key}`).h(s.row + 2).px(8).gap(8).items_center().flex_none()
      .text_color(t.foreground).hover(h => h.bg(t.selected))
      .on_click(() => v.start(argv))
      .child(div().size(s.glyph).flex_none().flex().items_center().justify_center().border(1).border_color(t.raised).child(icon))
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
      if (!space) return;
      run("space.select", { id });
      run("tab.new", argv ? { space: id, argv } : { space: id });
    };
    const v = { t, s, start };
    const icon = (a) => (a.tint ? svg(a.icon).size(13).text_color(t.foreground) : image(a.icon).size(13));
    let note = null; // if/else rather than nested ternaries
    if (this.failed) note = "Could not check installed agents";
    else if (!this.agents.length) note = "Checking installed agents…";
    else if (!installed.length) note = "No agent installed";
    const line = s.row + 2;
    return v_flex().id("kumi-new").track_focus(this.handle).w_full().min_h(0)
      .h(Math.min(460, 10 + line + s.sec + (installed.length + (note ? 1 : 0)) * line)).bg(t.popover).p(4).text_size(s.text)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (agent) start(agent.run);
      })
      .child(this.row(v, "terminal", svg("icons/shell.svg").size(13), "Terminal", null))
      .child(h_flex().h(s.sec).flex_none().px(8).gap(6).items_center().border_t(1).border_color(t.border).mt(2)
        .child(heading(t, "Agents", "代理"))
        .child(div().flex_1().min_w(0).truncate().text_size(s.mono).text_color(t.dim).child(space ? space.name : "")))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(installed.map((a, i) => this.row(v, a.key, icon(a), a.name, a.run, i < 9 ? String(i + 1) : "")))
        .when(Boolean(note), el => el.child(div().h(line).px(8).flex().items_center().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(note))));
  }
}
