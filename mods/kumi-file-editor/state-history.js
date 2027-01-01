// kumi: source for the synced history of agents' states. Edit here, then run scripts/sync-eva.sh.
// Pure (tests run it in node). Herdr gives each agent its state and since when (`agents()`:
// `status`, `since`), not what came before: kumi-tabs, the one Kumi block always on screen,
// watches the agents and keeps their transitions in shared `kumi.stateHistory`; every other mod
// only reads it. Only what was seen is kept: a stretch nobody watched (Herdr closed, the computer
// asleep, another layout) is unknown, and shows empty.
// An agent's sub-agents count in its strip as they do in its row: while one works, it works. Their
// runs are kept apart from its own states, which Herdr can date after a restart and theirs it can't.

/** The shared key, written by kumi-tabs alone. */
export const HISTORY_KEY = "kumi.stateHistory";
/** What a strip shows, in ms. */
export const WINDOW = 3_600_000;
// Two looks less than this apart leave nothing unknown between them.
const GAP = 60_000;
// `since` and our own clock can disagree by a moment.
const SLACK = 1000;
const MAX_MARKS = 40;
// Sub-agents' runs are at least `GAP` apart: this holds a whole hour of them.
const MAX_RUNS = 2 * WINDOW / GAP;
// How often an open run's last look is stored, for the next start to know how far it was seen.
const SEEN_EVERY = 120_000;
const MAX_AGENTS = 100;
const STATES = new Set(["working", "blocked", "done", "idle"]);

/**
 * A state from a moment on, until the next mark; null: unknown.
 * @typedef {[at: number, status: string | null]} Mark
 * `helpers`: when an agent had a sub-agent at work ("working"), null: none, or unknown.
 * `seen`: a recent look at them, at most `SEEN_EVERY` behind the last one while a run is open.
 * `worked`: how the stretch an agent is at work in began, `[from, to]`, once its marks are dropped.
 * @typedef {{ v: 1, agents: Record<string, Mark[]>, helpers?: Record<string, Mark[]>, seen?: number, worked?: Record<string, [from: number, to: number]> }} History
 * @typedef {{ address: string, status: string, since: number | null }} Agent
 */

const isMark = (/** @type {any} */ m) => Array.isArray(m) && Number.isFinite(m[0]) && (m[1] === null || STATES.has(m[1]));

