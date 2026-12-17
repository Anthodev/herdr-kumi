import assert from "node:assert/strict";
import { test } from "node:test";

import { panelEntries } from "../mods/kumi-tabs/panel-settings.js";
import { panelBecameUnavailable, panelHasButton, panelToolbar } from "../mods/kumi-tabs/panel-toolbar.js";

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
});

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
