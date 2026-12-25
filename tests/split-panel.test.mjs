// The side panel's halves at work (kumi-tabs' split-panel.js) over a small Herdr: the shipped layout, its clicks kept
// apart from the file, and a layout file written when the test says so, as panel-sync.js does a moment later.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { MOD_SWITCHES_KEY } from "../mods/kumi-tabs/mod-switches.js";
import { composePanelLayout } from "../mods/kumi-tabs/panel-layout.js";
import { panelNodes, shownPair } from "../mods/kumi-tabs/panel-halves.js";
import { PANEL_SETTINGS_KEY } from "../mods/kumi-tabs/panel-settings.js";

const NAMES = "appHome checking layout mkdir notify readTextFile readdir run setShared shared themes watchFolder writeTextFile".split(" ");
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
const source = new URL("../mods/kumi-tabs/split-panel.js", import.meta.url).href;
await import(source).finally(() => hooks.deregister());
const { io } = await import(host);

const base = readFileSync(new URL("../mods/kumi-tabs/install/layouts/herdr-kumi.json", import.meta.url), "utf8");
const find = (node, id) => (node.id === id ? node : (node.children ?? []).map(child => find(child, id)).find(Boolean));
const pair = (upper, lower) => ({ upper, lower });
const PANELS = ["files", "search", "sessions"];
let copies = 0;

/** A window on space A with the side panel open on Files, `lower` living below (in the settings only: `unmanaged`). */
async function herdr(t, { lower = [], saved = {}, unmanaged = false, applets = [] } = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000_000 });
  // The module keeps the move under way: a fresh copy per test (its host stays the stub).
  const again = registerHooks({
    resolve: (specifier, context, next) => (specifier === "herdr" || specifier === "fs/promises" ? { url: host, shortCircuit: true } : next(specifier, context)),
  });
  copies += 1;
  const mod = await import(`${source}?copy=${copies}`).finally(() => again.deregister());

  const settings = homes => ({ v: 1, items: ["files", "search", "sessions", "gitlab"]
    .map(id => ({ id, enabled: true, ...(homes.includes(id) ? { half: "lower" } : {}) }))
    .concat(applets.map(id => ({ id, enabled: true, opens: "applet" }))) });
  const store = new Map([[PANEL_SETTINGS_KEY, settings(lower)]]);
  const local = new Map([["panels", JSON.stringify(saved)]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true,
    value: { getItem: key => local.get(key) ?? null, setItem: (key, value) => { local.set(key, value); } } });
  let file = JSON.parse(unmanaged ? base : composePanelLayout(base, store.get(PANEL_SETTINGS_KEY), []));
  const clicks = new Map(), notices = [], commands = [];
  const click = (id, value) => clicks.set(id, { ...clicks.get(id), ...value });
  const layout = () => {
    const tree = structuredClone(file);
    for (const [id, value] of clicks) {
      const node = find(tree, id);
      const { active, ...rest } = value;
      if (node) Object.assign(node, rest, node.children?.some(child => child.id === active) ? { active } : {});
    }
    return tree;
  };
  Object.assign(io, {
    checking: () => false, layout, notify: notice => notices.push(notice.title),
    shared: key => store.get(key), setShared: (key, value) => { store.set(key, value); },
    run(name, args) {
      commands.push(name);
      if (name === "layout.select") click(args.stack, { active: args.child });
      else if (name === "layout.resize") click(args.id, { size: { weight: args.weight } });
      else click(args.id, { hidden: name === "layout.hide" });
    },
  });
  const cx = { notify() {}, timer: { after: (ms, handler) => { setTimeout(() => handler(cx), ms); } } };
  const bar = new mod.SplitPanel();
  let space = "A", available = PANELS;
  const w = {
    mod, bar, cx, notices, commands, clicks,
    draw(times = 3) { for (let i = 0; i < times; i++) bar.sync({ id: space }, panelNodes(layout()), available, cx); },
    /** The layout file, composed from settings as they are now, or as they were (`from`). */
    land(from = store.get(PANEL_SETTINGS_KEY)) {
      const next = JSON.parse(composePanelLayout(base, from, [], store.get(MOD_SWITCHES_KEY)));
      // Herdr forgets the click on a stack whose active child left it.
      for (const id of ["panel-body", "panel-body-2"]) {
        if (clicks.get(id)?.active && !find(next, id).children.some(child => child.id === clicks.get(id).active)) click(id, { active: undefined });
      }
      file = next;
      w.draw();
    },
    settings: () => structuredClone(store.get(PANEL_SETTINGS_KEY)),
    dialog(homes) { store.set(PANEL_SETTINGS_KEY, settings(homes)); w.draw(); },
    go(to) { space = to; w.draw(); },
    /** Search switched off or on: its button follows at once, the layout at land(). */
    search(on) {
      store.set(MOD_SWITCHES_KEY, { v: 1, off: on ? [] : ["search"] });
      available = on ? PANELS : PANELS.filter(id => id !== "search");
      w.draw();
    },
    uncheck(id) { available = available.filter(other => other !== id); w.draw(); },
    pass(ms) { t.mock.timers.tick(ms); w.draw(); t.mock.timers.tick(1); w.draw(); },
    shiftClick(id) { bar.openInOther({ id: space }, id, cx); w.draw(); },
    openIn(id, half) { bar.openIn({ id: space }, id, half, cx); w.draw(); },
    click(want) { bar.choose({ id: space }, want, cx); w.draw(); },
    shown: () => shownPair(panelNodes(layout())),
    saved: () => JSON.parse(local.get("panels") ?? "{}"),
  };
  click("panel", { hidden: false });
  w.draw();
  return w;
}

