// What a Glass switch leaves to do (lib/settings-resume.js), and the sizes of the menu and of the
// settings window (lib/eva.js). Herdr is a map of shared values and a list of commands.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const names = "appHome checking layout layoutOptions openOverlay readTextFile run setShared settings shared window writeTextFile".split(" ");
const modules = {
  "gpui-kit": stub("export const div = () => ({}), svg = div, Background = {}, PathBuilder = {};"),
  "gpui-base": stub("export const h_flex = () => ({});"),
  herdr: stub(`export const io = {};\n${names.map(name => `export const ${name} = (...a) => io.${name}?.(...a);`).join("\n")}`),
};
const hooks = registerHooks({ resolve: (id, context, next) => (modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context)) });
const [{ io }, resume, eva, panelSettings] = await Promise.all([import("herdr"), import("../lib/settings-resume.js"), import("../lib/eva.js"), import("../lib/panel-settings.js")]).finally(() => hooks.deregister());
const BUILTINS = panelSettings.BUILTIN_PANEL_IDS.length;
const { RESUME_MS, SETTINGS_RESUME_KEY: KEY, resumeSettings, settingsLeft, switchLayout } = resume;

const LEFT = { layout: "herdr-kumi-glass", tab: "appearance", themes: ["kumi-glass-dark", "kumi-glass-light"], appearance: "dark" };

/** A Herdr whose layout.switch lands after `delay` sleeps (null: never), and stops the tasks of the window that asked if `closes`. */
function herdr({ layout = "herdr-kumi", delay = 0, closes = true, density = "normal", widths = {} } = {}) {
  const values = new Map([["layout", layout]]), log = [], tasks = [];
  let settings = '{"appearance":"light"}', waits = null, stopped = false;
  Object.assign(io, {
    checking: () => false, appHome: () => "/app", settings: () => ({}), layoutOptions: () => ({ density }),
    shared: key => values.get(key), setShared: (key, value) => { values.set(key, value); },
    readTextFile: async () => settings, writeTextFile: async (_path, text) => { settings = text; },
    layout: () => ({ children: Object.entries(widths).map(([id, px]) => ({ id, size: { px } })) }),
    openOverlay: spec => { log.push(`open ${spec.key} ${spec.props.settings}`); },
    run: (name, args) => {
      log.push(name === "layout.resize" ? `resize ${args.id} ${args.px}` : args.name);
      if (name !== "layout.switch") return;
      if (delay !== null) waits = { left: delay, name: args.name };
      if (delay === 0) values.set("layout", args.name);
      stopped = closes;
    },
  });
  const cxOf = window => {
    const cx = {
      spawn: fn => { tasks.push(fn(cx)); },
      timer: { after: (_ms, fn) => { if (!window) fn(cx); else tasks.push(Promise.resolve().then(() => { if (!stopped) fn(cx); })); } },
      sleep: async () => { if (waits && waits.left > 0 && --waits.left === 0) values.set("layout", waits.name); },
    };
    return cx;
  };
  return { values, log, window: cxOf(true), mod: cxOf(false), settings: () => JSON.parse(settings),
    settled: async () => { while (tasks.length) await tasks.shift(); } };
}

test("a window closed by the switch: the first mod of the new layout does the rest, once, and opens it again", async () => {
  const h = herdr();
  switchLayout(h.window, LEFT);
  resumeSettings(h.mod);
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log, ["herdr-kumi-glass", "kumi-glass-dark", "kumi-glass-light", "open kumi-settings appearance"]);
  assert.equal(h.settings().appearance, "dark");
  assert.equal(h.values.get(KEY), null);
  resumeSettings(h.mod);
  await h.settled();
  assert.equal(h.log.length, 4, "nothing left for a later start");
});

test("a mod that starts before the layout has its new name waits for it", async () => {
  const h = herdr({ delay: 3 });
  switchLayout(h.window, LEFT);
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log.slice(1), ["kumi-glass-dark", "kumi-glass-light", "open kumi-settings appearance"]);
});

test("a window the switch leaves open does it itself, and isn't opened again", async () => {
  const h = herdr({ closes: false });
  switchLayout(h.window, LEFT);
  await h.settled();
  assert.deepEqual(h.log, ["herdr-kumi-glass", "kumi-glass-dark", "kumi-glass-light"]);
  assert.equal(h.values.get(KEY), null);
});

