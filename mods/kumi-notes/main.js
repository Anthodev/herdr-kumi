// kumi: Notes, the person's tasks in the side panel. Two lists, the space in front and Global; a task
// is ticked from its list and carries, when it needs more than a line, a Markdown note, steps and a
// due. Everything is in <appHome>/kumi/notes/notes.json (store.js, disk.js); no network, no program.
//
// Props: none for the panel; `{ headless: true }` for the invisible block that reminds (reminder.js),
// since a side panel that was never shown isn't started.
//
// Commands: `kumi-notes.show:<task>` and `kumi-notes.list:<space or global>` come from a reminder's
// click and are taken by the headless block; `focus` is Herdr's (`pane.go`).
//
// Pure, and tested in Node: items.js, due.js, remind.js, markdown.js, format.js, store.js. Here is
// what is on screen and what each control does; rows.js, open-item.js and due-popup.js draw it.
import { View } from "gpui-kit";
import { InputState, ScrollHandle, v_flex } from "gpui-base";
import { checking, layoutOptions, machines, nextCommand, props, setShared, settings, shared, spaces, theme } from "herdr";
import { REV, diskFor } from "./disk.js";
import * as due from "./due.js";
import { drawPanel, pageSize, stopsOf } from "./panel.js";
import { applyEdit, bindKeys, isSpot, makeSpot, unbound } from "./field.js";
import { FORMATS, enter } from "./format.js";
import * as items from "./items.js";
import { handleKey, nextStep } from "./keyboard.js";
import * as md from "./markdown.js";
import { Reminder, SHOW, writing } from "./reminder.js";
import { leadOf, toldFor } from "./remind.js";
import { Store } from "./store.js";
import { sizes, unzoom } from "./eva.js";

/** @typedef {import("gpui-kit").Context} Cx @typedef {import("./items.js").Item} Item @typedef {import("./field.js").Spot} Spot */
/** `before`: the row it stands before, null for the end. @typedef {{ items: Item[], order: Record<string, string[]>, list: string, row: string, before: string | null, text: string, until: number, back: string | null, moved: boolean }} Undo */
/** `day`: where the keyboard is; `was`: the due when it opened. @typedef {{ id: string, day: string, was: string | null, wrong: boolean, up: boolean, time: import("gpui-base").InputState }} Cal */

const { GLOBAL } = items;
const HOLD_MS = 1500, UNDO_MS = 6000, TYPING_MS = 250, TELL_MS = 1200, LOOK_MS = 20000;

// The .d.ts loses the point a box extends.
const topOf = (/** @type {any} */ box) => /** @type {number} */ (box.y);
const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
/** Does it once this draw is over: render() may neither write nor ask for another. @param {Cx} cx @param {(cx: Cx) => void} act */
const afterDraw = (cx, act) => cx.spawn(async cx => { await cx.sleep(0); act(cx); });

export default class Notes extends View {
  init(_props, cx) {
    this.uid = newId();
    this.headless = Boolean(props()?.headless);
    if (this.headless) return new Reminder(this.uid).start(cx);
    this.prepare(cx);
    if (checking()) return undefined;
    this.load(cx);
    cx.timer.every(LOOK_MS, cx => this.look(cx));
    cx.spawn(async cx => {
      for (;;) if (await nextCommand() === "focus") { this.handle.focus(); cx.notify(); }
    });
    return undefined;
  }