test("a Shift-click opens the panel in the other half once the layout has it there", async t => {
  const w = await herdr(t);
  w.shiftClick("sessions");
  assert.deepEqual(w.shown(), pair("files", null), "nothing before the layout follows");
  w.land();
  assert.deepEqual(w.shown(), pair("files", "sessions"));
  assert.deepEqual(w.saved(), { A: pair("files", "sessions") });
});

test("a space forgets a panel that opens as an applet now, and keeps its other half", async t => {
  const w = await herdr(t, { lower: ["sessions"], applets: ["ext-wide"], saved: { B: pair("ext-wide", "sessions"), C: "ext-gone" } });
  w.go("B");
  assert.deepEqual(w.shown(), pair(null, "sessions"));
  assert.deepEqual(w.saved().B, pair(null, "sessions"));
  w.go("C");
  assert.equal(w.saved().C, "ext-gone", "one that only lost its button comes back with it");
});

test("a move that lands after a space switch opens in the space that asked, not in the one shown", async t => {
  const w = await herdr(t, { saved: { B: "search" } });
  w.shiftClick("sessions");
  w.go("B");
  assert.deepEqual(w.shown(), pair("search", null));
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("search", null), "B is untouched");
  assert.deepEqual(w.saved(), { A: pair("files", "sessions"), B: "search" });
  w.go("A");
  assert.deepEqual(w.shown(), pair("files", "sessions"));
});

test("a move that lands in the very draw of the switch, away or back, goes to the space that asked", async t => {
  const w = await herdr(t, { saved: { B: "search" } });
  w.shiftClick("sessions");
  const asked = w.settings();
  w.go("B");
  w.go("A");
  w.land(asked);
  assert.deepEqual(w.shown(), pair("files", "sessions"));
  assert.deepEqual(w.saved().B, "search");
});

test("the last of two opposite choices wins, whatever was written in between", async t => {
  const w = await herdr(t);
  w.openIn("sessions", "lower");
  const first = w.settings();
  w.openIn("sessions", "upper");
  assert.equal(w.settings().items.find(item => item.id === "sessions").half, undefined, "the settings say the last one");
  assert.equal(w.mod.homeOf("sessions"), "upper", "and the menu's check mark with them");
  assert.deepEqual(w.shown(), pair("sessions", null));
  // The first write was already on its way: the panel must not jump, nor be lost.
  w.land(first);
  w.land();
  w.pass(5000);
  assert.deepEqual(w.shown(), pair("sessions", null));
  assert.deepEqual(w.saved(), { A: "sessions" });
  assert.deepEqual(w.notices, []);
});

