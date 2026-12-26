// The panel: its head with the two lists, the field that adds, the rows, Done at the foot.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, Scrollbar } from "gpui-base";
import { layoutOptions } from "herdr";
import { GLOBAL, belongs, closedGroups, doneToday, tally } from "./items.js";
import { stepsOf } from "./markdown.js";
import { keepDone } from "./notes-keep.js";
import { openBody } from "./open-item.js";
import { focusRing, icon, itemRow, metrics, shownName, UNSEEN } from "./rows.js";
import { button, field, label, monoFont, secHead, segments, sizes } from "./eva.js";
import { keyHints } from "./panel-parts.js";

/** @typedef {import("./rows.js").Theme} Theme @typedef {import("./main.js").default} Notes @typedef {import("./items.js").Item} Item @typedef {import("gpui-kit").NativeElement} El */
/**
 * What stands in the list, in order.
 * @typedef {{ kind: "item", item: Item, list: string, next: string | null } | { kind: "undo" } | { kind: "none" } | { kind: "done" } | { kind: "group", id: string, left: number } | { kind: "page", list: string, to: number, text: string }} Entry
 */

// Herdr stops a draw at 50 ms and a hundred rows take about ten: a section draws a hundred at most, and
// those unfolded share two hundred.
const PAGE = 100, DRAWN = 200, LEAST = 10;

/** How many rows of a section are drawn at once. @param {Notes} v */
export function pageSize(v) {
  const groups = v.key === GLOBAL ? v.unfolded.size * 2 : 0, sections = 1 + groups + (v.doneOpen ? 1 : 0);
  return Math.max(LEAST, Math.min(PAGE, Math.floor(DRAWN / sections)));
}

/** @type {[string, string][]} */
const KEYS = [["Space", "done"], ["Enter", "open"], ["N", "new"], ["F2", "rename"], ["Alt+↑↓", "move"], ["Del", "delete"], ["←→", "list"], ["E", "note"]];

/* ---------- what stands in the list ---------- */

/** Rows of a list, the line of an Undo in the place of what went. @param {Notes} v @param {Item[]} rows @param {string} list @param {boolean} done @returns {Entry[]} */
function entriesOf(v, rows, list, done) {
  const { undo } = v, key = done ? `${list}/done` : list, size = pageSize(v), last = Math.max(0, Math.ceil(rows.length / size) - 1);
  const page = Math.min(v.pages[key] ?? 0, last), from = page * size, shown = rows.slice(from, from + size), under = rows.length - from - shown.length;
  /** @type {Entry[]} */
  const out = shown.map((item, i) => ({ kind: "item", item, list, next: rows[from + i + 1]?.id ?? null }));
  if (undo && undo.list === list && undo.items.some(i => i.id === undo.row) && (undo.items[0].done && !doneToday(undo.items[0], v.now)) === done) {
    const place = shown.findIndex(i => i.id === undo.before);
    out.splice(place < 0 ? shown.length : place, 0, { kind: "undo" });
  }
  if (from) out.unshift({ kind: "page", list: key, to: page - 1, text: `${from} before` });
  if (under > 0) out.push({ kind: "page", list: key, to: page + 1, text: `${under} more` });
  return out;
}

/** @param {Notes} v @returns {Entry[]} */
function entries(v) {
  const { left, done } = v.rows(v.key);
  /** @type {Entry[]} */
  const out = entriesOf(v, left, v.key, false);
  if (!out.length) out.push({ kind: "none" });
  if (v.key === GLOBAL) out.push(...groups(v));
  const count = v.data.items.filter(i => i.done && !doneToday(i, v.now) && belongs(i, v.key, v.isClosed)).length;
  v.doneCount = count;
  if (v.undo?.list === v.key && v.undo.row === "done") out.push({ kind: "undo" });
  else if (count || done.length) out.push({ kind: "done" });
  if (v.doneOpen) out.push(...entriesOf(v, done, v.key, true));
  return out;
}

/** What closed spaces left, a group each. @param {Notes} v @returns {Entry[]} */
function groups(v) {
  const { undo } = v, ids = closedGroups(v.data, v.isClosed);
  if (undo && undo.list !== v.key && !ids.includes(undo.list)) ids.push(undo.list);
  return ids.flatMap(id => {
    if (undo?.row === `closed-${id}`) return [/** @type {Entry} */ ({ kind: "undo" })];
    const count = v.data.items.filter(i => i.home === id && !i.global), head = /** @type {Entry} */ ({ kind: "group", id, left: count.filter(i => !i.done).length });
    if (!v.unfolded.has(id) && undo?.list !== id) return [head];
    const { left, done } = v.rows(id), rows = [...entriesOf(v, left, id, false), ...entriesOf(v, done, id, true)];
    return count.length ? [head, ...rows] : rows;
  });
}

/** "page-<number> <section>", for goPage(). @param {{ list: string, to: number }} entry */
const pageKey = ({ list, to }) => `page-${to} ${list}`;