  /** @param {Cx} cx */
  prepare(cx) {
    this.store = new Store(this.disk());
    this.handle = cx.focus_handle();
    this.calHandle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.list = localStorage.getItem("list") === GLOBAL ? GLOBAL : "space";
    this.shown = "";                          // the list drawn last: a space's id or "global"
    this.scrolls = /** @type {Record<string, number>} */ ({});
    this.mark = /** @type {number | null} */ (null); // where the list must be scrolled to (panel.js)
    this.open = /** @type {Record<string, string | null>} */ ({}); // each list's open item
    this.unfolded = new Set();                // the closed spaces' groups
    this.doneOpen = false;
    this.pages = /** @type {Record<string, number>} */ ({}); // which hundred rows of a section are drawn
    this.at = /** @type {string | null} */ (null);   // the row the keyboard is on
    this.byKeys = false;                      // its outline shows only for someone using the keyboard
    this.held = /** @type {Map<string, boolean>} */ (new Map()); // ticked a moment ago: drawn where it was
    this.heldUntil = 0;
    this.undo = /** @type {Undo | null} */ (null);
    this.spot = /** @type {Spot | null} */ (null);   // the text field in place
    this.edit = /** @type {Spot | null} */ (null);   // the one that has the keyboard
    this.leaving = /** @type {Spot | null} */ (null);
    this.cal = /** @type {Cal | null} */ (null);
    this.fields = /** @type {Set<{ release: () => boolean }>} */ (new Set()); // every text field made and not given back
    this.drag = /** @type {{ id: string, list: string, y: number, on: boolean, before: string | null, over: string | null, below: boolean } | null} */ (null);
    // Set by a draw for what comes after it: panel.js, open-item.js.
    this.entries = /** @type {import("./panel.js").Entry[]} */ ([]);
    this.stops = /** @type {string[]} */ ([]);
    this.places = /** @type {Map<string, number>} */ (new Map());
    this.doneCount = 0;
    this.bodyH = 0;
    this.noteLine = 0;                        // the line of the note that was pressed
    this.linked = 0;                          // when a link of the note was opened
    this.calWas = false;                      // the due's popup was open when its button was pressed
    this.calSpot = /** @type {import("gpui-shell").ElementBounds | null} */ (null);
    this.over = false;
    this.pressed = false;
    this.lastWidth = sizes().panel;
    this.tall = /** @type {Map<string, number>} */ (new Map()); // titles of over two lines, and at which width
    this.asked = Date.now() - 10000;          // a reminder's click may have started this very copy
    this.rev = Number(/** @type {any} */ (shared(REV))?.n) || 0;
    this.add = InputState.new({ placeholder: "Add a task", value: localStorage.getItem("draft") ?? "" });
    this.fields.add(this.add);
    this.add.on("change", () => localStorage.setItem("draft", this.add.value()));
    this.add.on("submit", (_e, cx) => this.addTask(cx));
    this.add.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.add.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
  }

  /* ---------- the file ---------- */

  /** The others are told once the typing rests: every shared value written redraws the whole window. */
  disk() {
    const io = diskFor(this.uid);
    return { ...io, tell: (/** @type {"written" | "corrupt" | "original"} */ what, /** @type {string} */ name) => {
      if (what === "written") this.untold = true;
      else io.tell(what, name);
    } };
  }

  /** @param {Cx} cx */
  load(cx) {
    cx.spawn(async cx => {
      const before = this.stateNow();
      await this.store.load();
      if (this.store.pending) this.saveIn(0, cx);
      this.settled(before, cx);
    });
  }

  stateNow() {
    const { data, failed, locked, ready } = this.store;
    return [data, failed, locked, ready];
  }

  /** After a read or a write. @param {unknown[]} before @param {Cx} cx */
  settled(before, cx) {
    if (this.stateNow().every((x, i) => x === before[i])) return;
    const hadKeys = this.edit || this.typing;
    if (!this.store.locked) this.followText();
    else { this.stopWriting(); if (hadKeys) this.handle.focus(); }
    cx.notify();
  }

  /** Nothing can be saved: no field is left to type in, and what was typed waits in the store. */
  stopWriting() {
    if (this.cal) { this.store.change(this.withDue(this.cal.id, this.calDue())); this.cal = null; }
    this.endEdit();
    this.spot = null;
  }

  /** Every 20 s: the file as someone may have edited it, a write that failed, and what got late. @param {Cx} cx */
  look(cx) {
    this.load(cx);
    const minute = Math.floor(Date.now() / 60000);
    if (minute === this.minute || this.drag) return;
    this.minute = minute;
    cx.notify();
  }

  /** @param {items.Data} data @param {Cx} cx @param {number} [wait] */
  change(data, cx, wait = 0) {
    if (data === this.store.data || !this.store.writable) return;
    this.store.change(data);
    this.saveIn(wait, cx);
    cx.notify();
  }

  /** @param {number} ms @param {Cx} cx */
  saveIn(ms, cx) {
    // Typing never pushes back a write under way: it is in the file within 300 ms.
    if (this.saving && ms > 0) return;
    this.saving?.cancel();
    this.saving = cx.timer.after(ms, cx => {
      this.saving = null;
      cx.spawn(async cx => {
        const before = this.stateNow(), done = await this.store.save();
        if (!done && !this.store.failed && !this.store.locked) this.saveIn(TYPING_MS, cx);
        if (this.untold) this.tellSoon(cx);
        this.settled(before, cx);
      });
    });
  }

  /** @param {Cx} cx */
  tellSoon(cx) {
    this.telling ??= cx.timer.after(TELL_MS, () => { this.telling = null; this.tell(); });
  }

  tell() {
    if (!this.untold) return;
    this.untold = false;
    this.rev = (Number(/** @type {any} */ (shared(REV))?.n) || 0) + 1;
    setShared(REV, { n: this.rev, by: this.uid });
  }

  async close() {
    if (this.headless || checking()) return;
    this.stopWriting();
    writing.delete(this.uid);
    for (const field of this.fields) field.release();
    this.fields.clear();
    await this.store.save();
    this.tell();
  }

