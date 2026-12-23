// kumi: source for the synced color helpers. Edit here, then run scripts/sync-eva.sh.
// Pure (tests run it in node): theme colors are "#rrggbb", or "#rrggbbaa" in the Glass themes.

/** @typedef {`#${string}`} Color */

const parts = (/** @type {string} */ c) => [1, 3, 5].map(i => Number.parseInt(String(c).slice(i, i + 2), 16));
const two = (/** @type {number} */ n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

/**
 * A theme color with a two-digit hex alpha, typed as the Color gpui's methods take. A color that
 * has its own alpha (Glass themes: "#rrggbbaa") has it replaced.
 * @param {string} c @param {string} aa @returns {Color}
 */
export const veil = (c, aa) => /** @type {Color} */ (String(c).slice(0, 7) + aa);

/** `share` (0 to 1) of `over` mixed into `base`, opaque. @param {string} base @param {string} over @param {number} share @returns {Color} */
export function mix(base, over, share) {
  const a = parts(base), b = parts(over);
  return /** @type {Color} */ (`#${a.map((v, i) => two(v + (b[i] - v) * share)).join("")}`);
}

/** A color as it shows over `base`: its alpha, if it has one, blended in. @param {string} c @param {string} base @returns {Color} */
export function flat(c, base) {
  const alpha = String(c).length > 7 ? Number.parseInt(c.slice(7, 9), 16) / 255 : 1;
  return mix(base, c, alpha);
}

/** WCAG relative luminance, ignoring any alpha. @param {string} c */
export function luminance(c) {
  const [r, g, b] = parts(c).map(v => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast of two colors, 1 to 21, ignoring any alpha. @param {string} a @param {string} b */
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * `color` darkened toward black only as far as it takes to read at `target` on `surface`.
 * @param {string} color @param {string} surface @param {number} [target] @returns {Color}
 */
export function darkenTo(color, surface, target = 4.5) {
  for (let share = 0; share < 1; share += 0.01) {
    const tried = mix(color, "#000000", share);
    if (contrast(tried, surface) >= target) return tried;
  }
  return "#000000";
}
