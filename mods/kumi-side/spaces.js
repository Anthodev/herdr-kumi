// kumi: what the sidebar's menus (menus.js) take from the spaces list of Herdr's `sheet-side`: a
// space's place, the space colors and the machines the core knows. The list itself (SpaceList,
// part "spaces") is gone: layout:herdr-kumi draws its spaces with kumi-spaces. The removed code is in
// ~/.config/herdr-app-backups/2026-12-16-kumi-side-lists/.

import { hc, layoutOptions } from "herdr";

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
// kumi: a second, sober row under the same swatches: hex tones between the theme hues, each
// far from the six STRONG letter tones below and mid-toned enough to read as a tile and
// under the chrome check in light and dark alike. Every reader of `space.colors` takes a
// hex as itself (kumi-spaces' spaceFill, the toast marker, markFill below), so no reader
// needs to know these names.
export const PALETTE2 = [
  ["#819146", "Olive"], ["#667b93", "Slate"], ["#a9606e", "Wine"],
  ["#ae8b33", "Mustard"], ["#976fa4", "Plum"], ["#968673", "Taupe"],
];
// Theme colors can be too pale under a letter, so with letter marks color names map to one
// strong color per hue, light and dark alike.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const lettersOn = () => layoutOptions().space_marks === "letter";
// The color a space shows: the swatches in its menu use the same one.
export const markFill = (t, color) => lettersOn() && STRONG[color ?? DEFAULT_COLOR] || colorFill(t, color);

const colorFill = (t, color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
  ? color : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  if (result.code !== 0) return null;
  // kumi: a broken answer reads as no answer rather than throwing.
  try { return (JSON.parse(result.stdout).machines ?? []).filter(m => !m.temporary); } catch { return null; }
}
