// mods/kumi-notes/items.js: the lists, their order, closed spaces, and what the actions do.
process.env.TZ = "Europe/Paris";
import assert from "node:assert/strict";
import test from "node:test";
import * as items from "../mods/kumi-notes/items.js";

const NOW = new Date(2026, 11, 24, 14, 30);
const item = (id, home, more = {}) => ({ id, title: id, body: "", home, global: home === null, done: false, doneAt: null, due: null, told: null, ...more });
const dataOf = (list, order = {}, spaces = {}) => ({ v: 1, items: list, order, spaces });
const open = () => false;
const ids = rows => rows.map(i => i.id);

test("a task goes on top of the list it is added to", () => {
  let data = items.add(items.empty(), "s1", "  Une   tâche\n longue ", "a");
  data = items.add(data, "s1", "b", "b");
  data = items.add(data, "global", "c", "c");
  assert.equal(data.items[0].title, "Une tâche longue");
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: open }).left), ["b", "a"]);
  assert.deepEqual(ids(items.rowsOf(data, "global", { isClosed: open }).left), ["c"]);
  assert.deepEqual(data.order, { s1: ["b", "a"], global: ["c"] });
  const long = `${"x".repeat(199)}😀 fin`, [, , , cut] = items.add(data, "s1", long, "d").items;
  assert.deepEqual([cut.title, cut.body], ["x".repeat(199), long], "all of a long text is in the note, and no character is halved");
});

test("ticking sends a task to Done and back to its place", () => {
  let data = dataOf([item("a", "s1"), item("b", "s1"), item("c", "s1", { done: true, doneAt: 5 })], { s1: ["a", "b", "c"] });
  data = items.tick(data, "a", 9);
  let rows = items.rowsOf(data, "s1", { isClosed: open });
  assert.deepEqual([ids(rows.left), ids(rows.done)], [["b"], ["a", "c"]], "the last ticked first");
  data = items.tick(data, "a", 10);
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: open }).left), ["a", "b"]);
  // Just ticked, it waits where it was.
  data = items.tick(data, "a", 11);
  rows = items.rowsOf(data, "s1", { isClosed: open, down: i => i.done && i.id !== "a" });
  assert.deepEqual(ids(rows.left), ["a", "b"]);
});

test("done today stays in the list until tomorrow, then stands in Done", () => {
  const at = (day, hour = 9) => new Date(2026, 11, day, hour).getTime();
  let data = dataOf([
    item("a", "s1"),
    item("t", "s1", { done: true, doneAt: at(24, 0) }),
    item("y", "s1", { done: true, doneAt: at(23, 23) }),
    item("n", "s1", { done: true, doneAt: null }),
  ], { s1: ["a", "t", "y", "n"] });
  let rows = items.rowsOf(data, "s1", { isClosed: open, now: NOW });
  assert.deepEqual([ids(rows.left), ids(rows.done)], [["a", "t"], ["y", "n"]], "today's stays in its place, yesterday's and an undated one stand in Done, each once");
  rows = items.rowsOf(data, "s1", { isClosed: open, now: new Date(2026, 11, 25, 0, 0) });
  assert.deepEqual([ids(rows.left), ids(rows.done)], [["a"], ["t", "y", "n"]], "at the change of local day, today's joins Done, newest first");
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: open }).done), ["t", "y", "n"], "without a present, done is done");
  const closed = id => id === "s1";
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: closed, now: NOW }).left), ["a", "t"], "a closed space's group keeps the same rule");
  data = items.tick(data, "a", NOW.getTime());
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: open, now: NOW }).left), ["a", "t"], "just ticked today: ticked, and where it was");
  data = items.tick(data, "t", NOW.getTime());
  assert.deepEqual([ids(items.rowsOf(data, "s1", { isClosed: open, now: NOW }).left), ids(items.rowsOf(data, "s1", { isClosed: open, now: NOW }).done)], [["a", "t"], ["y", "n"]], "unticked today: back among the tasks left, in its place");
});

test("a task shown twice is one task, and is always shown somewhere", () => {
  let data = dataOf([item("a", "s1"), item("b", null)], { s1: ["a"], global: ["b"] });
  data = items.show(data, "a", "global", "s1", true);
  assert.deepEqual(ids(items.rowsOf(data, "global", { isClosed: open }).left), ["a", "b"]);
  assert.deepEqual(ids(items.rowsOf(data, "s1", { isClosed: open }).left), ["a"]);
  data = items.show(data, "a", "space", "s1", true);
  assert.equal(data.items[0].home, null);
  assert.equal(items.isLocked(data.items[0], false, "global"), true);
  assert.equal(items.show(data, "a", "global", "s1", false), data, "the last one can't be turned off");
  data = items.show(data, "a", "space", "s2", false);
  assert.equal(data.items[0].home, "s2");
});

