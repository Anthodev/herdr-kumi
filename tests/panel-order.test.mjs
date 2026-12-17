import assert from "node:assert/strict";
import { test } from "node:test";

import { arrangePanelSections, movePanelItem, targetAtGap } from "../mods/kumi-side/panel-order.js";

test("the section for other installed eligible mods is separate and preserves settings order", () => {
  const panel = (id, fields = {}) => ({ id, kind: "external", eligible: true, installed: true, enabled: false, ...fields });
  const panels = [
    panel("other-1"), panel("active", { enabled: true }), panel("files", { kind: "builtin" }),
    panel("other-2"), panel("missing", { installed: false }), panel("hidden", { eligible: false }),
  ];
  const { primary, other } = arrangePanelSections(panels);
  assert.deepEqual(primary.map(p => p.id), ["active", "files", "missing"]);
  assert.deepEqual(other.map(p => p.id), ["other-1", "other-2"]);
});

test("arrows and drops reorder only visible positions in their section", () => {
  const items = ["a", "inactive", "b", "invalid", "c"].map(id => ({ id, enabled: true }));
  const shown = [items[0], items[2], items[4]];
  const ids = moved => moved.map(item => item.id);
  assert.deepEqual(ids(movePanelItem(items, shown, "a", 1)), ["b", "inactive", "a", "invalid", "c"]);
  assert.deepEqual(ids(movePanelItem(items, shown, "a", targetAtGap(0, 3))), ["b", "inactive", "c", "invalid", "a"]);
  assert.deepEqual(ids(movePanelItem(items, shown, "c", targetAtGap(2, 0))), ["c", "inactive", "a", "invalid", "b"]);
  assert.equal(movePanelItem(items, shown, "a", targetAtGap(0, 1)), items);
  assert.equal(movePanelItem(items, shown, "inactive", 0), items);
  assert.equal(movePanelItem(items, shown, "a", -1), items);
});