  /** Another copy changed the text being written: the field follows, or lets go of what is gone. */
  followText() {
    const { spot } = this;
    if (!spot) return;
    const item = items.itemOf(this.store.data, spot.id);
    if (item && spot.kind === "title") return;
    if (item && spot.kind === "note" && item.body === spot.state.value()) return;
    if (item && spot.kind === "note") {
      const at = spot.state.selected_range();
      spot.state.set_value(item.body);
      spot.state.set_selected_range({ start: Math.min(at.start, item.body.length), end: Math.min(at.end, item.body.length) });
      return;
    }
    const text = spot.state.value(), step = item && (md.stepsOf(item.body).find(s => s.at === spot.at && s.text === text) ?? md.stepsOf(item.body).find(s => s.text === text));
    if (step) spot.at = step.at;
    else { this.edit = null; this.spot = null; }
  }

  /* ---------- where we are ---------- */

  get data() { return this.store.data; }
  /** The list shown: the space in front, or Global. */
  get key() { return this.list === GLOBAL || !this.front ? GLOBAL : this.front.id; }
  /** @param {string | null} id */
  item(id) { return items.itemOf(this.data, id); }
  /** The open item of the list shown. */
  get opened() { return this.item(this.open[this.key] ?? null); }
  /** The open space an item is shown in, or null. @param {Item} item */
  homeOf(item) { return this.spaces.find(s => s.id === item.home) ?? null; }

  sayWriting() {
    const id = this.edit?.id ?? this.cal?.id;
    if (id) writing.set(this.uid, id);
    else writing.delete(this.uid);
  }

  /** What render() must know of Herdr, and what follows from it. @param {Cx} cx */
  sync(cx) {
    this.now = new Date();
    this.spaces = spaces();
    this.front = this.spaces.find(s => s.active) ?? null;
    this.isClosed = items.closedOf(this.data, this.spaces, machines());
    if (this.key !== this.shown) this.enterList();
    const rev = /** @type {any} */ (shared(REV)), show = /** @type {any} */ (shared(SHOW));
    if (checking()) return;
    if (rev && rev.n !== this.rev) { this.rev = rev.n; if (rev.by !== this.uid) afterDraw(cx, cx => this.load(cx)); }
    if (unbound()) afterDraw(cx, bindKeys);
    this.sayWriting();
    if (this.fields.size > this.inUse().length) afterDraw(cx, () => this.giveBack());
    if (show?.n > this.asked && this.store.ready) this.showAsked(show, cx);
    const known = items.remember(this.data, this.spaces);
    if (known !== this.data && this.store.writable) afterDraw(cx, cx => this.change(items.remember(this.data, spaces()), cx, TYPING_MS));
  }

  /** The fields that are drawn, or were a moment ago. */
  inUse() { return [...new Set([this.add, this.spot?.state, this.edit?.state, this.leaving?.state, this.cal?.time])].filter(Boolean); }

  giveBack() {
    const used = this.inUse();
    for (const field of this.fields) if (!used.includes(/** @type {any} */ (field))) { this.fields.delete(field); field.release(); }
  }

  /** The list changed: what waited under the pointer is settled, and the place in the new one found again. */
  enterList() {
    if (this.shown) this.scrolls[this.shown] = this.scroll.offset().y;
    this.endEdit();
    this.held.clear();
    this.cal = null;
    this.drag = null;
    this.pages = {};
    this.shown = this.key;
    this.mark = this.scrolls[this.shown] ?? 0;
  }

  /** What a click on a reminder asked for; a space selected with it takes a moment to be in front. @param {{ n: number, id: string | null, list: string }} show @param {Cx} cx */
  showAsked(show, cx) {
    const there = show.list === GLOBAL || show.list === this.front?.id;
    if (!there && this.spaces.some(s => s.id === show.list) && Date.now() - show.n < 5000) return;
    this.asked = show.n;
    // The person went elsewhere meanwhile: another list isn't what they asked for.
    if (!there) return;
    afterDraw(cx, cx => {
      this.setList(show.list === GLOBAL ? GLOBAL : "space", cx);
      const item = this.item(show.id);
      if (!item) return;
      if (this.downOf(item)) this.doneOpen = true;
      if (items.inGroup(item, this.isClosed)) this.unfolded.add(item.home);
      this.open[show.list] = item.id;
      this.pageOf(item);
      this.at = item.id;
      this.reveal(cx);
    });
  }

  /** @param {string} list "space" or "global" @param {Cx} cx */
  setList(list, cx) {
    this.list = list;
    localStorage.setItem("list", list);
    cx.notify();
  }

