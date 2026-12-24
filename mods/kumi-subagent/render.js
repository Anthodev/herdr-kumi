// kumi: Console-styled UI rendering helpers for kumi-subagent (floating window & tab views).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agentVariant, code, heading, iconButton, label, monoFont, plate, rail, sizes, veil } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";
import { tildePath } from "./resolve.js";
import { clockTime } from "./subagent-transcript.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {Record<string, Color>} Theme */

/** An action of the header: `on` (a mode that is active), `danger` (armed), or `off`: it does not
 *  apply right now, so no pointer and no promise, its tooltip says why.
 *  @param {Theme} t @param {string} id @param {string} text @param {string} tip
 *  @param {{ click?: (cx: any) => void, look?: "on" | "danger" | "off" }} [o] */
function chip(t, id, text, tip, o = {}) {
  const s = sizes();
  const [ink, line] = { on: [t.accent, t.accent], danger: [t.solid_foreground, t.blocked], off: [t.dim, t.border] }[o.look] ?? [t.muted, t.raised];
  const el = h_flex().id(id).h(s.compact ? 16 : 20).px(s.compact ? 5 : 8).flex_none().items_center().gap(4)
    .border(1).border_color(line).text_size(s.label).font_semibold().text_color(ink).tooltip(tip);
  if (o.look === "danger") el.bg(t.blocked);
  if (o.click) {
    if (o.look === "danger") el.hover((h) => h.opacity(0.88));
    else el.hover((h) => h.border_color(t.dim).text_color(t.foreground));
    el.cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); o.click(cx); });
  }
  return el.child(text);
}

/** Parent always sits in the header: live when the parent can be shown, inert with the
 *  reason when it cannot. @param {any} view @param {Theme} t */
function parentButton(view, t) {
  if (!view.parentTarget()) {
    return chip(t, "sub-parent", "PARENT", view.root ? "No parent pane available" : "No parent agent", { look: "off" });
  }
  return chip(t, "sub-parent", "PARENT", "Go to parent agent", { click: (cx) => view.goParent(cx) });
}

/** Only a supported target gets a click handler.
 *  @param {any} view @param {Theme} t */
function killButton(view, t) {
  const state = view.killState();
  if (!state.address) {
    return chip(t, "sub-kill", "KILL", state.reason, { look: "off" })
      .child(svg("mods/workspace-chrome/x.svg").size(10));
  }
  const click = (/** @type {any} */ cx) => view.requestKill(cx);
  if (view.killArmedFor() === state.address) return chip(t, "sub-kill", "KILL?", `Click again to stop ${view.name}`, { click, look: "danger" });
  return chip(t, "sub-kill", "KILL", "Stop this sub-agent", { click });
}

/** Header bar: draggable on its free part in float mode, with status and action buttons.
 *  @param {any} view @param {Theme} t */
export function renderHeader(view, t) {
  const s = sizes();
  const thinkCount = view.parsed.entries.filter((/** @type {any} */ e) => e.kind === "thinking").length;
  const actions = [];
  if (thinkCount > 0) {
    actions.push(chip(t, "sub-think", `THINK ${thinkCount}`, "Toggle thinking blocks",
      { click: (cx) => view.toggleThinking(cx), look: view.showThinking ? "on" : undefined }));
  }
  if (view.float || view.root) actions.push(parentButton(view, t));
  if (view.float) {
    actions.push(killButton(view, t),
      chip(t, "sub-tab", "TAB", "Open in a dedicated tab", { click: (cx) => view.toTab(cx) }),
      iconButton(t, "sub-close", "mods/workspace-chrome/x.svg", "Close (Esc)")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); view.closeWindow(); }));
  }
  return h_flex().id("sub-head").h(s.popup).flex_none().pl(s.pad + 2).pr(s.pad - 2).gap(s.gap + 2).items_center().bg(t.chrome)
    .when(view.float, (el) => el.on_mouse_down("left", () => view.handle?.focus()))
    .when(view.roomy, (el) => el.child(heading(t, "Sub-agent", { height: 17 })))
    .when(Boolean(view.program), (el) => el.child(paneGlyph(t, view.program, agentVariant(view.status), { status: view.status })))
    .child(h_flex().flex_1().min_w(0).gap(s.gap + 2).items_center()
      .child(div().min_w(0).truncate().text_size(s.text).font_semibold().text_color(t.foreground)
        .when(view.float, (el) => el.tooltip("Drag to move"))
        .child(view.name))
      .when(Boolean(view.agentType), (el) => el.child(label(view.agentType, t.muted, s.label))))
    .child(plate(t, view.status))
    .child(h_flex().flex_none().gap(4).items_center().children(actions));
}