/** What the keyboard goes through, the open task's steps and due included. @param {Notes} v @returns {string[]} */
export function stopsOf(v) {
  v.entries = entries(v);
  return v.entries.flatMap(entry => {
    if (entry.kind === "group") return [`closed-${entry.id}`];
    if (entry.kind === "undo" || entry.kind === "done") return [entry.kind];
    if (entry.kind === "page") return [pageKey(entry)];
    const item = entry.kind === "item" ? entry.item : null;
    if (!item) return [];
    if (v.open[v.key] !== item.id) return [item.id];
    return [item.id, ...stepsOf(item.body).map(s => `step-${s.at}`), "add-step", ...(item.body.trim() ? [] : ["add-note"]), "due"];
  });
}

/* ---------- lines that aren't tasks ---------- */

/** @param {Notes} v @param {Theme} t */
function undoLine(v, t) {
  const { z, column } = metrics();
  const line = h_flex().id("undo-line").relative().flex_none().w_full().h(z.row).pl(column).pr(7).gap(10).items_center().text_size(z.text - 1.5).text_color(t.muted)
    .child(div().flex_1().min_w(0).truncate().child(v.undo.text)).child(button(t, "Undo").id("undo").on_click((_e, cx) => { cx.stop_propagation(); v.takeBack(cx); }));
  return v.focusedOn("undo") ? line.child(focusRing(t)) : line;
}

/** The head of what folds, its button seen under the pointer only: its room is kept. @param {Notes} v @param {Theme} t @param {{ key: string, open: boolean, fold: string, inner: El[], act: string, run: (cx: import("gpui-kit").Context) => void }} o */
function foldHead(v, t, { key, open, fold, inner, act, run }) {
  const { z, side } = metrics(), seen = v.focusedOn(key);
  const line = h_flex().id(key).relative().flex_none().w_full().h(z.row).pr(7).items_center().cursor_pointer().text_color(seen ? t.muted : UNSEEN)
    .hover(s => s.bg(t.hover).text_color(t.muted)).on_click((_e, cx) => v.fold(fold, cx))
    .child(h_flex().flex_1().min_w(0).pl(side + 1).gap(8).items_center()
      .child(div().w(z.compact ? 11 : 17).flex_none().child(icon(open ? "chevron-down" : "chevron-right", 11).text_color(t.dim))).children(inner))
    .child(h_flex().id(`${key}-act`).flex_none().max_w(180).h(z.compact ? 16 : 20).px(8).items_center().text_size(z.label).font_semibold().cursor_pointer()
      .hover(s => s.bg(t.raised).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); run(cx); }).child(div().truncate().child(act.toUpperCase())));
  return seen ? line.child(focusRing(t)) : line;
}
const count = (/** @type {Theme} */ t, /** @type {number} */ n) => div().flex_none().font_family(monoFont()).text_size(sizes().mono).text_color(t.dim).child(String(n));

/** @param {Notes} v @param {Theme} t */
function doneHead(v, t) {
  return foldHead(v, t, { key: "done", open: v.doneOpen, fold: "done", act: "Clear", run: cx => v.clearDone(cx),
    inner: [label("Done", t.dim, sizes().label - 0.5), count(t, v.doneCount)] }).tooltip(`Deleted after ${keepDone(layoutOptions().notes_keep_done)[1]}`);
}

/** @param {Notes} v @param {Theme} t @param {string} id @param {number} left */
function groupHead(v, t, id, left) {
  const z = sizes(), to = v.front;
  const inner = [label("Closed", t.dim, z.label - 0.5), div().min_w(0).truncate().text_size(z.text).text_color(t.muted).child(shownName(v.nameOf(id))), count(t, left)];
  const all = () => v.data.items.filter(i => belongs(i, id, v.isClosed));
  return foldHead(v, t, { key: `closed-${id}`, open: v.unfolded.has(id), fold: id, inner, act: `Move to ${to ? shownName(to.name) : "Global"}`, run: cx => v.takeOut(all(), to?.id ?? GLOBAL, `closed-${id}`, cx) });
}

/** @param {Theme} t @param {string} text */
const quiet = (t, text) => {
  const { z, column } = metrics();
  return h_flex().flex_none().h(z.row).pl(column).items_center().text_size(z.text).text_color(t.dim).child(text);
};

/** The rows before or after those drawn. @param {Notes} v @param {Theme} t @param {{ list: string, to: number, text: string }} entry */
function pageLine(v, t, entry) {
  const key = pageKey(entry), line = quiet(t, entry.text).id(key).relative().cursor_pointer().hover(s => s.text_color(t.foreground)).on_click((_e, cx) => v.goPage(key, cx));
  return v.focusedOn(key) ? line.child(focusRing(t)) : line;
}

/* ---------- the list ---------- */

