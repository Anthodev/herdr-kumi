// A task's row, in three zones that never overlap: the box column at the left ticks, the title is
// edited in place, the right end (due, marks, chevron) unfolds.
import { div, svg } from "gpui-kit";
import { h_flex, Textarea } from "gpui-base";
import { layoutOptions, shared } from "herdr";
import * as alias from "./alias.js";
import { agoShort, dueLong, dueShort, dueState } from "./due.js";
import { isSpot } from "./field.js";
import { GLOBAL } from "./items.js";
import { stepCount } from "./markdown.js";
import { EMOJI, markOf, SPACE_MARKS_KEY } from "./space-mark.js";
import { monoFont, rail, sizes, spaceBadge, veil } from "./eva.js";

/** @typedef {Record<string, import("gpui-kit").Color>} Theme @typedef {import("gpui-kit").NativeElement} El @typedef {import("./main.js").default} Notes */
/** @typedef {import("./items.js").Item} Item @typedef {import("gpui-kit").Context} Cx */

export const ICON = (/** @type {string} */ name) => `mods/kumi-notes/${name}.svg`;
export const icon = (/** @type {string} */ name, /** @type {number} */ size) => svg(ICON(name)).size(size).flex_none();
export const UNSEEN = /** @type {import("gpui-kit").Color} */ ("#00000000");
/** Seen while the pointer is anywhere over its parent, without a new draw: an svg takes no ink from its parent's `.hover()`. @param {string} id */
export const underPointer = id => div().id(id).absolute().inset_0().opacity(0).hover(s => s.opacity(1));

/** The panel's own measures: the box column, a title's line and its room above. */
export function metrics() {
  const z = sizes(), line = z.compact ? 16 : 18, box = z.compact ? 12 : 14;
  return { z, line, over: (z.row - line) / 2, column: z.compact ? 32 : 38, box, side: z.compact ? 10 : 12, step: z.compact ? 18 : 20 };
}

/** The outline of the row the keyboard is on. @param {Theme} t */
export const focusRing = t => div().absolute().inset_0().border(2).border_color(t.accent);

/** A space's name as the window shows names now. @param {string} name */
export const shownName = name => (shared("names.hidden") === true ? alias.project(name) : name);

/** The state of a due as an ink. @param {Theme} t @param {string} state @param {import("gpui-kit").Color} rest */
export function dueInk(t, state, rest) {
  if (state === "late") return t.blocked;
  if (state === "now") return t.working;
  return state === "soon" ? t.ansi2 : rest;
}

/* ---------- the box ---------- */

/**
 * The column that ticks: everything left of the text, as high as it. The box lights up anywhere in it.
 * @param {Theme} t @param {string} id @param {{ on: boolean, width: number, left: number, top: number, tick: (cx: Cx) => void }} o
 */
export function tickBox(t, id, { on, width, left, top, tick }) {
  const { box } = metrics();
  return div().id(id).relative().flex_none().self_stretch().w(width).pl(left).pt(top).cursor_pointer()
    .on_click((_e, cx) => { cx.stop_propagation(); tick(cx); })
    .child(div().relative().flex_none().size(box).border(1).border_color(on ? t.raised : veil(t.dim, "b8")).when(on, el => el.bg(t.raised))
      .when(on, el => el.child(div().absolute().inset_0().flex().items_center().justify_center().child(icon("check", box - 3).text_color(t.muted)))))
    .child(underPointer(`${id}-lit`).child(icon(on ? "box" : "box-hover", box).absolute().left(left).top(top).text_color(t.foreground)));
}

/* ---------- text in place ---------- */

// A field keeps this much at its right for the cursor: it is made wider by it, or it would wrap sooner than the text.
const CARET = 10;

/**
 * A text and, over it, its field: unseen until it has the keyboard, so that the press which gives it
 * the keyboard also puts the cursor where it lands. `most`: as high as the text may be at rest.
 * @param {Notes} v @param {Theme} t
 * @param {{ kind: "title" | "step", id: string, at: number, text: El, line: number, size: number, most?: number }} o
 */
