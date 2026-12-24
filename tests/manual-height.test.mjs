import assert from "node:assert/strict";
import test from "node:test";
import { ManualHeight } from "../mods/kumi-agents/manual-height.js";

const KEY = "kumi.agentsManual.herdr-kumi";

test("a height set by hand is kept, then restored once when the block comes back at its base size", () => {
  const before = new ManualHeight();
  assert.deepEqual(before.look(KEY, { manual: true, now: 300, kept: undefined }), { keep: 300 });
  assert.equal(before.look(KEY, { manual: true, now: 300, kept: 300 }), null);
  const after = new ManualHeight();
  assert.deepEqual(after.look(KEY, { manual: true, now: 80, kept: 300 }), { restore: 300 });
  assert.equal(after.look(KEY, { manual: true, now: 80, kept: 300 }), null, "the layout still shows the old size");
  assert.equal(after.look(KEY, { manual: true, now: 300, kept: 300 }), null);
  assert.deepEqual(after.look(KEY, { manual: true, now: 80, kept: 300 }), { keep: 80 }, "a drag back to 80");
});

test("an automatic height is left alone, and a later drag wins over an older kept height", () => {
  const list = new ManualHeight();
  assert.equal(list.look(KEY, { manual: false, now: 120, kept: 300 }), null);
  assert.deepEqual(list.look(KEY, { manual: true, now: 200, kept: 300 }), { keep: 200 });
});

test("a refused restore doesn't stop the next drag from being kept", () => {
  const list = new ManualHeight();
  list.look(KEY, { manual: true, now: 80, kept: 300 });
  assert.deepEqual(list.look(KEY, { manual: true, now: 150, kept: 300 }), { keep: 150 });
});
