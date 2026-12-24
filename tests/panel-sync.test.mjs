// The palette's "Kumi: Repair layouts" through kumi-tabs' panel sync, over a map of files and a mocked
// clock: one stub stands for Herdr and for panel-sync.js's `fs/promises`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { MOD_SWITCHES_KEY } from "../mods/kumi-tabs/mod-switches.js";
import { VARIANTS, markerText, variantPaths } from "../mods/kumi-tabs/panel-layout.js";

const NAMES = "appHome mkdir notify readTextFile readdir shared themes watchFolder writeTextFile".split(" ");
const host = `data:text/javascript,${encodeURIComponent(`
  export const io = {};
  ${NAMES.map(name => `export const ${name} = (...args) => io.${name}(...args);`).join("\n")}
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const stubbed = specifier === "herdr" || specifier === "fs/promises";
    return stubbed ? { url: host, shortCircuit: true } : next(specifier, context);
  },
});
const { requestLayoutRepair, startPanelSync } = await import("../mods/kumi-tabs/panel-sync.js").finally(() => hooks.deregister());
const { io } = await import(host);

const home = "/app";
const base = JSON.stringify({ id: "panel-body", type: "stack", theme: "kumi-dark", children: [] });
const edited = JSON.stringify({ ...JSON.parse(base), title: "mine" });
const EDIT = "Kumi: herdr-kumi has an unmanaged edit";

/** Two managed layouts, herdr-kumi edited: only the repair rewrites it. */
function fixture(t) {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: 1_000_000 });
  const files = new Map();
  for (const variant of VARIANTS) {
    const paths = variantPaths(home, variant);
    files.set(paths.marker, markerText(variant, null));
    for (const path of [paths.base, paths.last, paths.layout]) files.set(path, base);
  }
  const { layout } = variantPaths(home, "herdr-kumi");
  files.set(layout, edited);
  const notices = [];
  const tasks = [];
  Object.assign(io, {
    appHome: () => home,
    mkdir: async () => undefined,
    notify: notice => notices.push(notice),
    readTextFile: async path => files.get(path) ?? null,
    readdir: async () => [],
    shared: () => null,
    themes: () => [{ name: "kumi-dark" }],
    watchFolder: () => Object.assign(Promise.resolve([]), { cancel() {} }),
    writeTextFile: async (path, text, expected) => {
      if ((files.get(path) ?? null) !== expected) throw new Error("The file changed outside Herdr");
      files.set(path, text);
    },
  });
  const cx = {
    spawn: body => { tasks.push(body(cx)); },
    timer: {
      after(ms, handler) {
        const id = setTimeout(() => handler(cx), ms);
        return { cancel: () => clearTimeout(id) };
      },
      every(ms, handler) {
        const id = setInterval(() => handler(cx), ms);
        return { cancel: () => clearInterval(id) };
      },
    },
  };
  return {
    notices, installed: () => files.get(layout), titles: () => notices.map(({ title }) => title),
    start: () => t.after(startPanelSync(cx)),
    pass: ms => t.mock.timers.tick(ms),
    async settled() {
      while (tasks.length) await tasks.shift();
    },
  };
}

test("the command repairs at once, without waiting for a tick", async t => {
  const f = fixture(t);
  f.start();
  await f.settled();
  assert.deepEqual(f.titles(), [EDIT]);
  requestLayoutRepair();
  await f.settled();
  assert.equal(f.installed(), base);
  f.pass(20_000);
  await f.settled();
  assert.deepEqual(f.titles(), [EDIT, "Kumi: layouts repaired"]);
});

test("two shown copies get the command: one repair runs, told once", async t => {
  const f = fixture(t);
  f.start();
  f.start();
  await f.settled();
  requestLayoutRepair();
  requestLayoutRepair();
  await f.settled();
  f.pass(20_000);
  await f.settled();
  assert.equal(f.installed(), base);
  assert.deepEqual(f.titles().filter(title => title !== EDIT), ["Kumi: layouts repaired"]);
});

test("a repair that starts then hangs is reported once", async t => {
  const f = fixture(t);
  f.start();
  await f.settled();
  let free;
  const stuck = new Promise(resolve => { free = resolve; });
  t.after(async () => { free(); await f.settled(); });
  const read = io.readTextFile;
  io.readTextFile = path => stuck.then(() => read(path));
  requestLayoutRepair();
  f.pass(9999);
  assert.deepEqual(f.titles(), [EDIT]);
  f.pass(20_000);
  assert.deepEqual(f.titles(), [EDIT, "Kumi: layouts not repaired"]);
  free();
  await f.settled();
  assert.equal(f.titles().at(-1), "Kumi: layouts repaired");
});

