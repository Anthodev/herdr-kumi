// The palette's "Kumi: Repair layouts" through kumi-tabs' panel sync, over a map of files and a mocked
// clock: one stub stands for Herdr and for panel-sync.js's `fs/promises`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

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