test("a move taken back while it is written leaves the other half's panel alone", async t => {
  const w = await herdr(t, { lower: ["search"] });
  w.click(pair("files", "search"));
  w.pass(1500);
  w.openIn("sessions", "lower");
  const first = w.settings();
  w.openIn("sessions", "upper");
  w.land(first);
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("sessions", "search"));
  assert.deepEqual(w.saved(), { A: pair("sessions", "search") });
});

test("two quick Shift-clicks bring the panel back to its half", async t => {
  const w = await herdr(t);
  w.shiftClick("sessions");
  const first = w.settings();
  w.shiftClick("sessions");
  assert.equal(w.mod.homeOf("sessions"), "upper");
  w.land(first);
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("sessions", null));
});

test("two quick swaps leave both panels where they were", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  w.click(pair("files", "sessions"));
  w.mod.swapHalves();
  w.draw();
  const first = w.settings();
  w.mod.swapHalves();
  w.draw();
  assert.equal(w.mod.homeOf("files"), "upper");
  assert.equal(w.mod.homeOf("sessions"), "lower");
  w.land(first);
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("files", "sessions"));
  assert.deepEqual(w.saved(), { A: pair("files", "sessions") });
});

test("a swap, once landed, exchanges both halves", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  w.click(pair("files", "sessions"));
  w.mod.swapHalves();
  w.draw();
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("sessions", "files"));
});

test("a layout that doesn't follow says so once per change, never at a start", async t => {
  const w = await herdr(t);
  w.dialog(["sessions"]);
  w.pass(3000);
  assert.deepEqual(w.notices, []);
  w.pass(2000);
  assert.deepEqual(w.notices, ["Kumi: the panel hasn't moved yet"]);
  w.pass(60_000);
  assert.equal(w.notices.length, 1);
  w.shiftClick("sessions");
  assert.equal(w.settings().items.find(item => item.id === "sessions").half, undefined, "the way back clears the half that wasn't reached");
  assert.deepEqual(w.shown(), pair("sessions", null), "and opens where the panel is");
  w.pass(5000);
  assert.equal(w.notices.length, 1);
  w.shiftClick("sessions");
  w.pass(5000);
  assert.equal(w.notices.length, 2, "another change is another notice");
});

test("a start on settings the layout doesn't follow is silent", async t => {
  const w = await herdr(t, { lower: ["sessions"], unmanaged: true });
  w.pass(60_000);
  assert.equal(w.mod.homeOf("sessions"), "lower");
  assert.deepEqual(w.notices, []);
});

test("a write later than the notice is still followed", async t => {
  const w = await herdr(t);
  w.shiftClick("sessions");
  w.pass(5000);
  assert.deepEqual(w.notices, ["Kumi: the panel hasn't moved yet"]);
  w.land();
  assert.deepEqual(w.shown(), pair("files", "sessions"));
  w.pass(5000);
  assert.equal(w.notices.length, 1);
});

test("a panel moved back in the dialog doesn't open by itself", async t => {
  const w = await herdr(t);
  w.shiftClick("sessions");
  w.dialog([]);
  w.pass(5000);
  assert.deepEqual(w.shown(), pair("files", null));
});

test("unchecking the panel of a half closes that half only", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  w.click(pair("files", "sessions"));
  w.pass(1500);
  w.uncheck("sessions");
  assert.deepEqual(w.shown(), pair("files", null));
  w.click(pair(null, null));
  assert.deepEqual(w.shown(), pair(null, null));
  assert.deepEqual(w.saved().A, pair(null, "sessions"), "its choice comes back with its button");
});

