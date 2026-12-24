// Which reminders are due, and what they say. Pure: main.js asks every 20 seconds with the clock and
// the `notes_reminder` option; tests/notes-remind.test.mjs with its own.
//
// `told` on an item says what was given for its due: `at`, the one at the time; `before`, how many
// minutes ahead the other was. It is written before anything is shown, so that two windows, a
// restart or a sleep never repeat one.
import { GLOBAL, inGroup, patch } from "./items.js";
import { dueMedium, momentOf, span, timeOf } from "./due.js";

/** @typedef {import("./items.js").Item} Item @typedef {import("./items.js").Data} Data @typedef {import("./items.js").Told} Told */
/** `item`: what a click opens, null for the list alone. @typedef {{ title: string, body: string, item: string | null, list: string }} Notice */

const MIN = 60000;
// Past this, a reminder says how late it comes: Herdr was closed, or the machine slept.
const FRESH = 2 * MIN;
const LISTED = 5;

/** The option's minutes, 0 when it is off. @param {unknown} option */
export function leadOf(option) {
  const minutes = Number(option);
  return Number.isInteger(minutes) && minutes > 0 ? minutes : 0;
}

/**
 * A due's `told` when it is set, or its task taken up again: what is past already isn't told, nor a
 * reminder it comes too late for.
 * @param {string | null} due @param {number} now @param {number} lead @returns {Told | null}
 */
export function toldFor(due, now, lead) {
  if (due === null || !timeOf(due)) return null;
  const at = momentOf(due);
  if (at <= now) return { due, at: true, before: 0 };
  return lead > 0 && at - lead * MIN <= now ? { due, before: lead } : null;
}

/** "at", "before" or null. @param {Item} item @param {number} now @param {number} lead */
function whichOf(item, now, lead) {
  if (item.done || item.due === null || !timeOf(item.due)) return null;
  const at = momentOf(item.due), told = item.told?.due === item.due ? item.told : null;
  if (now >= at) return told?.at ? null : "at";
  // One given less ahead than this lead has said it already.
  const said = typeof told?.before === "number" && told.before <= lead;
  return lead > 0 && now >= at - lead * MIN && !said ? "before" : null;
}

/** @param {number} n */
const late = n => `${n} tasks are late`;

/**
 * What to tell now, and the data that says it was told; null when there is nothing.
 * @param {Data} data @param {Date} date @param {number} lead minutes, 0 for none
 * @param {{ isClosed: (id: string) => boolean, nameOf: (id: string) => string }} spaces
 * @returns {{ data: Data, result: Notice[] } | null}
 */
export function check(data, date, lead, { isClosed, nameOf }) {
  const now = date.getTime();
  const all = data.items.map(item => ({ item, kind: whichOf(item, now, lead) })).filter(x => x.kind !== null);
  if (!all.length) return null;
  let next = data;
  for (const { item, kind } of all) {
    const told = kind === "at" ? { due: item.due, at: true, before: 0 } : { due: item.due, before: lead };
    next = patch(next, item.id, { told: /** @type {Told} */ (told) });
  }
  const placeOf = (/** @type {Item} */ item) => (item.home === null ? "Global" : nameOf(item.home));
  const listOf = (/** @type {Item} */ item) => (item.home === null || inGroup(item, isClosed) ? GLOBAL : item.home);
  /** @returns {Notice} */
  const one = (/** @type {Item} */ item, /** @type {string} */ when) => ({ title: item.title || "Untitled", body: `${when} · ${placeOf(item)}`, item: item.id, list: listOf(item) });
  const at = (/** @type {Item} */ item) => momentOf(/** @type {string} */ (item.due));
  const missed = all.filter(x => x.kind === "at" && now - at(x.item) >= FRESH).map(x => x.item);
  const result = all.filter(x => !missed.includes(x.item)).map(({ item, kind }) => one(item, kind === "at" ? "Due now" : `Due in ${span(at(item) - now)}`));
  if (missed.length > 1) result.push(together(missed, missed.map(listOf)));
  else if (missed.length) result.push(one(missed[0], now - at(missed[0]) < 1440 * MIN ? `Due ${span(now - at(missed[0]))} ago` : `Was due ${dueMedium(/** @type {string} */ (missed[0].due), date)}`));
  return { data: next, result };
}

/** Several that went by at once. @param {Item[]} items @param {string[]} lists @returns {Notice} */
function together(items, lists) {
  const titles = items.slice(0, LISTED).map(i => i.title || "Untitled"), more = items.length - titles.length;
  return { title: late(items.length), body: [...titles, ...(more ? [`${more} more`] : [])].join(", "), item: null, list: lists.every(l => l === lists[0]) ? lists[0] : GLOBAL };
}
