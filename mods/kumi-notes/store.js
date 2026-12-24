// The file of the tasks, <appHome>/kumi/notes/notes.json: read, written, and never lost.
//
// Several copies of this mod hold the same tasks (the panel, the block that reminds, another
// window). Each keeps what it last read (`base`) beside what it shows (`data`): a write is refused
// by Herdr when the file changed meanwhile, then the copy reads it again, puts its own changes on
// top, item by item, and writes that. What it last read stays its base whatever becomes of the file:
// one that is gone or can't be parsed is written again from there. The I/O comes from outside (disk.js), so
// tests/notes-store.test.mjs runs this with a file in memory.
import { empty, parse, serialize } from "./items.js";

/** @typedef {import("./items.js").Data} Data @typedef {import("./items.js").Item} Item */
/**
 * @typedef {object} Io
 * @property {() => Promise<string | null>} read null when there is no file; throws { kind: "big" | "text" } or any other error
 * @property {(text: string, expected: string | null) => Promise<unknown>} write throws when the file isn't `expected` any more
 * @property {(text: string | null, kind: "corrupt" | "original") => Promise<string | null>} setAside keeps a copy of `text`, the file's, and gives back its name; null when there is one already. Null for `text`: the file isn't text, and is moved
 * @property {(changed: "written" | "corrupt" | "original", name?: string) => void} tell what the others and the person must know
 * @property {{ text: string | null }} seen what any copy of this Herdr last read or wrote, for one that starts on a file it can't read
 */

/** Herdr reads no text past 1 MiB: writing stops before, but for what the mod itself writes (a reminder given, done tasks gone). */
export const LIMIT = 900 * 1024;
const HARD_LIMIT = 1024 * 1024;
const TRIES = 6;

/** Half of a character in two: four bytes for both. @param {number} code */
const isHalf = code => code >= 0xd800 && code <= 0xdfff;

/** The bytes of a text in UTF-8. @param {string} text */
export function bytesOf(text) {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0x7ff) bytes += isHalf(code) ? 1 : 2;
    else if (code > 0x7f) bytes++;
  }
  return bytes;
}

