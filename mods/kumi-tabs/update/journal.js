// The update journal (kumi/update/<id>/journal.json): one update's state, written with a CAS write before
// each step, because a swap reloads kumi-tabs and strands the old copy's tasks: the fresh copy reads the
// journal and resumeAction tells it what to do. Pure: updater.js reads, probes the PID and writes.
//
// idle → downloading → verified → planned → staged → swapping → swapped → finishing → done | rolled-back | aborted
// Every step up to `staged` can be redone. apply.sh owns the states after `staged` (its `state` file:
// swapping, swapped, finishing, done, rolling-back, rolled-back) and may pass several before the orchestrator
// looks again: `advance` follows it there. Undo is done → rolling-back → rolled-back.
import { parseVersion } from "./release.js";

export const JOURNAL_VERSION = 1;
/** `apply.sh resume` runs for one swap before the next start rolls it back instead. */
export const MAX_RESUMES = 3;
/** @type {readonly JournalState[]} */
export const STATES = Object.freeze([
  "idle", "downloading", "verified", "planned", "staged", "swapping", "swapped", "finishing", "done", "rolling-back",
  "rolled-back", "aborted",
]);
/** apply.sh's own states (its `state` file), in a journal only once it ran. */
export const SCRIPT_STATES = Object.freeze(["swapping", "swapped", "finishing", "done", "rolling-back", "rolled-back"]);
/** Moves besides staying put (a self-transition only updates fields). */
export const TRANSITIONS = Object.freeze({
  idle: Object.freeze(["downloading", "aborted"]),
  downloading: Object.freeze(["verified", "aborted"]),
  verified: Object.freeze(["planned", "aborted"]),
  planned: Object.freeze(["staged", "aborted"]),
  staged: Object.freeze(["swapping", "aborted"]),
  swapping: Object.freeze(["swapped", "rolling-back"]),
  swapped: Object.freeze(["finishing", "rolling-back"]),
  finishing: Object.freeze(["done"]),
  done: Object.freeze(["rolling-back"]),
  "rolling-back": Object.freeze(["rolled-back"]),
  "rolled-back": Object.freeze([]),
  aborted: Object.freeze([]),
});
const FIXED = new Set(["v", "id", "state", "mode", "from", "to", "createdAt", "updatedAt"]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const NEXT_STEP = Object.freeze({ idle: "download", downloading: "download", verified: "plan", planned: "stage", staged: "swap" });

export class InvalidJournal extends Error { }
export class IllegalTransition extends Error { }

/**
 * @typedef {"idle" | "downloading" | "verified" | "planned" | "staged" | "swapping" | "swapped" | "finishing" |
 *   "done" | "rolling-back" | "rolled-back" | "aborted"} JournalState
 * `mode`: a copied install or a git checkout. `pid`: apply.sh while it runs. `attempts`: `apply.sh resume`
 * runs a fresh kumi-tabs started. `undo`: an Undo (apply.sh rollback) was asked after `done`. Other keys
 * (the plan, the backup folder…) are kept as they are.
 * @typedef {{
 *   v: 1, id: string, state: JournalState, mode: "copy" | "checkout", from: string, to: string,
 *   pid: number | null, attempts: number, undo: boolean, error: string | null,
 *   createdAt: string, updatedAt: string, [key: string]: unknown,
 * }} Journal
 * @typedef {"none" | "continue" | "wait" | "ack" | "resume" | "rollback" | "cleanup"} ResumeKind
 * `step`, for continue: the step to (re)do.
 * @typedef {{ action: ResumeKind, step: "download" | "plan" | "stage" | "swap" | null, reason: string }} ResumeAction
 * `pidAlive`: the journal's apply.sh still runs (its command line, not only `kill -0`: PIDs get reused).
 * `installed`: this kumi-tabs' install/VERSION.
 * @typedef {{ pidAlive?: boolean, installed?: string | null }} ResumeProbe
 */

function isTime(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** @type {ReadonlyArray<readonly [string, (value: any) => boolean]>} */
const CHECKS = Object.freeze([
  ["id", value => typeof value === "string" && ID.test(value)],
  ["state", value => STATES.includes(value)],
  ["mode", value => value === "copy" || value === "checkout"],
  ["from", value => parseVersion(value) !== null],
  ["to", value => parseVersion(value) !== null],
  ["pid", value => value === null || (Number.isSafeInteger(value) && value > 0)],
  ["attempts", value => Number.isSafeInteger(value) && value >= 0],
  ["undo", value => typeof value === "boolean"],
  ["error", value => value === null || typeof value === "string"],
  ["createdAt", isTime],
  ["updatedAt", isTime],
]);

/** @returns {Journal} */
function validate(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value) || value.v !== JOURNAL_VERSION) {
    throw new InvalidJournal("Not a version 1 update journal");
  }
  const bad = CHECKS.find(([key, valid]) => !valid(value[key]));
  if (bad) throw new InvalidJournal(`Bad journal ${bad[0]}: ${JSON.stringify(value[bad[0]]) ?? "undefined"}`);
  return value;
}

/** @param {string} from @param {string} to */
export function canTransition(from, to) {
  if (!STATES.includes(/** @type {JournalState} */ (from)) || !STATES.includes(/** @type {JournalState} */ (to))) {
    return false;
  }
  return from === to || TRANSITIONS[from].includes(to);
}

/**
 * Whether `to` is `from` or comes after it through TRANSITIONS, in any number of moves.
 * @param {string} from @param {string} to
 */
