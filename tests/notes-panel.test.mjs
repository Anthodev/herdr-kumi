// mods/kumi-notes as Herdr runs it: the panel and the block that reminds, two copies of the mod on one
// file in memory, over a stand-in for Herdr. What is drawn is recorded, not looked at.
process.env.TZ = "Europe/Paris";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const NAMES = ["agents", "appHome", "checking", "home", "keys", "layout", "layoutOptions", "machines", "nextCommand", "notify", "openOverlay", "props",
  "readTextFile", "run", "setShared", "settings", "shared", "spaces", "theme", "writeTextFile"];
const calls = names => names.map(name => `export const ${name} = (...args) => globalThis.herdr.${name}(...args);`).join("\n");
const makes = names => names.map(name => `export const ${name} = { new: (...args) => globalThis.herdr.make("${name}", args), markdown: (...args) => globalThis.herdr.make("markdown", args), vertical: (...args) => globalThis.herdr.make("Scrollbar", args) };`).join("\n");
const MODULES = {
  herdr: calls(NAMES),
  "gpui-kit": `${calls(["div", "svg"])}\nexport class View {}\n${makes(["Background", "PathBuilder"])}`,
  "gpui-base": `${calls(["h_flex", "v_flex"])}\n${makes(["Input", "InputState", "Popup", "ScrollHandle", "Scrollbar", "TextView", "Textarea", "TextareaState"])}`,
  "fs/promises": calls(["exists", "readFile", "writeFile", "unlink", "readdir"]),
};
// Each start of Herdr loads the mod anew, and its copies share it: `?start=2` goes from main.js to what it imports.
registerHooks({ resolve(id, context, next) {
  if (Object.hasOwn(MODULES, id)) return { url: `data:text/javascript,${encodeURIComponent(MODULES[id])}`, shortCircuit: true };
  const found = next(id, context), start = /\?start=\d+$/.exec(context.parentURL ?? "")?.[0];
  return start && found.url.includes("/kumi-notes/") ? { ...found, url: found.url + start } : found;
} });
const items = await import("../mods/kumi-notes/items.js");
let starts = 0;

const FILE = "/app/kumi/notes/notes.json";
const NOW = new Date(2026, 11, 24, 14, 0, 0).getTime();

/** A text field: what it holds, who listens, and that it isn't used once released. */
class Field {
  constructor({ value = "" } = {}) { Object.assign(this, { text: value, range: { start: 0, end: 0 }, on_: {}, released: false }); }
  use() { assert.equal(this.released, false, "a released field is used"); }
  value() { this.use(); return this.text; }
  set_value(text) { this.use(); this.text = text; this.range = { start: text.length, end: text.length }; }
  selected_range() { this.use(); return this.range; }
  set_selected_range(range) { this.use(); this.range = range; }
  replace(text) { this.type(this.text.slice(0, this.range.start) + text + this.text.slice(this.range.end)); }
  set_auto_grow() {}
  on(name, act) { this.on_[name] = act; }
  say(name) { this.use(); this.on_[name]?.({}, this.cx); }
  focus() { this.use(); this.say("focus"); }
  release() { this.released = true; }
  /** As a person typing or pasting. */
  type(text) { this.set_value(text); this.say("change"); }
}

