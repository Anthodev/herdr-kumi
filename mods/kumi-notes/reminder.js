// The block nobody sees: it reminds, and takes away the tasks done long ago. A side panel that was never shown isn't started, so this copy
// stands among the 0 px blocks of the work area, which always show.
import { checking, layout, layoutOptions, machines, nextCommand, notify, run, setShared, spaces } from "herdr";
import { diskFor } from "./disk.js";
import { closedOf, expire, remember } from "./items.js";
import { daysKept } from "./notes-keep.js";
import { openCommands, targetOf } from "./open-panel.js";
import { check, leadOf } from "./remind.js";
import { Store } from "./store.js";

/** What the panel must show: `{ n, id, list }`, `n` the time it was asked. */
export const SHOW = "kumi.notes.show";
/** The task each panel is writing in, by the panel's uid: it doesn't go for having been done long ago. Every copy shares this module. @type {Map<string, string>} */
export const writing = new Map();
const EVERY = 20000, ON_SCREEN = 20000, SETTLED = 400;

/** A task's name in the data stands in for a space that isn't known yet. @param {import("./items.js").Data} data */
const namesOf = data => (/** @type {string} */ id) => spaces().find(s => s.id === id)?.name || data.spaces[id]?.name || "A closed space";

export class Reminder {
  /** @param {string} uid */
  constructor(uid) { this.store = new Store(diskFor(uid)); }

  /** @param {import("gpui-kit").AsyncContext} cx */
  start(cx) {
    if (checking()) return;
    cx.timer.every(EVERY, cx => { cx.spawn(() => this.look()); });
    cx.spawn(async cx => {
      // The spaces' names come with this computer's layout; without it for long, go on.
      for (let i = 0; i < 20 && machines().find(m => m.name === null)?.layout !== "ready"; i++) await cx.sleep(500);
      await this.look();
    });
    cx.spawn(async cx => {
      for (;;) await this.command(await nextCommand(), cx);
    });
  }

  /** The wall clock is read each time: after a sleep, what went by is told at the first look. */
  async look() {
    const { notes_reminder: before, notes_keep_done: keep } = layoutOptions(), lead = leadOf(before), days = daysKept(keep);
    const notices = await this.store.transact(data => {
      const known = expire(remember(data, spaces()), new Date(), days, [...writing.values()]);
      const found = check(known, new Date(), lead, { isClosed: closedOf(known, spaces(), machines()), nameOf: namesOf(known) });
      if (found) return found;
      return known === data ? null : { data: known, result: [] };
    });
    for (const { title, body, item, list } of notices ?? []) {
      notify({ title, body, level: "info", timeout: ON_SCREEN, action: { name: item ? `kumi-notes.show:${item}` : `kumi-notes.list:${list}` } });
    }
  }

  /** @param {string} command "show:<task>" or "list:<list>", from a click on a notification @param {import("gpui-kit").AsyncContext} cx */
  async command(command, cx) {
    if (!/^(show|list):/.test(command)) return;
    await this.store.load();
    const { data } = this.store, to = targetOf(data, command, spaces(), closedOf(data, spaces(), machines()));
    if (to.list === null) notify({ title: to.away === null ? "This task no longer exists" : `“${to.away}” isn't available now`, level: "info" });
    else await this.show(to.id, to.list, cx);
  }

  /** @param {string | null} id @param {string} list @param {import("gpui-kit").AsyncContext} cx */
  async show(id, list, cx) {
    const space = spaces().find(s => s.id === list);
    if (space && !space.active) {
      run("space.select", { id: list });
      // kumi-tabs puts the space's own panels back first; what opens after that stays.
      await cx.sleep(SETTLED);
    }
    setShared(SHOW, { n: Date.now(), id, list });
    for (const { name, args } of openCommands(layout())) run(name, args);
  }
}