test("Search without a button, opened over Files, doesn't replace it in the space's choice", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  w.uncheck("search");
  io.run("layout.select", { stack: "panel-body", child: "search" });
  w.pass(1500);
  assert.deepEqual(w.saved(), { A: "files" });
  w.click(pair("search", "sessions"));
  assert.deepEqual(w.saved(), { A: pair("files", "sessions") });
  w.click(pair(null, "sessions"));
  assert.deepEqual(w.saved(), { A: pair(null, "sessions") }, "closing a half is a choice");
});

test("the state a restore is replacing isn't recorded, until it lands or a second has passed", async t => {
  const saved = { B: { upper: "search", lower: "sessions" } };
  const w = await herdr(t, { lower: ["sessions"], saved });
  const { run } = io, late = [];
  io.run = (...command) => { late.push(command); };
  w.go("B");
  assert.deepEqual(w.shown(), pair("files", null));
  assert.deepEqual(w.saved().B, saved.B, "still A's pair on screen: not B's choice");
  for (const command of late) run(...command);
  io.run = run;
  w.draw();
  assert.deepEqual(w.shown(), pair("search", "sessions"));
  assert.deepEqual(w.saved(), { A: "files", ...saved });

  io.run = () => undefined;
  w.go("A");
  w.pass(1500);
  assert.deepEqual(w.saved().A, pair("search", "sessions"), "a restore that never lands stops protecting");
});

test("no command hides panel-body: a Kumi from before the split would open an empty column", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  for (const want of [pair(null, "sessions"), pair(null, null), pair("files", "sessions"), pair(null, "sessions")]) w.click(want);
  assert.deepEqual(w.shown(), pair(null, "sessions"));
  assert.equal(w.clicks.get("panel-upper").hidden, true);
  assert.equal(w.clicks.get("panel-body")?.hidden, undefined);
});

test("a check of the mod runs no layout command and writes nothing", async t => {
  const w = await herdr(t, { lower: ["sessions"] });
  w.click(pair("files", "sessions"));
  io.checking = () => true;
  const before = JSON.stringify([w.commands, w.settings(), w.saved()]);
  w.click(pair("search", null));
  w.shiftClick("files");
  w.mod.swapHalves();
  w.mod.resetSplit();
  w.pass(6000);
  assert.equal(JSON.stringify([w.commands, w.settings(), w.saved()]), before);
  assert.deepEqual(w.notices, []);
});

test("a click between the writes of two quick moves is kept when the second one lands", async t => {
  const w = await herdr(t);
  w.shiftClick("sessions");
  const first = w.settings();
  w.shiftClick("search");
  w.land(first);
  w.click(pair(null, null));
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair(null, "search"), "Files stays closed");
  assert.deepEqual(w.saved(), { A: pair(null, "search") });
});

test("a space switch between the writes of two quick moves shows that space at once", async t => {
  const w = await herdr(t, { saved: { B: null } });
  w.shiftClick("sessions");
  const first = w.settings();
  w.shiftClick("search");
  w.land(first);
  w.go("B");
  assert.deepEqual(w.shown(), pair(null, null), "B doesn't wait for the second write");
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair(null, null));
  assert.deepEqual(w.saved(), { A: pair("files", "search"), B: null });
});

test("Search switched off closes its half, before and after the layout follows, and comes back with it", async t => {
  const w = await herdr(t, { lower: ["search"] });
  w.click(pair("files", "search"));
  w.pass(1500);
  w.search(false);
  assert.deepEqual(w.shown(), pair("files", null));
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("files", null));
  assert.equal(w.clicks.get("panel-body-2").hidden, true, "no empty half");
  assert.deepEqual(w.saved(), { A: pair("files", "search") }, "the space's choice waits for its button");
  w.search(true);
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("files", null), "nothing opens by itself");
  assert.deepEqual(w.notices, []);
});

test("Search open by its key, without a button, closes when it leaves the layout", async t => {
  const w = await herdr(t);
  w.uncheck("search");
  io.run("layout.select", { stack: "panel-body", child: "search" });
  w.draw();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair("search", null));
  w.search(false);
  w.land();
  w.pass(1500);
  assert.deepEqual(w.shown(), pair(null, null));
  assert.equal(w.clicks.get("panel").hidden, true);
});