test("each list has its own order, and a task done keeps its place in it", () => {
  let data = dataOf([item("a", "s1", { global: true }), item("b", "s1"), item("c", "s1"), item("d", null)], { s1: ["a", "b", "c"], global: ["d", "a"] });
  data = items.move(data, "s1", "c", "a", ["a", "b", "c"]);
  assert.deepEqual(data.order.s1, ["c", "a", "b"]);
  assert.deepEqual(data.order.global, ["d", "a"]);
  data = items.tick(data, "b", 1);
  data = items.move(data, "s1", "c", null, ["c", "a"]);
  assert.deepEqual(data.order.s1, ["a", "c", "b"], "last of the tasks left");
});

test("a deletion leaves nothing behind, and Undo puts it back where it was", () => {
  const data = dataOf([item("a", "s1"), item("b", "s1", { global: true }), item("c", "s1")], { s1: ["a", "b", "c"], global: ["b"] });
  const less = items.remove(data, ["b"]);
  assert.doesNotMatch(items.serialize(less), /"b"/);
  const other = items.add(less, "s1", "n", "n");
  const back = items.restore(other, [data.items[1]], data.order);
  assert.deepEqual(back.order.s1, ["n", "a", "b", "c"]);
  assert.deepEqual(back.order.global, ["b"]);
  assert.equal(back.items.length, 4);
});

test("a space is closed only when its machine says so", () => {
  const data = dataOf([item("a", "s1"), item("r", "vps/s2")], {}, { s1: { name: "Vitrine", folder: "/x", machine: null }, "vps/s2": { name: "Loin", folder: "/y", machine: "vps" } });
  const closed = (spaces, machines) => ["s1", "vps/s2"].filter(items.closedOf(data, spaces, machines));
  const here = layout => ({ name: null, layout }), vps = layout => ({ name: "vps", layout });
  assert.deepEqual(closed([], [here("loading"), vps("loading")]), [], "at the start nothing is known");
  assert.deepEqual(closed([], []), []);
  assert.deepEqual(closed([{ id: "s1" }], [here("ready"), vps("unavailable")]), [], "offline isn't closed");
  assert.deepEqual(closed([], [here("ready"), vps("unavailable")]), ["s1"]);
  assert.deepEqual(closed([], [here("ready"), vps("ready")]), ["s1", "vps/s2"]);
  assert.deepEqual(closed([], [here("ready")]), ["s1", "vps/s2"], "a machine removed from Herdr will never answer");
  assert.deepEqual(closed([], [here("loading")]), []);
});

test("a closed space's tasks wait in Global, in a group", () => {
  const data = dataOf([item("a", "s1"), item("b", "s1", { global: true }), item("c", "s1", { done: true, doneAt: 1 })]);
  const isClosed = id => id === "s1";
  assert.deepEqual(items.closedGroups(data, isClosed), ["s1"]);
  const group = items.rowsOf(data, "s1", { isClosed });
  assert.deepEqual([ids(group.left), ids(group.done)], [["a"], ["c"]]);
  assert.deepEqual(ids(items.rowsOf(data, "global", { isClosed }).left), ["b"], "shown in Global too: a plain task there");
  assert.equal(items.tally(data, "global", isClosed, NOW).left, 1, "the group doesn't count");
  assert.equal(items.serialize(data), items.serialize(dataOf(data.items)), "showing changes nothing in the file");
  const moved = items.takeOut(data, ["a", "c"], "s2");
  assert.deepEqual(items.closedGroups(moved, isClosed), []);
  assert.deepEqual(moved.order.s2, ["a", "c"]);
  const back = items.restore(moved, [data.items[0], data.items[2]], data.order);
  assert.equal(back.items.find(i => i.id === "a").home, "s1");
  assert.equal(items.takeOut(data, ["a"], "global").items[0].home, "s1", "it goes back to its space if that returns");
});

test("a list says what is left and whether something is late", () => {
  const data = dataOf([item("a", "s1", { due: "2026-12-23" }), item("b", "s1"), item("c", "s1", { done: true, due: "2026-01-01" })]);
  assert.deepEqual(items.tally(data, "s1", open, NOW), { left: 2, late: true });
  assert.deepEqual(items.tally(items.tick(data, "a", 1), "s1", open, NOW), { left: 1, late: false });
});

