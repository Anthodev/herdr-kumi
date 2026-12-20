// kumi: EVA-styled UI rendering helpers for kumi-subagent (floating window & tab views).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { code, label, monoFont, rail, sizes, veil } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";
import { tildePath } from "./resolve.js";

/** @param {Record<string, import("gpui-kit").Color>} t @param {string} id @param {string} text @param {string} tip @param {import("gpui-kit").Color} fg @param {import("gpui-kit").Color} bd @param {import("gpui-kit").Color} bg @param {(cx: any) => void} onClick */
function plateChip(t, id, text, tip, fg, bd, bg, onClick) {
  const s = sizes();
  return h_flex().id(id).h(22).px(7).flex_none().items_center().gap(4)
    .bg(bg).border_1().border_color(bd).cursor_pointer()
    .font_family(monoFont()).text_size(s.mono - 1).font_semibold().text_color(fg)
    .tooltip(tip)
    .hover((h) => h.bg(t.hover).text_color(t.foreground).border_color(t.raised))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(text);
}

/** @param {Record<string, import("gpui-kit").Color>} t @param {string} id @param {string} text @param {string} tip @param {(cx: any) => void} onClick @param {boolean} [active] */
function actionChip(t, id, text, tip, onClick, active = false) {
  const fg = active ? t.accent : t.muted;
  const bd = active ? t.accent : t.border;
  const bg = active ? veil(t.accent, "1f") : t.surface;
  return plateChip(t, id, text, tip, fg, bd, bg, onClick);
}

/** @param {Record<string, import("gpui-kit").Color>} t @param {string} id @param {string} text @param {string} tip @param {(cx: any) => void} onClick */
function dangerChip(t, id, text, tip, onClick) {
  return plateChip(t, id, text, tip, t.blocked, t.blocked, veil(t.blocked, "18"), onClick);
}

/** A chip for an action that does not apply right now: same plate, no pointer, no promise.
 *  @param {Record<string, import("gpui-kit").Color>} t @param {string} id @param {string} text @param {string} tip */
function dimChip(t, id, text, tip) {
  const s = sizes();
  return h_flex().id(id).h(22).px(7).flex_none().items_center().gap(4)
    .bg(t.surface).border_1().border_color(t.border)
    .font_family(monoFont()).text_size(s.mono - 1).font_semibold().text_color(t.dim)
    .tooltip(tip)
    .child(text);
}

/** Parent always sits in the header: live when the parent can be shown, inert with the
 *  reason when it cannot. @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
function parentButton(view, t) {
  if (!view.parentTarget()) {
    return dimChip(t, "sub-parent", "PARENT", view.root ? "No parent pane available" : "No parent agent");
  }
  return actionChip(t, "sub-parent", "PARENT", "Go to parent agent", (cx) => view.goParent(cx));
}

/** Only a supported target gets a click handler.
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
function killButton(view, t) {
  const state = view.killState();
  if (!state.address) {
    return dimChip(t, "sub-kill", "KILL", state.reason)
      .child(svg("mods/workspace-chrome/x.svg").size(12));
  }
  const armed = view.killArmedFor() === state.address;
  const tip = armed ? `Click again to stop ${view.name}` : "Stop this sub-agent";
  if (armed) return dangerChip(t, "sub-kill", "KILL?", tip, (cx) => view.requestKill(cx));
  return actionChip(t, "sub-kill", "KILL", tip, (cx) => view.requestKill(cx));
}

/** @param {Record<string, import("gpui-kit").Color>} t @param {string} id @param {string} icon @param {string} tip @param {(cx: any) => void} onClick */
function iconChip(t, id, icon, tip, onClick) {
  return h_flex().id(id).size(22).flex_none().items_center().justify_center()
    .bg(t.surface).border_1().border_color(t.border).cursor_pointer()
    .text_color(t.muted)
    .tooltip(tip)
    .hover((h) => h.bg(t.hover).text_color(t.foreground).border_color(t.raised))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(svg(`mods/workspace-chrome/${icon}.svg`).size(12));
}

/** Header bar: draggable on its free part in float mode, with status and action buttons.
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
export function renderHeader(view, t) {
  const s = sizes();
  const thinkCount = view.parsed.entries.filter((/** @type {any} */ e) => e.kind === "thinking").length;
  const roleTag = view.agentType ? view.agentType.toUpperCase() : null;
  const dragTitle = view.float ? "Drag to move" : "";
  return h_flex().id("sub-head").h(36).flex_none().px(10).gap(8).items_center()
    .bg(t.chrome).border_b_1().border_color(t.border)
    .when(view.float, (el) => el.on_mouse_down("left", () => view.handle?.focus()))
    .child(paneGlyph(t, view.program, t.foreground, s.glyph - 2))
    .when(Boolean(roleTag), (el) => el.child(
      div().flex_none().px(5).py(1).bg(t.surface).border_1().border_color(t.border)
        .font_family(monoFont()).text_size(s.mono - 1).font_semibold().text_color(t.accent).child(roleTag),
    ))
    .child(div().flex_1().min_w(0).truncate().text_size(s.text).font_semibold().text_color(t.foreground)
      .when(Boolean(dragTitle), (el) => el.tooltip(dragTitle))
      .child(view.name))
    .child(code(t, view.status, true))
    .when(thinkCount > 0, (el) => el.child(
      actionChip(t, "sub-think", `THINK ${thinkCount}`, "Toggle thinking blocks", (cx) => view.toggleThinking(cx), view.showThinking),
    ))
    .when(view.float || Boolean(view.root), (el) => el.child(parentButton(view, t)))
    .when(view.float, (el) => el.child(killButton(view, t)))
    .when(view.float, (el) => el.child(
      actionChip(t, "sub-tab", "TAB", "Open in a dedicated tab", (cx) => view.toTab(cx)),
    ))
    .when(view.float, (el) => el.child(
      iconChip(t, "sub-close", "x", "Close (Esc)", () => view.closeWindow()),
    ));
}

