import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { glassCatppuccin, glassOpacity, parseGlassOpacity, showGlassOpacity, withGlassOpacity } from "../mods/kumi-side/glass-opacity.js";

test("Glass opacity stays visible only on Linux for base and canonical Glass themes", () => {
  const themes = ["dark", "catppuccin", "light"].map(mode => ({ theme: `kumi-glass-${mode}` }));
  const visible = (current, linux = true) => showGlassOpacity({ linux, current }, themes);
  for (const { theme } of themes) {
    const variants = Array.from({ length: 101 }, (_, opacity) => `${theme}-${opacity}`);
    for (const name of [theme, ...variants]) {
      assert.equal(visible(name), true, name);
      assert.equal(visible(name, false), false, name);
    }
    for (const suffix of ["", "00", "040", "-1", "101", "1.5", "40%", "40 ", "40-50", "custom"]) {
      assert.equal(visible(`${theme}-${suffix}`), false, suffix);
    }
  }
  for (const mode of ["dark", "light"]) {
    for (const suffix of ["", "-0", "-57"]) assert.equal(visible(`kumi-glass-${mode}-accent${suffix}`), true, mode + suffix);
  }
  for (const name of ["kumi-dark", "kumi-light-40", "kumi-glass-other-40", "kumi-dark-accent", "kumi-glass-catppuccin-accent"]) assert.equal(visible(name), false, name);
});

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

test("Glass Catppuccin keeps Mocha's palette under Glass, its selection tinted with the accent", () => {
  const mocha = JSON.parse(readFileSync(new URL("../mods/kumi-tabs/install/themes/catppuccin-mocha.json", import.meta.url)));
  const { foreground: ink, accent } = mocha.colors;
  assert.deepEqual(glassCatppuccin(Object.freeze(mocha.colors)), {
    ...mocha.colors, background: "#1e1e2ed1", chrome: "#181825c7", canvas: "#00000000", popover: "#1e1e2ef8",
    surface: `${ink}12`, raised: `${ink}2e`, border: `${ink}1f`, input: `${ink}38`,
    hover: `${accent}12`, selected: `${accent}24`,
    muted: "#b9c0da", dim: "#949ab3", idle: "#949ab3", unknown: "#949ab3",
  });
});

for (const [name, popover] of [
  ["kumi-glass-dark", "#18181bf7"],
  ["kumi-glass-light", "#fffffff7"],
  ["catppuccin-mocha", "#1e1e2ef8"],
]) {
  test(`Glass ${name} keeps 15% of the background transparency on popovers`, () => {
    const theme = JSON.parse(readFileSync(new URL(`../themes/${name}.json`, import.meta.url)));
    if (name === "catppuccin-mocha") theme.colors = glassCatppuccin(theme.colors);
    assert.equal(theme.colors.popover, popover);
    const copy = structuredClone(theme);
    for (const [percent, alpha, popupAlpha] of [
      [0, "00", "d9"], [40, "66", "e8"], [41, "69", "e9"],
      [50, "80", "ec"], [60, "99", "f0"], [100, "ff", "ff"],
    ]) {
      assert.deepEqual(withGlassOpacity(theme, percent), {
        ...copy,
        colors: {
          ...copy.colors,
          background: copy.colors.background.slice(0, 7) + alpha,
          chrome: copy.colors.chrome.slice(0, 7) + alpha,
          popover: popover.slice(0, 7) + popupAlpha,
        },
      }, `${percent}%`);
    }
    assert.deepEqual(theme, copy);
  });
}
