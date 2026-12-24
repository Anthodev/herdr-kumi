// The text field of a title, a step or a note. It is made when the pointer comes over the text and
// lies there unseen, so that the press itself puts the cursor where it lands and nothing moves.
import { TextareaState } from "gpui-base";
import { keys } from "herdr";

/** @typedef {"title" | "step" | "note"} Kind */
/** `at`: the step's line in the note. `was`: the title before. @typedef {{ kind: Kind, id: string, at: number, was: string, state: import("gpui-base").TextareaState }} Spot */

const MANY = 5000;

/** @param {Spot | null} spot @param {Kind} kind @param {string} id @param {number} [at] */
export const isSpot = (spot, kind, id, at = 0) => spot !== null && spot.kind === kind && spot.id === id && spot.at === at;

/**
 * @param {Kind} kind @param {string} id @param {number} at @param {string} text
 * @param {Record<"focus" | "blur" | "change" | "submit", (spot: Spot, cx: import("gpui-kit").Context) => void>} on
 * @returns {Spot}
 */
export function makeSpot(kind, id, at, text, on) {
  const state = TextareaState.new({ value: text }), spot = { kind, id, at, was: text, state };
  state.set_auto_grow(kind === "note" ? 3 : 1, MANY);
  for (const name of /** @type {const} */ (["focus", "blur", "change", "submit"])) state.on(name, (_e, cx) => on[name](spot, cx));
  return spot;
}

/** Puts an edit of format.js in the field, as typing would. @param {Spot} spot @param {import("./format.js").Edit} edit */
export function applyEdit({ state }, edit) {
  state.set_selected_range({ start: edit.from, end: edit.to });
  state.replace(edit.text);
  state.set_selected_range({ start: edit.start, end: edit.end });
}

// A field keeps these keys for itself, and F2 is Herdr's own (a tab's name): a binding on the panel's
// contexts wins over both. Herdr drops them when keys.json changes, so they are put back then.
const BINDINGS = [
  { keystroke: "f2", action: "kumi-notes.rename", context: "KumiNotes" },
  { keystroke: "f2", action: "kumi-notes.rename", context: "KumiNotes > Input" },
  { keystroke: "up", action: "kumi-notes.up", context: "KumiNotesStep > Input" },
  { keystroke: "down", action: "kumi-notes.down", context: "KumiNotesStep > Input" },
];
/** What keys.json said when they were last put in; every copy of the mod shares one keymap. */
let bound = "";
const sign = () => JSON.stringify(keys() ?? []);

export const unbound = () => sign() !== bound;

/** Not from render(). @param {import("gpui-kit").Context} cx */
export function bindKeys(cx) {
  if (!unbound()) return;
  bound = sign();
  cx.bind_keys(BINDINGS);
}