test("names and folders are kept for the spaces that hold tasks only", () => {
  const data = dataOf([item("a", "s1")]), spaces = [{ id: "s1", name: "Atelier", folder: "/x", machine: null }, { id: "s2", name: "Autre", folder: "/y", machine: null }];
  const known = items.remember(data, spaces);
  assert.deepEqual(known.spaces, { s1: { name: "Atelier", folder: "/x", machine: null } });
  assert.equal(items.remember(known, spaces), known);
  assert.equal(items.remember(known, []), known, "an absent space keeps its name");
  assert.deepEqual(items.tidy(items.remove(known, ["a"])).spaces, {});
});

test("the file is read back as it was written", () => {
  const data = dataOf([item("a", "s1", { due: "2026-12-25T09:00", told: { due: "2026-12-25T09:00", at: true }, body: "é\n- [ ] x" })], { s1: ["a", "gone"] });
  const text = items.serialize(data), read = items.parse(text);
  assert.deepEqual(read.data.items, data.items);
  assert.deepEqual(read.data.order, { s1: ["a"] });
  assert.match(text, /\n {2}"items"/, "indented");
});

test("a file someone wrote by hand is read when it can be", () => {
  const read = items.parse(JSON.stringify({ v: 1, items: [{ id: "a", title: "x" }, { id: "a", title: "y", home: "s", extra: 1 }], mine: true })).data;
  assert.deepEqual(read.items.map(i => [i.id, i.global, i.home]), [["a", true, null], ["a-2", false, "s"]]);
  assert.equal(read.items[1].extra, 1);
  assert.equal(JSON.parse(items.serialize(read)).mine, true, "what isn't ours stays");
});

test("what can't be read says why", () => {
  assert.equal(items.parse('{"v":2,"items":[]}').newer, true);
  for (const text of ["", "{", "[]", "null", '{"v":1}', '{"v":1,"items":{}}']) assert.equal(typeof items.parse(text).wrong, "string", text);
});

test("a wrong field is mended or left out, never its task", () => {
  const read = (raw, more = {}) => items.parse(JSON.stringify({ v: 1, items: [raw], ...more }));
  const cases = [[{ due: "2026-12-24 14:30" }, { due: "2026-12-24T14:30" }], [{ due: "demain" }, { due: null }], [{ done: "yes" }, { done: false }], [{ title: 42 }, { title: "42" }],
    [{ body: ["a", "b"] }, { body: '["a","b"]' }], [{ home: 7 }, { home: null, global: true }], [{ doneAt: "hier" }, { doneAt: null }], [{ told: "yes" }, { told: null }], [{ id: 5 }, { id: "5" }], [{ id: undefined }, { id: "task-1" }]];
  for (const [wrong, mended] of cases) {
    const { data, mended: was } = read({ id: "a", title: "Titre", body: "texte", home: "s1", ...wrong });
    assert.equal(was, true, JSON.stringify(wrong));
    assert.deepEqual(data.items[0], { ...item("a", "s1"), title: "Titre", body: "texte", ...mended }, JSON.stringify(wrong));
  }
  assert.deepEqual(["Acheter du pain", null].map(raw => read(raw).data.items.map(i => i.title)), [["Acheter du pain"], []]);
  const lists = read({ id: "a", home: "s1" }, { order: { s1: ["a"], x: 1 }, spaces: { s1: { name: "Atelier" }, y: 2 } });
  assert.deepEqual([lists.mended, lists.data.order, Object.keys(lists.data.spaces)], [true, { s1: ["a"] }, ["s1"]]);
  assert.equal(items.parse('{"items":[]}').mended, true);
  assert.equal(read({ id: "a" }).mended, false, "what is absent isn't wrong");
  assert.equal(items.parse(`\ufeff${items.serialize(items.empty())}`).mended, false, "nor what some editors put first");
});

/* ---------- done tasks go away ---------- */

const HOUR = 3600000, DAY = 24 * HOUR, AT = NOW.getTime();
const gone = (list, days = 7, busy = []) => {
  const data = dataOf(list), kept = ids(items.expire(data, NOW, days, busy).items);
  return ids(list).filter(id => !kept.includes(id));
};
const doneAt = (id, at, more = {}) => item(id, "s1", { done: true, doneAt: at, ...more });