test("without a sync the command says to restart Herdr", t => {
  const f = fixture(t);
  requestLayoutRepair();
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].title, "Kumi: layouts not repaired");
  assert.equal(f.notices[0].level, "error");
  assert.match(f.notices[0].body, /Restart Herdr, then run Kumi: Repair layouts again/);
});

test("a repair asked during a run waits for the next tick, reported once while that run is stuck", async t => {
  const f = fixture(t);
  let free;
  const stuck = new Promise(resolve => { free = resolve; });
  // Every sync of the module shares one queue per layout: a run left stuck would block the next test.
  t.after(async () => { free(); await f.settled(); });
  const read = io.readTextFile;
  io.readTextFile = path => stuck.then(() => read(path));
  f.start();
  requestLayoutRepair();
  f.pass(5000);
  requestLayoutRepair();
  f.pass(9999);
  assert.deepEqual(f.titles(), []);
  f.pass(20_000);
  assert.deepEqual(f.titles(), ["Kumi: layouts not repaired"]);

  free();
  await f.settled();
  assert.equal(f.installed(), edited, "the run in progress was no repair");
  f.pass(250);
  await f.settled();
  assert.equal(f.installed(), base);
  assert.equal(f.titles().at(-1), "Kumi: layouts repaired");
});

test("a repair waiting for its theme is not reported: it runs again once the theme shows", async t => {
  const f = fixture(t);
  io.themes = () => [];
  f.start();
  await f.settled();
  requestLayoutRepair();
  await f.settled();
  f.pass(10_000);
  await f.settled();
  assert.deepEqual(f.titles(), [EDIT]);
  io.themes = () => [{ name: "kumi-dark" }];
  f.pass(2000);
  await f.settled();
  assert.equal(f.installed(), base);
  assert.deepEqual(f.titles(), [EDIT, "Kumi: layouts repaired"]);
});

test("an edited layout can't follow a switch: its notice shows again, once per change of what is left out", async t => {
  const f = fixture(t);
  let switches = null;
  io.shared = key => (key === MOD_SWITCHES_KEY ? switches : null);
  const notices = async off => {
    switches = { v: 1, off };
    for (let i = 0; i < 3; i++) {
      f.pass(250);
      await f.settled();
    }
    return f.titles().filter(title => title === EDIT).length;
  };
  f.start();
  await f.settled();
  assert.equal(await notices([]), 1, "the same as no choice");
  assert.equal(await notices(["agents"]), 2);
  assert.equal(await notices(["agents", "goto"]), 2, "Go to isn't in the layout");
  assert.equal(await notices(["goto"]), 3);
  assert.equal(f.installed(), edited);
});

test("a switch rewrites a layout nobody edited at the next tick", async t => {
  const f = fixture(t);
  const paths = variantPaths(home, "herdr-kumi-glass");
  const block = { id: "agents", type: "block", content: { mod: "kumi-agents" } };
  const root = { id: "root", type: "column", children: [JSON.parse(base), block] };
  for (const path of [paths.base, paths.last, paths.layout]) await io.writeTextFile(path, JSON.stringify(root), base);
  let switches = null;
  io.shared = key => (key === MOD_SWITCHES_KEY ? switches : null);
  f.start();
  await f.settled();
  assert.deepEqual(JSON.parse(await io.readTextFile(paths.layout)), root);
  switches = { v: 1, off: ["agents"] };
  f.pass(250);
  await f.settled();
  assert.deepEqual(JSON.parse(await io.readTextFile(paths.layout)).children.map(({ id }) => id), ["panel-body"]);
});

test("an edited layout Kumi never took over is told about once a switch can't reach it", async t => {
  const f = fixture(t);
  const paths = variantPaths(home, "herdr-kumi");
  const read = io.readTextFile;
  io.readTextFile = async path => (path === paths.marker || path === paths.last ? null : read(path));
  let switches = null, shown = "herdr-kumi-glass";
  io.shared = key => ({ [MOD_SWITCHES_KEY]: switches, layout: shown })[key] ?? null;
  const pass = async () => { f.pass(30_000); await f.settled(); return f.titles(); };
  f.start();
  await f.settled();
  assert.deepEqual(await pass(), [], "quiet with nothing off");
  switches = { v: 1, off: ["quota"] };
  assert.deepEqual(await pass(), [], "not the layout shown");
  shown = "herdr-kumi";
  assert.deepEqual(await pass(), [EDIT]);
  assert.deepEqual(await pass(), [EDIT], "once");
  assert.equal(f.installed(), edited);
});
