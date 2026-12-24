// mods/kumi-notes/store.js: several copies on one file, which is never overwritten blindly.
import assert from "node:assert/strict";
import test from "node:test";
import { LIMIT, Store, bytesOf, merge } from "../mods/kumi-notes/store.js";
import * as items from "../mods/kumi-notes/items.js";

/** A disk in memory, as Herdr's: a write is refused when the file isn't what is expected. */
function disk(text = null) {
  const d = { text, aside: [], told: [], writes: 0, fail: null, stuck: false, before: null };
  d.io = {
    async read() {
      if (d.unreadable) throw d.unreadable;
      return d.text;
    },
    async write(next, expected) {
      const before = d.before;
      d.before = null;
      await before?.();
      if (d.fail) throw new Error(d.fail);
      if (d.text !== expected) throw new Error("`herdr.writeTextFile`: The file changed outside Herdr.");
      d.text = next;
      d.writes++;
    },
    async setAside(was, kind) {
      if (d.stuck) throw new Error("denied");
      if (d.aside.includes(was)) return null;
      d.aside.push(was);
      if (was === null) d.text = d.unreadable = null;
      return `notes.${kind}-1.json`;
    },
    seen: { text: null },
    tell: (what, name) => d.told.push(name ? `${what} ${name}` : what),
  };
  return d;
}
async function open(d) {
  const store = new Store(d.io);
  await store.load();
  return store;
}
const titles = d => JSON.parse(d.text).items.map(i => i.title).sort();
const add = (store, title, list = "s1") => store.change(items.add(store.data, list, title, title));

test("no file until there is something to keep, and nothing before the first read", async () => {
  const d = disk(), store = new Store(d.io);
  add(store, "a");
  assert.equal(store.data.items.length, 0, "not read yet");
  await store.load();
  assert.equal(await store.save(), true);
  assert.equal(d.text, null);
  add(store, "a");
  assert.equal(await store.save(), true);
  assert.deepEqual(titles(d), ["a"]);
  assert.deepEqual(d.told, ["written"]);
  await store.save();
  assert.equal(d.writes, 1, "the same text isn't written twice");
});

test("the last task deleted leaves an empty list, not the old file", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  await store.save();
  store.change(items.remove(store.data, ["a"]));
  await store.save();
  assert.deepEqual(titles(d), []);
});

test("two copies add at once: both tasks stay", async () => {
  const d = disk(), one = await open(d), two = await open(d);
  add(one, "a");
  add(two, "b");
  await one.save();
  assert.equal(await two.save(), true);
  assert.deepEqual(titles(d), ["a", "b"]);
  await one.load();
  assert.equal(one.data.items.length, 2);
  assert.deepEqual(one.data.order.s1.toSorted(), ["a", "b"]);
});

test("each copy's change to the same task stays", async () => {
  const d = disk(), one = await open(d);
  add(one, "a");
  await one.save();
  const two = await open(d);
  one.change(items.patch(one.data, "a", { due: "2026-12-25" }));
  two.change(items.patch(two.data, "a", { title: "A" }));
  await one.save();
  await two.save();
  const [a] = JSON.parse(d.text).items;
  assert.deepEqual([a.title, a.due], ["A", "2026-12-25"]);
});

test("a note written on both sides keeps both texts", () => {
  const base = items.add(items.empty(), "s1", "a", "a"), body = text => items.patch(base, "a", { body: text });
  const both = merge(base, body("mine"), body("theirs")).items[0].body;
  assert.match(both, /mine[^]*theirs/);
  const old = body("one"), more = items.patch(base, "a", { body: "one\ntwo" });
  assert.equal(merge(base, old, more).items[0].body, "one\ntwo", "one holds the other");
});

test("deleted here and changed there: it stays; deleted and unchanged: it goes", () => {
  const base = items.add(items.add(items.empty(), "s1", "a", "a"), "s1", "b", "b");
  const mine = items.remove(base, ["a", "b"]), theirs = items.patch(base, "a", { body: "new" });
  assert.deepEqual(merge(base, mine, theirs).items.map(i => i.id), ["a"]);
  assert.deepEqual(merge(base, theirs, mine).items.map(i => i.id), ["a"]);
});

test("what is typed during a write is still to write", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  d.before = () => { add(store, "b"); };
  assert.equal(await store.save(), false, "b came meanwhile");
  assert.deepEqual(titles(d), ["a"]);
  assert.equal(await store.save(), true);
  assert.deepEqual(titles(d), ["a", "b"]);
});

test("a file that can't be read is moved aside, once, before anything is written", async () => {
  const d = disk("{oops"), one = new Store(d.io), two = new Store(d.io);
  await Promise.all([one.load(), two.load()]);
  assert.deepEqual(d.aside, ["{oops"]);
  assert.equal(d.told.filter(x => x.startsWith("corrupt")).length, 1);
  add(one, "a");
  await one.save();
  assert.deepEqual(titles(d), ["a"]);
});