export function editable(v, t, { kind, id, at, text, line, size, most }) {
  const here = isSpot(v.spot, kind, id, at), editing = isSpot(v.edit, kind, id, at);
  const rest = div().w_full().overflow_hidden().when(most !== undefined, el => el.max_h(most)).child(text);
  const box = div().relative().w_full();
  if (!here) return box.child(rest);
  const field = Textarea.new(v.spot.state).w_full().p(0).border(0).rounded(0).bg(UNSEEN).line_height(`${line}px`).text_size(size).text_color(editing ? t.foreground : UNSEEN);
  if (editing) return box.child(div().mr(-CARET).child(field));
  return box.child(rest).child(div().absolute().left(0).top(0).bottom(0).right(-CARET).overflow_hidden().child(field));
}

/** A title at rest: two lines at most, then an ellipsis at their end. @param {Notes} v @param {Theme} t @param {Item} item @param {boolean} open */
function title(v, t, item, open) {
  const { z, line } = metrics(), most = line * 2, width = v.lastWidth;
  const editing = isSpot(v.edit, "title", item.id);
  // Only a title that could need a third line is measured.
  const long = !open && item.title.length * z.text * 0.6 > (width - 190) * 2, cut = long && v.tall.get(item.id) === width;
  let ink = t.foreground;
  if (item.done) ink = open ? t.muted : t.dim;
  const text = div().id(`text-${item.id}`).w_full().line_height(`${line}px`).text_size(z.text).text_color(ink).when(item.done, el => el.line_through())
    .when(long, el => el.on_size_change((size, cx) => {
      const over = size.height > most * v.zoom() + 2;
      if (over === cut) return;
      if (over) v.tall.set(item.id, width); else v.tall.delete(item.id);
      cx.notify();
    })).child(item.title || "Untitled");
  return editable(v, t, { kind: "title", id: item.id, at: 0, text, line, size: z.text, most: open ? undefined : most })
    .when(cut && !editing, el => el.child(div().absolute().right(-9).bottom(0).text_size(z.text).line_height(`${line}px`).text_color(ink).child("…")));
}

/* ---------- the right end ---------- */

/** The home of a task, in Global: its space's number or mark, small. @param {Theme} t @param {{ id: string, name: string, index: number }} space @param {boolean} [on] */
export function homeBadge(t, space, on = false) {
  const z = sizes(), stored = /** @type {Record<string, string>} */ (shared("space.colors") ?? {})[space.id] ?? "ansi6";
  const color = typeof stored === "string" && stored.startsWith("#") ? /** @type {import("gpui-kit").Color} */ (stored) : t[stored] ?? t.accent;
  const small = /** @type {any} */ ({ ...z, mono: z.mono - 1.5, wire: { ...z.wire, badge: { x: 0, w: z.compact ? 18 : 21, h: z.compact ? 12 : 14 } } });
  if (layoutOptions().space_marks !== "letter") return spaceBadge(t, small, { color, on, number: String(space.index).padStart(2, "0") });
  const chosen = markOf(shared(SPACE_MARKS_KEY), space.id), name = shownName(space.name);
  return spaceBadge(t, small, { color, on, ...(chosen ?? { letter: EMOJI.exec(name)?.[0] ?? [...name][0]?.toUpperCase() ?? "?" }) });
}

/** What a task's end says of time: its due, or how long ago it was done. @param {Notes} v @param {Theme} t @param {Item} item @param {import("gpui-kit").Color} rest */
function when(v, t, item, rest) {
  if (item.done) return div().id(`age-${item.id}`).flex_none().tooltip("Since it was done").child(agoShort(item.doneAt, v.now.getTime()));
  const state = dueState(item.due, v.now), late = state === "late";
  return div().id(`due-${item.id}`).flex_none().px(3).mr(-3).border(1).border_color(late ? veil(t.blocked, "bf") : UNSEEN).line_height("14px")
    .text_color(dueInk(t, state, rest)).tooltip(`Due ${dueLong(item.due, v.now)}`).child(dueShort(item.due, v.now, layoutOptions().notes_time === true));
}

