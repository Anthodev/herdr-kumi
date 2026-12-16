// From Power Tools' pane-names and Herdr's sheet-pane 0.1.19 (Apache-2.0); see licenses/.
// kumi: the context meter comes from Herdr Roundup 0.12.0. Quotas stay in the status bar.
// Props: context: false hides the meter; terminalHistory: true maps mouse Back/Forward.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared, spaces, settings, focused, terminals } from "herdr";
// kumi: the agent's context meter (from roundup-pane).
import { ContextReader, sweep } from "./context/reader.js";
import { makeIo } from "./context-io.js";
import { meter } from "./context-view.js";
import { headerTier } from "./context/text.js";
// kumi: the EVA look (eva.js): sizes after the `density` option, state codes, the terminal font.
import { code, monoFont, sizes, veil } from "./eva.js";

// kumi: how often a header tells its reader what its pane runs (no I/O), and the hourly sweep of
// integration files left by ended terminals, by whichever header gets there first.
const SEE_MS = 2000;
let lastSweep = 0;
// names: a made-up folder, branch and name while shared `names.hidden` is on.
import * as alias from "./alias.js";


// names: where the layout puts the header, for the side-button target below. Match the first
// visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  if (cwd === h) return "~"; // kumi: if, not nested ternaries
  return cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  // kumi: a NEED plate there is the ink, its letters the program's background; frames in a faint ink.
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12), raised: mix(0.3), border: mix(0.18),
    accent: foreground, working: foreground, blocked: foreground, done: foreground, solid_foreground: background,
  };
}