  /* ---------- scrolling ---------- */

  /** Draws the hundred rows an item is among. @param {Item} item */
  pageOf(item) {
    const list = items.inGroup(item, this.isClosed) ? /** @type {string} */ (item.home) : this.key, { left, done } = this.rows(list);
    const at = left.findIndex(i => i.id === item.id), place = at < 0 ? done.findIndex(i => i.id === item.id) : at;
    this.pages[at < 0 ? `${list}/done` : list] = Math.max(0, Math.floor(place / pageSize(this)));
  }

  /** @param {string} key panel.js's "page-<number> <section>" @param {Cx} cx */
  goPage(key, cx) {
    const cut = key.indexOf(" "), to = Number(key.slice(5, cut)), list = key.slice(cut + 1), on = to > (this.pages[list] ?? 0);
    this.pages[list] = to;
    cx.notify();
    cx.timer.after(40, cx => {
      const row = this.entries.find(e => e.kind === "item" && (e.item.done ? `${e.list}/done` : e.list) === list);
      if (row?.kind !== "item") return;
      this.at = row.item.id;
      if (on) this.follow();
      cx.notify();
    });
  }

  /** The open item whole, its title first when it is taller than the list. @param {Cx} cx */
  reveal(cx) {
    cx.notify();
    // One request runs per layout, and the item must have been drawn open.
    cx.timer.after(40, cx => {
      const last = this.places.get(`${this.at}/body`), first = this.places.get(this.at ?? "");
      if (last !== undefined) this.scroll.scroll_to_item(last);
      cx.notify();
      if (first !== undefined) cx.timer.after(40, cx => { this.scroll.scroll_to_item(first); cx.notify(); });
    });
  }

  /** The keyboard's row in sight. */
  follow() {
    const place = this.places.get(this.at ?? "");
    if (place !== undefined) this.scroll.scroll_to_item(place);
  }

  /* ---------- ticking, opening ---------- */

  /** @param {string} id @param {Cx} cx */
  tick(id, cx) {
    const item = this.item(id), now = Date.now();
    if (!item || !this.store.writable) return;
    if (!this.held.delete(id)) this.held.set(id, this.downOf(item));
    this.heldUntil = now + HOLD_MS;
    let data = items.tick(this.data, id, now);
    if (item.done) {
      const told = toldFor(item.due, now, this.lead());
      data = items.patch(data, id, { told: told?.at ? told : item.told ?? told });
    }
    this.change(data, cx);
    this.settleIn(HOLD_MS, cx);
  }

  lead() { return leadOf(layoutOptions().notes_reminder); }

  /** Ticked rows go to their place and an Undo ends, but never under the pointer nor while writing. @param {number} ms @param {Cx} cx */
  settleIn(ms, cx) {
    this.settling?.cancel();
    this.settling = cx.timer.after(ms, cx => { this.settling = null; this.settle(cx); });
  }

  /** @param {Cx} cx */
  settle(cx) {
    const now = Date.now();
    if (!this.held.size && !this.undo) return;
    if (this.over || this.edit || this.cal || this.drag || !this.store.writable) { this.settleIn(600, cx); return; }
    if (this.undo && now >= this.undo.until) { this.undo = null; cx.notify(); }
    if (this.held.size && now >= this.heldUntil) {
      this.held.clear();
      const item = this.opened;
      if (item && this.downOf(item) && !this.doneOpen && !items.inGroup(item, this.isClosed)) this.open[this.key] = null;
      cx.notify();
    }
    const next = Math.min(this.held.size ? this.heldUntil : Infinity, this.undo?.until ?? Infinity);
    if (next < Infinity) this.settleIn(Math.max(30, next - now), cx);
  }

  /** @param {string} id @param {Cx} cx */
  toggleOpen(id, cx) {
    const { key } = this, before = this.open[key] ?? null, places = this.places;
    this.at = id;
    this.open[key] = before === id ? null : id;
    cx.notify();
    if (before === id) return;
    // The item above folds: the row clicked stays under the pointer.
    const above = before !== null && (places.get(before) ?? Infinity) < (places.get(id) ?? 0);
    if (above && this.bodyH) this.mark = Math.max(0, this.scroll.offset().y - Number(unzoom(this.bodyH)));
    this.reveal(cx);
  }

  /** @param {"done" | string} group "done" or a closed space's id @param {Cx} cx */
  fold(group, cx) {
    if (group === "done") this.doneOpen = !this.doneOpen;
    else if (!this.unfolded.delete(group)) this.unfolded.add(group);
    cx.notify();
    if (group !== "done" || !this.doneOpen) return;
    cx.timer.after(40, cx => {
      const place = this.places.get("done");
      if (place !== undefined) this.scroll.scroll_to_item(place + 1);
      cx.notify();
    });
  }