/** An agent's stored marks, oldest first; [] for anything else. @param {any} history @param {string} address @param {"agents" | "helpers"} [kind] @returns {Mark[]} */
function marksOf(history, address, kind = "agents") {
  const agents = history?.v === 1 ? history[kind] : null;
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

/**
 * The runs of an agent's sub-agents after a look at them, the same array when nothing changed. One
 * left open by a stretch nobody watched ends at the last look known: when it did end is unknown.
 * A pause under `GAP` is part of the run: a sub-agent read from its CPU use stops and starts a lot.
 * @param {Mark[]} old @param {boolean} working @param {number} now @param {number | null} watched the last look known
 */
function lookHelpers(old, working, now, watched) {
  const last = old.at(-1), open = last?.[1] === "working";
  const known = open ? Math.max(watched ?? last[0], last[0]) : now;
  const blind = now - known > GAP;
  if (open === working && !blind) return old;
  const marks = old.slice();
  if (blind) push(marks, known, null);
  if (!working) {
    if (!blind) push(marks, now, null);
    return marks;
  }
  const end = marks.at(-1);
  const paused = end?.[1] === null && now - end[0] <= GAP && marks.at(-2)?.[1] === "working";
  if (paused) marks.pop();
  else push(marks, now, "working");
  return marks;
}

/**
 * The agents with a sub-agent at work, at any depth: the rule of kumi-agents' rows (agent-state.js).
 * @param {readonly { address: string, status: string }[]} agents
 * @param {readonly any[]} kids terminals and process rows: `address`, `parent`, `state`, `status`
 * @returns {Set<string>}
 */
export function helpedAgents(agents, kids) {
  const listed = new Map(agents.map(a => [a.address, a.status]));
  // A finished terminal can still connect a live grandchild to its agent.
  const links = new Map(kids.map(k => [k.address, k]));
  /** @type {Set<string>} */ const helped = new Set();
  for (const kid of links.values()) {
    if (kid.state !== "live" || (listed.get(kid.address) ?? kid.status) !== "working") continue;
    // Up to the top; an address already there has had its own parents added.
    for (let up = kid.parent; up && !helped.has(up); up = links.get(up)?.parent) helped.add(up);
  }
  return helped;
}

/** When the sub-agents were last looked at, by any recorder. @param {any} history @returns {number | null} */
const seenAt = history => (history?.v === 1 && Number.isFinite(history.seen) ? history.seen : null);

/** The agents with a run still open. @param {any} history */
const openRuns = history => Object.keys(history?.v === 1 ? history.helpers ?? {} : {})
  .filter(address => marksOf(history, address, "helpers").at(-1)?.[1] === "working");

/** Drops what ended before the window, and the oldest marks past the cap. @param {Mark[]} marks @param {number} now @param {number} [max] */
function trim(marks, now, max = MAX_MARKS) {
  const from = now - WINDOW;
  const kept = marks.filter((_, i) => i === marks.length - 1 || marks[i + 1][0] > from);
  return kept.slice(-max);
}

/** @typedef {[from: number, to: number, helper: boolean]} Span a time at work: the agent's own, or its sub-agents' */

/** @param {Mark[]} marks @param {boolean} helper @param {number} now @returns {Span[]} */
const spansOf = (marks, helper, now) => marks.flatMap(([at, status], i) =>
  (status === "working" ? [/** @type {Span} */ ([at, marks[i + 1]?.[0] ?? now, helper])] : []));

/** The stored start of a stretch longer than the marks. @param {any} history @param {string} address @returns {Span[]} */
function workedOf(history, address) {
  const all = history?.v === 1 ? history.worked : null;
  const span = all && typeof all === "object" && Object.prototype.hasOwnProperty.call(all, address) ? all[address] : null;
  return Array.isArray(span) && Number.isFinite(span[0]) && Number.isFinite(span[1]) ? [[span[0], span[1], true]] : [];
}

/**
 * When the stretch at work that lasts until `now` began, `now` without one. The agent's turns and its
 * sub-agents' runs follow on from each other: one that ends wakes the agent, one it starts is only
 * seen at the next look, so under `GAP` between the two is no pause. Between two of its own turns any
 * is: that is a new prompt.
 * @param {Span[]} spans @param {number} now
 */
function stretchStart(spans, now) {
  let start = now, helper = true;
  for (const [from, to, byHelper] of [...spans].sort((a, b) => b[1] - a[1])) {
    if (start - to > (helper || byHelper ? GAP : 0)) break;
    if (from < start) { start = from; helper = byHelper; }
  }
  return start;
}

/** When the agent last stopped needing someone: no stretch at work goes back past it. @param {Mark[]} own @param {number} now */
function unblockedAt(own, now) {
  const i = own.map(([, status]) => status).lastIndexOf("blocked");
  return i < 0 ? -Infinity : own[i + 1]?.[0] ?? now;
}

/** What `worked` keeps of a stretch whose first marks were dropped. @param {any} stored @param {string} address @param {[own: Mark[], runs: Mark[]]} full @param {[own: Mark[], runs: Mark[]]} kept @param {number} now @returns {[number, number] | null} */
function droppedStart(stored, address, full, kept, now) {
  const spans = (/** @type {[Mark[], Mark[]]} */ [own, runs]) => [...spansOf(own, false, now), ...spansOf(runs, true, now)];
  const from = Math.max(unblockedAt(full[0], now), stretchStart([...spans(full), ...workedOf(stored, address)], now));
  const to = stretchStart(spans(kept), now);
  return from < to ? [from, to] : null;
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
   * @param {ReadonlySet<string>} [helped] `helpedAgents()`
   * @returns {History | null}
   */
  observe(stored, agents, now, helped = new Set()) {
    /** @type {Map<string, Mark[]>} */ const changed = new Map();
    const present = new Set();
    for (const agent of agents) {
      if (!STATES.has(agent.status)) continue;
      present.add(agent.address);
      const watched = this.#seen.has(agent.address) ? this.#at : null;
      const old = marksOf(stored, agent.address);
      const next = look(old, agent, now, watched);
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
    const runs = this.#runs(stored, present, now, helped);
    this.#seen = present;
    this.#at = now;
    const stale = openRuns(stored).length > 0 && now - (seenAt(stored) ?? 0) >= SEEN_EVERY;
    return stale || changed.size + runs.size > 0 ? store(stored, changed, runs, present, now) : null;
  }

  /** The runs that changed; those of an agent that isn't there end. */
  #runs(/** @type {any} */ stored, /** @type {Set<string>} */ present, /** @type {number} */ now, /** @type {ReadonlySet<string>} */ helped) {
    /** @type {Map<string, Mark[]>} */ const runs = new Map();
    for (const address of new Set([...present, ...openRuns(stored)])) {
      const old = marksOf(stored, address, "helpers");
      const watched = this.#seen.has(address) ? this.#at : seenAt(stored);
      const next = lookHelpers(old, present.has(address) && helped.has(address), now, watched);
      if (next !== old) runs.set(address, next);
    }
    return runs;
  }
}

/** Every agent still told apart: those here, and those gone for less than the window. */
function store(/** @type {any} */ stored, /** @type {Map<string, Mark[]>} */ changed, /** @type {Map<string, Mark[]>} */ runs, /** @type {Set<string>} */ present, /** @type {number} */ now) {
  const old = stored?.v === 1 && stored.agents && typeof stored.agents === "object" ? Object.keys(stored.agents) : [];
  const all = [...new Set([...old, ...changed.keys()])]
    .map(address => /** @type {[string, Mark[]]} */ ([address, trim(changed.get(address) ?? marksOf(stored, address), now)]))
    .filter(([address, marks]) => marks.length > 0 && (present.has(address) || marks.at(-1)[0] > now - WINDOW));
  const latest = (/** @type {[string, Mark[]]} */ [address, marks]) => (present.has(address) ? Infinity : marks.at(-1)[0]);
  if (all.length > MAX_AGENTS) all.sort((a, b) => (latest(b) > latest(a) ? 1 : -1)).splice(MAX_AGENTS);
  const runsOf = (/** @type {string} */ address) => runs.get(address) ?? marksOf(stored, address, "helpers");
  // The end of the last run dates the agent's state (`shownAge()`) until it works again.
  const dates = (/** @type {Mark[]} */ own, /** @type {Mark | undefined} */ end) =>
    Boolean(end) && !own.some(([at, status]) => at > end[0] && (status === "working" || status === "blocked"));
  const helpers = all
    .map(([address, own]) => ({ address, own, marks: trim(runsOf(address), now, MAX_RUNS) }))
    .filter(({ own, marks }) => marks.some(([, status]) => status === "working") || dates(own, marks.at(-1)))
    .map(({ address, marks }) => /** @type {[string, Mark[]]} */ ([address, marks]));
  const kept = new Map(helpers);
  const worked = all.filter(([address]) => present.has(address)).flatMap(([address, own]) => {
    const full = changed.get(address) ?? marksOf(stored, address);
    const span = droppedStart(stored, address, [full, runsOf(address)], [own, kept.get(address) ?? []], now);
    return span ? [/** @type {[string, [number, number]]} */ ([address, span])] : [];
  });
  return /** @type {History} */ ({
    v: 1, agents: Object.fromEntries(all),
    ...(helpers.length > 0 && { helpers: Object.fromEntries(helpers), seen: now }),
    ...(worked.length > 0 && { worked: Object.fromEntries(worked) }),
  });
}

/** How often the recorder looks when nothing changes, in ms: under `GAP`. */
export const LOOK_EVERY = 20_000;

/** @typedef {{ status: string, from: number, to: number }} Segment shares of the hour: 0 an hour ago, 1 now */

/** Adds a stretch, one with the last when it goes on. @param {Segment[]} out @param {string | null | undefined} status @param {number} from @param {number} to */
function extend(out, status, from, to) {
  if (!status || to <= from) return;
  const last = out.at(-1);
  if (last?.status === status && last.to === from) last.to = to;
  else out.push({ status, from, to });
}

/** @param {Mark[]} marks @param {number} now */
function segmentsOf(marks, now) {
  const start = now - WINDOW;
  /** @type {Segment[]} */ const out = [];
  marks.forEach(([at, status], i) =>
    extend(out, status, Math.max(0, (at - start) / WINDOW), Math.min(1, ((marks[i + 1]?.[0] ?? now) - start) / WINDOW)));
  return out;
}

/**
 * An agent's last hour, oldest first, its sub-agents' runs in it: working while one of them was,
 * unless the agent itself needed someone. Unknown time has no segment. Draw it with draw.js's
 * `historyStrip()`.
 * @param {unknown} history `shared(HISTORY_KEY)` @param {string} address @param {number} now
 * @returns {Segment[]}
 */
export function hourOf(history, address, now) {
  const own = segmentsOf(marksOf(history, address), now);
  const runs = segmentsOf(marksOf(history, address, "helpers"), now);
  if (runs.length === 0) return own;
  /** @type {Segment[]} */ const out = [];
  const cuts = [...new Set([...own, ...runs].flatMap(s => [s.from, s.to]))].sort((a, b) => a - b);
  cuts.slice(1).forEach((to, i) => {
    const from = cuts[i];
    const at = (/** @type {Segment[]} */ list) => list.find(s => s.from <= from && s.to >= to)?.status;
    const status = at(own);
    extend(out, status === "blocked" ? status : at(runs) ?? status, from, to);
  });
  return out;
}

/** How long an agent has been in its state, in ms; null when Herdr doesn't know. @param {{ since?: number | null } | null | undefined} agent @param {number} now */
export function stateAge(agent, now) {
  const since = agent?.since;
  return typeof since === "number" && since > 0 ? Math.max(0, now - since) : null;
}

/**
 * How long an agent has been in the state its row shows, in ms: at work since it or a sub-agent took
 * over from the other, at rest since the last of them stopped. null when nothing says.
 * @param {Agent} agent @param {string | null} shown its row's state (agent-state.js) @param {unknown} history `shared(HISTORY_KEY)` @param {number} now
 */
export function shownAge(agent, shown, history, now) {
  const age = stateAge(agent, now), { address } = agent;
  if (shown === "blocked") return age;
  const runs = marksOf(history, address, "helpers"), earlier = workedOf(history, address);
  if (shown !== "working") {
    const last = runs.at(-1);
    if (age === null || !last) return age;
    return last[1] === null ? Math.max(0, Math.min(age, now - last[0])) : 0;
  }
  const working = agent.status === "working";
  if (working && runs.length + earlier.length === 0) return age;
  const own = marksOf(history, address);
  // Its turn as Herdr has it now: the history can be one look behind.
  /** @type {Span[]} */ const turn = working ? [[now - (age ?? 0), now, false]] : [];
  const start = stretchStart([...turn, ...spansOf(own, false, now), ...spansOf(runs, true, now), ...earlier], now);
  return Math.max(0, now - Math.max(start, unblockedAt(own, now - (working ? age ?? 0 : 0))));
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
