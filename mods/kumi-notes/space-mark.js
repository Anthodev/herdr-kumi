// Herdr loads helpers inside each mod. Read-only excerpts from kumi-spaces/space-text.js
// and space-mark.js; tests/toast-layout.test.mjs checks both against the originals.
export const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

/**
 * @typedef {{ emoji?: string, icon?: string }} SpaceMark
 * @typedef {Record<string, SpaceMark>} SpaceMarks
 */

/** The shared key holding every space's marker: `shared(SPACE_MARKS_KEY)`. */
export const SPACE_MARKS_KEY = "space.marks";
// The icons a marker may show: the Lucide catalogue vendored in kumi-side (panel-settings.js's
// LUCIDE_PATH there says the same). The kumi-side copy builds no path of its own either.
const ICON_PATH = /^mods\/kumi-side\/icons\/lucide\/[a-z0-9-]+\.svg$/;
// A bound on stored data: the longest single emoji (a ZWJ family with skin tones) fits inside.
const MAX_EMOJI = 64;

/** @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One whole emoji and nothing else (the caller trims a-priori text first). @param {unknown} value */
export function validEmoji(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_EMOJI) return false;
  return EMOJI.exec(value)?.[0] === value;
}

/** A vendored Lucide icon path, as `svg()` takes it. @param {unknown} path */
export function validMarkIcon(path) {
  return typeof path === "string" && path.length <= 200 && ICON_PATH.test(path);
}

/** A stored marker read strictly: a valid emoji wins over a valid icon, else none. @param {unknown} raw @returns {SpaceMark | null} */
export function normalizeMark(raw) {
  if (!isRecord(raw)) return null;
  if (validEmoji(raw.emoji)) return { emoji: /** @type {string} */ (raw.emoji) };
  if (validMarkIcon(raw.icon)) return { icon: /** @type {string} */ (raw.icon) };
  return null;
}

/** A space's marker from a stored value, or null when it has none. Only the requested
 * entry is read (own and enumerable, as normalizeMarks reads): an inherited or
 * prototype value reads as none, and no other entry is normalized. @param {unknown} raw @param {string} id @returns {SpaceMark | null} */
export function markOf(raw, id) {
  if (!id || !isRecord(raw)) return null;
  if (!Object.prototype.propertyIsEnumerable.call(raw, id)) return null;
  return normalizeMark(raw[id]);
}
