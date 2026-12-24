// The panel's keys, while it has the keyboard. Each function answers whether it took the key; the
// text fields keep most of theirs, field.js binds the four that must come here.
import * as due from "./due.js";
import { GLOBAL, inGroup } from "./items.js";
import * as md from "./markdown.js";

/** @typedef {import("./main.js").default} Notes @typedef {import("gpui-kit").Context} Cx @typedef {import("gpui-kit").KeyEvent} Key */

/** @param {Notes} v @param {Key} e @param {Cx} cx @returns {boolean} */
export function handleKey(v, e, cx) {
  if (v.drag?.on) return dragKey(v, e, cx);
  if (v.cal) return calKey(v, e, cx);
  if (v.edit) return fieldKey(v, e, cx);
  if (e.modifiers.control || e.modifiers.platform) return false;
  if (v.typing) return addKey(v, e, cx);
  v.byKeys = true;
  return listKey(v, e, cx);
}

/** @param {Notes} v @param {Key} e @param {Cx} cx */
function dragKey(v, e, cx) {
  if (e.key !== "escape") return false;
  v.drag = null;
  cx.notify();
  return true;
}

/* ---------- fields ---------- */

/** @param {Notes} v @param {Key} e @param {Cx} _cx */
function addKey(v, e, _cx) {
  if (e.key === "escape") {
    if (v.add.value()) v.add.set_value("");
    else v.handle.focus();
    return true;
  }
  if (e.key !== "down") return false;
  v.at = v.stops[0] ?? null;
  v.byKeys = true;
  v.handle.focus();
  return true;
}

/** @param {Notes} v @param {Key} e @param {Cx} cx */
function fieldKey(v, e, cx) {
  const { edit } = v, format = e.modifiers.control || e.modifiers.platform ? new Map([["b", "bold"], ["e", "code"]]).get(e.key) : undefined;
  if (format && !e.modifiers.shift && !e.modifiers.alt) { v.format(format, cx); return true; }
  if (e.key === "escape") {
    v.byKeys = true;
    v.finish(cx, edit.kind !== "title");
    return true;
  }
  // An empty step goes with Backspace, the keyboard to the end of the one before.
  if (e.key !== "backspace" || edit.kind !== "step" || edit.state.value()) return false;
  if (!v.besideStep(-1, cx, Infinity)) v.finish(cx);
  return true;
}

/** Enter in a step: a new one under it, or out of the steps from an empty one. @param {Notes} v @param {string} text @param {Cx} cx */
export function nextStep(v, text, cx) {
  if (text.trim()) v.addStep(v.edit.id, v.edit.at, cx);
  else { v.byKeys = true; v.finish(cx); }
}

/* ---------- the due's popup ---------- */

const DAYS = new Map([["left", -1], ["right", 1], ["up", -7], ["down", 7]]);

/** @param {Notes} v @param {Key} e @param {Cx} cx */
function calKey(v, e, cx) {
  const { cal } = v, by = DAYS.get(e.key);
  if (e.key === "escape") { v.closeCal(false, cx); v.byKeys = true; v.handle.focus(); return true; }
  if (e.key === "tab") { if (v.inTime) v.calHandle.focus(); else cal.time.focus(); return true; }
  if (e.key === "pageup" || e.key === "pagedown") { cal.day = due.addMonths(cal.day, e.key === "pageup" ? -1 : 1); return true; }
  if (v.inTime && by !== undefined && Math.abs(by) === 1) return false;
  if (by !== undefined) {
    if (v.inTime) v.calHandle.focus();
    else cal.day = due.addDays(cal.day, by);
    return true;
  }
  if (v.inTime || e.key !== "enter") return false;
  v.pickDay(cal.day, cx);
  return true;
}

/* ---------- the list ---------- */

/** @type {Map<string, (v: Notes, e: Key, cx: Cx) => void>} */
const KEYS = new Map([
  ["/", v => v.add.focus()],
  ["n", v => v.add.focus()],
  ["left", (v, _e, cx) => v.setList("space", cx)],
  ["right", (v, _e, cx) => v.setList(GLOBAL, cx)],
  ["up", (v, e) => step(v, -1, e)],
  ["down", (v, e) => step(v, 1, e)],
  ["home", v => goTo(v, 0)],
  ["end", v => goTo(v, v.stops.length - 1)],
  ["enter", (v, _e, cx) => activate(v, cx)],
  ["space", (v, _e, cx) => tickHere(v, cx)],
  ["delete", (v, _e, cx) => { const item = v.item(v.at); if (item) v.removeOne(item.id, listOf(v, item), cx); }],
  ["e", (v, _e, cx) => { if (v.opened) v.write("note", v.opened.id, 0, cx, v.opened.body.length); }],
  ["escape", (v, _e, cx) => { if (v.opened) { v.at = v.opened.id; v.toggleOpen(v.opened.id, cx); } }],
]);

/** @param {Notes} v @param {Key} e @param {Cx} cx */
function listKey(v, e, cx) {
  if (e.modifiers.alt) return shift(v, e, cx);
  const act = KEYS.get(e.key);
  act?.(v, e, cx);
  return act !== undefined;
}

/** @param {Notes} v @param {number} place */
function goTo(v, place) {
  v.at = v.stops[Math.max(0, Math.min(v.stops.length - 1, place))] ?? null;
  v.follow();
}
/** @param {Notes} v @param {number} by @param {Key} _e */
const step = (v, by, _e) => goTo(v, v.stops.indexOf(v.at ?? "") + by);

/** The list an item's row stands in. @param {Notes} v @param {import("./items.js").Item} item */
const listOf = (v, item) => (inGroup(item, v.isClosed) ? /** @type {string} */ (item.home) : v.key);
/** The step the keyboard is on, "step-<at>". @param {Notes} v */
const stepHere = v => (v.at?.startsWith("step-") ? Number(v.at.slice(5)) : null);

/** @param {Notes} v @param {Cx} cx */
function tickHere(v, cx) {
  const at = stepHere(v);
  if (at !== null) v.tickStep(v.opened.id, at, cx);
  else if (v.item(v.at)) v.tick(/** @type {string} */ (v.at), cx);
}

/** @param {Notes} v @param {Cx} cx */
function activate(v, cx) {
  const { at, opened } = v, here = stepHere(v);
  if (here !== null) v.write("step", opened.id, here, cx, md.stepAt(opened.body, here)?.text.length);
  else if (at === "undo") v.takeBack(cx);
  else if (at === "done") v.fold("done", cx);
  else if (at === "add-step") v.addStep(opened.id, null, cx);
  else if (at === "add-note") v.write("note", opened.id, 0, cx, 0);
  else if (at === "due") v.openCal(opened.id, cx);
  else if (at?.startsWith("page-")) v.goPage(at, cx);
  else if (at?.startsWith("closed-")) v.fold(at.slice(7), cx);
  else if (at) v.toggleOpen(at, cx);
}

/** Alt+Up and Alt+Down move the row in its list. @param {Notes} v @param {Key} e @param {Cx} cx */
function shift(v, e, cx) {
  const item = v.item(v.at), by = { up: -1, down: 1 }[e.key];
  if (!item || !by) return false;
  const list = listOf(v, item), { left } = v.rows(list), at = left.findIndex(i => i.id === item.id);
  if (at < 0 || !left[at + by]) return true;
  v.moveRow(list, item.id, left[by < 0 ? at - 1 : at + 2]?.id ?? null, cx);
  cx.timer.after(40, cx => { v.follow(); cx.notify(); });
  return true;
}
