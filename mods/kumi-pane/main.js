// From Power Tools' pane-names and Herdr's sheet-pane 0.1.19 (Apache-2.0); see licenses/.
// kumi: the context meter comes from Herdr Roundup 0.12.0. Quotas stay in the status bar.
// Props: context: false hides the meter; terminalHistory: true maps mouse Back/Forward.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, shared, spaces, settings, focused, terminals } from "herdr";
// kumi: the agent's context meter (from roundup-pane).
import { ContextReader, sweep } from "./context/reader.js";
import { makeIo } from "./context-io.js";
import { meter } from "./context-view.js";
import { headerTier, placeTier } from "./context/text.js";
// kumi: the Console look (eva.js): sizes after the `density` option, plates, the focus edge.
import { agentVariant, focusEdge, hazard, iconButton, lead, meta, mix, monoFont, plate, sizes, stateColor, veil } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";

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
  const tint = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = tint(1);
  // kumi: every plate there is the ink, its letters the program's background; frames in a faint ink.
  return {
    ...theme, foreground, muted: foreground, dim: tint(0.78), hover: tint(0.12), raised: tint(0.3), border: tint(0.18),
    accent: foreground, working: foreground, blocked: foreground, done: foreground, idle: foreground,
    solid: foreground, solid_foreground: background, accent_foreground: background, chrome: background,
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

/** A pane's own name. */
function realName(p) {
  // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
  const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
  return p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.width = null;
    // kumi: the context meter's reader, for this header's terminal only. No `limits` store: the
    // strategies then keep no plan limits. init's cx outlives this call: its timer gives hc a deadline.
    if (props()?.context === false) return;
    this.context = new ContextReader(makeIo({ after: (ms, f) => cx.timer.after(ms, f) }));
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

  // kumi: what the header shows at this width (context/text.js): tokens, gauge, percent, or nothing.
  tierNow() { return headerTier(this.width, settings()?.zoom); }

  // kumi: what decides a new drawing when only the width changed.
  shapeNow(stated) { return `${this.tierNow()} ${placeTier(this.width, settings()?.zoom, stated)}`; }

  // kumi: the pane's commands, under the pointer only.
  button(t, id, icon, tip, command, args) {
    return iconButton(t, id, `mods/kumi-pane/${icon}.svg`, tip, { size: sizes().compact ? 18 : 22, icon: 13 }).text_color(t.muted)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      });
  }

  commands(t, pane, zoomed) {
    return h_flex().flex_none().items_center()
      .child(this.button(t, `ph-r-${pane}`, "split-right", "Split right", "pane.split", { direction: "right", pane }))
      .child(this.button(t, `ph-d-${pane}`, "split-down", "Split down", "pane.split", { direction: "down", pane }))
      .child(this.button(t, `ph-z-${pane}`, zoomed ? "unzoom" : "zoom", zoomed ? "Show all panes" : "Zoom", "pane.zoom", { pane }))
      .child(this.button(t, `ph-x-${pane}`, "close", "Close pane", "pane.close", { pane }));
  }

  // names: never the terminal's own title while hidden; a mod pane's name stays.
  madeUp(p) {
    let name = p.program?.name || "terminal";
    if (!p.terminal) name = realName(p);
    else if (p.name) name = alias.label(p.name, p.program?.name);
    const space = spaces().find((sp) => sp.tabs?.some((c) => c.id === p.tab));
    return { name, where: alias.path(p.cwd, home(), space?.name), branch: alias.branch(p.branch) };
  }

  // kumi: the pane's number in its tab, as the tabs number theirs: the header's plate, filled with
  // the accent on the focused pane, with `blocked` when its agent needs you.
  number(t, index, need, focused) {
    const s = sizes();
    let ground = t.raised, ink = t.muted;
    if (focused) { ground = t.accent; ink = t.accent_foreground; }
    if (need) { ground = t.blocked; ink = t.solid_foreground; }
    return div().flex_none().w(s.head).h_full().flex().items_center().justify_center().bg(ground)
      .font_family(monoFont()).text_size(s.mono).font_semibold().text_color(ink).child(String(index).padStart(2, "0"));
  }

  // kumi: the zoomed chip, a plate in the accent.
  zoomChip(t, p, pane, all) {
    const s = sizes();
    return h_flex().id(`ph-zoomed-${pane}`).flex_none().h(s.plate).px(s.compact ? 3 : 5).gap(4).items_center()
      .border(1).border_color(t.accent).font_family(monoFont()).text_size(s.compact ? 9 : 10).font_semibold()
      .text_color(t.accent).cursor_pointer().hover((h) => h.bg(veil(t.accent, "38"))).tooltip("Show all panes")
      .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
      .child(svg("mods/kumi-pane/unzoom.svg").size(10))
      .child(`ZOOMED ${all.filter(o => o.tab === p.tab).length}`);
  }

  // kumi: where the pane is: its folder, then its branch in the warm ink of secondary data.
  place(t, where, branch, loud) {
    const s = sizes(), ink = loud ? t.muted : t.dim;
    return h_flex().flex_1().min_w(0).gap(8).overflow_hidden().font_family(monoFont()).text_size(s.mono).text_color(ink)
      .when(Boolean(where), (el) => el.child(div().flex_shrink(1).min_w(0).truncate().child(where)))
      .when(Boolean(branch), (el) => el.child(h_flex().flex_shrink(1).min_w(0).gap(4).items_center().text_color(loud ? t.muted : meta(t))
        .child(svg("mods/workspace-chrome/branch.svg").size(s.mono).flex_none())
        .child(div().min_w(0).truncate().child(branch))));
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
    const hidden = shared("names.hidden") === true;
    const { name, where, branch } = hidden ? this.madeUp(p) : { name: realName(p), where: folder(p.cwd), branch: p.branch };
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    const st = p.status;
    // kumi: the pane's number in its tab, as the tabs number theirs.
    const index = all.filter((o) => o.tab === p.tab).findIndex((o) => o.pane === pane) + 1;
    const need = st === "blocked";
    // kumi: the meter, in the header's own ink (a program background keeps its contrast). Nothing
    // while names are hidden: the card names the model and the session's numbers.
    this.context?.see(p, focused()?.tab === p.tab, cx);
    const tier = this.tierNow(), stated = st === "working" || st === "blocked" || st === "done";
    this.shape = this.shapeNow(stated);
    const room = placeTier(this.width, settings()?.zoom, stated), bare = room === "bare";
    const shownBranch = room === "all" ? branch : null;
    const ctx = this.context && !hidden && meter(t, { pane, reading: this.context.reading, tier,
      agent: this.context.strategy?.id, hint: this.context.hint, focused: p.focused, need,
      // A logo of its own: an element belongs to the one parent it's given.
      head: { pic: paneGlyph(base, p.program, agentVariant(st)), name } });
    // kumi: the header's plate: brighter on the focused pane, tinted when its agent needs you.
    let ground = p.focused ? t.selected : t.chrome;
    if (need) ground = t.chrome.length === 9 ? veil(t.blocked, "57") : mix(t.chrome, t.blocked, 0.2);
    // kumi: number, logo, name, place, state, meter; hazard stripes at the end of one that needs you.
    return h_flex()
      .id(`pane-head-${pane}`)
      .relative()
      .size_full()
      // kumi: the width is kept on every change, but only a new tier draws again.
      .on_size_change((size, cx) => { this.width = size.width; if (this.shapeNow(stated) !== this.shape) cx.notify(); })
      .pr(need ? 0 : s.pad)
      .gap(bare ? 5 : 7)
      .items_center()
      .overflow_hidden()
      .when(!background, el => el.bg(ground))
      .text_size(s.text)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      // names: mod panes keep their own side-button handlers.
      .when(Boolean(p.terminal) && terminalHistory, el => el.child(terminalHistoryTarget(bottom)))
      .when(index > 0, el => el.child(this.number(t, index, need, p.focused)))
      .when(!bare, el => el.child(paneGlyph(t, p.program, agentVariant(st, { focused: p.focused }))))
      .child(div().flex_initial().min_w(0).truncate().max_w(260).font_semibold().text_color(p.focused || need ? t.foreground : t.muted)
        // kumi: a narrow header leaves its name all the room there is.
        .when(bare, el => el.flex_1()).child(name))
      .when(p.zoomed, el => el.child(this.zoomChip(t, p, pane, all)))
      // names: `where` and `branch` are made up while hidden.
      .when(!bare, el => el.child(room === "none" ? div().flex_1() : this.place(t, where, shownBranch, p.focused || need)))
      // kumi: without room for its word, the state is its mark alone.
      .when(stated, el => el.child(bare ? lead(st, stateColor(t, st)) : plate(t, st)))
      .when(Boolean(ctx), el => el.child(ctx))
      .when(this.hovered, el => el
        .child(this.commands(t, pane, p.zoomed)))
      .when(need, el => el.child(div().relative().flex_none().h_full().w(tier === "full" || tier === "wide" ? 44 : 14).child(hazard(t.blocked))))
      // As tall as the number's plate at the other end: a shorter leg reads as a stray tick. A pane that
      // has the work area to itself wears brackets in the gutters around it (kumi-spaces) instead.
      .when(p.focused && !bottom && !p.zoomed && all.some(o => o.tab === p.tab && o !== p), el => el.child(focusEdge(need ? base.blocked : base.accent, s.head)));
  }
}
