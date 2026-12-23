// lib/state-history.js: what the agents' state strips may claim. The recorder keeps transitions it
// saw, leaves the time nobody watched unknown, and asks for a write only when something changed.
import assert from "node:assert/strict";
import test from "node:test";
import { LOOK_EVERY, StateRecorder, WINDOW, everyMinute, hourOf, splitDuration, stateAge } from "../lib/state-history.js";

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const agent = (status, since, address = "t1") => ({ address, status, since });

/** A recorder with its store, looked at every LOOK_EVERY ms between two events as kumi-tabs does. */
function watch(stored = null) {
  const recorder = new StateRecorder();
  const run = {
    stored, writes: 0, at: null,
    look(agents, now) {
      for (let t = (run.at ?? now) + LOOK_EVERY; run.at !== null && t < now; t += LOOK_EVERY) run.once(run.agents, t);
      run.once(agents, now);
      run.at = now;
      run.agents = agents;
    },
    once(agents, now) {
      const next = recorder.observe(run.stored, agents, now);
      if (next) { run.stored = JSON.parse(JSON.stringify(next)); run.writes++; }
    },
    marks: (address = "t1") => run.stored?.agents[address] ?? null,
  };
  return run;
}
const minutes = (history, now, address = "t1") =>
  hourOf(history, address, now).map(s => [s.status, Math.round(s.from * 60), Math.round(s.to * 60)]);

test("first sight starts at Herdr's own `since`, and nothing is claimed before it", () => {
  const w = watch();
  w.look([agent("working", T0 - 10 * MIN)], T0);
  assert.deepEqual(minutes(w.stored, T0), [["working", 50, 60]]);
  // Without `since` (an older core on another machine), only from now on.
  const blind = watch();
  blind.look([agent("working", null)], T0);
  assert.deepEqual(minutes(blind.stored, T0), []);
  assert.deepEqual(minutes(blind.stored, T0 + 5 * MIN), [["working", 55, 60]]);
});

test("transitions are kept at the time they happened, one write each", () => {
  const w = watch();
  w.look([agent("idle", T0)], T0);
  w.look([agent("working", T0 + 10 * MIN)], T0 + 10 * MIN + 300);
  w.look([agent("blocked", T0 + 25 * MIN)], T0 + 25 * MIN + 300);
  w.look([agent("blocked", T0 + 25 * MIN)], T0 + 30 * MIN);
  assert.equal(w.writes, 3, "the looks in between write nothing");
  assert.deepEqual(minutes(w.stored, T0 + 30 * MIN), [["idle", 30, 40], ["working", 40, 55], ["blocked", 55, 60]]);
});

test("a done agent someone looked at turns idle now, though `since` stays", () => {
  const w = watch();
  w.look([agent("working", T0)], T0);
  w.look([agent("done", T0 + 5 * MIN)], T0 + 5 * MIN);
  w.look([agent("idle", T0 + 5 * MIN)], T0 + 20 * MIN);
  assert.deepEqual(minutes(w.stored, T0 + 30 * MIN), [["working", 30, 35], ["done", 35, 50], ["idle", 50, 60]]);
});

test("time nobody watched stays empty: Herdr closed, then another state", () => {
  const before = watch();
  before.look([agent("working", T0)], T0);
  before.look([agent("working", T0)], T0 + 10 * MIN);
  const after = watch(before.stored);
  after.look([agent("idle", T0 + 40 * MIN)], T0 + 50 * MIN);
  // It worked at T0 for some time, unknown: only its start was stored, so nothing is drawn of it.
  assert.deepEqual(minutes(after.stored, T0 + 50 * MIN), [["idle", 50, 60]]);
});

test("after a restart, an agent whose state is older than the closing has one unbroken state", () => {
  const before = watch();
  before.look([agent("idle", T0 - 5 * MIN)], T0);
  before.look([agent("working", T0 + 5 * MIN)], T0 + 5 * MIN);
  const after = watch(before.stored);
  after.look([agent("working", T0 + 5 * MIN)], T0 + 45 * MIN);
  assert.equal(after.writes, 0);
  assert.deepEqual(minutes(after.stored, T0 + 45 * MIN), [["idle", 10, 20], ["working", 20, 60]]);
});

test("after a restart, a `since` that comes late closes the gap it first seemed to leave", () => {
  const stored = { v: 1, agents: { t1: [[T0 - MIN, "idle"], [T0, "working"]], t2: [[T0, "done"], [T0 + MIN, "idle"]] } };
  const w = watch(stored);
  w.look([agent("working", null), agent("idle", null, "t2")], T0 + 30 * MIN);
  assert.deepEqual(minutes(w.stored, T0 + 30 * MIN + 30_000), [["idle", 29, 30], ["working", 60, 60]], "unknown, for now");
  w.look([agent("working", T0), agent("idle", T0, "t2")], T0 + 30 * MIN + 500);
  assert.deepEqual(w.marks(), [[T0 - MIN, "idle"], [T0, "working"]]);
  // It was looked at meanwhile: when, isn't known again, so its gap stays.
  assert.equal(w.marks("t2")[0][1], "done");
  assert.equal(w.marks("t2").at(-1)[1], "idle");
  const { writes } = w;
  w.look([agent("working", T0), agent("idle", T0, "t2")], T0 + 40 * MIN);
  assert.equal(w.writes, writes, "settled");
});

