// The tasks: what an item is, which list it stands in, their order, and what each action does to
// them. Pure: data goes in and new data comes out, nothing is changed in place (store.js compares
// what is on screen with what is in the file). tests/notes-items.test.mjs runs it.
import { dayOf, isDue, isLate } from "./due.js";
import { MOST_TASKS } from "./notes-keep.js";

/**
 * `home`: the space it is shown in; `global`: shown in Global; one or both. `told`: the due its
 * reminders were given for (remind.js).
 * @typedef {{ due: string, at?: boolean, before?: number | null }} Told
 * @typedef {{ id: string, title: string, body: string, home: string | null, global: boolean, done: boolean, doneAt: number | null, due: string | null, told: Told | null }} Item
 * @typedef {{ name: string, folder: string, machine: string | null }} Place
 * @typedef {{ v: 1, items: Item[], order: Record<string, string[]>, spaces: Record<string, Place> }} Data
 */

export const VERSION = 1;
export const GLOBAL = "global";
export const TITLE_MAX = 200;

/** @returns {Data} */
export const empty = () => ({ v: VERSION, items: [], order: {}, spaces: {} });

const isMap = (/** @type {any} */ x) => x !== null && typeof x === "object" && !Array.isArray(x);
const isText = (/** @type {any} */ x) => typeof x === "string";
const asText = (/** @type {any} */ x) => (typeof x === "object" ? JSON.stringify(x) : String(x));

/* ---------- from and to the file ---------- */

/** What a field may hold, what it holds when it is absent, and what a wrong value may still say. @type {Record<string, { fits: (x: any) => boolean, or: any, mend?: (x: any) => any }>} */
const FIELDS = {
  title: { fits: isText, or: "", mend: asText },
  body: { fits: isText, or: "", mend: asText },
  home: { fits: x => isText(x) && x !== "", or: null },
  global: { fits: x => typeof x === "boolean", or: false },
  done: { fits: x => typeof x === "boolean", or: false },
  doneAt: { fits: Number.isFinite, or: null },
  due: { fits: isDue, or: null, mend: x => String(x).trim().replace(/\s+/, "T") },
  told: { fits: x => isMap(x) && isText(x.due), or: null },
};

/** @param {string} name @param {any} value */
function readField(name, value) {
  const { fits, or, mend } = FIELDS[name];
  if (value === undefined || value === null) return or;
  if (fits(value)) return value;
  const mended = mend?.(value);
  return fits(mended) ? mended : or;
}

/** An item as read: a field that can't be is mended or left out, never the task. @param {any} raw a text alone is a title @param {number} at its place, for one without an id @returns {Item} */
function readItem(raw, at) {
  const from = isMap(raw) ? raw : { title: raw }, item = { ...from, id: String(from.id || `task-${at + 1}`) };
  for (const name of Object.keys(FIELDS)) item[name] = readField(name, from[name]);
  // Shown nowhere, it could never be found again.
  if (item.home === null) item.global = true;
  // An old moment would delete at once a task marked done by hand.
  if (!item.done) item.doneAt = null;
  return item;
}

/** @param {any} raw */
const isWrong = raw => !isText(raw?.id) || !raw.id || Object.entries(FIELDS).some(([name, { fits }]) => raw[name] !== undefined && raw[name] !== null && !fits(raw[name]));

/** The entries of a map that hold what they should. @param {any} raw @param {(x: any) => boolean} fits @returns {[string, any][]} */
const entriesOf = (raw, fits) => (isMap(raw) ? Object.entries(raw).filter(([, value]) => fits(value)) : []);

/**
 * The file's text as data; `mended`: something in it had to be; `newer`: written by a later Kumi;
 * `wrong`: why it is no list of tasks at all.
 * @param {string} text @returns {{ data: Data, mended: boolean } | { newer: true } | { wrong: string }}
 */
export function parse(text) {
  let raw;
  try { raw = JSON.parse(text.replace(/^\ufeff/, "")); } catch { return { wrong: "it isn't JSON" }; }
  if (!isMap(raw)) return { wrong: "it isn't a list of tasks" };
  if (Number(raw.v) > VERSION) return { newer: true };
  if (!Array.isArray(raw.items)) return { wrong: "it isn't a list of tasks" };
  const ids = new Set(), said = raw.items.filter((/** @type {any} */ x) => x !== null);
  /** @type {Item[]} */
  const items = said.map(readItem);
  let mended = raw.v !== VERSION || said.length < raw.items.length || said.some(isWrong);
  for (const item of items) {
    while (ids.has(item.id)) item.id += "-2";
    ids.add(item.id);
  }
  const order = entriesOf(raw.order, Array.isArray), spaces = entriesOf(raw.spaces, isMap);
  mended ||= order.length < Object.keys(raw.order ?? {}).length || spaces.length < Object.keys(raw.spaces ?? {}).length;
  return { mended, data: { ...raw, v: VERSION, items, order: Object.fromEntries(order), spaces: Object.fromEntries(spaces.map(([id, s]) => [id, readPlace(s)])) } };
}

