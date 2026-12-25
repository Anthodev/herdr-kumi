// The applets at work (kumi-tabs' applets.js) over a small Herdr: its windows, a mods folder panel-sync.js reads, and
// the title bar of each window started and ended as Herdr does, or not.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const NAMES = ("appHome checking closeOverlay layout layoutOptions mkdir notify openOverlay readTextFile readdir run setShared settings shared " +
  "spaces themes watchFolder writeTextFile").split(" ");
const host = stub(`export const io = {};\n${NAMES.map(name => `export const ${name} = (...args) => io.${name}(...args);`).join("\n")}`);
const kit = stub(`
  export const nodes = [];
  export const div = () => {
    const node = { on: {}, props: {}, kids: [] };
    nodes.push(node);
    const self = new Proxy(node, { get(_n, key) {
      if (key in node) return node[key];
      return (...args) => {
        if (String(key).startsWith("on_")) node.on[key] = args.at(-1);
        else if (key === "child") node.kids.push(args[0]);
        else if (key === "when") { if (args[0]) args[1](self); }
        else node.props[key] = args[0];
        return self;
      };
    } });
    return self;
  };
  export const svg = div, image = div, PathBuilder = { fill: div }, Background = { linear_gradient() {}, pattern_slash() {} };
`);
const base = stub(`export { div as h_flex, div as v_flex } from ${JSON.stringify(kit)};`);
const urls = { herdr: host, "fs/promises": host, "gpui-kit": kit, "gpui-base": base };
const source = new URL("../mods/kumi-tabs/applets.js", import.meta.url).href;
const { io } = await import(host), { nodes } = await import(kit);
let copies = 0;

/** applets.js on a mods folder that has `wide`, whose applet is checked; nothing read yet. */
async function herdr(t) {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: 1_000_000 });
  // The list of windows and the catalog live in the modules: a fresh copy of each per test.
  copies += 1;
  const hooks = registerHooks({ resolve(id, context, next) {
    if (urls[id]) return { url: urls[id], shortCircuit: true };
    const found = next(id, context);
    return /\/(?:applets|panel-sync)\.js$/.test(found.url) ? { ...found, url: `${found.url}?copy=${copies}` } : found;
  } });
  const [mod, sync] = await Promise.all([import(source), import(new URL("../mods/kumi-tabs/panel-sync.js", import.meta.url).href)])
    .finally(() => hooks.deregister());

  const MODS = "/app/mods", files = new Map([[`${MODS}/kumi-tabs/mod.json`, "{}"], [`${MODS}/kumi-tabs/main.js`, ""]]);
  const install = (name, manifest) => files.set(`${MODS}/${name}/mod.json`, manifest).set(`${MODS}/${name}/main.js`, "");
  install("wide", '{"title":"Wide","overlay":{"width":900,"height":0.8}}');
  const store = new Map([["kumi.panelSettings", { v: 1, items: [{ id: "ext-wide", enabled: true, opens: "applet" }] }]]);
  const overlays = new Map(), bars = new Map(), asked = [], commands = [], tasks = [];
  let spaces = [{ id: "A", active: true }], ends = true, redraws = 0, focused = 0;
  const cx = {
    notify: () => { redraws += 1; }, focus_handle: () => ({ focus: () => { focused += 1; } }), stop_propagation() {},
    spawn: body => { tasks.push(body(cx)); },
    timer: {
      after(ms, handler) { const id = setTimeout(() => handler(cx), ms); return { cancel: () => clearTimeout(id) }; },
      every(ms, handler) { const id = setInterval(() => handler(cx), ms); return { cancel: () => clearInterval(id) }; },
    },
  };
  const end = id => { overlays.delete(id); if (ends) bars.get(id)?.closed(); bars.delete(id); };
  Object.assign(io, {
    appHome: () => "/app", checking: () => false, layout: () => ({}), layoutOptions: () => ({}), settings: () => ({}), notify() {},
    mkdir: async () => undefined, themes: () => [], shared: key => store.get(key), spaces: () => spaces,
    watchFolder: () => Object.assign(Promise.resolve([]), { cancel() {} }),
    writeTextFile: async (path, text) => { files.set(path, text); },
    readTextFile: async path => files.get(path) ?? null,
    readdir: async dir => [...new Set([...files.keys()].filter(path => path.startsWith(`${dir}/`)).map(path => path.slice(dir.length + 1).split("/")[0]))],
    run: (name, args) => { commands.push([name, args]); },
    closeOverlay(id) { asked.push(id); end(id); },
    openOverlay(spec) {
      const id = `o${asked.length + bars.size + 1}`;
      overlays.set(id, spec);
      bars.set(id, new mod.AppletBar(spec.layout.children[0].content.props.applet, id, cx));
      return id;
    },
  });
  const stop = sync.startPanelSync(cx, () => mod.closeStrayApplets());
  t.after(stop);
  const settled = async () => { while (tasks.length) await tasks.shift(); };
  return {
    mod, files, install, overlays, bars, asked, commands, end, settled,
    panel: { id: "ext-wide", mod: "wide", label: "Wide", icon: null, iconSource: null },
    click() { mod.toggleApplet(this.panel); },
    choose(item) { store.set("kumi.panelSettings", { v: 1, items: item ? [{ id: "ext-wide", ...item }] : [] }); },
    /** Lets `ms` go by: panel-sync's ticks, and what they read. */
    async pass(ms) { for (let left = ms; left > 0; left -= 250) { t.mock.timers.tick(250); await settled(); } },
    missEnds() { ends = false; },
    noSpace() { spaces = []; },
    redraws: () => redraws, focused: () => focused,
    /** The bar's element `id`, as drawn now. */
    drawn(id) {
      nodes.length = 0;
      [...bars.values()].at(-1).render(new Proxy({}, { get: (_t, name) => (name === "length" ? 7 : `#${String(name)}`) }), () => null);
      return nodes.findLast(node => node.props.id === id);
    },
    cx,
  };
}

