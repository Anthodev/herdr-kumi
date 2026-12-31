import assert from "node:assert/strict";
import { test } from "node:test";

import { panelEntries } from "../mods/kumi-tabs/panel-settings.js";
import { panelBecameUnavailable, panelHasButton, panelToolbar, shownTabWidth } from "../mods/kumi-tabs/panel-toolbar.js";

test("a chosen panel gets a button only while its mod is installed: no GitLab without gitlab-reviews", () => {
  assert.equal(panelHasButton({ enabled: true, installed: true }), true);
  assert.equal(panelHasButton({ enabled: true, installed: false }), false);
  assert.equal(panelHasButton({ enabled: false, installed: true }), false);
  const kumi = ["kumi-files", "kumi-project-search", "kumi-sessions", "kumi-tabs"]
    .map(name => ({ name, eligible: false }));
  const buttons = catalog => panelEntries(undefined, catalog).filter(panelHasButton).map(entry => entry.id);
  assert.deepEqual(buttons(kumi), ["files", "search", "sessions"]);
  assert.deepEqual(buttons(kumi.filter(mod => mod.name !== "kumi-project-search")), ["files", "sessions"]);
  assert.deepEqual(buttons([...kumi, { name: "gitlab-reviews", eligible: false }]), ["files", "search", "sessions", "gitlab"]);
  // Before kumi-tabs' first discovery (an empty catalog), the buttons stay.
  assert.deepEqual(buttons([]), ["files", "search", "sessions", "gitlab"]);
  // A stale catalog from before Notes was removed brings no Notes button back.
  assert.deepEqual(buttons([...kumi, { name: "kumi-notes", eligible: false }]), ["files", "search", "sessions"]);
});

test("close a shown panel only on the transition to unavailable", () => {
  assert.equal(panelBecameUnavailable(undefined, ["files"], "search"), false);
  assert.equal(panelBecameUnavailable(["files", "search"], ["files"], "search"), true);
  assert.equal(panelBecameUnavailable(["files"], ["files"], "search"), false);
  assert.equal(panelBecameUnavailable(["files", "search"], ["files"], "files"), false);
});

test("Editor stays out of the overflow; the menu reserves enough room for the rest", () => {
  const panels = ["a", "b", "c", "d", "e"];
  // Cells: 36 px each, 2 px apart; the tabs keep 110.
  const narrow = panelToolbar(panels, 221, 71, false, () => 60);
  assert.deepEqual(narrow.visible, []);
  assert.deepEqual(narrow.overflow, panels);
  assert.equal(narrow.width, 74);
  const fitting = panelToolbar(panels, 222, 71, false, () => 60);
  assert.deepEqual(fitting.visible, ["a"]);
  assert.deepEqual(fitting.overflow, ["b", "c", "d", "e"]);
  assert.equal(fitting.width, 112);
  const wide = panelToolbar(panels, 620, 71, true, () => 60);
  assert.equal(wide.labels, true);
  assert.deepEqual(wide.visible, panels);
  assert.deepEqual(wide.overflow, []);
  assert.equal(wide.width, 71 + 5 * 60 + 5 * 2);
});

test("all icons fit at their exact width, and no empty toolbar space is reserved", () => {
  const panels = ["a", "b"];
  assert.deepEqual(panelToolbar(panels, 184, 0, false, () => 60).visible, panels);
  assert.deepEqual(panelToolbar(panels, 183, 0, false, () => 60).visible, []);
  // Compact's cells are narrower.
  assert.equal(panelToolbar(panels, 164, 0, false, () => 60, 26).width, 54);
  assert.equal(panelToolbar([], 150, 0, false, () => 60).width, 0);
  assert.equal(panelToolbar([], 125, 71, false, () => 60).width, 36);
});

test("the shown tab leaves room for the count of the tabs out of view on each side", () => {
  assert.equal(shownTabWidth(300, 0, 1), 300);
  assert.equal(shownTabWidth(300, 0, 3), 260);
  assert.equal(shownTabWidth(300, 1, 3), 220);
  // Ten tabs and more: a wider count.
  assert.equal(shownTabWidth(300, 12, 13), 252);
  // Out of room, it still names the tab.
  assert.equal(shownTabWidth(130, 1, 3), 92);
  assert.equal(shownTabWidth(60, 1, 3), 60);
  // No room at all: never a negative width.
  for (const room of [0, -1, -40]) assert.equal(shownTabWidth(room, 0, 1), 0);
  assert.equal(shownTabWidth(-40, 1, 3), 0);
  // Before the first layout.
  assert.equal(shownTabWidth(Infinity, 1, 3), Infinity);
});