const readPlace = (/** @type {any} */ s) => ({ name: String(s.name ?? ""), folder: String(s.folder ?? ""), machine: isText(s.machine) ? s.machine : null });

/** What belongs in the file: no id of a task that is gone, no space without a task. @param {Data} data @returns {Data} */
export function tidy(data) {
  const ids = new Set(data.items.map(i => i.id)), homes = new Set(data.items.map(i => i.home));
  const order = Object.entries(data.order).map(([list, has]) => /** @type {const} */ ([list, has.filter(id => ids.has(id))]));
  return { ...data,
    order: Object.fromEntries(order.filter(([, has]) => has.length > 0)),
    spaces: Object.fromEntries(Object.entries(data.spaces).filter(([id]) => homes.has(id))) };
}

/** @param {Data} data */
export const serialize = data => `${JSON.stringify(tidy(data), null, 2)}\n`;

/* ---------- lists ---------- */

/** @param {Data} data @param {string | null} id */
export const itemOf = (data, id) => data.items.find(i => i.id === id);

/** @param {Item} item @param {(id: string) => boolean} isClosed */
export const inGroup = (item, isClosed) => !item.global && item.home !== null && isClosed(item.home);

/**
 * Whether an item stands in a list: a space's id or "global". A closed space's list is its group in
 * Global: what is shown in Global too stands there as any other.
 * @param {Item} item @param {string} list @param {(id: string) => boolean} isClosed
 */
export function belongs(item, list, isClosed) {
  if (list === GLOBAL) return item.global;
  return item.home === list && !(item.global && isClosed(list));
}

/** Some items by a list's own order; those it doesn't know go last. @param {Data} data @param {string} list @param {(item: Item) => boolean} fits */
function ordered(data, list, fits) {
  const at = new Map((data.order[list] ?? []).map((id, i) => [id, i]));
  return data.items.filter(fits).map((item, i) => ({ item, at: at.get(item.id) ?? at.size + i })).sort((a, b) => a.at - b.at).map(x => x.item);
}

/** A list's order: a task keeps its place there while it is done or shown elsewhere. @param {Data} data @param {string} list */
function orderOf(data, list) {
  const known = new Set(data.order[list]);
  return ordered(data, list, i => known.has(i.id) || (list === GLOBAL ? i.global : i.home === list)).map(i => i.id);
}

/** Ticked today, local time: it stays in the current list for the rest of its day, and stands in Done from tomorrow. @param {Item} item @param {Date} now */
export const doneToday = (item, now) => item.done && Number.isFinite(item.doneAt) && dayOf(new Date(/** @type {number} */ (item.doneAt))) === dayOf(now);

/**
 * A list's rows. `down`: drawn among the done ones (a task just ticked waits where it was);
 * `stays`: shown though it no longer belongs there. With `now` and no `down`, one done today
 * is not down: it stands in the current list until tomorrow.
 * @param {Data} data @param {string} list
 * @param {{ isClosed: (id: string) => boolean, down?: (item: Item) => boolean, stays?: (item: Item) => boolean, now?: Date }} o
 */
export function rowsOf(data, list, { isClosed, down, stays = () => false, now }) {
  const rows = ordered(data, list, i => belongs(i, list, isClosed) || stays(i));
  const isDown = down ?? (/** @type {Item} */ i => i.done && !(now && doneToday(i, now)));
  return { left: rows.filter(i => !isDown(i)), done: rows.filter(i => isDown(i)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)) };
}

/** What is left in a list, and whether something there is late. @param {Data} data @param {string} list @param {(id: string) => boolean} isClosed @param {Date} now */
export function tally(data, list, isClosed, now) {
  const left = data.items.filter(i => !i.done && belongs(i, list, isClosed));
  return { left: left.length, late: left.some(i => i.due !== null && isLate(i.due, now)) };
}

/* ---------- spaces ---------- */