/** A Herdr with this file; `open()` starts a copy of the mod. */
async function herdr(t, text, { options = {}, spaces = [{ id: "s1", name: "Atelier", folder: "/x", machine: null, active: true }], machines = [{ name: null, layout: "ready" }] } = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const w = { files: new Map(text === null ? [] : [[FILE, text]]), shared: {}, notices: [], runs: [], fields: [], markdown: [], clicks: new Map(), tips: new Map(), options, spaces, machines, broken: null, commands: [], props: null };
  const element = () => {
    let id = "";
    const self = new Proxy(() => {}, { get: (_, name) => {
      if (name === "then") return undefined;
      if (name === "when") return (on, act) => { if (on) act(self); return self; };
      if (name === "hover") return act => { act(self); return self; };
      return (...args) => {
        if (name === "id") id = args[0];
        if (name === "on_click") w.clicks.set(id, args[0]);
        if (name === "tooltip") w.tips.set(id, args[0]);
        return self;
      };
    } });
    return self;
  };
  const make = (kind, args) => {
    if (kind === "InputState" || kind === "TextareaState") {
      const field = new Field(args[0]);
      field.cx = cx;
      w.fields.push(field);
      return field;
    }
    if (kind === "ScrollHandle") return { offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 300, height: 500 }), scroll_to_item() {} };
    if (kind === "markdown") w.markdown.push(args[1]);
    if (kind === "Input" || kind === "Textarea") args[0].use();
    return element();
  };
  const cx = {
    notify() {}, stop_propagation() {}, bind_keys() {}, open_url() {},
    focus_handle: () => ({ focus() {} }),
    spawn: act => { act(cx); }, sleep: ms => new Promise(resolve => { setTimeout(resolve, ms); }),
    timer: {
      after: (ms, act) => { const id = setTimeout(() => act(cx), ms); return { cancel: () => clearTimeout(id) }; },
      every: (ms, act) => { const id = setInterval(() => act(cx), ms); return { cancel: () => clearInterval(id) }; },
    },
  };
  const read = path => { if (w.broken) throw new Error(w.broken); return w.files.get(path) ?? null; };
  const bytes = text => new TextEncoder().encode(text);
  globalThis.localStorage = { kept: new Map(), getItem(k) { return this.kept.get(k) ?? null; }, setItem(k, v) { this.kept.set(k, v); }, removeItem(k) { this.kept.delete(k); } };
  globalThis.window = { paint_path: element, viewport_size: () => ({ width: 1600, height: 900 }) };
  globalThis.herdr = {
    make, div: element, svg: element, h_flex: element, v_flex: element,
    appHome: () => "/app", home: () => "/home", checking: () => false, keys: () => [], agents: () => [], layout: () => w.layout ?? { id: "root", children: [] },
    layoutOptions: () => w.options, machines: () => w.machines, spaces: () => w.spaces, props: () => w.props, settings: () => ({ zoom: 1, dark: true }),
    theme: () => new Proxy({}, { get: () => "#112233" }),
    nextCommand: () => new Promise(resolve => { w.commands.push(resolve); }),
    notify: notice => { w.notices.push(notice); }, run: (name, args) => { w.runs.push([name, args]); },
    shared: key => w.shared[key], setShared: (key, value) => { w.shared[key] = value; },
    readTextFile: async path => read(path),
    writeTextFile: async (path, next, expected) => {
      if ((w.files.get(path) ?? null) !== expected) throw new Error("The file changed outside Herdr");
      if (w.full) throw new Error("No space left on device");
      w.files.set(path, next);
    },
    exists: async path => w.files.has(path), readFile: async path => bytes(w.files.get(path)), unlink: async path => { w.files.delete(path); },
    writeFile: async (path, data) => { w.files.set(path, typeof data === "string" ? data : new TextDecoder().decode(data)); },
    readdir: async () => [...w.files.keys()].map(path => path.slice("/app/kumi/notes/".length)),
  };
  const { default: Notes } = await import(`../mods/kumi-notes/main.js?start=${++starts}`);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => { setImmediate(resolve); }); };
  const views = [];
  Object.assign(w, {
    async pass(ms) {
      for (let left = ms; left > 0; left -= 50) { t.mock.timers.tick(Math.min(50, left)); await settle(); for (const view of views) view.render(cx); }
      await settle();
    },
    /** @param {boolean} [headless] */
    async open(headless = false) {
      w.props = headless ? { headless: true } : null;
      const view = new Notes();
      view.init(null, cx);
      await settle();
      if (!headless) { views.push(view); await w.pass(100); }
      return view;
    },
    async command(name) { const [first] = w.commands; w.commands.shift(); first(name); await w.pass(600); },
    stored: () => JSON.parse(w.files.get(FILE)),
    aside: () => [...w.files.keys()].filter(path => path !== FILE),
    cx,
  });
  return w;
}
const item = (id, more = {}) => ({ id, title: id, body: "", home: "s1", global: false, done: false, doneAt: null, due: null, told: null, ...more });
const fileOf = (list, more = {}) => items.serialize({ v: 1, items: list, order: {}, spaces: { s1: { name: "Atelier", folder: "/x", machine: null } }, ...more });
const shown = view => view.data.items.map(i => i.id).sort();
const stored = w => w.stored().items.map(i => i.id).sort();