/** The elements of an entry: an open task's are two, so that each can be scrolled to. @param {Notes} v @param {Theme} t @param {Entry} entry @returns {[string, El][]} */
function draw(v, t, entry) {
  if (entry.kind === "undo") return [["undo", undoLine(v, t)]];
  if (entry.kind === "done") return [["done", doneHead(v, t)]];
  if (entry.kind === "none") return [["none", quiet(t, v.store.ready ? "Nothing to do here" : "Reading your tasks…")]];
  if (entry.kind === "page") return [[pageKey(entry), pageLine(v, t, entry)]];
  if (entry.kind === "group") return [[`closed-${entry.id}`, groupHead(v, t, entry.id, entry.left)]];
  const { item, list } = entry, row = /** @type {[string, El]} */ ([item.id, itemRow(v, t, entry)]);
  return v.open[v.key] === item.id ? [row, [`${item.id}/body`, openBody(v, t, item, list)]] : [row];
}

/** @param {Notes} v @param {Theme} t */
function list(v, t) {
  const last = v.entries.at(-1), foot = !v.doneOpen && (last?.kind === "done" || (last?.kind === "undo" && v.undo?.row === "done")) ? last : null;
  const parts = (foot ? v.entries.slice(0, -1) : v.entries).flatMap(entry => draw(v, t, entry));
  v.places = new Map(parts.map(([key], i) => [key, i]));
  const rows = v_flex().id("notes-list").relative().flex_initial().min_h(0).w_full().overflow_y_scroll().track_scroll(v.scroll).children(parts.map(([, el]) => el));
  if (v.mark !== null) {
    // A handle only scrolls to a child: this one, unseen, is where the list must be.
    rows.child(div().absolute().left(0).top(v.mark).w(1).h(Math.max(1, v.scroll.viewport_size().height)));
    v.scroll.scroll_to_item(parts.length);
    v.mark = null;
  }
  const body = v_flex().id("notes-body").relative().flex_1().min_h(0).w_full()
    .on_hover((over, cx) => { v.over = over; if (!over) v.settle(cx); })
    .on_window_mouse_move((e, cx) => { if (v.drag) v.dragTo(e, cx); })
    .child(v_flex().relative().flex_initial().min_h(0).w_full().child(rows).child(Scrollbar.vertical("notes-list").viewport_from_layout().absolute().inset_0()));
  if (!foot) return body;
  return body.child(foot.kind === "undo" ? undoLine(v, t) : doneHead(v, t));
}

/* ---------- head, field, foot ---------- */

/** One of the two lists: its name, then what is left in it. @param {Notes} v @param {Theme} t @param {string} id @param {string} name @param {string} key */
function listButton(v, t, id, name, key) {
  const z = sizes(), on = v.list === id || (id === GLOBAL && v.key === GLOBAL), { left, late } = tally(v.data, key, v.isClosed, v.now);
  let ink = on ? t.muted : t.dim;
  if (late) ink = t.blocked;
  return h_flex().id(`list-${id}`).relative().when(id === GLOBAL, el => el.flex_none()).min_w(0).h(z.seg).px(z.compact ? 5 : 8).gap(6).items_center().cursor_pointer()
    .text_size(z.label).font_semibold().text_color(on ? t.foreground : t.muted).hover(s => s.text_color(t.foreground))
    .when(on, el => el.bg(t.raised).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
    .tooltip(late ? `${name}: ${left} left, some late` : `${name}: ${left} left`)
    .on_click((_e, cx) => v.setList(id, cx))
    .child(div().min_w(0).truncate().child(name.toUpperCase()))
    .child(div().flex_none().font_family(monoFont()).font_normal().text_color(ink).child(String(left)));
}

/** @param {Notes} v @param {Theme} t */
function head(v, t) {
  const lists = segments(t, [...(v.front ? [listButton(v, t, "space", shownName(v.front.name), v.front.id)] : []), listButton(v, t, GLOBAL, "Global", GLOBAL)]);
  return secHead(t, "Notes", [lists.flex_initial().min_w(0)]);
}

/** @param {Notes} v @param {Theme} t */
function addField(v, t) {
  const { z, column, side, box } = metrics();
  return field(t, v.typing).id("notes-add").mx(8).mb(z.compact ? 5 : 8).pl(0).gap(0).on_click(() => v.add.focus())
    .child(h_flex().flex_none().w(column - 9).pl(side - 9).child(h_flex().w(box).justify_center().child(icon("plus", 13).text_color(t.dim))))
    .child(Input.new(v.add).flex_1().h_full().text_size(z.text - 0.5).text_color(t.foreground));
}

/** Why the list can't be changed, or what isn't saved. @param {Theme} t @param {string} text */
const trouble = (t, text) => div().flex_none().mx(8).mb(6).px(8).py(5).border(1).border_color(t.blocked).text_size(sizes().text - 1.5).text_color(t.foreground).child(text);

/** @param {Notes} v @param {Theme} t */
export function drawPanel(v, t) {
  const { locked, failed } = v.store;
  return v_flex().id("kumi-notes").relative().size_full().min_h(0).overflow_hidden().bg(t.chrome).text_color(t.foreground).text_size(sizes().text)
    .child(head(v, t))
    .children(locked ? [trouble(t, locked)] : [addField(v, t)])
    .children(failed ? [trouble(t, failed)] : [])
    .child(list(v, t))
    .child(keyHints(t, KEYS, v.lastWidth));
}