/**
 * A space is closed when it is absent though its machine has said which spaces it has. A machine that
 * is loading or offline proves nothing; one that was removed from Herdr will never answer.
 * @param {Data} data @param {{ id: string }[]} spaces @param {{ name: string | null, layout: string }[]} machines
 * @returns {(id: string) => boolean}
 */
export function closedOf(data, spaces, machines) {
  const here = new Set(spaces.map(s => s.id)), stateOf = new Map(machines.map(m => [m.name, m.layout]));
  return id => {
    if (here.has(id)) return false;
    const slash = id.indexOf("/"), machine = data.spaces[id]?.machine ?? (slash > 0 ? id.slice(0, slash) : null);
    const state = stateOf.get(machine) ?? (stateOf.get(null) === "ready" ? "ready" : "loading");
    return state === "ready";
  };
}

/** The closed spaces that still hold tasks, the latest known last. @param {Data} data @param {(id: string) => boolean} isClosed */
export function closedGroups(data, isClosed) {
  return [...new Set(data.items.filter(i => inGroup(i, isClosed)).map(i => /** @type {string} */ (i.home)))];
}

/** Names and folders of the spaces that hold tasks, as they are now; the same data when nothing changed. @param {Data} data @param {{ id: string, name: string, folder: string, machine: string | null }[]} spaces */
export function remember(data, spaces) {
  const homes = new Set(data.items.map(i => i.home)), news = /** @type {Record<string, Place>} */ ({});
  for (const { id, name, folder, machine } of spaces) {
    const was = data.spaces[id], now = { name, folder: folder ?? "", machine: machine ?? null };
    if (homes.has(id) && !(was && was.name === now.name && was.folder === now.folder && was.machine === now.machine)) news[id] = now;
  }
  return Object.keys(news).length ? { ...data, spaces: { ...data.spaces, ...news } } : data;
}

/* ---------- what the actions do ---------- */

/** @param {Data} data @param {string | null} id @param {Partial<Item>} changes @returns {Data} */
export const patch = (data, id, changes) => ({ ...data, items: data.items.map(i => (i.id === id ? { ...i, ...changes } : i)) });

/** @param {string} title */
export const cleanTitle = title => title.replace(/\s+/g, " ").trim();

/** A text too long for a title: its start is the title, all of it goes on top of the note. @param {string} text @param {string} [body] */
export function fitTitle(text, body = "") {
  const title = cleanTitle(text);
  if (title.length <= TITLE_MAX) return { title, body };
  // Not half of a character in two.
  return { title: title.slice(0, TITLE_MAX).replace(/[\ud800-\udbff]$/, "").trimEnd(), body: body ? `${text.trim()}\n\n${body}` : text.trim() };
}

const putFirst = (/** @type {Data} */ data, /** @type {string} */ list, /** @type {string[]} */ ids) =>
  ({ ...data, order: { ...data.order, [list]: [...ids, ...orderOf(data, list).filter(id => !ids.includes(id))] } });

/** A new task, on top of the list shown. @param {Data} data @param {string} list @param {string} text @param {string} id @returns {Data} */
export function add(data, list, text, id) {
  const inGlobal = list === GLOBAL;
  /** @type {Item} */
  const item = { id, ...fitTitle(text), home: inGlobal ? null : list, global: inGlobal, done: false, doneAt: null, due: null, told: null };
  return putFirst({ ...data, items: [...data.items, item] }, list, [id]);
}

/** @param {Data} data @param {string} id @param {number} now @returns {Data} */
export function tick(data, id, now) {
  const item = itemOf(data, id);
  if (!item) return data;
  return patch(data, id, item.done ? { done: false, doneAt: null } : { done: true, doneAt: now });
}

/** Whether a switch of SHOWN IN can't be turned off: the last one on. @param {Item} item @param {boolean} here @param {"space" | "global"} where */
export const isLocked = (item, here, where) => (where === "global" ? item.global && !here : here && !item.global);

/**
 * Shows an item in Global, or in `space`, or stops. `here`: its home is a space that is open.
 * @param {Data} data @param {string} id @param {"space" | "global"} where @param {string} space @param {boolean} here @returns {Data}
 */
export function show(data, id, where, space, here) {
  const item = itemOf(data, id);
  if (!item || isLocked(item, here, where)) return data;
  if (where === "global") {
    const next = patch(data, id, { global: !item.global });
    return item.global || data.order[GLOBAL]?.includes(id) ? next : putFirst(next, GLOBAL, [id]);
  }
  if (here) return patch(data, id, { home: null });
  const next = patch(data, id, { home: space });
  return data.order[space]?.includes(id) ? next : putFirst(next, space, [id]);
}