for (const first of ["the block that reminds", "the panel"]) {
  test(`a bad edit by hand while Herdr is open, ${first} looking first: the tasks stay, then a restore, an edit and a deletion hold`, async t => {
    const good = fileOf([item("a"), item("b")]), w = await herdr(t, good);
    // Both look every 20 s, in the order they started.
    let panel;
    if (first === "the panel") panel = await w.open();
    const block = await w.open(true);
    panel ??= await w.open();
    assert.ok(block);
    w.files.set(FILE, good.replace('"title": "a",', '"title": "a",,'));
    for (let i = 0; i < 8; i++) { await w.pass(5000); assert.deepEqual(shown(panel), ["a", "b"], "never blank"); }
    assert.deepEqual(stored(w), ["a", "b"], "what was on screen is in the file");
    assert.equal(w.aside().length, 1, "the bad one is kept, once");
    assert.equal(w.notices.length, 1);
    w.files.set(FILE, fileOf([item("a", { title: "mended", body: "by hand" }), item("b"), item("c")]));
    await w.pass(21000);
    assert.deepEqual(shown(panel), ["a", "b", "c"]);
    panel.write("note", "a", 0, w.cx, 0);
    panel.edit.state.type("written after");
    panel.finish(w.cx);
    await w.pass(1500);
    panel.removeOne("b", "s1", w.cx);
    await w.pass(1500);
    // The block that reminds writes too: a name of the space.
    w.spaces = [{ ...w.spaces[0], name: "Autre nom" }];
    await w.pass(45000);
    assert.deepEqual(stored(w), ["a", "c"], "what was deleted stays so");
    assert.deepEqual([w.stored().items[0].title, w.stored().items[0].body], ["mended", "written after"]);
    assert.deepEqual(shown(panel), ["a", "c"]);
  });
}

test("the panel opened for the first time right after a bad edit shows the tasks", async t => {
  const good = fileOf([item("a")]), w = await herdr(t, good);
  await w.open(true);
  await w.pass(1000);
  w.files.set(FILE, "{oops");
  const panel = await w.open();
  await w.pass(500);
  assert.deepEqual(shown(panel), ["a"]);
  assert.deepEqual(stored(w), ["a"]);
});

test("the file gone for a moment, as some editors save: nothing is taken for deleted", async t => {
  const good = fileOf([item("a"), item("b")]), w = await herdr(t, good), panel = await w.open();
  w.files.delete(FILE);
  await w.pass(21000);
  assert.deepEqual(shown(panel), ["a", "b"]);
  w.files.set(FILE, fileOf([item("a", { title: "new" })]));
  await w.pass(21000);
  assert.deepEqual(panel.data.items.map(i => i.title), ["new"]);
});

test("one wrong field: the task and its text stay, and the file as it was is kept before it changes", async t => {
  const text = fileOf([item("a", { body: "long text", due: "2026-12-24 14:30" }), item("b", { done: "yes", title: 42 })]), w = await herdr(t, text), panel = await w.open();
  assert.deepEqual(shown(panel), ["a", "b"]);
  assert.equal(panel.item("a").body, "long text");
  await w.pass(21000);
  assert.deepEqual([w.files.get(FILE), w.aside()], [text, []], "nothing is written for that alone");
  panel.removeOne("b", "s1", w.cx);
  await w.pass(1500);
  assert.deepEqual(stored(w), ["a"]);
  assert.deepEqual(w.aside().map(path => w.files.get(path)), [text]);
  panel.takeBack(w.cx);
  await w.pass(1500);
  assert.equal(w.aside().length, 1, "once");
});