  /** @param {Cx} cx */
  addTask(cx) {
    const text = this.add.value();
    if (!text.trim() || !this.store.writable) return;
    this.add.set_value("");
    localStorage.removeItem("draft");
    this.change(items.add(this.data, this.key, text, newId()), cx);
    this.pages[this.key] = 0;
    this.mark = 0;
  }

  /* ---------- writing ---------- */

  /** The text a field starts with. @param {import("./field.js").Kind} kind @param {Item} item @param {number} at */
  textOf(kind, item, at) {
    if (kind === "title") return item.title;
    return kind === "note" ? item.body : md.stepAt(item.body, at)?.text ?? "";
  }

  /** Puts a field over a text, unseen until it has the keyboard. @param {import("./field.js").Kind} kind @param {string} id @param {number} at @param {Cx} cx */
  mount(kind, id, at, cx) {
    const item = this.item(id);
    if (!item || !this.store.writable || this.drag?.on) return null;
    const text = this.textOf(kind, item, at), old = this.spot;
    if (old && isSpot(old, kind, id, at) && old.state.value() === text) return old;
    this.spot = makeSpot(kind, id, at, text, { focus: (s, cx) => this.begin(s, cx), blur: (s, cx) => this.leave(s, cx), change: (s, cx) => this.typed(s, cx), submit: (s, cx) => this.entered(s, cx) });
    this.fields.add(this.spot.state);
    cx.notify();
    return this.spot;
  }

  /** The pointer is over a text: its field is there before the press. @param {import("./field.js").Kind} kind @param {string} id @param {number} at @param {Cx} cx */
  approach(kind, id, at, cx) {
    if (this.edit || this.pressed || this.cal) return;
    this.mount(kind, id, at, cx);
  }

  /** The field has the keyboard. @param {Spot} spot @param {Cx} cx */
  begin(spot, cx) {
    if (this.edit === spot) return;
    if (this.edit) spot.at = this.commit(this.edit)(spot.at);
    if (this.cal) this.closeCal(true, cx);
    this.leaving = null;
    this.edit = spot;
    this.at = spot.id;
    this.byKeys = false;
    spot.was = spot.state.value();
    cx.notify();
  }

  /** Starts an edit without a press. @param {import("./field.js").Kind} kind @param {string} id @param {number} at @param {Cx} cx @param {number} [caret] all is selected when left out */
  write(kind, id, at, cx, caret) {
    if (this.edit && !isSpot(this.edit, kind, id, at)) at = this.commit(this.edit)(at);
    this.edit = null;
    const spot = this.mount(kind, id, at, cx);
    if (!spot) return;
    const end = spot.state.value().length;
    spot.state.focus();
    spot.state.set_selected_range(caret === undefined ? { start: 0, end } : { start: Math.min(caret, end), end: Math.min(caret, end) });
    this.begin(spot, cx);
  }

  /** @param {Spot} spot @param {Cx} cx */
  typed(spot, cx) {
    const item = this.item(spot.id), value = spot.state.value();
    if (!item || this.edit !== spot) return;
    let changes = { body: spot.kind === "note" ? value : md.writeStep(item.body, spot.at, value) };
    if (spot.kind === "title") changes = /** @type {any} */ ({ title: items.cleanTitle(value) || spot.was });
    this.store.change(items.patch(this.data, spot.id, changes));
    this.saveIn(TYPING_MS, cx);
    cx.notify();
  }

  /** Enter: the field has put a line break in already. @param {Spot} spot @param {Cx} cx */
  entered(spot, cx) {
    if (this.edit !== spot) return;
    const { start } = spot.state.selected_range(), value = spot.state.value();
    const before = value.slice(0, start - 1) + value.slice(start);
    if (spot.kind === "note") {
      const edit = enter(before, { start: start - 1, end: start - 1 });
      if (edit.text !== "\n") applyEdit(spot, { ...edit, to: edit.to + 1 });
      return;
    }
    spot.state.set_value(before);
    this.typed(spot, cx);
    if (spot.kind === "title") this.finish(cx);
    else nextStep(this, before, cx);
  }

  /** Ends an edit in the data; gives back where an offset of the note went. @param {Spot} spot @param {boolean} [keep] */
  commit(spot, keep = true) {
    const item = this.item(spot.id);
    if (this.spot === spot) this.spot = null;
    if (!item) return (/** @type {number} */ x) => x;
    if (spot.kind === "title" && !keep) this.store.change(items.patch(this.data, spot.id, { title: spot.was }));
    // A title that was long already is the person's own.
    else if (spot.kind === "title" && item.title.length > items.TITLE_MAX && spot.was.length <= items.TITLE_MAX) {
      this.store.change(items.patch(this.data, spot.id, items.fitTitle(spot.state.value(), item.body)));
    }
    if (spot.kind !== "step") return (/** @type {number} */ x) => x;
    const { body, moved } = md.withoutEmpty(item.body, spot.at);
    if (body !== item.body) this.store.change(items.patch(this.data, spot.id, { body }));
    return moved;
  }

