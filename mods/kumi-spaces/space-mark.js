// kumi: a space's marker (shared `space.marks`), stored apart from its name: an emoji or a
// Lucide icon, by space id. Pure, so tests/space-mark.test.mjs runs it in node. kumi-side's
// copy adds the edit plan (space-edit.js writes these); the tests pin both copies to the
// same reading of a stored value, so keep the shared rules identical in both files.

import { EMOJI } from "./space-text.js";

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

/** Every usable marker in a stored value, by space id; anything else reads as no markers. @param {unknown} raw @returns {SpaceMarks} */
export function normalizeMarks(raw) {
  /** @type {SpaceMarks} */
  const out = {};
  if (!isRecord(raw)) return out;
  for (const [id, mark] of Object.entries(raw)) {
    const kept = normalizeMark(mark);
    if (id && kept) out[id] = kept;
  }
  return out;
}

/** A space's marker from a stored value, or null when it has none. Only the requested
 * entry is read (own and enumerable, as normalizeMarks reads): an inherited or
 * prototype value reads as none, and no other entry is normalized. @param {unknown} raw @param {string} id @returns {SpaceMark | null} */
export function markOf(raw, id) {
  if (!id || !isRecord(raw)) return null;
  if (!Object.prototype.propertyIsEnumerable.call(raw, id)) return null;
  return normalizeMark(raw[id]);
}

/** A new stored value with `id`'s marker set (an unusable one clears it); the input is kept. @param {unknown} raw @param {string} id @param {unknown} mark @returns {SpaceMarks} */
export function withMark(raw, id, mark) {
  const out = normalizeMarks(raw);
  if (!id) return out;
  const kept = normalizeMark(mark);
  if (kept) out[id] = kept;
  else delete out[id];
  return out;
}

/** A new stored value without `id`'s marker; the input is kept. @param {unknown} raw @param {string} id @returns {SpaceMarks} */
export function withoutMark(raw, id) {
  const out = normalizeMarks(raw);
  if (id) delete out[id];
  return out;
}
