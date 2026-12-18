// The three-way update planner over blob ids: local (the installed mods/kumi-* files, hashed), base (the
// installed release's manifest) and new (the target release's manifest). Pure: updater.js runs the merges,
// folds them in with foldMerges and builds the stage from the entries.
//
// | local · base · new                                 | action                                  |
// |----------------------------------------------------|-----------------------------------------|
// | base = new (id and mode)                           | keep the local file (or its deletion)   |
// | local = base                                       | take the new file, or delete it         |
// | local = new                                        | keep                                    |
// | local only (gpui-kit.d.ts, the person's files)     | carry                                   |
// | edited here, deleted upstream                      | conflict-deleted (deleted-upstream)     |
// | deleted here, changed upstream                     | conflict (deleted-locally)              |
// | added on both sides, different                     | conflict (added-both)                   |
// | all three differ: local text / local binary        | merge (git merge-file) / conflict       |
//
// Any conflict blocks the whole update. A mod both releases ship but that is missing here stays out
// (`absent`); the files of a mod the new release drops go with its folder to the backup (`delete`).
import { MANIFEST_PATH, comparePaths, isBlobId, isModPath } from "./blob.js";

/** It hosts the updater: swapped last. */
export const HOST_MOD = "kumi-tabs";
const CHANGES = new Set(["take", "delete", "merge", "conflict", "conflict-deleted"]);
const CONFLICTS = new Set(["conflict", "conflict-deleted"]);
const FROM_NEW = new Set(["keep", "take", "merge"]);

export class InvalidPlan extends Error { }

/**
 * A map value: a blob id, a manifest entry, or null/absent for no file.
 * @typedef {string | { id: string, mode?: string | null } | null | undefined} Side
 * @typedef {{ id: string, mode: string | null }} Blob
 * @typedef {"keep" | "take" | "delete" | "merge" | "carry" | "conflict-deleted" | "conflict"} PlanAction
 * @typedef {"deleted-upstream" | "deleted-locally" | "added-both" | "binary" | "merge" | "merge-failed"} ConflictKind
 * `mode`: the new manifest's mode to give the staged file (keep, take, merge), null to keep the copy's.
 * `merged`: a merge whose clean result was folded in.
 * @typedef {{
 *   path: string, mod: string, action: PlanAction, localId: string | null, baseId: string | null,
 *   newId: string | null, mode: string | null, kind: ConflictKind | null, merged: boolean,
 * }} PlanEntry
 * Mod folders, sorted, kumi-tabs last. `added`: new, no local folder; `replaced`: local folder rebuilt
 * from the entries; `removed`: dropped by the new release, moved to the backup; `absent`: missing here,
 * left out.
 * @typedef {{ added: string[], replaced: string[], removed: string[], absent: string[] }} ModChanges
 * `pending`: merges not folded in yet; `ready`: no conflict and nothing pending.
 * @typedef {{ entries: PlanEntry[], mods: ModChanges, pending: string[],
 *   conflicts: { path: string, kind: ConflictKind }[], ready: boolean }} Plan
 * @typedef {"clean" | "conflict" | "failed"} MergeOutcome
 * @typedef {{ local: Map<string, Blob>, base: Map<string, Blob>, next: Map<string, Blob> }} Sides
 */

/** The mod folder of `mods/<mod>/…`. */
export function modOf(path) {
  return path.split("/")[1];
}

function blobOf(side, where) {
  if (side === null || side === undefined) return null;
  const id = typeof side === "string" ? side : side.id;
  const mode = typeof side === "string" ? null : side.mode ?? null;
  if (!isBlobId(id) || (mode !== null && typeof mode !== "string")) throw new InvalidPlan(`${where}: bad blob`);
  return { id, mode };
}

/** @returns {Map<string, Blob>} */
function blobs(map, name) {
  if (!(map instanceof Map)) throw new InvalidPlan(`${name}: expected a Map of path → blob id`);
  const result = new Map();
  for (const [path, side] of map) {
    if (!isModPath(path)) throw new InvalidPlan(`${name}: ${JSON.stringify(path)} is not a mods/kumi-* path`);
    const blob = blobOf(side, `${name} ${path}`);
    if (blob) result.set(path, blob);
  }
  return result;
}

function textTest(text) {
  if (typeof text === "function") return text;
  if (text instanceof Set) return path => text.has(path);
  return () => false;
}

function modsIn(map) {
  return new Set([...map.keys()].map(modOf));
}

/** @param {Sides} sides */
function modSets({ local, base, next }) {
  const here = modsIn(local);
  const before = modsIn(base);
  const after = modsIn(next);
  return {
    here, after,
    absent: new Set([...before].filter(mod => after.has(mod) && !here.has(mod))),
    removed: new Set([...before].filter(mod => !after.has(mod) && here.has(mod))),
  };
}

function modeChanged(b, n) {
  return Boolean(b?.mode && n?.mode && b.mode !== n.mode);
}

function changedUpstream(b, n) {
  if (!b || !n) return b !== n;
  return b.id !== n.id || modeChanged(b, n);
}

function decide(action, kind = null) {
  return { action, kind };
}

