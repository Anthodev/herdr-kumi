// kumi: a space's marker (shared `space.marks`), stored apart from its name: an emoji or a
// Lucide icon, by space id, and the one edit plan space-edit.js applies. Pure, so
// tests/space-mark.test.mjs runs it in node. kumi-spaces' copy reads the same stored value
// to draw it; the tests pin both copies to the same reading, so keep the shared rules
// (everything above planSpaceEdit) identical in both files.

/**
 * @typedef {{ emoji?: string, icon?: string }} SpaceMark
 * @typedef {Record<string, SpaceMark>} SpaceMarks
 * @typedef {{ id: string, name: string, named: boolean }} EditableSpace
 */

/** The shared key holding every space's marker: `shared(SPACE_MARKS_KEY)`. */
export const SPACE_MARKS_KEY = "space.marks";
// The icons a marker may show: the Lucide catalogue vendored here (panel-settings.js's
// LUCIDE_PATH says the same).
const ICON_PATH = /^mods\/kumi-side\/icons\/lucide\/[a-z0-9-]+\.svg$/;
// A bound on stored data: the longest single emoji (a ZWJ family with skin tones) fits inside.
const MAX_EMOJI = 64;
// kumi: a copy of kumi-spaces/space-text.js's EMOJI (a mod loads from its own folder only):
// one whole leading emoji of a name, VS16, skin tones, flags and keycaps included.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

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

/** The most a space's name may hold (after trimming). */
export const NAME_MAX = 120;
/** Whether a (trimmed) name holds a control character. @param {string} value */
function hasControl(value) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1F || code === 0x7F) return true;
  }
  return false;
}

/** @param {string} error */
const fail = (error) => ({ ok: false, error });

/**
 * The marker an edit asks for, by mode: an emoji, an icon, or none (the marker comes off).
 * @param {unknown} mode @param {unknown} emoji @param {unknown} icon
 * @returns {{ mark: SpaceMark | null } | { error: string }}
 */
function markerFor(mode, emoji, icon) {
  if (mode === "none") return { mark: null };
  if (mode === "emoji") {
    const value = typeof emoji === "string" ? emoji.trim() : "";
    if (value === "") return { error: "Type or paste an emoji, or choose None." };
    if (!validEmoji(value)) return { error: "That is not a single emoji." };
    return { mark: { emoji: value } };
  }
  if (mode === "icon") {
    if (!validMarkIcon(icon)) return { error: "Choose an icon from the list." };
    return { mark: { icon: /** @type {string} */ (icon) } };
  }
  return { error: "Choose Emoji, Icon or None." };
}

/**
 * The fields space-edit.js opens with: the name it holds (empty while the space is called
 * after where it is), and the stored marker as a mode with its value.
 * @param {EditableSpace | null | undefined} space @param {unknown} marksRaw
 */
export function editStateFor(space, marksRaw) {
  const mark = space ? markOf(marksRaw, space.id) : null;
  const state = {
    nameValue: space?.named ? space.name : "",
    mode: "none", emojiValue: "", iconPath: null,
  };
  if (mark?.emoji) {
    state.mode = "emoji";
    state.emojiValue = mark.emoji;
  } else if (mark?.icon) {
    state.mode = "icon";
    state.iconPath = mark.icon;
  }
  return state;
}

/**
 * What saving an edit does, decided without touching anything: the name to rename to
 * (`null`: leave it; `""`: clear a named space back to its automatic name), the stored
 * value to write, and whether it changes. The name is validated and renamed only when
 * the field changed since the dialog opened (`initialName`, the snapshot from
 * editStateFor, compared trimmed): a marker-only save never re-applies the opened name
 * over a concurrent rename — empty while automatic included — and an unchanged legacy
 * name past the limits does not block it. A changed name that is already the space's
 * current name needs no rename. Without `initialName`, the space's current name stands
 * in for the opened one. A missing space or an invalid changed field is an error and
 * changes nothing.
 * @param {{ marks: unknown, space: EditableSpace | null | undefined, name: unknown,
 *   initialName?: unknown, mode: unknown, emoji: unknown, icon: unknown }} input
 */
export function planSpaceEdit(input) {
  const { marks, space, name, initialName, mode, emoji, icon } = input ?? {};
  if (!space?.id) return fail("This space is no longer available.");
  if (typeof name !== "string") return fail("The name is invalid.");
  const trimmed = name.trim();
  const currentRaw = space.named ? space.name : "";
  const current = typeof currentRaw === "string" ? currentRaw.trim() : currentRaw;
  const openedRaw = typeof initialName === "string" ? initialName : currentRaw;
  const opened = typeof openedRaw === "string" ? openedRaw.trim() : openedRaw;
  const nameChanged = trimmed !== opened;
  if (nameChanged) {
    if (hasControl(trimmed)) return fail("The name contains control characters.");
    if (trimmed.length > NAME_MAX) return fail(`The name is too long (${NAME_MAX} characters at most).`);
  }
  const marker = markerFor(mode, emoji, icon);
  if ("error" in marker) return fail(marker.error);
  const next = withMark(marks, space.id, marker.mark);
  return {
    ok: true,
    rename: !nameChanged || trimmed === current ? null : trimmed,
    marks: next,
    markChanged: JSON.stringify(normalizeMarks(marks)) !== JSON.stringify(next),
  };
}