  /** Ends the edit under way, if any. */
  endEdit() {
    const { edit } = this;
    this.edit = null;
    if (edit) this.commit(edit);
  }

  /** From the keyboard: the edit ends and the list has the keyboard again. @param {Cx} cx @param {boolean} [keep] */
  finish(cx, keep = true) {
    const { edit } = this;
    if (!edit) return;
    this.edit = null;
    this.commit(edit, keep);
    this.handle.focus();
    this.saveIn(0, cx);
    cx.notify();
  }

  /** The keyboard went elsewhere. Pressed in this panel, the row under the pointer must not move before its click. @param {Spot} spot @param {Cx} cx */
  leave(spot, cx) {
    if (this.edit !== spot) return;
    this.leaving = spot;
    if (!this.pressed) this.left(cx);
  }

  /** @param {Cx} cx */
  left(cx) {
    const { leaving } = this;
    this.leaving = null;
    if (!leaving || this.edit !== leaving) return;
    this.edit = null;
    this.commit(leaving);
    this.saveIn(0, cx);
    cx.notify();
  }

  /** @param {string} name @param {Cx} cx */
  format(name, cx) {
    const { edit } = this;
    if (!edit || edit.kind === "title") return;
    applyEdit(edit, FORMATS[name](edit.state.value(), edit.state.selected_range()));
    edit.state.focus();
    this.typed(edit, cx);
  }

  /* ---------- steps ---------- */

  /** @param {string} id @param {number} at @param {Cx} cx */
  tickStep(id, at, cx) {
    const item = this.item(id);
    if (item) this.change(items.patch(this.data, id, { body: md.tickStep(item.body, at) }), cx);
  }

  /** A new step under the one at `after`, or at the note's end. @param {string} id @param {number | null} after @param {Cx} cx */
  addStep(id, after, cx) {
    if (this.edit) {
      const moved = this.commit(this.edit);
      after = after === null ? null : moved(after);
      this.edit = null;
    }
    const item = this.item(id);
    if (!item || !this.store.writable) return;
    const { body, at } = md.addStep(item.body, after ?? md.stepsOf(item.body).at(-1)?.at ?? null);
    // Not saved: an empty step isn't one yet.
    this.store.change(items.patch(this.data, id, { body }));
    this.write("step", id, at, cx, 0);
  }

  /* ---------- the due ---------- */

  /** @param {string} id @param {string | null} value */
  withDue(id, value) {
    const item = this.item(id);
    if (!item || item.due === value) return this.data;
    return items.patch(this.data, id, { due: value, told: toldFor(value, Date.now(), this.lead()) });
  }

  /** @param {string} id @param {Cx} cx @param {boolean} [up] */
  openCal(id, cx, up = false) {
    const item = this.item(id);
    if (!item || !this.store.writable) return;
    this.endEdit();
    const time = InputState.new({ value: due.timeOf(item.due), placeholder: "--:--" });
    this.fields.add(time);
    time.on("change", (_e, cx) => { if (this.cal) { this.cal.wrong = false; cx.notify(); } });
    time.on("focus", (_e, cx) => { this.inTime = true; cx.notify(); });
    time.on("blur", (_e, cx) => { this.inTime = false; cx.notify(); });
    time.on("submit", (_e, cx) => this.submitTime(cx));
    this.cal = { id, day: item.due?.slice(0, 10) ?? due.dayOf(new Date()), was: item.due, wrong: false, up, time };
    this.inTime = false;
    cx.notify();
    cx.timer.after(30, cx => { if (this.cal) this.calHandle.focus(); cx.notify(); });
  }

  /** The due with the time as typed; a time alone is for today, a wrong one changes nothing. */
  calDue() {
    const { id, time } = /** @type {Cal} */ (this.cal), now = this.item(id)?.due ?? null, typed = due.parseTime(time.value()) ?? due.timeOf(now);
    if (now) return due.withTime(now.slice(0, 10), typed);
    return typed ? due.withTime(due.dayOf(new Date()), typed) : null;
  }

  /** @param {Cx} cx */
  submitTime(cx) {
    if (!this.cal) return;
    if (due.parseTime(this.cal.time.value()) === null) { this.cal.wrong = true; cx.notify(); return; }
    this.closeCal(true, cx);
    this.handle.focus();
  }