/** The conversation's figures under the header: model, counts, the transcript's path (a click copies it).
 *  @param {any} view @param {Theme} t */
export function renderMeta(view, t) {
  const s = sizes();
  const entries = view.parsed.entries;
  const msgs = entries.filter((/** @type {any} */ e) => e.kind === "user" || e.kind === "assistant").length;
  const tools = entries.filter((/** @type {any} */ e) => e.kind === "tool").length;
  const bits = [];
  if (view.parsed.model) bits.push(view.parsed.model);
  if (msgs > 0 || tools > 0) bits.push(`${msgs} msg · ${tools} tool${tools === 1 ? "" : "s"}`);
  if (view.parsed.truncated) bits.push("tail");
  const shownPath = tildePath(view.resolvedPath);
  return h_flex().id("sub-meta").h(s.compact ? 18 : 24).flex_none().px(s.pad + 2).gap(s.pad).items_center()
    .border_b(1).border_color(t.border)
    .font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim)
    .on_mouse_down("left", (_e, cx) => { view.focusSelf(); cx.stop_propagation(); })
    .when(bits.length > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(bits.join(" · "))))
    .when(Boolean(shownPath), (el) => el.child(
      div().id("sub-path").flex_1().min_w(0).truncate().cursor_pointer()
        .tooltip("Copy transcript path")
        .hover((h) => h.text_color(t.accent))
        .on_click((_e, cx) => view.copyPath(cx))
        .child(shownPath),
    ));
}

/** How a tool call ended: running breathes, an error is outlined (a filled red is an agent's that
 *  needs you), a success stays quiet. @param {any} entry @param {Theme} t */
function toolTag(entry, t) {
  const s = sizes();
  if (!entry.done) return code(t, "working");
  const tag = div().flex_none().font_family(monoFont()).text_size(s.compact ? 9 : 10).font_semibold();
  if (!entry.isError) return tag.text_color(t.dim).child("OK");
  return tag.px(4).border(1).border_color(t.blocked).text_color(t.blocked).child("ERR");
}

/** A tool call's arguments or its output, under its row.
 *  @param {Theme} t @param {string} title @param {string} text @param {Color} [color] */
function detail(t, title, text, color) {
  const s = sizes();
  return v_flex().px(s.pad + 2).py(6).gap(5).border_t(1).border_color(t.border)
    .child(heading(t, title, { small: true, height: s.compact ? 11 : 13, color: color ?? t.muted }))
    .child(div().font_family(monoFont()).text_size(s.mono - 0.5).text_color(color ?? t.foreground).child(text));
}