/** Items of a closed space go to an open one, or to Global. @param {Data} data @param {string[]} ids @param {string} to @returns {Data} */
export function takeOut(data, ids, to) {
  const moved = data.items.map(i => {
    if (!ids.includes(i.id)) return i;
    return to === GLOBAL ? { ...i, global: true } : { ...i, home: to };
  });
  return putFirst({ ...data, items: moved }, to, ids);
}

/** Before the row `before`, or after the last of `rows` (what the list shows left to do). @param {Data} data @param {string} list @param {string} id @param {string | null} before @param {string[]} rows @returns {Data} */
export function move(data, list, id, before, rows) {
  const order = orderOf(data, list).filter(x => x !== id), last = rows.filter(x => x !== id).at(-1);
  order.splice(before === null ? order.indexOf(last ?? "") + 1 : order.indexOf(before), 0, id);
  return { ...data, order: { ...data.order, [list]: order } };
}

/** @param {Data} data @param {string[]} ids @returns {Data} */
export const remove = (data, ids) => ({ ...data, items: data.items.filter(i => !ids.includes(i.id)) });

/** Each of `ids` after the one it followed in `was`. @param {string[]} now @param {string[]} was @param {string[]} ids */
function backInPlace(now, was, ids) {
  const list = now.filter(id => !ids.includes(id));
  was.forEach((id, i) => {
    if (!ids.includes(id)) return;
    const after = was.slice(0, i).filter(x => list.includes(x)).at(-1);
    list.splice(after === undefined ? 0 : list.indexOf(after) + 1, 0, id);
  });
  return list;
}

/** The lists' order with these items back where they were. @param {Data} data @param {string[]} ids @param {Data["order"]} orders the order then @returns {Data["order"]} */
function orderBefore(data, ids, orders) {
  const lists = [...new Set([...Object.keys(data.order), ...Object.keys(orders)])];
  return Object.fromEntries(lists.map(list => {
    const now = orderOf(data, list), was = orders[list] ?? [];
    return [list, was.some(id => ids.includes(id)) ? backInPlace(now, was, ids) : now.filter(id => !ids.includes(id))];
  }));
}

/** Deleted items as they were, in their old places. @param {Data} data @param {Item[]} items @param {Data["order"]} orders the lists' order then @returns {Data} */
export function restore(data, items, orders) {
  const ids = items.map(i => i.id);
  return { ...data, items: [...data.items.filter(i => !ids.includes(i.id)), ...items], order: orderBefore(data, ids, orders) };
}

/** Moved items back to where they were shown; what was written in them since stays. @param {Data} data @param {Item[]} items as they were @param {Data["order"]} orders the lists' order then @returns {Data} */
export function moveBack(data, items, orders) {
  const was = new Map(items.map(i => [i.id, i]));
  const moved = data.items.map(i => {
    const { home, global } = was.get(i.id) ?? i;
    return { ...i, home, global };
  });
  return { ...data, items: moved, order: orderBefore(data, [...was.keys()], orders) };
}

/* ---------- done tasks go away ---------- */

const HOUR = 3600000;
/** Milliseconds since 1970; anything smaller than 2001 was never one. @param {number | null} at */
const isMoment = at => Number.isFinite(at) && Number(at) >= 1e12;

/**
 * The data without the tasks done more than `days` ago, then without the oldest done ones past
 * MOST_TASKS. A task left never goes, nor those of `busy`, being written; one done at no usable moment starts
 * counting now. The same data when nothing changes.
 * @param {Data} data @param {Date} date @param {number} days Infinity: no delay @param {string[]} [busy] @returns {Data}
 */
export function expire(data, date, days, busy = []) {
  const now = date.getTime(), limit = Number.isFinite(days) ? new Date(now).setDate(date.getDate() - days) : -Infinity;
  const items = data.items.map(i => (i.done && !isMoment(i.doneAt) ? { ...i, doneAt: now } : i));
  const old = items.filter(i => i.done && !busy.includes(i.id)).sort((a, b) => Number(a.doneAt) - Number(b.doneAt));
  const over = items.length - MOST_TASKS;
  // The oldest first: those past the delay are the first of those past the cap.
  const gone = new Set(old.filter((i, place) => Number(i.doneAt) < limit || (place < over && Number(i.doneAt) <= now - HOUR)).map(i => i.id));
  if (!gone.size && items.every((item, i) => item === data.items[i])) return data;
  return tidy({ ...data, items: items.filter(i => !gone.has(i.id)) });
}