test("a click opens the applet at its mod's size, under Kumi's bar; another closes it", async t => {
  const w = await herdr(t);
  await w.settled();
  assert.equal(w.mod.appletOpen("ext-wide"), false);
  w.click();
  assert.equal(w.mod.appletOpen("ext-wide"), true);
  const [spec] = w.overlays.values();
  assert.deepEqual([spec.kind, spec.key, spec.frame, spec.width, spec.height], ["window", "kumi-applet:wide", "none", 900, 0.8]);
  assert.deepEqual(spec.layout.children.map(({ content }) => content.mod), ["kumi-tabs", "wide"]);
  w.click();
  assert.equal(w.overlays.size, 0);
  assert.equal(w.mod.appletOpen("ext-wide"), false);
});

test("the bar's start and end are the applet's, and each redraws the tab bar once", async t => {
  const w = await herdr(t);
  await w.settled();
  let changes = 0;
  const watch = async () => { await w.mod.appletChange(); changes += 1; };
  let seen = watch();
  w.click();
  await seen;
  seen = watch();
  w.end("o1");
  await seen;
  assert.equal(changes, 2);
  assert.equal(w.mod.appletOpen("ext-wide"), false, "closed by the mod's own button, or a layout switch");
});

test("a bar that ended without a word: one click takes the button back, the next opens", async t => {
  const w = await herdr(t);
  await w.settled();
  w.click();
  w.missEnds();
  w.end("o1");
  assert.equal(w.mod.appletOpen("ext-wide"), true, "nobody knows yet");
  w.click();
  assert.equal(w.mod.appletOpen("ext-wide"), false);
  w.click();
  assert.equal(w.overlays.size, 1);
  assert.equal(w.mod.appletOpen("ext-wide"), true);
  io.closeOverlay = () => { throw new Error("no such overlay"); };
  assert.throws(() => w.click(), /no such overlay/);
  assert.equal(w.mod.appletOpen("ext-wide"), false, "even if Herdr refuses to close it");
});