test("a task deleted just after its reminder was written stays deleted", async t => {
  const w = await herdr(t, fileOf([item("a", { due: "2026-12-24T14:01" }), item("b")])), panel = await w.open(), block = await w.open(true);
  panel.load = () => {};
  await w.pass(80000);
  assert.equal(w.notices.length, 1);
  assert.equal(w.stored().items[0].told.at, true);
  assert.equal(panel.item("a").told, null, "the panel hasn't read it yet");
  panel.removeOne("a", "s1", w.cx);
  await w.pass(1500);
  assert.deepEqual([stored(w), shown(panel)], [["b"], ["b"]]);
  assert.ok(block);
});

test("Undo of a move brings back the place only: not the text, the ticks nor the reminder since", async t => {
  const data = fileOf([item("a", { home: "old", due: "2026-12-24T14:01" }), item("b", { home: "old" }), item("x")], { order: { old: ["b", "a"], s1: ["x"] }, spaces: { old: { name: "Vitrine", folder: "", machine: null } } });
  const w = await herdr(t, data), panel = await w.open();
  await w.open(true);
  panel.takeOut([panel.item("a"), panel.item("b")], "s1", "closed-old", w.cx);
  panel.over = true;
  await w.pass(500);
  panel.write("note", "a", 0, w.cx, 0);
  panel.edit.state.type("ten minutes of typing");
  panel.finish(w.cx);
  panel.tick("b", w.cx);
  await w.pass(80000);
  assert.equal(w.notices.length, 1);
  panel.takeBack(w.cx);
  await w.pass(45000);
  const [a, b] = ["a", "b"].map(id => w.stored().items.find(i => i.id === id));
  assert.deepEqual([a.home, a.global, a.body, a.told?.at], ["old", false, "ten minutes of typing", true]);
  assert.deepEqual([b.home, b.done], ["old", true]);
  assert.deepEqual(w.stored().order, { old: ["b", "a"], s1: ["x"] });
  assert.equal(w.notices.length, 1, "told once");
});

test("a read that fails while writing: the text stays, the field goes, and all is saved once the file is back", async t => {
  const w = await herdr(t, fileOf([item("a", { body: "before" }), item("b")])), panel = await w.open();
  panel.removeOne("b", "s1", w.cx);
  await w.pass(1000);
  panel.write("note", "a", 0, w.cx, 0);
  const { state } = panel.edit;
  state.type("typed before");
  w.broken = "Too many open files";
  panel.load(w.cx);
  state.type("typed before and during");
  await w.pass(1000);
  assert.notEqual(panel.store.locked, "");
  assert.equal(panel.edit, null, "nothing can be typed in vain");
  panel.write("note", "a", 0, w.cx, 0);
  assert.equal(panel.edit, null);
  panel.takeBack(w.cx);
  await w.pass(9000);
  assert.ok(panel.undo, "the Undo waits");
  w.broken = null;
  await w.pass(21000);
  assert.equal(panel.item("a").body, "typed before and during");
  assert.equal(w.stored().items.find(i => i.id === "a").body, "typed before and during");
  if (panel.undo) panel.takeBack(w.cx);
  await w.pass(1000);
  assert.ok(w.stored().items.length >= 1);
});

test("Undo refused by a locked file is still there after", async t => {
  const w = await herdr(t, fileOf([item("a"), item("b")])), panel = await w.open();
  panel.removeOne("b", "s1", w.cx);
  await w.pass(500);
  w.broken = "denied";
  panel.load(w.cx);
  await w.pass(500);
  assert.notEqual(panel.store.locked, "");
  panel.takeBack(w.cx);
  w.broken = null;
  panel.load(w.cx);
  await w.pass(500);
  panel.takeBack(w.cx);
  await w.pass(1000);
  assert.deepEqual(stored(w), ["a", "b"]);
});

