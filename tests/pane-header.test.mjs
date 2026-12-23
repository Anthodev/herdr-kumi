// What a pane's header keeps as its pane narrows: the context meter's steps and the pane's place.
import assert from "node:assert/strict";
import test from "node:test";
import { headerTier, placeTier } from "../mods/kumi-pane/context/text.js";

test("the meter gives up its kanji and long gauge, its tokens, its gauge, then its percent", () => {
  const at = [760, 759, 560, 559, 420, 419, 300, 299].map(w => headerTier(w, 1));
  assert.deepEqual(at, ["wide", "full", "full", "bar", "bar", "percent", "percent", "none"]);
  assert.equal(headerTier(null, 1), "wide");
  // Plan limits beside it (Roundup's own tiers) keep their steps.
  assert.equal(headerTier(900, 1, true), "full");
  assert.equal(headerTier(null, 1, true), "full");
});

test("the branch goes before the folder, and a state's plate comes before both", () => {
  assert.deepEqual([480, 479, 220, 219, 140, 139].map(w => placeTier(w, 1)), ["all", "folder", "folder", "none", "none", "bare"]);
  assert.deepEqual([320, 319].map(w => placeTier(w, 1, true)), ["folder", "none"]);
  assert.equal(placeTier(undefined, 1), "all");
});

test("a width is measured in window pixels: the zoom counts", () => {
  assert.equal(headerTier(1120, 2), "full");
  assert.equal(placeTier(958, 2), "folder");
});
