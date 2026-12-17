import assert from "node:assert/strict";
import { test } from "node:test";

import { panelBecameUnavailable, panelToolbar } from "../mods/kumi-tabs/panel-toolbar.js";

test("close a shown panel only on the transition to unavailable", () => {
  assert.equal(panelBecameUnavailable(undefined, ["files"], "search"), false);
  assert.equal(panelBecameUnavailable(["files", "search"], ["files"], "search"), true);
  assert.equal(panelBecameUnavailable(["files"], ["files"], "search"), false);
  assert.equal(panelBecameUnavailable(["files", "search"], ["files"], "files"), false);
});

test("Editor stays out of the overflow; the menu reserves enough room for the rest", () => {
  const panels = ["a", "b", "c", "d", "e"];
  const narrow = panelToolbar(panels, 202, 71, false, () => 60);
  assert.deepEqual(narrow.visible, []);
  assert.deepEqual(narrow.overflow, panels);
  assert.equal(narrow.width, 66);
  const fitting = panelToolbar(panels, 208, 71, false, () => 60);
  assert.deepEqual(fitting.visible, ["a"]);
  assert.deepEqual(fitting.overflow, ["b", "c", "d", "e"]);
  assert.equal(fitting.width, 96);
  const wide = panelToolbar(panels, 620, 71, true, () => 60);
  assert.equal(wide.labels, true);
  assert.deepEqual(wide.visible, panels);
  assert.deepEqual(wide.overflow, []);
});

test("all icons fit at their exact width, and no empty toolbar space is reserved", () => {
  const panels = ["a", "b"];
  assert.deepEqual(panelToolbar(panels, 164, 0, false, () => 60).visible, panels);
  assert.equal(panelToolbar([], 150, 0, false, () => 60).width, 0);
  assert.equal(panelToolbar([], 125, 71, false, () => 60).width, 24);
});