test("a long paste loses nothing: the start is the title, all of it is in the note", async t => {
  const long = `Début ${"mot ".repeat(120)}fin`, w = await herdr(t, fileOf([item("a", { body: "- [ ] step" })])), panel = await w.open();
  panel.add.type(long);
  panel.add.say("submit");
  await w.pass(500);
  const [added] = w.stored().items.filter(i => i.id !== "a");
  assert.equal(added.title.length <= items.TITLE_MAX, true);
  assert.ok(added.title.startsWith("Début mot"));
  assert.equal(added.body, long);
  panel.write("title", "a", 0, w.cx);
  panel.edit.state.type(long);
  await w.pass(500);
  panel.finish(w.cx);
  await w.pass(500);
  const a = w.stored().items.find(i => i.id === "a");
  assert.equal(a.title.length <= items.TITLE_MAX, true);
  assert.equal(a.body, `${long}\n\n- [ ] step`);
});

test("a long title written by hand in the file is kept, edited or not", async t => {
  const long = "x".repeat(300), w = await herdr(t, fileOf([item("a", { title: long })])), panel = await w.open();
  panel.write("title", "a", 0, w.cx);
  panel.edit.state.type(`${long}y`);
  panel.finish(w.cx);
  await w.pass(500);
  assert.deepEqual([w.stored().items[0].title, w.stored().items[0].body], [`${long}y`, ""]);
});

test("a file from a newer Kumi isn't asked again without end", async t => {
  const w = await herdr(t, fileOf([item("a")])), panel = await w.open();
  w.files.set(FILE, '{"v":9,"items":[]}');
  panel.tick("a", w.cx);
  await w.pass(1000);
  assert.match(panel.store.locked, /newer/);
  let saves = 0;
  const { save } = panel.store;
  panel.store.save = () => { saves++; return save.call(panel.store); };
  await w.pass(5000);
  assert.equal(saves, 0);
});

test("the text fields are given back once they are no longer drawn", async t => {
  const w = await herdr(t, fileOf([item("a", { body: "- [ ] step" })])), panel = await w.open();
  const live = () => w.fields.filter(field => !field.released).length;
  assert.equal(live(), 1, "the one that adds");
  for (let i = 0; i < 5; i++) {
    panel.write("title", "a", 0, w.cx);
    await w.pass(100);
    panel.finish(w.cx);
    await w.pass(100);
    panel.openCal("a", w.cx);
    await w.pass(100);
    panel.closeCal(true, w.cx);
    await w.pass(100);
  }
  assert.equal(live(), 1);
  panel.write("note", "a", 0, w.cx, 0);
  await panel.close();
  assert.equal(live(), 0);
});

test("a click on the reminder of a space that isn't there says so, and shows no other list", async t => {
  const far = { spaces: { "vps/s2": { name: "Loin", folder: "", machine: "vps" } } }, w = await herdr(t, fileOf([item("a", { home: "vps/s2" }), item("b")], far), { machines: [{ name: null, layout: "ready" }, { name: "vps", layout: "unavailable" }] });
  await w.open(true);
  for (const command of ["show:a", "list:vps/s2"]) {
    w.notices.length = 0;
    await w.command(command);
    assert.deepEqual([w.notices.length, w.runs, w.shared["kumi.notes.show"]], [1, [], undefined], command);
    assert.match(`${w.notices[0].title} ${w.notices[0].body}`, /Loin.*available/);
  }
  await w.command("show:b");
  assert.equal(w.shared["kumi.notes.show"].list, "s1");
});

