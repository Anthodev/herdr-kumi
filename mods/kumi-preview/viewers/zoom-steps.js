// The zoom steps of the PDF and image viewers. Pure, so tests/zoom-steps.test.mjs runs it in node.

export const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** The step after `current` (the scale shown now, which Fit also has): up, the next larger
 *  one; down, the next smaller; at the ends it stays there. */
// kumi: the smaller steps' last rather than a reversed copy, and an if rather than a nested ternary.
export function nextZoom(current, up) {
  if (up) return ZOOMS.find((z) => z > current + 0.001) ?? ZOOMS.at(-1);
  return ZOOMS.filter((z) => z < current - 0.001).at(-1) ?? ZOOMS[0];
}
