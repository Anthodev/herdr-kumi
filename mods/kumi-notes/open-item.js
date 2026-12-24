// What the open task shows under its title: its note with the steps as rows of their own, its due,
// where it is shown, and what can be done to it.
import { div } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextView } from "gpui-base";
import { dueMedium, dueLong, dueState } from "./due.js";
import { dueAnchor } from "./due-popup.js";
import { isSpot } from "./field.js";
import { formatsAt } from "./format.js";
import { inGroup, isLocked } from "./items.js";
import * as md from "./markdown.js";
import { ICON, dueInk, editable, focusRing, homeBadge, icon, metrics, shownName, tickBox } from "./rows.js";
import { iconButton, label, monoFont, rail, sizes } from "./eva.js";

/** @typedef {import("./rows.js").Theme} Theme @typedef {import("./main.js").default} Notes @typedef {import("./items.js").Item} Item @typedef {import("gpui-kit").Context} Cx */

/** What Markdown would draw otherwise than as it is written. */
const MARKED = /[*_`~[\]<>\\&|#!]|:\/\/|www\.|^\s*(\d+[.)]|[-+=])/;

/** @param {Notes} v @param {string} id @param {string} text @param {import("gpui-kit").Color} ink */
function rendered(v, id, text, ink) {
  const { z, step } = metrics(), box = div().w_full().text_size(z.text).line_height(`${step}px`).text_color(ink);
  if (!MARKED.test(text) && !text.includes("\n")) return box.child(text);
  return box.child(TextView.markdown(id, text).raw_html(false).on_link_click((url, cx) => {
    v.linked = Date.now();
    if (/^https?:\/\//i.test(url)) cx.open_url(url);
  }));
}

/* ---------- steps ---------- */

/** @param {Notes} v @param {Theme} t @param {Item} item @param {md.Step} step */
function stepRow(v, t, item, step) {
  const { z, column, box, step: line } = metrics(), { id } = item, { at } = step, inset = Math.min(step.indent, 12) * 8;
  const over = (z.row - line) / 2, key = `${id}-${at}`;
  const text = rendered(v, `md-${key}`, md.oneLine(step.text) || " ", step.done ? t.muted : t.foreground).when(step.done, el => el.line_through());
  const row = h_flex().id(`step-${key}`).relative().flex_none().w_full().min_h(z.row).items_start().key_context("KumiNotesStep")
    .on_action("kumi-notes.up", (_e, cx) => v.besideStep(-1, cx)).on_action("kumi-notes.down", (_e, cx) => v.besideStep(1, cx))
    .child(tickBox(t, `sbox-${key}`, { on: step.done, width: column + inset + box + 8, left: column + inset, top: (z.row - box) / 2, tick: cx => v.tickStep(id, at, cx) }))
    .child(div().id(`words-${key}`).flex_1().min_w(0).py(over).pr(11).cursor_text()
      .on_hover((on, cx) => { if (on) v.approach("step", id, at, cx); })
      .on_click((_e, cx) => { if (!isSpot(v.edit, "step", id, at)) v.write("step", id, at, cx, step.text.length); })
      .child(editable(v, t, { kind: "step", id, at, text, line, size: z.text })));
  return v.focusedOn(`step-${at}`) ? row.child(focusRing(t)) : row;
}

/** "Add a step", "Add a note". @param {Notes} v @param {Theme} t @param {string} key @param {string} name @param {string} text @param {(cx: Cx) => void} act */
function addLine(v, t, key, name, text, act) {
  const { z, column } = metrics();
  const row = h_flex().id(key).relative().flex_none().h(z.row).pl(column + 1).pr(11).items_center().cursor_pointer().text_size(z.text).text_color(t.muted)
    .hover(s => s.text_color(t.foreground)).on_click((_e, cx) => act(cx))
    .child(div().w(z.compact ? 19 : 21).flex_none().child(icon(name, 12))).child(text);
  return v.focusedOn(key) ? row.child(focusRing(t)) : row;
}

/* ---------- the note ---------- */

/** Where a press on a rendered block falls in its source: the end of the line at that height. @param {{ from: number, text: string }} block @param {import("gpui-kit").MouseButtonEvent} e */
function lineUnder({ from, text }, e) {
  const lines = text.split("\n"), share = e.local_position && e.bounds?.height ? e.local_position.y / e.bounds.height : 1;
  const at = Math.max(0, Math.min(lines.length - 1, Math.floor(share * lines.length)));
  return { from, line: at };
}

/** @param {Notes} v @param {Theme} t @param {Item} item @param {{ from: number, to: number, text: string }} block */
function textBlock(v, t, item, block) {
  const { column } = metrics();
  return div().id(`note-${item.id}-${block.from}`).flex_none().ml(column).mr(11).py(1).cursor_text()
    .on_mouse_down("left", e => { v.noteLine = lineUnder(block, e).line; })
    .on_click((_e, cx) => {
      // A link opens; what it stands in isn't edited for that.
      cx.timer.after(20, cx => {
        if (Date.now() - v.linked < 300) return;
        const source = item.body.slice(block.from, block.to).split("\n"), end = source.slice(0, v.noteLine + 1).join("\n").length;
        v.write("note", item.id, 0, cx, block.from + end);
      });
    })
    .child(rendered(v, `md-${item.id}-${block.from}`, md.withoutImages(block.text), t.foreground));
}

/** @param {Notes} v @param {Theme} t @param {Item} item */
function page(v, t, item) {
  const blocks = md.blocksOf(item.body), add = () => addLine(v, t, "add-step", "plus", "Add a step", cx => v.addStep(item.id, null, cx));
  const last = blocks.map(b => b.kind).lastIndexOf("step");
  const out = blocks.flatMap((block, i) => {
    if (block.kind === "text") return [textBlock(v, t, item, block).when(i > 0, el => el.mt(4))];
    return i === last ? [stepRow(v, t, item, block.step), add()] : [stepRow(v, t, item, block.step)];
  });
  if (last < 0) out.push(add());
  if (!blocks.length) out.push(addLine(v, t, "add-note", "text", "Add a note", cx => v.write("note", item.id, 0, cx, 0)));
  return v_flex().flex_none().w_full().pb(4).children(out);
}

/** @type {[string, string, string][]} */
const BUTTONS = [["bold", "B", "Bold (Ctrl+B)"], ["code", "</>", "Code (Ctrl+E)"], ["list", "• List", "Bulleted list"], ["tasks", "☐ Tasks", "Task list"]];

/** The whole note as raw Markdown, the formats over it. @param {Notes} v @param {Theme} t @param {Item} item */
function source(v, t, item) {
  const { z, column } = metrics(), { state } = v.spot, on = formatsAt(state.value(), state.selected_range());
  return v_flex().flex_none().w_full()
    .child(h_flex().flex_none().pl(column - 6).pb(4).gap(1).children(BUTTONS.map(([name, text, tip]) =>
      h_flex().id(`format-${name}`).relative().flex_none().h(z.compact ? 16 : 20).px(6).items_center().cursor_pointer().tooltip(tip).text_size(z.label).font_semibold()
        .text_color(on[name] ? t.foreground : t.muted).when(on[name], el => el.bg(t.raised).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
        .hover(s => s.bg(t.raised).text_color(t.foreground))
        // The press must not take the keyboard from the text.
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); v.format(name, cx); }).child(text))))
    .child(div().id(`source-${item.id}`).flex_none().ml(column - 8).mr(8).mb(6).px(8).pt(6).pb(8).bg(t.background).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); v.edit?.state.focus(); })
      .child(Textarea.new(state).w_full().p(0).border(0).rounded(0).bg("#00000000").font_family(monoFont()).text_size(z.mono + 0.5).line_height(z.compact ? "17px" : "19px").text_color(t.foreground)));
}

/* ---------- due, shown in, the rest ---------- */

/** @param {Notes} v @param {Theme} t @param {Item} item */
function dueLine(v, t, item) {
  const { z, column } = metrics(), state = item.due && !item.done ? dueState(item.due, v.now) : "", opened = v.cal?.id === item.id;
  const ink = item.due ? dueInk(t, state, t.foreground) : t.muted;
  const line = h_flex().id("due-line").relative().flex_none().h(z.compact ? 20 : 26).pl(column).items_center().text_size(z.text - 1.5)
    .child(div().flex_none().w(v.narrow ? 30 : 53).child(label("Due", t.muted, z.label - 1)))
    .child(h_flex().id("due").relative().flex_none().h(z.compact ? 16 : 20).px(4).items_center().cursor_pointer().text_color(ink).when(opened, el => el.bg(t.raised))
      .hover(s => s.bg(t.raised).when(!item.due, x => x.text_color(t.foreground))).when(Boolean(item.due), el => el.tooltip(`Due ${dueLong(item.due, v.now)}`))
      .on_mouse_down("left", e => { v.calWas = opened; v.calSpot = e.bounds ?? null; })
      .on_click((_e, cx) => { if (v.calWas) v.closeCal(true, cx); else v.openCal(item.id, cx, v.roomUnder() < 330); })
      .child(item.due ? dueMedium(item.due, v.now) : "Add a date")
      .children(opened ? [dueAnchor(v, t)] : []))
    .when(Boolean(item.due), el => el.child(iconButton(t, "due-clear", ICON("x"), "Remove the date", { size: z.compact ? 16 : 20, icon: 11 }).on_click((_e, cx) => v.clearDue(item.id, cx))));
  return v.focusedOn("due") ? line.child(focusRing(t)) : line;
}

/** The knob of a small switch; locked, a padlock in its place. @param {Theme} t @param {boolean} on @param {boolean} locked */
function knob(t, on, locked) {
  const box = div().relative().flex_none().w(18).h(10);
  if (locked) return box.child(icon("lock", 11).absolute().left(3).top(-1).text_color(t.muted));
  return box.border(1).border_color(on ? t.muted : t.dim).child(div().absolute().top(1).left(on ? 9 : 1).size(6).bg(on ? t.foreground : t.dim));
}

/** Where the task is shown: two switches, the last one on can't be turned off. @param {Notes} v @param {Theme} t @param {Item} item */
function shownIn(v, t, item) {
  const z = sizes(), home = v.homeOf(item), space = home ?? v.front, closed = inGroup(item, v.isClosed);
  const one = (/** @type {"space" | "global"} */ where, /** @type {boolean} */ on, /** @type {string} */ name, /** @type {import("gpui-kit").NativeElement[]} */ inner) => {
    const locked = !closed && isLocked(item, home !== null, where), verb = on ? "Shown" : "Show";
    return h_flex().id(`shown-${where}`).min_w(0).h(z.compact ? 16 : 20).px(4).gap(5).items_center().text_size(z.text - 1.5).text_color(on ? t.foreground : t.muted)
      .tooltip(locked ? "A task is shown somewhere" : `${verb} in ${name}`)
      .when(!locked, el => el.cursor_pointer().hover(s => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => v.toggleShown(item, where, cx)))
      .child(knob(t, on, locked)).children(inner);
  };
  const name = space ? shownName(space.name) : "";
  return h_flex().flex_1().min_w(0).gap(3).items_center()
    .when(!v.narrow, el => el.child(div().flex_none().w(50).child(label("Shown in", t.muted, z.label - 1))))
    .when(space !== null, el => el.child(one("space", home !== null, name, [homeBadge(t, /** @type {any} */ (space)), div().min_w(0).truncate().child(name)])))
    .child(one("global", item.global, "Global", [div().flex_none().child("Global")]).flex_none());
}

/** @param {Notes} v @param {Theme} t @param {Item} item @param {string} list */
function foot(v, t, item, list) {
  const { z, column } = metrics(), closed = inGroup(item, v.isClosed), size = z.compact ? 18 : 22;
  return v_flex().flex_none().w_full().pl(column).pr(7).pb(4)
    .when(closed, el => el.child(div().h(z.compact ? 18 : 24).line_height(z.compact ? "18px" : "24px").truncate().text_size(z.text - 1.5).text_color(t.muted).child(`${shownName(v.nameOf(item.home))}, closed`)))
    .child(h_flex().w_full().h(z.compact ? 20 : 26).items_center().child(shownIn(v, t, item))
      .child(iconButton(t, "note-edit", ICON("pencil"), "Edit the note", { size, on: false }).text_color(t.muted).on_click((_e, cx) => v.write("note", item.id, 0, cx, item.body.length)))
      .child(iconButton(t, "delete", ICON("trash"), "Delete", { size }).text_color(t.muted).on_click((_e, cx) => v.removeOne(item.id, list, cx))));
}

/** @param {Notes} v @param {Theme} t @param {Item} item @param {string} list */
export function openBody(v, t, item, list) {
  return v_flex().id(`open-${item.id}`).relative().flex_none().w_full().bg(t.selected).child(rail(t.accent))
    .on_size_change((size) => { v.bodyH = size.height; })
    .child(isSpot(v.edit, "note", item.id) ? source(v, t, item) : page(v, t, item))
    .child(dueLine(v, t, item)).child(foot(v, t, item, list));
}