  /** @param {boolean} keep @param {Cx} cx */
  closeCal(keep, cx) {
    const { cal } = this;
    if (!cal) return;
    const value = keep ? this.calDue() : cal.was;
    this.cal = null;
    this.change(this.withDue(cal.id, value), cx);
    cx.notify();
  }

  /** A day is set at once; its time can follow. @param {string} day @param {Cx} cx */
  pickDay(day, cx) {
    const { cal } = this;
    if (!cal) return;
    cal.day = day;
    this.change(this.withDue(cal.id, due.withTime(day, due.parseTime(cal.time.value()) ?? "")), cx);
    cal.time.focus();
    cal.time.set_selected_range({ start: 0, end: cal.time.value().length });
    cx.notify();
  }

  /** @param {string} id @param {Cx} cx */
  clearDue(id, cx) {
    this.cal = null;
    this.change(this.withDue(id, null), cx);
    cx.notify();
  }

  /* ---------- deleting, moving ---------- */

  /**
   * The line that offers to take it back stands in the place of what went. What was deleted is held
   * here only: gone when the line goes.
   * @param {items.Data} next @param {Item[]} gone @param {{ list: string, row: string, text: string, moved?: boolean }} where @param {Cx} cx
   */
  offerUndo(next, gone, { list, row, text, moved = false }, cx) {
    const { key } = this, ids = gone.map(i => i.id), rows = this.stops.filter(s => !ids.includes(s));
    const after = this.stops.slice(this.stops.indexOf(row) + 1).find(s => rows.includes(s) && this.item(s)) ?? null;
    const back = this.open[key] ?? null;
    this.undo = { moved, items: gone, order: this.data.order, list, row, before: after, text, until: Date.now() + UNDO_MS, back: ids.includes(back ?? "") ? back : null };
    if (ids.includes(back ?? "")) this.open[key] = null;
    for (const id of ids) this.held.delete(id);
    this.change(next, cx);
    this.at = "undo";
    this.settleIn(UNDO_MS, cx);
  }

  /** @param {string} id @param {string} list @param {Cx} cx */
  removeOne(id, list, cx) {
    this.endEdit();
    const item = this.item(id);
    if (item && this.store.writable) this.offerUndo(items.remove(this.data, [id]), [item], { list, row: id, text: `Deleted “${item.title}”` }, cx);
  }

  /** @param {Cx} cx */
  clearDone(cx) {
    this.endEdit();
    const { key } = this, gone = this.data.items.filter(i => i.done && !items.doneToday(i, this.now) && items.belongs(i, key, this.isClosed));
    if (gone.length && this.store.writable) this.offerUndo(items.remove(this.data, gone.map(i => i.id)), gone, { list: key, row: "done", text: `Cleared ${gone.length} done` }, cx);
  }

  /** Tasks of a closed space, to the space in front or to Global. @param {Item[]} list @param {string} to @param {string} row @param {Cx} cx */
  takeOut(list, to, row, cx) {
    this.endEdit();
    list = list.map(i => /** @type {Item} */ (this.item(i.id)));
    if (!list.length || !this.store.writable) return;
    const name = to === GLOBAL ? "Global" : this.nameOf(to), text = `${list.length > 1 ? `${list.length} moved` : "Moved"} to ${name}`;
    this.offerUndo(items.takeOut(this.data, list.map(i => i.id), to), list, { list: /** @type {string} */ (list[0].home), row, text, moved: true }, cx);
  }

  /** @param {Cx} cx */
  takeBack(cx) {
    const { undo } = this;
    if (!undo || !this.store.writable) return;
    this.undo = null;
    this.change((undo.moved ? items.moveBack : items.restore)(this.data, undo.items, undo.order), cx);
    if (undo.back) this.open[this.key] = undo.back;
    this.at = undo.row;
    cx.notify();
  }

  /** @param {Item} item @param {"space" | "global"} where @param {Cx} cx */
  toggleShown(item, where, cx) {
    const space = this.front?.id ?? "";
    if (items.inGroup(item, this.isClosed)) this.takeOut([item], where === "global" ? GLOBAL : space, item.id, cx);
    else this.change(items.show(this.data, item.id, where, space, this.homeOf(item) !== null), cx);
  }

  /** @param {string} list @param {string} id @param {string | null} before @param {Cx} cx */
  moveRow(list, id, before, cx) {
    this.change(items.move(this.data, list, id, before, this.rows(list).left.map(i => i.id)), cx);
  }

  /** Whether a task stands in Done: one just ticked waits in the bucket it was in, one ticked today in the current list until tomorrow. @param {Item} item */
  downOf(item) { return this.held.get(item.id) ?? (item.done && !items.doneToday(item, this.now)); }

