// The applets' rules (kumi-tabs' applet-state.js): a window's size, its button's mark, and which windows are open.
// tests/applet-windows.test.mjs opens and closes them.
import assert from "node:assert/strict";
import { test } from "node:test";

import { MARK, OpenApplets, appletSize, isApplet, markInset } from "../mods/kumi-tabs/applet-state.js";

const BAR = 28, view = { width: 1600, height: 1000 };

test("a window has the size its mod declares, px or a share, and a default for what it doesn't", () => {
  assert.deepEqual(appletSize({ width: 0.8, height: 0.8 }, BAR, view), { width: 0.8, height: 0.8 });
  assert.deepEqual(appletSize({ width: 980, height: 0.86 }, BAR, view), { width: 980, height: 0.86 });
  assert.deepEqual(appletSize(null, BAR, view), { width: 0.6, height: 0.75 });
  assert.deepEqual(appletSize({ width: 700, height: null }, BAR, view), { width: 700, height: 0.75 });
  assert.deepEqual(appletSize({ width: null, height: 500 }, BAR, view), { width: 0.6, height: 528 }, "the bar goes over the mod's own px");
});

test("a window never covers Herdr's own, whichever way its size is given", () => {
  assert.deepEqual(appletSize({ width: 1280, height: 0.93 }, BAR, { width: 1280, height: 820 }), { width: 1248, height: 0.93 });
  assert.deepEqual(appletSize({ width: 1, height: 1 }, BAR, view), { width: 1568, height: 968 });
  assert.deepEqual(appletSize({ width: 5000, height: 5000 }, BAR, view), { width: 1568, height: 968 });
  assert.deepEqual(appletSize({ width: 980, height: 600 }, BAR, undefined), { width: 980, height: 628 }, "size unknown: as declared");
});

test("a length too small to use is a mistake: the default takes its place, for that one only", () => {
  const usual = { width: 0.6, height: 0.75 };
  for (const wrong of [{ width: 2, height: 3 }, { width: 1.2, height: 1.2 }, { width: 0.001, height: 0.001 }, { width: 239, height: 159 }]) {
    assert.deepEqual(appletSize(wrong, BAR, view), usual, JSON.stringify(wrong));
  }
  assert.deepEqual(appletSize({ width: 980, height: 3 }, BAR, view), { width: 980, height: 0.75 });
  assert.deepEqual(appletSize({ width: 240, height: 160 }, BAR, view), { width: 240, height: 188 }, "the least there is");
  assert.deepEqual(appletSize({ width: 1.2, height: 0.5 }, BAR, undefined), { width: 0.6, height: 0.5 });
});

test("a small Herdr window wins over the least size", () => {
  assert.deepEqual(appletSize({ width: 300, height: 300 }, BAR, { width: 200, height: 150 }), { width: 168, height: 118 });
  assert.deepEqual(appletSize({ width: 0.8, height: 0.8 }, BAR, { width: 250, height: 200 }), { width: 0.8, height: 0.8 }, "a good share isn't taken for a mistake");
  assert.deepEqual(appletSize({ width: 2, height: 2 }, BAR, { width: 250, height: 200 }), { width: 0.6, height: 0.75 });
});

test("the corner mark stays off the icon in every cell, and off a label", () => {
  assert.equal(markInset(36, 40, null), 4);
  assert.equal(markInset(36, 40, 12), 4);
  for (const [cell, height, padding] of [[36, 40, null], [26, 26, null], [20, 40, null], [20, 26, null]]) {
    const inset = markInset(cell, height, padding);
    const icon = { right: (cell + 14) / 2, top: (height - 14) / 2 };
    const clear = cell - inset - MARK >= icon.right || inset + MARK <= icon.top;
    assert.ok(inset >= 1 && clear, `${cell} by ${height}: ${inset}`);
  }
  assert.ok(markInset(120, 26, 8) + MARK <= 8, "inside Compact's padding");
});

const entry = (id, o = {}) => ({ id, enabled: true, installed: true, eligible: true, opens: "applet", ...o });

test("a window is open from its bar's start to its end, whoever closes it", async () => {
  const windows = new OpenApplets();
  let changes = 0;
  const watch = async () => { await windows.change(); changes += 1; };
  assert.equal(windows.windowOf("ext-a"), null);
  let seen = watch();
  windows.add("o1", "ext-a");
  await seen;
  windows.add("o2", "ext-b");
  assert.equal(windows.windowOf("ext-a"), "o1");
  assert.equal(windows.windowOf("ext-b"), "o2", "several at once");
  seen = watch();
  windows.remove("o1");
  await seen;
  assert.equal(windows.windowOf("ext-a"), null);
  assert.equal(changes, 2);
  seen = watch();
  windows.remove("o1");
  await Promise.resolve();
  assert.equal(changes, 2, "a window already gone redraws nothing");
  windows.remove("o2");
  await seen;
});

test("a window replaced under the same key: the old one's end doesn't close the new one", () => {
  const windows = new OpenApplets();
  windows.add("o1", "ext-a");
  windows.add("o2", "ext-a");
  assert.equal(windows.windowOf("ext-a"), "o2");
  windows.remove("o1");
  assert.equal(windows.windowOf("ext-a"), "o2");
});

test("the windows of a panel unchecked or back in the side panel are strays at once", () => {
  const windows = new OpenApplets(), read = [];
  assert.deepEqual(windows.strays([], read), []);
  windows.add("o1", "ext-a");
  windows.add("o2", "ext-b");
  assert.deepEqual(windows.strays([entry("ext-a"), entry("ext-b")], read), []);
  for (const change of [{ enabled: false }, { opens: "sidebar" }]) {
    assert.equal(isApplet(entry("ext-a", change)), false);
    assert.deepEqual(windows.strays([entry("ext-a", change), entry("ext-b")], read), ["o1"]);
  }
  assert.deepEqual(windows.strays([entry("ext-b")], read), ["o1"], "no choice left at all");
});

test("a mod missing from one read of mods/ keeps its window; from two in a row, it closes", () => {
  for (const change of [{ installed: false, eligible: false }, { eligible: false }]) {
    const windows = new OpenApplets(), there = [entry("ext-a")], gone = [entry("ext-a", change)];
    const [first, second, third, fourth] = [[], [], [], []];
    windows.add("o1", "ext-a");
    assert.deepEqual(windows.strays(gone, first), []);
    assert.deepEqual(windows.strays(gone, first), [], "the same read, asked again");
    assert.deepEqual(windows.strays(there, second), [], "it was being updated");
    assert.deepEqual(windows.strays(gone, third), [], "and the count starts again");
    assert.deepEqual(windows.strays(gone, fourth), ["o1"]);
  }
});