/** @param {Notes} v @param {Theme} t @param {Item} item @param {string} list @param {boolean} open */
function ends(v, t, item, list, open) {
  const { z, line, over } = metrics(), steps = stepCount(item.body), rest = open ? t.muted : t.dim;
  const home = v.key === GLOBAL ? v.homeOf(item) : null, marks = [];
  if (steps) marks.push(div().id(`steps-${item.id}`).flex_none().tooltip("Steps done").child(steps));
  if (home) marks.push(div().id(`home-${item.id}`).flex_none().tooltip(`Also in ${shownName(home.name)}`).child(homeBadge(t, home)));
  if (item.global && v.key !== GLOBAL) marks.push(div().id(`global-${item.id}`).flex_none().tooltip("Also in Global").child(icon("globe", 12).text_color(rest)));
  if (item.due !== null || item.done) marks.push(when(v, t, item, rest));
  const always = open || item.body.trim() !== "", turn = icon(open ? "chevron-down" : "chevron-right", 11).text_color(rest);
  return h_flex().id(`ends-${item.id}`).flex_none().self_stretch().min_w(z.compact ? 32 : 36).pt(over).pl(6).pr(10).items_start().justify_end().cursor_pointer()
    .text_color(rest).hover(s => s.bg(open ? t.raised : t.selected).text_color(t.foreground))
    .on_mouse_down("left", e => v.press(item.id, list, e))
    .on_click((_e, cx) => { cx.stop_propagation(); if (!v.justDropped) v.toggleOpen(item.id, cx); })
    .child(h_flex().flex_none().h(line).gap(7).items_center().font_family(monoFont()).text_size(z.mono).children(marks)
      .child(always ? turn : div().w(11).flex_none()));
}

/* ---------- the row ---------- */

/**
 * @param {Notes} v @param {Theme} t @param {{ item: Item, list: string, next: string | null }} entry
 */
export function itemRow(v, t, { item, list, next }) {
  const { over, column, side, box, z } = metrics(), { id } = item, open = v.open[v.key] === id, { drag } = v;
  const top = (z.row - box) / 2;
  const row = h_flex().id(`row-${id}`).relative().flex_none().w_full().min_h(z.row).items_start()
    .when(open, el => el.bg(t.selected).child(rail(t.accent))).when(!open, el => el.hover(s => s.bg(t.hover)))
    // On a bare task the chevron comes with the pointer.
    .when(!open && !item.body.trim(), el => el.child(underPointer(`turn-${id}`).child(icon("chevron-right", 11).absolute().right(10).top((z.row - 11) / 2).text_color(t.dim))))
    .child(tickBox(t, `box-${id}`, { on: item.done, width: column, left: side, top, tick: cx => v.tick(id, cx) }))
    .child(div().id(`title-${id}`).flex_1().min_w(0).py(over).pr(8).cursor_text()
      .on_hover((on, cx) => { if (on) v.approach("title", id, 0, cx); })
      .on_mouse_down("left", e => v.press(id, list, e))
      .on_click((_e, cx) => { if (!v.justDropped && !isSpot(v.edit, "title", id)) v.write("title", id, 0, cx, item.title.length); })
      .child(title(v, t, item, open)))
    .child(ends(v, t, item, list, open));
  if (v.focusedOn(id)) row.child(focusRing(t));
  if (!drag?.on || drag.list !== list) return row;
  if (item.done) return row;
  row.on_mouse_move((e, cx) => v.dragOver(id, next, e, cx)).when(drag.id === id, el => el.opacity(0.45));
  return row.when(drag.over === id && drag.id !== id, el => el.child(div().absolute().left(0).right(0).h(2).bg(t.accent).when(drag.below, x => x.bottom(0)).when(!drag.below, x => x.top(0))));
}
