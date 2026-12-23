// kumi: source for the synced history of agents' states. Edit here, then run scripts/sync-eva.sh.
// Pure (tests run it in node). Herdr gives each agent its state and since when (`agents()`:
// `status`, `since`), not what came before: kumi-tabs, the one Kumi block always on screen,
// watches the agents and keeps their transitions in shared `kumi.stateHistory`; every other mod
// only reads it. Only what was seen is kept: a stretch nobody watched (Herdr closed, the computer
// asleep, another layout) is unknown, and shows empty.

/** The shared key, written by kumi-tabs alone. */
export const HISTORY_KEY = "kumi.stateHistory";
/** What a strip shows, in ms. */
export const WINDOW = 3_600_000;
// Two looks less than this apart leave nothing unknown between them.
const GAP = 60_000;
// `since` and our own clock can disagree by a moment.
const SLACK = 1000;
const MAX_MARKS = 40;
const MAX_AGENTS = 100;
const STATES = new Set(["working", "blocked", "done", "idle"]);

/**
 * A state from a moment on, until the next mark; null: unknown.
 * @typedef {[at: number, status: string | null]} Mark
 * @typedef {{ v: 1, agents: Record<string, Mark[]> }} History
 * @typedef {{ address: string, status: string, since: number | null }} Agent
 */

const isMark = (/** @type {any} */ m) => Array.isArray(m) && Number.isFinite(m[0]) && (m[1] === null || STATES.has(m[1]));

/** An agent's stored marks, oldest first; [] for anything else. @param {any} history @param {string} address @returns {Mark[]} */
function marksOf(history, address) {
  const agents = history?.v === 1 ? history.agents : null;
  if (!agents || typeof agents !== "object" || !Object.prototype.hasOwnProperty.call(agents, address)) return [];
  const marks = agents[address];
  return Array.isArray(marks) ? marks.filter(isMark) : [];
}

/** Adds a mark; one at the same moment as the last takes its place. @param {Mark[]} marks @param {number} at @param {string | null} status */
function push(marks, at, status) {
  const last = marks.at(-1);
  if (last && last[0] >= at) marks.pop();
  marks.push([last ? Math.max(at, last[0]) : at, status]);
}

/**
 * Moves the start of the current state back to `since` when Herdr only now says it: it leaves
 * `since` out for a moment after a start, and what looked like a gap then was the same state.
 * Marks of another state in between stay (a done agent someone looked at). @param {Mark[]} marks @param {string} status @param {number} since
 */
function backdate(marks, status, since) {
  let i = marks.length;
  while (i > 0 && marks[i - 1][0] >= since - SLACK && (marks[i - 1][1] === null || marks[i - 1][1] === status)) i--;
  const before = marks[i - 1];
  if (before && before[0] >= since - SLACK) return;
  marks.splice(i, marks.length, [since, status]);
}

/**
 * An agent's marks after a look at it, the same array when nothing changed.
 * @param {Mark[]} old @param {Agent} agent @param {number} now
 * @param {number | null} watched when it was last looked at in this run, null at first sight
 */
function look(old, agent, now, watched) {
  const { status } = agent;
  const since = Number.isFinite(agent.since) && agent.since > 0 ? Math.min(Number(agent.since), now) : null;
  let marks = old.slice();
  const unchanged = marks.length > 0 && since !== null && since <= marks.at(-1)[0] + SLACK;
  // Unknown meanwhile, but its state is older than that: it never changed.
  if (unchanged && marks.at(-1)[1] === null) marks.pop();
  const last = marks.at(-1);
  if (!last) return /** @type {Mark[]} */ ([[since ?? now, status]]);
  if (unchanged) {
    // Same report, another word for it: a done agent someone looked at turns idle.
    if (last[1] !== status) push(marks, now, status);
    else if (since < last[0] - SLACK) backdate(marks, status, since);
  } else {
    const start = since ?? now, known = Math.max(watched ?? last[0], last[0]);
    const blind = last[1] === null || start - known > GAP;
    if (blind && last[1] !== null) push(marks, known, null);
    if (blind || last[1] !== status) push(marks, start, status);
  }
  return marks.length === old.length && marks.every((m, i) => m === old[i]) ? old : marks;
}

/** Drops what ended before the window, and the oldest marks past the cap. @param {Mark[]} marks @param {number} now */
function trim(marks, now) {
  const from = now - WINDOW;
  const kept = marks.filter((_, i) => i === marks.length - 1 || marks[i + 1][0] > from);
  return kept.slice(-MAX_MARKS);
}

/** Watches the agents for as long as its owner lives. */
export class StateRecorder {
  /** @type {Set<string>} */ #seen = new Set();
  /** @type {number | null} */ #at = null;