test("the file spoiled while the panel is open: what the panel holds is written again", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  await store.save();
  d.text = "spoiled";
  await store.load();
  assert.deepEqual(d.aside, ["spoiled"]);
  assert.equal(await store.save(), true);
  assert.deepEqual(titles(d), ["a"]);
});

test("a file that can't be moved aside, read or understood makes the panel read only", async () => {
  const stuck = disk("{oops");
  stuck.stuck = true;
  const newer = disk('{"v":2,"items":[{"id":"a"}],"more":1}'), denied = disk("x");
  denied.unreadable = new Error("permission denied");
  const big = disk("x");
  big.unreadable = { kind: "big" };
  for (const d of [stuck, newer, denied, big]) {
    const was = d.text, store = await open(d);
    assert.notEqual(store.locked, "");
    assert.equal(store.writable, false);
    await store.save();
    assert.equal(await store.transact(data => ({ data: items.add(data, "s1", "b", "b"), result: 1 })), null);
    assert.equal(d.text, was);
  }
  newer.text = '{"v":1,"items":[]}';
  const store = await open(newer);
  assert.equal(store.writable, true);
});

test("a failed write says so, keeps what is on screen, and is made up for later", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  d.fail = "No space left on device";
  assert.equal(await store.save(), false);
  assert.match(store.failed, /No space left/);
  assert.equal(store.data.items.length, 1);
  d.fail = null;
  assert.equal(await store.save(), true);
  assert.equal(store.failed, "");
});

test("past 900 KB a write is refused, unless it makes the file smaller", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  store.change(items.patch(store.data, "a", { body: "é".repeat(LIMIT / 2) }));
  assert.equal(await store.save(), false);
  assert.match(store.failed, /900 KB/);
  assert.equal(d.text, null);
  assert.equal(store.data.items[0].body.length, LIMIT / 2, "still on screen");
  const large = items.serialize({ ...store.data, items: [...store.data.items, { ...store.data.items[0], id: "b", body: "x".repeat(2000) }] });
  const full = disk(large), other = await open(full);
  other.change(items.remove(other.data, ["b"]));
  assert.equal(await other.save(), true);
  assert.equal(bytesOf("aé€😀"), 1 + 2 + 3 + 4);
});

test("a change to the latest data is made again when another copy wrote first", async () => {
  const d = disk(), one = await open(d);
  add(one, "a");
  await one.save();
  const two = await open(d);
  d.before = async () => { add(one, "b"); await one.save(); };
  const seen = await two.transact(data => ({ data: items.patch(data, "a", { title: "A" }), result: data.items.length }));
  assert.equal(seen, 2, "asked again with both");
  assert.deepEqual(titles(d), ["A", "b"]);
  assert.equal(await two.transact(() => null), null);
});

test("bytes that aren't text are moved aside, and the tasks written again", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  await store.save();
  d.unreadable = { kind: "text" };
  await store.load();
  assert.deepEqual([d.aside.length, store.pending], [1, true]);
  await store.save();
  assert.deepEqual(titles(d), ["a"]);
});

test("a reminder is still written in a file that is full for the person", async () => {
  const d = disk(), store = await open(d);
  add(store, "a");
  store.change(items.patch(store.data, "a", { body: "x".repeat(LIMIT - items.serialize(store.data).length) }));
  assert.equal(await store.save(), true);
  const { length } = d.text;
  assert.equal(await store.transact(data => ({ data: items.patch(data, "a", { told: { due: "2026-12-25T09:00", at: true } }), result: "told" })), "told");
  assert.ok(d.text.length > length && d.text.length > LIMIT);
  store.change(items.patch(store.data, "a", { title: "a longer one" }));
  assert.equal(await store.save(), false);
  assert.match(store.failed, /900 KB/);
});

test("a done task taken away by one copy stays when another unticked or changed it meanwhile", async () => {
  const at = new Date(2026, 11, 24, 12), old = { done: true, doneAt: at.getTime() - 9 * 86400000, title: "t", home: "s1" };
  const text = JSON.stringify({ v: 1, items: ["a", "b", "c", "d"].map(id => ({ id, ...old })) }), d = disk(text), block = await open(d), panel = await open(d);
  panel.change(items.patch(items.patch(items.patch(panel.data, "a", { done: false }), "b", { body: "new" }), "c", { told: { due: "x" } }));
  await block.transact(data => ({ data: items.expire(data, at, 7), result: 1 }));
  assert.deepEqual(JSON.parse(d.text).items, []);
  await panel.save();
  assert.deepEqual(JSON.parse(d.text).items.map(i => i.id), ["a", "b"], "a reminder alone is no change");
  // And the other way: what is unticked in the file is seen before anything goes.
  await block.transact(data => ({ data: items.expire(data, at, 7), result: 1 }));
  assert.deepEqual(JSON.parse(d.text).items.map(i => i.id), ["a"]);
});