test("no image reaches what draws the Markdown, whatever its form", async t => {
  const body = "![a](http://t/1.png) ![a[b]c](http://t/2.png)\n\n![logo]\n\n[logo]: http://t/3.png\n\n- [ ] ![a\\]b](http://t/4.png)\n\n    ```\n\n![a](http://t/5.png)";
  const w = await herdr(t, fileOf([item("a", { body })])), panel = await w.open();
  panel.toggleOpen("a", w.cx);
  await w.pass(200);
  assert.ok(w.markdown.length > 0);
  for (const text of w.markdown) assert.ok(!text.includes("!["), text);
});

test("done tasks go after the time asked for, never one that is left or being written", async t => {
  const day = 86400000, old = { done: true, doneAt: NOW - 8 * day };
  const w = await herdr(t, fileOf([item("old", old), item("recent", { done: true, doneAt: NOW - 6 * day }), item("left", { due: "2020-01-01" }), item("closed", { ...old, home: "gone" }), item("written", old), item("other", old)]), { options: { notes_keep_done: "7" } }), panel = await w.open(), second = await w.open();
  panel.doneOpen = true;
  second.doneOpen = true;
  panel.write("note", "written", 0, w.cx, 0);
  second.write("note", "other", 0, w.cx, 0);
  await w.pass(50);
  await w.open(true);
  await w.pass(41000);
  assert.deepEqual(stored(w), ["left", "other", "recent", "written"], "each panel keeps its own");
  assert.deepEqual([w.notices, w.aside()], [[], []]);
  assert.ok(panel.edit);
  assert.match(w.tips.get("done"), /Deleted after 1 week/);
  second.finish(w.cx);
  await w.pass(41000);
  assert.deepEqual(stored(w), ["left", "recent", "written"], "a panel that stops doesn't speak for the other");
  panel.finish(w.cx);
  await w.pass(41000);
  assert.deepEqual(stored(w), ["left", "recent"]);
});

test("a task ticked today stays ticked in the list until tomorrow; yesterday's waits in Done", async t => {
  const at = (day, hour = 9) => new Date(2026, 11, day, hour).getTime();
  const w = await herdr(t, fileOf([
    item("a"),
    item("t", { done: true, doneAt: at(24) }),
    item("y", { done: true, doneAt: at(23) }),
  ], { order: { s1: ["a", "t", "y"] } })), panel = await w.open();
  const rows = () => { const r = panel.rows("s1"); return [r.left.map(i => i.id), r.done.map(i => i.id)]; };
  assert.deepEqual(rows(), [["a", "t"], ["y"]], "today's ticked task in the list, yesterday's in Done, neither twice");
  assert.equal(panel.doneCount, 1, "Done counts what stands in it");
  panel.tick("a", w.cx);
  assert.deepEqual(rows(), [["a", "t"], ["y"]], "nothing moves at the click");
  await w.pass(3000);
  assert.deepEqual([rows(), panel.item("a").done], [[["a", "t"], ["y"]], true], "nor once settled: ticked, in its place");
  panel.tick("a", w.cx);
  await w.pass(3000);
  assert.deepEqual([rows(), panel.item("a").done], [[["a", "t"], ["y"]], false], "unticking today's leaves it among the tasks left");
  panel.tick("y", w.cx);
  assert.deepEqual(rows(), [["a", "t"], ["y"]], "unticking yesterday's waits where it was, in Done");
  await w.pass(3000);
  assert.deepEqual(rows(), [["a", "t", "y"], []], "then it joins the list");
  t.mock.timers.setTime(at(25, 0) + 60000);
  await w.pass(65000);
  assert.deepEqual(rows(), [["a", "y"], ["t"]], "past midnight it stands in Done, without a restart");
});

test("no done task goes by its age while the option can't be read", async t => {
  const w = await herdr(t, fileOf([item("old", { done: true, doneAt: NOW - 40 * 86400000 })]));
  await w.open(true);
  await w.pass(41000);
  assert.deepEqual(stored(w), ["old"]);
  w.options = { notes_keep_done: "30" };
  await w.pass(21000);
  assert.deepEqual(stored(w), []);
});