/** Compact metadata strip under the header (model, counts, copyable path).
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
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
  return h_flex().id("sub-meta").h(24).flex_none().px(10).gap(10).items_center()
    .bg(t.surface).border_b_1().border_color(t.border)
    .font_family(monoFont()).text_size(s.mono - 1).text_color(t.dim)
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

/** @param {any} entry @param {Record<string, import("gpui-kit").Color>} t */
function toolTag(entry, t) {
  if (!entry.done) return { text: "RUN", color: t.working };
  if (entry.isError) return { text: "ERR", color: t.blocked };
  return { text: "OK", color: t.done };
}

/** @param {any} entry @param {Record<string, import("gpui-kit").Color>} t @param {boolean} open @param {(cx: any) => void} toggle */
function renderTool(entry, t, open, toggle) {
  const s = sizes();
  const tag = toolTag(entry, t);
  const hasDetail = Boolean(entry.args || entry.output);
  return v_flex().id(`sub-e-${entry.index}`).flex_none().bg(t.surface).border_1().border_color(entry.isError ? t.blocked : t.border)
    .child(h_flex().id(`sub-t-${entry.index}`).h(s.row).px(8).gap(6).items_center()
      .when(hasDetail, (el) => el.cursor_pointer().hover((h) => h.bg(t.hover)).on_click((_e, cx) => toggle(cx)))
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none().text_color(hasDetail ? t.dim : t.surface))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1).font_semibold().text_color(t.accent).child("TOOL"))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_semibold().text_color(t.foreground).child(entry.name))
      .when(Boolean(entry.hint), (el) => el.child(
        div().flex_1().min_w(0).truncate().font_family(monoFont()).text_size(s.mono - 1).text_color(t.muted).child(entry.hint),
      ))
      .when(!entry.hint, (el) => el.child(div().flex_1()))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1).font_semibold().text_color(tag.color).child(tag.text)))
    .when(open && Boolean(entry.args), (el) => el.child(
      v_flex().px(10).py(6).gap(3).border_t_1().border_color(t.border).bg(t.background)
        .child(label("ARGS", t.dim, s.label - 1))
        .child(div().font_family(monoFont()).text_size(s.mono - 1).text_color(t.muted).child(entry.args)),
    ))
    .when(open && Boolean(entry.output), (el) => el.child(
      v_flex().px(10).py(6).gap(3).border_t_1().border_color(t.border).bg(t.background)
        .child(label(entry.isError ? "ERROR" : "OUTPUT", entry.isError ? t.blocked : t.dim, s.label - 1))
        .child(div().font_family(monoFont()).text_size(s.mono - 1).text_color(entry.isError ? t.blocked : t.foreground).child(entry.output)),
    ));
}

/** @param {any} entry @param {Record<string, import("gpui-kit").Color>} t @param {any} view */
function renderEntry(entry, t, view) {
  const s = sizes();
  if (entry.kind === "tool") {
    return renderTool(entry, t, view.expanded.has(entry.index), (cx) => view.toggleTool(entry.index, cx));
  }
  if (entry.kind === "thinking") {
    return v_flex().id(`sub-e-${entry.index}`).flex_none().px(10).py(7).gap(4)
      .bg(t.surface).border_l_2().border_color(t.dim)
      .child(label("THINKING", t.dim, s.label - 1))
      .child(div().text_size(s.text - 1).text_color(t.dim).child(entry.text));
  }
  if (entry.kind === "error") {
    return v_flex().id(`sub-e-${entry.index}`).flex_none().relative().pl(12).pr(10).py(8).gap(4)
      .bg(veil(t.blocked, "18")).border_1().border_color(t.blocked)
      .child(rail(t.blocked))
      .child(label("ERROR", t.blocked, s.label))
      .child(div().text_size(s.text).text_color(t.foreground).child(entry.text));
  }
  const isUser = entry.kind === "user";
  const who = isUser ? "PROMPT" : (view.agentType || view.tool || "AGENT").toUpperCase();
  return v_flex().id(`sub-e-${entry.index}`).flex_none().relative()
    .pl(isUser ? 12 : 10).pr(10).py(8).gap(4)
    .bg(isUser ? veil(t.accent, "12") : t.surface)
    .border_1().border_color(t.border)
    .when(isUser, (el) => el.child(rail(t.accent)))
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
      div().pt(6).child(actionChip(t, "sub-empty-parent", "FOCUS PARENT TERMINAL", "Jump to parent terminal", (cx) => view.goParent(cx), true)),
    ));
}

/** Visible conversation rows.
 *  @param {any} view @param {Record<string, import("gpui-kit").Color>} t */
export function renderEntries(view, t) {
  const list = view.parsed.entries.filter((/** @type {any} */ e) => view.showThinking || e.kind !== "thinking");
  if (list.length === 0) return renderEmpty(view, t);
  return v_flex().id("sub-body").flex_1().min_h(0).p(12).gap(8)
    .overflow_y_scrollbar().mode("always").track_scroll(view.scroll)
    .on_mouse_down("left", (_e, cx) => { view.focusSelf(); cx.stop_propagation(); })
    .children(list.map((/** @type {any} */ e) => renderEntry(e, t, view)));
}