export function canReach(from, to) {
  if (!canTransition(from, from) || !canTransition(to, to)) return false;
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const state = queue.shift();
    if (state === to) return true;
    for (const next of TRANSITIONS[state]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * A new journal, `idle`.
 * @param {{ id: string, mode: "copy" | "checkout", from: string, to: string, at?: string }} start
 * @returns {Journal}
 */
export function createJournal({ id, mode, from, to, at }) {
  const time = at ?? new Date().toISOString();
  return validate({
    v: JOURNAL_VERSION, id, state: "idle", mode, from, to, pid: null, attempts: 0, undo: false, error: null,
    createdAt: time, updatedAt: time,
  });
}

/**
 * The journal moved to `state` (or staying, to update `fields`); throws IllegalTransition for a move
 * TRANSITIONS doesn't allow, InvalidJournal for a field it can't change or a bad value.
 * @param {Journal} journal
 * @param {JournalState} state
 * @param {Record<string, unknown>} [fields]
 * @param {string} [at] ISO time
 * @returns {Journal}
 */
export function transition(journal, state, fields = {}, at = new Date().toISOString()) {
  validate(journal);
  if (!canTransition(journal.state, state)) throw new IllegalTransition(`Journal ${journal.state} → ${state}`);
  const fixed = Object.keys(fields).filter(key => FIXED.has(key));
  if (fixed.length) throw new InvalidJournal(`A transition can't set ${fixed.join(", ")}`);
  return validate({ ...journal, ...fields, state, updatedAt: at });
}

/**
 * The journal moved to `state` even through several moves at once: apply.sh's `state` file may be several
 * states ahead when the orchestrator looks (it ran while kumi-tabs reloaded). Throws IllegalTransition when
 * `state` can't come after the journal's, as `transition` does for the fields.
 * @param {Journal} journal
 * @param {JournalState} state
 * @param {Record<string, unknown>} [fields]
 * @param {string} [at] ISO time
 * @returns {Journal}
 */
export function advance(journal, state, fields = {}, at = new Date().toISOString()) {
  validate(journal);
  if (!canReach(journal.state, state)) throw new IllegalTransition(`Journal ${journal.state} → ${state}`);
  const fixed = Object.keys(fields).filter(key => FIXED.has(key));
  if (fixed.length) throw new InvalidJournal(`A transition can't set ${fixed.join(", ")}`);
  return validate({ ...journal, ...fields, state, updatedAt: at });
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

/**
 * The journal's text: keys sorted at every level, so the same journal always gives the same text for
 * the next CAS write's `expected`.
 * @param {Journal} journal
 */
export function serializeJournal(journal) {
  return `${JSON.stringify(canonical(validate(journal)), null, 2)}\n`;
}

/**
 * @param {string} text
 * @returns {Journal}
 */
export function parseJournal(text) {
  if (typeof text !== "string") throw new InvalidJournal("journal.json is not text");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new InvalidJournal("journal.json is not JSON");
  }
  return validate(value);
}

/** @returns {ResumeAction} */
function decision(action, reason, step = null) {
  return { action, step, reason };
}

/** @param {Journal} journal @param {ResumeProbe} probe */
function beforeSwap(journal, { installed }) {
  if (installed !== journal.from) {
    return decision("cleanup", `Kumi is ${installed ?? "unknown"} now, not ${journal.from}: the update is stale`);
  }
  return decision("continue", `Resume the update to ${journal.to}`, NEXT_STEP[journal.state]);
}

/** @param {Journal} journal @param {ResumeProbe} probe */
function duringSwap(journal, { pidAlive, installed }) {
  if (pidAlive && journal.state === "swapped" && installed === journal.to) {
    return decision("ack", `apply.sh waits for the new kumi-tabs ${journal.to} to report`);
  }
  if (pidAlive) return decision("wait", "apply.sh is still swapping");
  if (journal.attempts >= MAX_RESUMES) return decision("rollback", `apply.sh resume failed ${journal.attempts} times`);
  return decision("resume", "apply.sh stopped during the swap");
}

/** @param {Journal} _journal @param {ResumeProbe} probe */
function rollingBack(_journal, { pidAlive }) {
  if (pidAlive) return decision("wait", "apply.sh is rolling back");
  return decision("rollback", "Finish the interrupted rollback");
}

/** @param {Journal} journal @param {ResumeProbe} probe */
function afterSwap(journal, { pidAlive }) {
  if (pidAlive) return decision("wait", "apply.sh is still running");
  if (journal.state === "done" && journal.undo) return decision("rollback", "Finish the interrupted Undo");
  return decision("cleanup", `The update ended: ${journal.state}`);
}

const RESUME = Object.freeze({
  idle: beforeSwap, downloading: beforeSwap, verified: beforeSwap, planned: beforeSwap, staged: beforeSwap,
  swapping: duringSwap, swapped: duringSwap, finishing: duringSwap, done: afterSwap, "rolling-back": rollingBack,
  "rolled-back": afterSwap, aborted: afterSwap,
});

/**
 * What a fresh kumi-tabs does with the journal it finds (call it holding the update lock):
 * none (no update); continue (redo `step`: download, plan, stage or swap); wait (apply.sh still runs:
 * look again later); ack (this is the new code apply.sh waits for: check `herdr-app status`, write
 * `ack`); resume (apply.sh died swapping: run `apply.sh resume`, counting it in `attempts`); rollback
 * (`apply.sh rollback`: resumes kept failing, or an Undo was cut short); cleanup (the update ended or
 * went stale: remove its work files, keeping what Undo needs).
 * @param {Journal | null} journal
 * @param {ResumeProbe} [probe]
 * @returns {ResumeAction}
 */
export function resumeAction(journal, probe = {}) {
  if (!journal) return decision("none", "No update in progress");
  validate(journal);
  return RESUME[journal.state](journal, { pidAlive: Boolean(probe.pidAlive), installed: probe.installed ?? null });
}