  /**
   * Looks at the agents: call it when they change, and every `LOOK_EVERY` ms so that a long quiet
   * stretch counts as watched. Returns the history to store, or null when nothing changed, which
   * is nearly always: shared values are written to disk.
   * @param {unknown} stored `shared(HISTORY_KEY)` @param {readonly Agent[]} agents @param {number} now
   * @returns {History | null}
   */
  observe(stored, agents, now) {
    /** @type {Map<string, Mark[]>} */ const changed = new Map();
    const present = new Set();
    for (const agent of agents) {
      if (!STATES.has(agent.status)) continue;
      present.add(agent.address);
      const old = marksOf(stored, agent.address);
      const next = look(old, agent, now, this.#seen.has(agent.address) ? this.#at : null);
      if (next !== old) changed.set(agent.address, next);
    }
    for (const address of this.#seen) {
      if (present.has(address)) continue;
      const old = marksOf(stored, address);
      if (old.length > 0 && old.at(-1)[1] !== null) {
        const marks = old.slice();
        push(marks, now, null);
        changed.set(address, marks);
      }
    }
    this.#seen = present;
    this.#at = now;
    return changed.size > 0 ? store(stored, changed, present, now) : null;
  }
}

/** Every agent still told apart: those here, and those gone for less than the window. */
function store(/** @type {any} */ stored, /** @type {Map<string, Mark[]>} */ changed, /** @type {Set<string>} */ present, /** @type {number} */ now) {
  const old = stored?.v === 1 && stored.agents && typeof stored.agents === "object" ? Object.keys(stored.agents) : [];
  const all = [...new Set([...old, ...changed.keys()])]
    .map(address => /** @type {[string, Mark[]]} */ ([address, trim(changed.get(address) ?? marksOf(stored, address), now)]))
    .filter(([address, marks]) => marks.length > 0 && (present.has(address) || marks.at(-1)[0] > now - WINDOW));
  const latest = (/** @type {[string, Mark[]]} */ [address, marks]) => (present.has(address) ? Infinity : marks.at(-1)[0]);
  if (all.length > MAX_AGENTS) all.sort((a, b) => (latest(b) > latest(a) ? 1 : -1)).splice(MAX_AGENTS);
  return /** @type {History} */ ({ v: 1, agents: Object.fromEntries(all) });
}

/** How often the recorder looks when nothing changes, in ms: under `GAP`. */
export const LOOK_EVERY = 20_000;

/**
 * An agent's last hour, oldest first, as shares of it (0: an hour ago, 1: now). Unknown time has
 * no segment. Draw it with draw.js's `historyStrip()`.
 * @param {unknown} history `shared(HISTORY_KEY)` @param {string} address @param {number} now
 * @returns {{ status: string, from: number, to: number }[]}
 */
export function hourOf(history, address, now) {
  const marks = marksOf(history, address), start = now - WINDOW;
  /** @type {{ status: string, from: number, to: number }[]} */ const out = [];
  marks.forEach(([at, status], i) => {
    const from = Math.max(0, (at - start) / WINDOW);
    const to = Math.min(1, ((marks[i + 1]?.[0] ?? now) - start) / WINDOW);
    if (status === null || to <= from) return;
    const last = out.at(-1);
    if (last?.status === status && last.to === from) last.to = to;
    else out.push({ status, from, to });
  });
  return out;
}

/** How long an agent has been in its state, in ms; null when Herdr doesn't know. @param {{ since?: number | null } | null | undefined} agent @param {number} now */
export function stateAge(agent, now) {
  const since = agent?.since;
  return typeof since === "number" && since > 0 ? Math.max(0, now - since) : null;
}

/**
 * A time as at most two digits and a unit, never finer than a minute.
 * @param {number | null | undefined} ms @returns {{ count: number, unit: "M" | "H" | "D", under: boolean } | null}
 */
export function splitDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return { count: Math.max(1, minutes), unit: "M", under: minutes < 1 };
  const hours = Math.floor(minutes / 60);
  if (hours < 100) return { count: hours, unit: "H", under: false };
  return { count: Math.min(99, Math.floor(hours / 24)), unit: "D", under: false };
}

/**
 * Redraws a view once a minute, for its durations and strips: call it once, in `init()`. All the
 * copies of all the mods tick on the clock's minute, so they share one redraw of the window.
 * @param {any} cx @param {() => boolean} [visible] e.g. `() => window()?.visible !== false`
 */
export function everyMinute(cx, visible = () => true) {
  const tick = (/** @type {any} */ cx) => { if (visible()) cx.notify(); };
  cx.timer.after(60_000 - Date.now() % 60_000, (/** @type {any} */ cx) => {
    tick(cx);
    cx.timer.every(60_000, tick);
  });
}
