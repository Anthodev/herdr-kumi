// mods/kumi-notes/remind.js: each reminder once, on a clock of the test's.
process.env.TZ = "Europe/Paris";
import assert from "node:assert/strict";
import test from "node:test";
import { check, leadOf, toldFor } from "../mods/kumi-notes/remind.js";
import { Store } from "../mods/kumi-notes/store.js";
import * as items from "../mods/kumi-notes/items.js";

const at = (h, m, s = 0, day = 24) => new Date(2026, 11, day, h, m, s);
const SPACES = { isClosed: id => id === "old", nameOf: id => ({ s1: "Atelier", old: "Vitrine" })[id] };
function dataOf(...list) {
  return { ...items.empty(), items: list.map((more, i) => ({ id: `t${i}`, title: `Tâche ${i}`, body: "", home: "s1", global: false, done: false, doneAt: null, due: null, told: null, ...more })) };
}
const ask = (data, now, lead = 0) => check(data, now, lead, SPACES);

test("at the time, once", () => {
  const data = dataOf({ due: "2026-12-24T14:30" }, { due: "2026-12-24" }, {}, { due: "2026-12-24T14:30", done: true });
  assert.equal(ask(data, at(14, 29, 59)), null);
  const { result, data: next } = ask(data, at(14, 30, 12));
  assert.deepEqual(result, [{ title: "Tâche 0", body: "Due now · Atelier", item: "t0", list: "s1" }]);
  assert.equal(ask(next, at(14, 30, 32)), null);
  assert.equal(ask(next, at(18, 0)), null);
});

test("before the time, then at the time", () => {
  let data = dataOf({ due: "2026-12-24T14:30", home: null, global: true });
  assert.equal(ask(data, at(14, 14, 50), 15), null);
  let found = ask(data, at(14, 15, 5), 15);
  assert.deepEqual(found.result.map(n => n.body), ["Due in 15 min · Global"]);
  data = found.data;
  assert.equal(ask(data, at(14, 20), 15), null);
  found = ask(data, at(14, 30), 15);
  assert.deepEqual(found.result.map(n => n.body), ["Due now · Global"]);
  assert.equal(ask(found.data, at(14, 31), 15), null);
  assert.deepEqual(ask(dataOf({ due: "2026-12-25T09:00" }), at(9, 0), 1440).result[0].body, "Due in 1 day · Atelier");
});

test("the option changed counts at once for every due ahead", () => {
  const data = dataOf({ due: "2026-12-24T14:30" });
  const first = ask(data, at(13, 30, 1), 60);
  assert.equal(first.result.length, 1);
  assert.equal(ask(first.data, at(13, 40), 1440), null, "told closer already");
  assert.equal(ask(first.data, at(14, 20, 0), 10).result[0].body, "Due in 10 min · Atelier");
  assert.equal(ask(first.data, at(14, 20), 0), null, "off");
});

test("a due set in the past isn't told; one set closer than the reminder gets the one at the time", () => {
  const now = at(14, 0).getTime();
  const past = "2026-12-24T09:00", close = "2026-12-24T14:10";
  assert.equal(ask(dataOf({ due: past, told: toldFor(past, now, 15) }), at(14, 1), 15), null);
  const data = dataOf({ due: close, told: toldFor(close, now, 15) });
  assert.equal(ask(data, at(14, 1), 15), null);
  assert.equal(ask(data, at(14, 10), 15).result[0].body, "Due now · Atelier");
  assert.equal(toldFor("2026-12-24T18:00", now, 15), null);
  assert.equal(toldFor("2026-12-25", now, 15), null);
});

test("another due is told again", () => {
  const { data } = ask(dataOf({ due: "2026-12-24T14:30" }), at(14, 30));
  const moved = items.patch(data, "t0", { due: "2026-12-24T15:00", told: null });
  assert.equal(ask(moved, at(15, 0)).result.length, 1);
});

test("after a sleep or a closed Herdr: one notification, naming the task or counting them", () => {
  const late = ask(dataOf({ due: "2026-12-24T09:00" }), at(11, 0), 15);
  assert.deepEqual(late.result.map(n => [n.title, n.body, n.item]), [["Tâche 0", "Due 2 h ago · Atelier", "t0"]]);
  const old = ask(dataOf({ due: "2026-12-21T09:00" }), at(11, 0));
  assert.equal(old.result[0].body, "Was due Mon 21 Dec, 9:00 · Atelier");
  const several = ask(dataOf({ due: "2026-12-24T09:00" }, { due: "2026-12-23T09:00" }, { due: "2026-12-24T10:00" }, { due: "2026-12-24T11:00" }), at(11, 0));
  assert.deepEqual(several.result.map(n => [n.title, n.body, n.item, n.list]), [["Tâche 3", "Due now · Atelier", "t3", "s1"], ["3 tasks are late", "Tâche 0, Tâche 1, Tâche 2", null, "s1"]]);
  assert.equal(ask(several.data, at(11, 1)), null);
  const many = ask(dataOf(...Array.from({ length: 7 }, () => ({ due: "2026-12-24T09:00" }))), at(11, 0));
  assert.match(many.result[0].body, /Tâche 4, 2 more$/);
});

test("a closed space's task is found in Global", () => {
  assert.deepEqual(ask(dataOf({ due: "2026-12-24T14:30", home: "old" }), at(14, 30)).result, [{ title: "Tâche 0", body: "Due now · Vitrine", item: "t0", list: "global" }]);
});

test("a clock change moves no reminder", () => {
  const data = dataOf({ due: "2026-03-29T09:00" });
  assert.equal(ask(data, new Date(2026, 2, 28, 9, 5), 1440).result[0].body, "Due in 22 h 55 min · Atelier");
  assert.equal(ask(data, new Date(2026, 2, 29, 9, 0)).result[0].body, "Due now · Atelier");
});

test("the option as the layout gives it", () => {
  for (const [option, lead] of [["off", 0], ["15", 15], ["1440", 1440], [undefined, 0], ["x", 0]]) assert.equal(leadOf(option), lead);
});

test("two windows and a restart: told once", async () => {
  let text = items.serialize(dataOf({ due: "2026-12-24T14:30" }));
  const io = { seen: { text: null }, read: async () => text, tell: () => {}, setAside: async () => null, write: async (next, expected) => { await null; if (text !== expected) throw new Error("changed"); text = next; } };
  const window = async now => (await new Store(io).transact(data => ask(data, now))) ?? [];
  const both = await Promise.all([window(at(14, 30, 1)), window(at(14, 30, 1))]);
  assert.equal(both.flat().length, 1);
  assert.deepEqual(await window(at(14, 30, 40)), [], "after a restart");
  // Not written: not told.
  text = items.serialize(dataOf({ due: "2026-12-24T14:30" }));
  io.write = async () => { throw new Error("disk full"); };
  assert.deepEqual(await window(at(14, 31)), []);
});