function bothChanged(l, b, n, text) {
  if (l && n && l.id === n.id) return decide("keep");
  if (!l) return n ? decide("conflict", "deleted-locally") : null;
  if (!n) return decide("conflict-deleted", "deleted-upstream");
  if (!b) return decide("conflict", "added-both");
  if (b.id === n.id) return decide("keep");
  return text ? decide("merge") : decide("conflict", "binary");
}

/** The action for one path, or null when nothing is there before or after (deleted on one or both sides). */
function classify(l, b, n, text) {
  if (!changedUpstream(b, n)) {
    if (!l) return null;
    return b ? decide("keep") : decide("carry");
  }
  if ((l?.id ?? null) === (b?.id ?? null)) return n ? decide("take") : decide("delete");
  return bothChanged(l, b, n, text);
}

/** @param {Sides} sides */
function planEntry(path, sides, mods, isText) {
  const mod = modOf(path);
  if (mods.absent.has(mod)) return null;
  const l = sides.local.get(path) ?? null;
  const b = sides.base.get(path) ?? null;
  const n = sides.next.get(path) ?? null;
  const decision = path === MANIFEST_PATH ? decide("take") : classify(l, b, n, isText(path));
  if (!decision) return null;
  const action = decision.action === "carry" && mods.removed.has(mod) ? "delete" : decision.action;
  return {
    path, mod, action, localId: l?.id ?? null, baseId: b?.id ?? null, newId: n?.id ?? null,
    mode: FROM_NEW.has(action) ? n?.mode ?? null : null, kind: decision.kind, merged: false,
  };
}

function hostLast(mods) {
  const sorted = [...mods].sort(comparePaths);
  return [...sorted.filter(mod => mod !== HOST_MOD), ...sorted.filter(mod => mod === HOST_MOD)];
}

/** @param {PlanEntry[]} entries @param {Sides} sides */
function modChanges(entries, sides, mods) {
  const changed = new Set(entries
    .filter(entry => CHANGES.has(entry.action) ||
      (entry.action === "keep" && modeChanged(sides.base.get(entry.path), sides.next.get(entry.path))))
    .map(entry => entry.mod));
  const shipped = [...mods.after].filter(mod => !mods.absent.has(mod));
  return {
    added: hostLast(shipped.filter(mod => !mods.here.has(mod))),
    replaced: hostLast(shipped.filter(mod => mods.here.has(mod) && changed.has(mod))),
    removed: hostLast(mods.removed),
    absent: hostLast(mods.absent),
  };
}

/** @param {PlanEntry[]} entries @param {ModChanges} mods @returns {Plan} */
function summarize(entries, mods) {
  const conflicts = entries.filter(entry => CONFLICTS.has(entry.action)).map(({ path, kind }) => ({ path, kind }));
  const pending = entries.filter(entry => entry.action === "merge" && !entry.merged).map(entry => entry.path);
  return { entries, mods, pending, conflicts, ready: !conflicts.length && !pending.length };
}

/**
 * Plans an update; entries are sorted by path (code point order), so equal inputs give equal plans.
 * `text`: the local files that are text (a Set of paths or a test); the rest is never merged.
 * @param {{ local: Map<string, Side>, base: Map<string, Side>, new: Map<string, Side>,
 *   text?: Set<string> | ((path: string) => boolean) }} input
 * @returns {Plan}
 */
export function planUpdate(input) {
  /** @type {Sides} */
  const sides = { local: blobs(input.local, "local"), base: blobs(input.base, "base"), next: blobs(input.new, "new") };
  const mods = modSets(sides);
  const isText = textTest(input.text);
  const paths = new Set([...sides.local.keys(), ...sides.base.keys(), ...sides.next.keys()]);
  if (mods.after.has(HOST_MOD)) paths.add(MANIFEST_PATH);
  const entries = [...paths].sort(comparePaths)
    .map(path => planEntry(path, sides, mods, isText))
    .filter(entry => entry !== null);
  return summarize(entries, modChanges(entries, sides, mods));
}

/** `git merge-file` exit status → outcome: 0 clean, 1-127 conflicts, anything else (255: binary, error) failed. */
export function mergeOutcome(code) {
  if (code === 0) return "clean";
  return Number.isInteger(code) && code > 0 && code < 128 ? "conflict" : "failed";
}

/** @param {PlanEntry} entry @returns {PlanEntry} */
function foldEntry(entry, outcome) {
  if (entry.action !== "merge" || entry.merged || outcome === undefined) return entry;
  if (outcome === "clean") return { ...entry, merged: true };
  if (outcome === "conflict") return { ...entry, action: "conflict", kind: "merge" };
  if (outcome === "failed") return { ...entry, action: "conflict", kind: "merge-failed" };
  throw new InvalidPlan(`${entry.path}: unknown merge outcome ${JSON.stringify(outcome)}`);
}

/**
 * Folds merge outcomes (path → MergeOutcome) into the plan: clean keeps the merge (merged: true), a
 * conflict or failure turns it into a conflict. Merges without an outcome stay pending; folding the
 * same outcomes again changes nothing.
 * @param {Plan} plan
 * @param {Map<string, MergeOutcome>} outcomes
 * @returns {Plan}
 */
export function foldMerges(plan, outcomes) {
  return summarize(plan.entries.map(entry => foldEntry(entry, outcomes.get(entry.path))), plan.mods);
}