test("asleep in the middle of a run: known up to the last look, unknown until the new state", () => {
  const recorder = new StateRecorder();
  let stored = recorder.observe(null, [agent("working", T0)], T0);
  assert.equal(recorder.observe(stored, [agent("working", T0)], T0 + 4 * MIN), null);
  stored = recorder.observe(stored, [agent("idle", T0 + 30 * MIN)], T0 + 40 * MIN);
  assert.deepEqual(minutes(stored, T0 + 40 * MIN), [["working", 20, 24], ["idle", 50, 60]]);
  // The same state, but reported anew after the gap: it stopped meanwhile.
  const twice = new StateRecorder();
  stored = twice.observe(null, [agent("working", T0)], T0);
  stored = twice.observe(stored, [agent("working", T0 + 30 * MIN)], T0 + 40 * MIN);
  assert.deepEqual(minutes(stored, T0 + 40 * MIN), [["working", 50, 60]]);
});

test("a gone agent ends there, comes back whole if nothing changed, and is dropped after the window", () => {
  const w = watch();
  w.look([agent("working", T0), agent("idle", T0, "t2")], T0);
  w.look([agent("idle", T0, "t2")], T0 + 10 * MIN);
  assert.equal(w.marks().at(-1)[1], null);
  assert.deepEqual(minutes(w.stored, T0 + 20 * MIN), [["working", 40, 50]]);
  // Its machine was unreachable for a while; its state is older than that.
  const back = watch(w.stored);
  back.look([agent("working", T0), agent("idle", T0, "t2")], T0 + 20 * MIN);
  assert.deepEqual(minutes(back.stored, T0 + 20 * MIN), [["working", 40, 60]]);
  // Gone for good: the next write after an hour forgets it.
  w.look([agent("idle", T0, "t2")], T0 + 10 * MIN + WINDOW + MIN);
  assert.ok(w.marks(), "no write only to prune");
  w.look([agent("working", T0 + 2 * WINDOW, "t2")], T0 + 2 * WINDOW);
  assert.equal(w.marks(), null);
  assert.ok(w.marks("t2"));
});

test("no agents for a moment (Herdr starting) prunes nothing", () => {
  const before = watch();
  before.look([agent("working", T0)], T0);
  const after = watch(before.stored);
  after.look([], T0 + MIN);
  assert.equal(after.writes, 0);
  assert.deepEqual(after.marks(), [[T0, "working"]]);
});

test("two copies watching the same agents don't answer each other", () => {
  const a = new StateRecorder(), b = new StateRecorder();
  let stored = null, writes = 0;
  for (let i = 0; i < 6; i++) {
    const now = T0 + i * MIN / 2, status = i < 3 ? "working" : "done", since = i < 3 ? T0 : T0 + 1.5 * MIN;
    for (const recorder of [a, b]) {
      const next = recorder.observe(stored, [agent(status, since)], now);
      if (next) { stored = next; writes++; }
    }
  }
  assert.equal(writes, 2);
});

test("its size stays bounded", () => {
  const recorder = new StateRecorder();
  let stored = null;
  for (let i = 0; i < 400; i++) {
    const now = T0 + i * 1000;
    stored = recorder.observe(stored, [agent(i % 2 ? "idle" : "working", now)], now) ?? stored;
  }
  assert.ok(stored.agents.t1.length <= 41, String(stored.agents.t1.length));
  const crowd = Array.from({ length: 250 }, (_, i) => agent("idle", T0, `c${i}`));
  stored = recorder.observe(stored, crowd, T0 + 500_000);
  assert.equal(Object.keys(stored.agents).length, 100);
});

test("a stored value of another shape reads as no history and is replaced", () => {
  for (const junk of [undefined, null, 3, "x", [], { v: 2, agents: { t1: [[T0, "idle"]] } }, { v: 1, agents: { t1: "x" } },
    { v: 1, agents: { t1: [["x", "idle"], [T0, "flying"], null] } }]) {
    assert.deepEqual(hourOf(junk, "t1", T0 + MIN), []);
    assert.deepEqual(new StateRecorder().observe(junk, [agent("idle", T0)], T0 + MIN).agents.t1, [[T0, "idle"]]);
  }
  assert.deepEqual(hourOf({ v: 1, agents: {} }, "constructor", T0), []);
});

test("durations are minutes, then hours, then days, never seconds", () => {
  const cut = ms => { const d = splitDuration(ms); return d && `${d.under ? "<" : ""}${d.count}${d.unit}`; };
  assert.deepEqual([0, 59_999, MIN, 59 * MIN, 60 * MIN, 119 * MIN, 99 * 60 * MIN, 100 * 60 * MIN].map(cut),
    ["<1M", "<1M", "1M", "59M", "1H", "1H", "99H", "4D"]);
  assert.deepEqual([null, undefined, NaN, -1].map(cut), [null, null, null, null]);
  assert.equal(stateAge({ since: T0 }, T0 + 5), 5);
  assert.equal(stateAge({ since: T0 + 50 }, T0), 0, "a clock slightly behind the core's");
  assert.equal(stateAge({ since: null }, T0), null);
});

test("everyMinute() redraws on the clock's minute, and only while visible", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 + 12_000 });
  const timers = [];
  let redraws = 0, visible = true;
  const cx = { notify: () => { redraws++; }, timer: { after: (ms, fn) => timers.push(["after", ms, fn]), every: (ms, fn) => timers.push(["every", ms, fn]) } };
  everyMinute(cx, () => visible);
  assert.deepEqual(timers.map(x => x.slice(0, 2)), [["after", 48_000]]);
  timers[0][2](cx);
  assert.deepEqual(timers.map(x => x.slice(0, 2)), [["after", 48_000], ["every", MIN]]);
  assert.equal(redraws, 1);
  visible = false;
  timers[1][2](cx);
  assert.equal(redraws, 1);
});