test("a done task goes once its time is over, at each choice; a task left never does", () => {
  for (const days of [7, 14, 21, 30]) {
    const limit = AT - days * DAY;
    assert.deepEqual(gone([doneAt("before", limit), doneAt("after", limit - 1), item("left", "s1", { due: "2001-01-01", doneAt: 1e12 })], days), ["after"], String(days));
  }
  assert.deepEqual(gone([doneAt("a", AT - 20 * DAY)], 30), []);
  assert.deepEqual(gone([doneAt("a", AT - 20 * DAY)], 14), ["a"], "the option shortened counts at once");
  assert.deepEqual(gone([doneAt("closed", AT - 9 * DAY, { home: "old" }), doneAt("global", AT - 9 * DAY, { home: null, global: true })]), ["closed", "global"]);
  assert.deepEqual(gone([doneAt("a", AT - 9 * DAY)], 7, ["a"]), [], "being written");
  assert.deepEqual(gone([doneAt("a", AT - 900 * DAY)], Infinity), [], "no delay known");
});

test("a task taken back keeps no moment: done again by hand, it starts counting now", () => {
  const back = items.tick(dataOf([doneAt("a", AT - 30 * DAY)]), "a", AT);
  assert.deepEqual([back.items[0].done, back.items[0].doneAt], [false, null]);
  const read = items.parse(items.serialize(dataOf([item("a", "s1", { doneAt: AT - 30 * DAY })])));
  assert.equal(read.data.items[0].doneAt, null);
});

test("a week is a week over a clock change", () => {
  const after = new Date(2026, 3, 1, 9, 0), at = new Date(2026, 2, 25, 9, 0).getTime();
  assert.equal(after.getTime() - at, 7 * DAY - HOUR);
  assert.equal(items.expire(dataOf([doneAt("a", at)]), after, 7).items.length, 1);
  assert.equal(items.expire(dataOf([doneAt("a", at - 1)]), after, 7).items.length, 0);
});

test("done at no usable moment: it starts counting now", () => {
  const data = dataOf([doneAt("a", null), doneAt("b", 0), doneAt("c", -5), doneAt("d", 1798000000), doneAt("future", AT + DAY)]);
  const next = items.expire(data, NOW, 7);
  assert.deepEqual(next.items.map(i => i.doneAt), [AT, AT, AT, AT, AT + DAY]);
  assert.equal(items.expire(next, NOW, 7), next, "nothing more to write");
  assert.equal(items.expire(dataOf([]), NOW, 7).items.length, 0);
});

test("what goes leaves the order and the spaces too", () => {
  const data = dataOf([item("a", "s1"), doneAt("b", AT - 9 * DAY, { home: "old" })], { s1: ["a"], old: ["b"] }, { s1: { name: "A", folder: "", machine: null }, old: { name: "V", folder: "", machine: null } });
  const next = items.expire(data, NOW, 7);
  assert.deepEqual([next.order, Object.keys(next.spaces)], [{ s1: ["a"] }, ["s1"]]);
});

test("past 500 tasks the oldest done ones go before their time, never one that is left", () => {
  const left = n => Array.from({ length: n }, (_, i) => item(`l${i}`, i % 2 ? "s1" : "old"));
  const done = (n, at = i => AT - 2 * HOUR - i * 60000) => Array.from({ length: n }, (_, i) => doneAt(`d${i}`, at(i), { home: i % 2 ? "s1" : "old" }));
  assert.deepEqual(gone([...left(400), ...done(100)]), [], "500");
  assert.deepEqual(gone([...left(400), ...done(101)]), ["d100"], "501: the oldest");
  assert.deepEqual(gone([...done(300), ...left(400)]).length, 200, "many over");
  assert.deepEqual(gone([...left(600), ...done(3)]), ["d0", "d1", "d2"]);
  assert.deepEqual(gone(left(600)), [], "all left");
  assert.deepEqual(gone([...left(500), doneAt("now", AT - HOUR + 1), doneAt("hour", AT - HOUR), doneAt("future", AT + DAY)]), ["hour"], "ticked just now: it can still be taken back");
  assert.deepEqual(gone([...left(499), doneAt("a", AT - 2 * HOUR), doneAt("b", AT - 2 * HOUR), doneAt("c", AT - 2 * HOUR)]), ["a", "b"], "at the same moment, the first in the file");
  assert.deepEqual(gone([...left(499), doneAt("late", AT - 9 * DAY), doneAt("b", AT - 2 * HOUR)]), ["late"], "the delay first, then the cap");
  assert.deepEqual(gone([...left(500), ...done(2)], 7, "d1"), ["d0"]);
});