/** @param {any} entry @param {Theme} t @param {boolean} open @param {(cx: any) => void} toggle */
function renderTool(entry, t, open, toggle) {
  const s = sizes();
  const hasDetail = Boolean(entry.args || entry.output);
  return v_flex().id(`sub-e-${entry.index}`).flex_none().relative().bg(t.chrome)
    .when(Boolean(entry.isError), (el) => el.child(rail(t.blocked)))
    .child(h_flex().id(`sub-t-${entry.index}`).h(s.compact ? s.row : s.row - 2).px(s.pad + 2).gap(s.gap + 1).items_center()
      .when(hasDetail, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover)).on_click((_e, cx) => toggle(cx)))
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(hasDetail ? t.muted : veil(t.dim, "00")))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.muted).child(clockTime(entry.timestamp)))
      .child(label("Tool", t.muted, s.label))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_semibold().text_color(t.foreground).child(entry.name))
      .child(div().flex_1().min_w(0).truncate().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.muted).child(entry.hint ?? ""))
      .child(toolTag(entry, t)))
    .when(open && Boolean(entry.args), (el) => el.child(detail(t, "Args", entry.args)))
    .when(open && Boolean(entry.output), (el) => el.child(entry.isError
      ? detail(t, "Error", entry.output, t.blocked) : detail(t, "Output", entry.output)));
}

/** @param {any} entry @param {Theme} t @param {any} view */
function renderEntry(entry, t, view) {
  const s = sizes();
  if (entry.kind === "tool") {
    return renderTool(entry, t, view.expanded.has(entry.index), (cx) => view.toggleTool(entry.index, cx));
  }
  const box = v_flex().id(`sub-e-${entry.index}`).flex_none().relative().px(s.pad + 2).py(s.compact ? 5 : 8).gap(s.compact ? 3 : 5);
  if (entry.kind === "thinking") {
    return box.child(rail(t.raised))
      .child(heading(t, "Thinking", { small: true, height: s.compact ? 11 : 13, color: t.dim }))
      .child(div().text_size(s.text - 1).text_color(t.muted).child(entry.text));
  }
  if (entry.kind === "error") {
    return box.bg(veil(t.blocked, "18")).child(rail(t.blocked))
      .child(heading(t, "Error", { small: true, height: s.compact ? 11 : 13, color: t.blocked }))
      .child(div().text_size(s.text).text_color(t.foreground).child(entry.text));
  }
  const isUser = entry.kind === "user";
  const who = isUser ? "Prompt" : (view.agentType || view.tool || "Agent");
  return box.when(isUser, (el) => el.bg(t.selected).child(rail(t.accent)))
    .child(label(who, isUser ? t.accent : t.muted, s.label))
    .child(div().text_size(s.text).text_color(t.foreground).child(entry.text));
}

/** Empty / waiting state when no transcript messages are available yet.
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
export function renderEmpty(view, t) {
  const s = sizes();
  const live = view.status === "working" || view.status === "idle";
  const headline = live ? "Waiting for transcript…" : "No transcript found";
  const detail = live
    ? "Messages appear here as each turn is flushed to disk."
    : "This sub-agent left no readable transcript file.";
  return v_flex().flex_1().min_h(0).items_center().justify_center().gap(8).p(24)
    .on_mouse_down("left", (_e, cx) => { view.focusSelf(); cx.stop_propagation(); })
    .child(div().text_size(s.text).font_semibold().text_color(t.muted).child(headline))
    .child(div().text_size(s.text - 1).text_color(t.dim).child(detail))
    .when(Boolean(view.parentTarget()), (el) => el.child(
      div().pt(6).child(chip(t, "sub-empty-parent", "FOCUS PARENT TERMINAL", "Jump to parent terminal", { click: (cx) => view.goParent(cx), look: "on" })),
    ));
}

/** Visible conversation rows.
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
export function renderEntries(view, t) {
  const list = view.parsed.entries.filter((/** @type {any} */ e) => view.showThinking || e.kind !== "thinking");
  if (list.length === 0) return renderEmpty(view, t);
  const s = sizes();
  return v_flex().id("sub-body").flex_1().min_h(0).py(s.compact ? 4 : 6).gap(s.compact ? 4 : 6)
    .overflow_y_scrollbar().mode("always").track_scroll(view.scroll)
    .on_mouse_down("left", (_e, cx) => { view.focusSelf(); cx.stop_propagation(); })
    .children(list.map((/** @type {any} */ e) => renderEntry(e, t, view)));
}