test("nothing closes before mods/ was read once, after a reload with an applet open", async t => {
  const w = await herdr(t);
  w.click();
  w.mod.closeStrayApplets();
  assert.deepEqual(w.asked, []);
  await w.settled();
  await w.pass(500);
  assert.deepEqual(w.asked, []);
  assert.equal(w.mod.appletOpen("ext-wide"), true);
});

test("unchecked, back in the side panel or forgotten: the window closes at the next tick, and leaves the list", async t => {
  for (const item of [{ enabled: false, opens: "applet" }, { enabled: true, opens: "sidebar" }, null]) {
    await t.test(JSON.stringify(item), async t => {
      const w = await herdr(t);
      await w.settled();
      w.click();
      w.missEnds();
      w.choose(item);
      await w.pass(500);
      assert.deepEqual(w.asked, ["o1"], "asked once");
      assert.equal(w.mod.appletOpen("ext-wide"), false);
    });
  }
});

test("an Undo closes every applet, whatever the settings say", async t => {
  const w = await herdr(t);
  await w.settled();
  w.mod.closeApplets();
  assert.deepEqual(w.asked, []);
  w.click();
  w.mod.toggleApplet({ ...w.panel, id: "ext-other", mod: "other" });
  assert.equal(w.overlays.size, 2);
  w.mod.closeApplets();
  assert.equal(w.overlays.size, 0);
  assert.equal(w.mod.appletOpen("ext-wide") || w.mod.appletOpen("ext-other"), false);
});

test("a mod.json half-written during an update leaves the applet open", async t => {
  const w = await herdr(t);
  await w.settled();
  w.click();
  w.install("wide", '{"title":"Wi');
  await w.pass(30_250);
  assert.deepEqual(w.asked, []);
  w.install("wide", '{"title":"Wide 2","overlay":true}');
  await w.pass(90_000);
  assert.deepEqual(w.asked, []);
});

test("a mod really removed closes its applet by itself, without redrawing for nothing meanwhile", async t => {
  const w = await herdr(t);
  await w.settled();
  await w.pass(1000);
  w.click();
  w.files.delete("/app/mods/wide/mod.json");
  w.files.delete("/app/mods/wide/main.js");
  const before = w.redraws();
  await w.pass(61_000);
  assert.deepEqual(w.asked, ["o1"]);
  assert.equal(w.redraws() - before, 1, "once, as the catalog changed");
});

test("TAB opens the mod in the current space, then closes the window; without a space it does nothing", async t => {
  const w = await herdr(t);
  await w.settled();
  w.click();
  w.drawn("applet-tab").on.on_click();
  assert.deepEqual(w.commands, [["tab.new", { name: "Wide", space: "A", mod: "wide" }]]);
  assert.equal(w.mod.appletOpen("ext-wide"), false);
  w.click();
  w.noSpace();
  const tab = w.drawn("applet-tab");
  assert.equal(tab.on.on_click, undefined);
  assert.equal(tab.props.tooltip, "No space to open a tab in");
});

test("the bar takes the keyboard on a press only; Escape and its button close the window", async t => {
  const w = await herdr(t);
  await w.settled();
  w.click();
  const bar = w.drawn("applet-bar");
  assert.equal(w.focused(), 0);
  bar.on.on_mouse_down({}, w.cx);
  assert.equal(w.focused(), 1);
  bar.on.on_key_down({ key: "a" }, w.cx);
  assert.equal(w.overlays.size, 1);
  bar.on.on_key_down({ key: "escape" }, w.cx);
  assert.equal(w.overlays.size, 0);
  w.click();
  w.drawn("applet-close").on.on_click();
  assert.equal(w.mod.appletOpen("ext-wide"), false);
});