const same = (/** @type {any} */ a, /** @type {any} */ b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Whether someone changed an item: a reminder given isn't a change of theirs. @param {any} was @param {any} now */
const isChanged = (was, now) => Object.keys({ ...was, ...now }).some(key => key !== "told" && !same(was[key], now[key]));

/** A note written on both sides: mine, and under it what theirs has that isn't in it. */
function bothBodies(/** @type {string} */ mine, /** @type {string} */ theirs) {
  if (mine.includes(theirs.trim())) return mine;
  return theirs.includes(mine.trim()) ? theirs : `${mine.trimEnd()}\n\n---\n\n${theirs}`;
}

/** @param {Item | undefined} was @param {Item} mine @param {Item | undefined} theirs @returns {Item} */
function mergeItem(was, mine, theirs) {
  if (!theirs) return mine;
  // New on both sides, put back by Undo here and by hand there.
  if (!was) return { ...theirs, body: bothBodies(mine.body, theirs.body) };
  const out = /** @type {any} */ ({ ...theirs });
  for (const key of Object.keys(mine)) {
    if (!same(mine[key], was[key])) out[key] = mine[key];
  }
  if (mine.body !== was.body && theirs.body !== was.body && mine.body !== theirs.body) out.body = bothBodies(mine.body, theirs.body);
  // `told` goes with its due; both given by two copies: the one that has more to say.
  if (mine.due === was.due && theirs.told?.at && theirs.told.due === out.due) out.told = theirs.told;
  if (out.home === null && !out.global) out.global = true;
  return out;
}

/** The keys of one map or the other, by `pick`. */
function mergeMaps(/** @type {Record<string, any>} */ was, /** @type {Record<string, any>} */ mine, /** @type {Record<string, any>} */ theirs, /** @type {(key: string) => any} */ pick) {
  const out = /** @type {Record<string, any>} */ ({});
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value = same(mine[key], was[key]) ? theirs[key] : pick(key);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * What `mine` changed since `was`, put on `theirs`. An item deleted on one side goes, unless the
 * other changed it.
 * @param {Data} was @param {Data} mine @param {Data} theirs @returns {Data}
 */
export function merge(was, mine, theirs) {
  if (was === mine) return theirs;
  if (was === theirs) return mine;
  const old = new Map(was.items.map(i => [i.id, i])), ours = new Map(mine.items.map(i => [i.id, i])), has = new Set(theirs.items.map(i => i.id));
  const items = theirs.items.flatMap(item => {
    const own = ours.get(item.id), before = old.get(item.id);
    if (own) return [mergeItem(before, own, item)];
    return before && !isChanged(before, item) ? [] : [item];
  });
  for (const item of mine.items) {
    const before = old.get(item.id);
    if (!has.has(item.id) && !(before && !isChanged(before, item))) items.push(item);
  }
  const order = mergeMaps(was.order, mine.order, theirs.order, list => {
    const own = mine.order[list] ?? [], known = new Set([...own, ...(was.order[list] ?? [])]);
    return [...(theirs.order[list] ?? []).filter(id => !known.has(id)), ...own];
  });
  return { ...theirs, items, order, spaces: mergeMaps(was.spaces, mine.spaces, theirs.spaces, id => mine.spaces[id]) };
}

const REASONS = {
  newer: "Written by a newer Kumi. Update it to change your tasks.",
  big: "The file of your tasks is over 1 MiB: too large to read.",
  aside: "The file of your tasks can't be read, nor moved aside.",
  unread: "The file of your tasks can't be read.",
  full: "Not saved: your tasks fill the 900 KB their file can hold. Delete some.",
};
const messageOf = (/** @type {any} */ e) => String(e?.message ?? e).replace(/^`[\w.]+`: /, "");

export class Store {
  /** @param {Io} io */
  constructor(io) {
    this.io = io;
    /** What the file held when it was last read or written, null: no file. @type {string | null} */
    this.text = null;
    this.base = empty();
    /** What is on screen. @type {Data} */
    this.data = this.base;
    this.ready = false;
    /** The file doesn't hold `base`: it is gone, or can't be parsed. */
    this.lost = false;
    /** The file holds something else than `base` where it had to be mended: it is copied before it changes. */
    this.mended = false;
    /** Why nothing can be written: the tasks show, and don't change. */
    this.locked = "";
    /** Why the last write failed: what is on screen isn't in the file. */
    this.failed = "";
    /** @type {Promise<any>} */ this.queue = Promise.resolve();
  }

  get writable() { return this.ready && !this.locked; }

  /** Whether something on screen isn't in the file. */
  get pending() { return this.data !== this.base || this.lost; }

  /** What is on screen. While the file is locked it waits here. @param {Data} data */
  change(data) {
    if (this.ready) this.data = data;
  }

  /** One at a time: a read during a write would take its text for another's. @template T @param {() => Promise<T>} work @returns {Promise<T>} */
  #alone(work) {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => {});
    return next;
  }

  /** Reads the file again; what isn't written yet stays on top. */
  load() { return this.#alone(() => this.#read()); }

  async #read() {
    let text;
    try { text = await this.io.read(); } catch (e) { return this.#unreadable(/** @type {any} */ (e)); }
    if (this.ready && !this.locked && text === this.text) return;
    if (text === null) return this.#rebuild(null);
    const found = parse(text);
    if ("wrong" in found) return this.#setAside(text, found.wrong);
    if ("newer" in found) return this.#lock(REASONS.newer);
    this.#take(text, found);
  }

  /** @param {string} text @param {{ data: Data, mended: boolean }} found */
  #take(text, { data: theirs, mended }) {
    const data = this.data === this.base ? theirs : merge(this.base, this.data, theirs);
    Object.assign(this, { text, base: theirs, data, mended, lost: false, ready: true, locked: "" });
    this.io.seen.text = text;
  }

  /** The file, `text`, is to be written again from what this copy holds, or another one did before it started. @param {string | null} text */
  #rebuild(text) {
    const { seen } = this.io;
    if (this.base.items.length === 0 && this.data === this.base && seen.text !== null) this.base = this.data = /** @type {{ data: Data }} */ (parse(seen.text)).data;
    Object.assign(this, { text, lost: text !== null || this.base.items.length > 0, mended: false, ready: true, locked: "" });
  }

  /** @param {string} why */
  #lock(why) {
    this.ready = true;
    this.locked = why;
  }

  /** @param {{ kind?: string }} e */
  async #unreadable(e) {
    if (e?.kind === "big") return this.#lock(REASONS.big);
    if (e?.kind === "text") return this.#setAside(null, "it isn't text");
    this.#lock(`${REASONS.unread} ${messageOf(e)}`);
  }

  /** @param {string | null} text @param {string} why */
  async #setAside(text, why) {
    try {
      const name = await this.io.setAside(text, "corrupt");
      if (name !== null) this.io.tell("corrupt", `${name} (${why})`);
    } catch { return this.#lock(REASONS.aside); }
    this.#rebuild(text);
  }

  /** Writes what is pending. True when the file holds what is on screen. */
  async save() {
    await this.#alone(() => this.#write(() => ({ data: this.data, result: true })));
    return !this.pending;
  }

  /**
   * For the mod's own changes, which nobody waits for: changes the file by what `change` makes of
   * the latest data, asked again each time another copy wrote first. Gives back its result once it is written, null when it had none.
   * What was still to write goes with it.
   * @template T @param {(data: Data) => { data: Data, result: T } | null} change @returns {Promise<T | null>}
   */
  transact(change) {
    return this.#alone(async () => {
      await this.#read();
      if (!this.writable) return null;
      const unsaved = () => (this.pending ? { data: this.data, result: null } : null);
      return this.#write(() => change(this.data) ?? unsaved(), HARD_LIMIT);
    });
  }

  /** @template T @param {() => { data: Data, result: T | null } | null} change @param {number} [limit] @returns {Promise<T | null>} */
  async #write(change, limit = LIMIT) {
    for (let i = 0; i < TRIES && this.writable; i++) {
      const start = this.data, wanted = change();
      if (!wanted) return null;
      const text = serialize(wanted.data);
      if (text === this.text || (this.text === null && !wanted.data.items.length)) { this.#wrote(this.text, start, wanted.data); return wanted.result; }
      if (this.#tooLarge(text, limit)) return null;
      try {
        await this.#keepOriginal();
        await this.io.write(text, this.text);
        this.#wrote(text, start, wanted.data);
        this.io.tell("written");
        return wanted.result;
      } catch (e) {
        const known = this.text;
        await this.#read();
        if (this.text === known && this.writable) { this.failed = `Not saved: ${messageOf(e)}`; return null; }
      }
    }
    if (this.writable) this.failed = "Not saved: the file keeps changing.";
    return null;
  }

  /** Before the first change of a file that had to be mended. */
  async #keepOriginal() {
    if (!this.mended) return;
    const name = await this.io.setAside(this.text, "original");
    this.mended = false;
    if (name !== null) this.io.tell("original", name);
  }

  /** @param {string} text @param {number} limit */
  #tooLarge(text, limit) {
    const bytes = bytesOf(text);
    if (bytes <= limit || (this.text !== null && bytes < bytesOf(this.text))) return false;
    this.failed = REASONS.full;
    return true;
  }

  /** What was typed while the file was being written is still to write. @param {string | null} text @param {Data} start @param {Data} written */
  #wrote(text, start, written) {
    const data = merge(start, this.data, written);
    Object.assign(this, { text, base: written, data, lost: false, failed: "" });
    this.io.seen.text = text;
  }
}
