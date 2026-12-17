import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { glassOpacity, parseGlassOpacity, withGlassOpacity } from "../mods/kumi-side/glass-opacity.js";

test("Glass opacity accepts any integer percentage, including the endpoints", () => {
  for (const value of [0, 35, 57, 65, 99, 100]) assert.equal(glassOpacity(value), value);
  for (const value of [undefined, -1, "50", 50.5, 101, Infinity, NaN]) assert.equal(glassOpacity(value), null);
});

test("Manual input accepts whole percentages, not empty or malformed values", () => {
  for (const [input, expected] of [["0", 0], [" 57 ", 57], ["100", 100]]) {
    assert.equal(parseGlassOpacity(input), expected);
  }
  for (const input of ["", " ", "-1", "101", "1.5", "1e2", "0x10", "50%", "../50"]) {
    assert.equal(parseGlassOpacity(input), null);
  }
});

test("Glass opacity changes only the two base surfaces of either palette", () => {
  for (const mode of ["dark", "light"]) {
    const theme = JSON.parse(readFileSync(new URL(`../themes/kumi-glass-${mode}.json`, import.meta.url)));
    const copy = structuredClone(theme);
    const changed = withGlassOpacity(theme, 50);
    assert.deepEqual(changed, {
      ...copy,
      colors: {
        ...copy.colors,
        background: copy.colors.background.slice(0, 7) + "80",
        chrome: copy.colors.chrome.slice(0, 7) + "80",
      },
    });
    assert.deepEqual(theme, copy);
  }
});