// names: the Power Tools layout opts its terminal frames into workspace history.
function terminalHistoryTarget(bottom) {
  function press(e, cx) {
    const m = e.modifiers;
    if (m.alt || m.control || m.shift || m.platform || m.function) return;
    cx.stop_propagation();
    run(`back-and-forward.${e.button}`);
  }

  // The header spans its pane's width. Herdr clips this transparent hitbox to
  // the frame, even after a split or resize. It only listens for side presses.
  const target = div().absolute().left_0().right_0().h(65536);
  return (bottom ? target.bottom_0() : target.top_0())
    .on_mouse_down("back", press)
    .on_mouse_down("forward", press);
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    // kumi: the context meter's reader, for this header's terminal only. No `limits` store: the
    // strategies then keep no plan limits. init's cx outlives this call: its timer gives hc a deadline.
    if (props()?.context === false) return;
    this.context = new ContextReader(makeIo({ after: (ms, f) => cx.timer.after(ms, f) }));
    this.width = null;
    // A header in a hidden tab doesn't render: this look tells the reader the tab went or came back.
    cx.timer.every(SEE_MS, (cx) => {
      const p = this.me();
      if (p) this.context.see(p, focused()?.tab === p.tab, cx);
    });
    cx.timer.every(10 * 60_000, (cx) => {
      if (Date.now() - lastSweep < 3_600_000) return;
      lastSweep = Date.now();
      cx.spawn(async () => { await sweep(makeIo(), terminals().map((t) => t.address)).catch(() => 0); });
    });
  }

  // kumi: the reader's timers and queued reads end with the header.
  async close() { this.context?.close(); }

  me() { return panes().find((p) => p.pane === props()?.pane); }

  // kumi: what the meter shows at this width (context/text.js): tokens, bar, percent, or nothing.
  tierNow() { return headerTier(this.width, settings()?.zoom); }

  // kumi: square (EVA), framed on hover.
  button(t, id, icon, command, args) {
    const s = sizes();
    return div()
      .id(id)
      .size(Math.min(22, s.head - 6))
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .border(1)
      .border_color(veil(t.raised, "00"))
      .text_color(t.dim)
      .hover((h) => h.border_color(t.raised).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/kumi-pane/${icon}.svg`).size(13));
  }

  // kumi: the pane's square glyph box: its program's icon, else its initial; `$` for a bare shell.
  glyph(t, p, s) {
    const size = Math.min(20, s.head - 10);
    const ink = p.focused ? t.foreground : t.muted;
    const box = div().flex_none().size(size).flex().items_center().justify_center().border(1).border_color(t.raised);
    const pic = icon(p.program, Math.round(size * 0.62), ink);
    if (pic) return box.child(pic);
    let mark = "·";
    if (p.program?.shell) mark = "$";
    else if (p.program?.name) mark = [...p.program.name][0].toUpperCase();
    return box.font_family(monoFont()).text_size(Math.max(8, size * 0.5)).font_semibold().text_color(ink).child(mark);
  }

  // kumi: the zoomed chip: square, in the accent.
  zoomChip(t, p, pane, all) {
    const s = sizes();
    return h_flex().id(`ph-zoomed-${pane}`).flex_none().h(Math.min(20, s.head - 8)).px(6).gap(5).items_center()
      .border(1).border_color(veil(t.accent, "66")).bg(veil(t.accent, "1f")).text_size(s.label).font_semibold()
      .text_color(t.accent).cursor_pointer().hover((h) => h.bg(veil(t.accent, "38"))).tooltip("Show all panes")
      .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
      .child(svg("mods/kumi-pane/unzoom.svg").size(12))
      .child(`ZOOMED · ${all.filter(o => o.tab === p.tab).length}`);
  }

  render(cx) {
    const pane = props()?.pane;
    // names: the opt-in for the side-button target.
    const terminalHistory = props()?.terminalHistory === true;
    const all = panes();
    const p = all.find(p => p.pane === pane);
    if (!p) return div();
    const s = sizes();
    const base = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const real = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    // names: never the terminal's own title while hidden; a mod pane's name stays.
    const hidden = shared("names.hidden") === true;
    // kumi: if/else, not nested ternaries.
    let name = real;
    if (hidden && p.terminal) name = p.name ? alias.label(p.name, p.program?.name) : p.program?.name || "terminal";
    const where = hidden ? alias.path(p.cwd, home(), spaces().find((sp) => sp.tabs?.some((c) => c.id === p.tab))?.name) : folder(p.cwd);
    const branch = hidden ? alias.branch(p.branch) : p.branch;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const st = p.status;
    // kumi: the pane's number in its tab, as the tabs number theirs.
    const index = all.filter((o) => o.tab === p.tab).findIndex((o) => o.pane === pane) + 1;
    // kumi: the meter, in the header's own ink (a program background keeps its contrast). Nothing
    // while names are hidden: the card names the model and the session's numbers.
    this.context?.see(p, focused()?.tab === p.tab, cx);
    this.shownTier = this.tierNow();
    const ctx = this.context && !hidden && meter(t, { pane, reading: this.context.reading, tier: this.shownTier,
      agent: this.context.strategy?.id, hint: this.context.hint,
      // An icon of its own: an element belongs to the one parent it's given.
      head: { pic: icon(p.program, 14, base.dim), name } });
    // kumi: EVA: number, glyph box, name, place in the terminal font, meter, state code.
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      // kumi: the width is kept on every change, but only a new tier draws again.
      .when(Boolean(this.context), el => el.on_size_change((size, cx) => { this.width = size.width; if (this.tierNow() !== this.shownTier) cx.notify(); }))
      .px(8)
      .gap(7)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .border_b(1)
      .border_color(t.border)
      .text_size(s.text)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      // names: mod panes keep their own side-button handlers.
      .when(Boolean(p.terminal) && terminalHistory, el => el.relative().child(terminalHistoryTarget(bottom)))
      .when(index > 0, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(String(index).padStart(2, "0"))))
      .child(this.glyph(t, p, s))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(this.zoomChip(t, p, pane, all)))
      // names: `where` and `branch` are made up while hidden.
      .child(div().flex_1().truncate().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(branch ? `${where} · ${branch}` : where))
      // kumi: before the status, so the status stays at the edge as on Roundup.
      .when(Boolean(ctx), el => el.child(ctx))
      .when(st === "working" || st === "blocked" || st === "done", el => el.child(code(t, st)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