  /** @param {string} list */
  rows(list) {
    const stays = (/** @type {Item} */ i) => list === this.key && this.open[list] === i.id && !items.inGroup(i, this.isClosed);
    return items.rowsOf(this.data, list, { isClosed: this.isClosed, down: i => this.downOf(i), stays });
  }

  /* ---------- drag ---------- */

  /** @param {string} id @param {string} list @param {import("gpui-kit").MouseButtonEvent} e */
  press(id, list, e) {
    if (this.store.writable && !isSpot(this.edit, "title", id)) this.drag = { id, list, y: e.position.y, on: false, before: null, over: null, below: false };
  }

  /** @param {import("gpui-kit").MouseMoveEvent} e @param {Cx} cx */
  dragTo(e, cx) {
    const { drag } = this;
    if (!drag) return;
    if (e.pressed_button !== "left") { this.drag = null; cx.notify(); return; }
    if (drag.on || Math.abs(e.position.y - drag.y) < 6) return;
    drag.on = true;
    if (this.cal) this.closeCal(true, cx);
    if (this.edit) this.finish(cx);
    this.spot = null;
    cx.notify();
  }

  /** The pointer is over a row of the same list. @param {string} id @param {string | null} next the row under it @param {import("gpui-kit").MouseMoveEvent} e @param {Cx} cx */
  dragOver(id, next, e, cx) {
    const { drag } = this;
    if (!drag?.on) return;
    const below = e.position.y > topOf(e.bounds) + e.bounds.height / 2;
    if (drag.over === id && drag.below === below) return;
    Object.assign(drag, { over: id, below, before: below ? next : id });
    cx.notify();
  }

  /** @param {Cx} cx */
  release(cx) {
    this.pressed = false;
    const { drag } = this;
    this.drag = null;
    if (drag?.on) {
      this.dropped = Date.now();
      if (drag.over && drag.before !== drag.id && drag.over !== drag.id) this.moveRow(drag.list, drag.id, drag.before, cx);
      cx.notify();
    }
    // After the click this release makes.
    if (this.leaving) cx.timer.after(60, cx => this.left(cx));
  }

  /** The release of a drag is no click. */
  get justDropped() { return Date.now() - (this.dropped ?? 0) < 150; }

  /* ---------- drawing ---------- */

  /** Whether the keyboard, not the pointer, is on a row. @param {string} key */
  focusedOn(key) { return this.byKeys && this.at === key && !this.edit && !this.typing && !this.cal; }

  /** Too narrow for the labels of the open task. */
  get narrow() { return this.lastWidth < 330; }

  zoom() { return Number(settings()?.zoom) || 1; }

  /** How much of the window is left under the due's button when it was pressed. */
  roomUnder() {
    const view = globalThis.window?.viewport_size?.(), { calSpot } = this;
    return view && calSpot ? (view.height - topOf(calSpot) - calSpot.height) / this.zoom() : Infinity;
  }

  /** The step before or after the one being written; false when there is none. @param {number} by @param {Cx} cx @param {number} [caret] */
  besideStep(by, cx, caret = this.edit?.state.selected_range().start ?? 0) {
    const { edit } = this, steps = md.stepsOf(this.item(edit?.id ?? null)?.body ?? ""), to = steps[steps.findIndex(s => s.at === edit?.at) + by];
    if (!edit || !to) return false;
    this.write("step", edit.id, to.at, cx, caret);
    return true;
  }

  /** @param {string} id */
  nameOf(id) { return this.spaces.find(s => s.id === id)?.name || this.data.spaces[id]?.name || "Closed space"; }

  render(cx) {
    if (this.headless) return v_flex().id("kumi-notes-reminder").size_0();
    this.sync(cx);
    if (this.measured) this.lastWidth = Number(unzoom(this.measured));
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    this.stops = stopsOf(this);
    if (this.at === null || !this.stops.includes(this.at)) this.at = this.opened?.id ?? this.stops[0] ?? null;
    return drawPanel(this, t).key_context("KumiNotes").track_focus(this.handle)
      .on_action("kumi-notes.rename", (_e, cx) => { if (this.item(this.at) && !this.edit) this.write("title", /** @type {string} */ (this.at), 0, cx); })
      .on_key_down((e, cx) => { if (handleKey(this, e, cx)) { cx.stop_propagation(); cx.notify(); } })
      .on_mouse_down("left", () => { this.pressed = true; this.byKeys = false; })
      .on_window_mouse_up("left", (_e, cx) => { if (this.pressed || this.drag) this.release(cx); })
      .on_size_change((size, cx) => { if (size.width !== this.measured) { this.measured = size.width; cx.notify(); } });
  }
}