test("the target already on screen: the same rest is done", async () => {
  const h = herdr({ layout: LEFT.layout });
  switchLayout(h.window, LEFT);
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log.slice(1), ["kumi-glass-dark", "kumi-glass-light", "open kumi-settings appearance"]);
});

test("a switch that never comes applies no theme to the wrong layout, and is forgotten", async () => {
  const h = herdr({ delay: null });
  switchLayout(h.window, LEFT);
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log, ["herdr-kumi-glass"]);
  assert.equal(h.values.get(KEY), null);
});

test("the layout switched to follows the density, a person's own width kept", async () => {
  const h = herdr({ density: "compact", widths: { sidebar: 268, panel: 410 } });
  switchLayout(h.window, { ...LEFT, appearance: null });
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log.slice(-2), ["open kumi-settings appearance", "resize sidebar 236"]);
  assert.equal(h.settings().appearance, "light", "null leaves the appearance as it is");
});

test("what is old, from the future or not ours is ignored, and an old one cleared", async () => {
  const now = 1_000_000;
  assert.deepEqual(settingsLeft({ ...LEFT, at: now - RESUME_MS }, now), { ...LEFT, at: now - RESUME_MS });
  for (const raw of [undefined, null, 3, "x", {}, { ...LEFT }, { ...LEFT, at: now - RESUME_MS - 1 }, { ...LEFT, at: now + 1 }, { at: now }]) {
    assert.equal(settingsLeft(raw, now), null, JSON.stringify(raw));
  }
  assert.deepEqual(settingsLeft({ layout: "x", at: now, themes: ["a", 4], appearance: "blue" }, now), { layout: "x", at: now, tab: "appearance", themes: ["a"], appearance: null });
  const h = herdr({ layout: LEFT.layout });
  h.values.set(KEY, { ...LEFT, at: Date.now() - RESUME_MS - 1000 });
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log, []);
  assert.equal(h.values.get(KEY), null);
});

test("herdr-app check changes nothing", async () => {
  const h = herdr({ layout: LEFT.layout });
  io.checking = () => true;
  h.values.set(KEY, { ...LEFT, at: Date.now() });
  resumeSettings(h.mod);
  await h.settled();
  assert.deepEqual(h.log, []);
});

test("the menu's height follows its lines, at least one, in both densities", () => {
  for (const density of ["normal", "compact"]) {
    const s = eva.sizesOf(density), line = eva.panelMetrics(s).panel;
    assert.equal(eva.menuHeight(s, 5) - eva.menuHeight(s, 2), 3 * line);
    assert.equal(eva.menuHeight(s, 0), eva.menuHeight(s, 1), "the line that says there is none");
  }
  assert.equal(eva.menuHeight(eva.sizesOf("normal"), 3), 315);
});

test("the lines are counted as the Panels choice says", () => {
  const count = items => eva.checkedPanels({ v: 1, items });
  assert.equal(eva.checkedPanels(undefined), BUILTINS);
  assert.equal(eva.checkedPanels({ v: 2, items: [{ id: "files", enabled: false }] }), BUILTINS);
  assert.equal(count([{ id: "files", enabled: false }, { id: "ext-foo", enabled: true }, { id: "ext-bar", enabled: false }]), BUILTINS);
  assert.equal(count([{ id: "search", enabled: false }, { id: "search", enabled: true }, { id: "nope", enabled: true }, null]), BUILTINS - 1);
});

test("the settings window is never higher than Herdr's", () => {
  const normal = eva.sizesOf("normal"), compact = eva.sizesOf("compact");
  assert.deepEqual(eva.settingsSize(normal, undefined), { width: 572, height: 742 });
  assert.deepEqual(eva.settingsSize(normal, { width: 1500, height: 950 }), { width: 572, height: 742 });
  assert.deepEqual(eva.settingsSize(compact, { width: 1500, height: 950 }), { width: 500, height: 568 });
  assert.deepEqual(eva.settingsSize(normal, { width: 520, height: 600.5 }), { width: 504, height: 584 });
});
