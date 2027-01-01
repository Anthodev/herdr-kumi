// lib/state-history.js: what the agents' state strips may claim. The recorder keeps transitions it
// saw, leaves the time nobody watched unknown, and asks for a write only when something changed.
import assert from "node:assert/strict";
import test from "node:test";
import { LOOK_EVERY, StateRecorder, WINDOW, everyMinute, helpedAgents, hourOf, shownAge, splitDuration, stateAge } from "../lib/state-history.js";

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const agent = (status, since, address = "t1") => ({ address, status, since });

/** A recorder with its store, looked at every LOOK_EVERY ms between two events as kumi-tabs does. */
function watch(stored = null) {
  const recorder = new StateRecorder();
  const run = {
    stored, writes: 0, at: null,
    look(agents, now, helped = new Set()) {
      for (let t = (run.at ?? now) + LOOK_EVERY; run.at !== null && t < now; t += LOOK_EVERY) run.once(run.agents, t, run.helped);
      run.once(agents, now, helped);
      Object.assign(run, { at: now, agents, helped });
    },
    once(agents, now, helped) {
      const next = recorder.observe(run.stored, agents, now, helped);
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

const HELPED = new Set(["t1"]);

test("a sub-agent at work counts in its agent's strip, over a done agent and never over one that needs you", () => {
  const w = watch();
  w.look([agent("working", T0)], T0);
  w.look([agent("done", T0 + 10 * MIN)], T0 + 10 * MIN, HELPED);
  w.look([agent("blocked", T0 + 20 * MIN)], T0 + 20 * MIN, HELPED);
  w.look([agent("idle", T0 + 25 * MIN)], T0 + 25 * MIN, HELPED);
  w.look([agent("idle", T0 + 25 * MIN)], T0 + 30 * MIN);
  // Five changes, and the last look stored every two minutes of the 20 with a run open.
  assert.ok(w.writes >= 5 && w.writes <= 15, String(w.writes));
  assert.deepEqual(minutes(w.stored, T0 + 40 * MIN),
    [["working", 20, 40], ["blocked", 40, 45], ["working", 45, 50], ["idle", 50, 60]]);
  // Its own states stay as Herdr gave them.
  assert.deepEqual(w.marks().map(m => m[1]), ["working", "done", "blocked", "idle"]);
});

test("a sub-agent's run nobody saw end is not claimed past the last look, and the agent's own states stay", () => {
  const w = watch();
  w.look([agent("idle", T0)], T0);
  w.look([agent("idle", T0)], T0 + 5 * MIN, HELPED);
  w.look([agent("idle", T0)], T0 + 10 * MIN, HELPED);
  // Asleep: known up to the last look.
  w.at = null;
  w.look([agent("idle", T0)], T0 + 30 * MIN, HELPED);
  assert.deepEqual(minutes(w.stored, T0 + 40 * MIN), [["idle", 20, 25], ["working", 25, 30], ["idle", 30, 50], ["working", 50, 60]]);
  // Herdr closed meanwhile: when the open run ended is unknown.
  const after = watch(w.stored);
  after.look([agent("idle", T0)], T0 + 40 * MIN);
  assert.deepEqual(minutes(after.stored, T0 + 40 * MIN), [["idle", 20, 25], ["working", 25, 30], ["idle", 30, 60]]);
  // Restarted within a moment: the run goes on.
  const quick = watch(w.stored);
  quick.look([agent("idle", T0)], T0 + 30 * MIN + 30_000, HELPED);
  assert.equal(quick.writes, 0);
});

test("a gone agent's sub-agents end with it, and runs older than the hour are dropped", () => {
  const w = watch();
  w.look([agent("idle", T0), agent("idle", T0, "t2")], T0, HELPED);
  w.look([agent("idle", T0, "t2")], T0 + 10 * MIN, HELPED);
  assert.deepEqual(minutes(w.stored, T0 + 20 * MIN), [["working", 40, 50]]);
  w.look([agent("working", T0 + 2 * WINDOW, "t2")], T0 + 2 * WINDOW);
  assert.equal(w.stored.helpers, undefined);
});

test("a restart keeps a sub-agent's run up to the last look stored", () => {
  const w = watch();
  w.look([agent("done", T0)], T0, HELPED);
  w.look([agent("done", T0)], T0 + 40 * MIN, HELPED);
  assert.ok(w.writes <= 22, `a write every two minutes at most: ${w.writes}`);
  // Five seconds later the sub-agent is gone: at most two minutes of its run are lost.
  const after = watch(w.stored);
  after.look([agent("done", T0)], T0 + 40 * MIN + 5000);
  const [run, rest] = minutes(after.stored, T0 + 40 * MIN);
  assert.equal(run[0], "working");
  assert.ok(run[2] >= 58, String(run));
  assert.ok(!rest || rest[0] === "done");
});

test("an agent missing at a start ends its open run at the last look stored", () => {
  const w = watch();
  w.look([agent("idle", T0), agent("idle", T0, "t2")], T0, HELPED);
  w.look([agent("idle", T0), agent("idle", T0, "t2")], T0 + 10 * MIN, HELPED);
  const after = watch(w.stored);
  after.look([agent("idle", T0, "t2")], T0 + 20 * MIN);
  after.look([agent("idle", T0), agent("idle", T0, "t2")], T0 + 30 * MIN);
  const [run] = minutes(after.stored, T0 + 30 * MIN);
  assert.equal(run[0], "working");
  assert.ok(run[2] <= 40, String(run));
});

test("a sub-agent that stops and starts all the time is one run, whatever its marks", () => {
  const w = watch();
  for (let i = 0; i <= 180; i++) w.once([agent("done", T0)], T0 + i * 20_000, i % 2 ? new Set() : HELPED);
  assert.deepEqual(minutes(w.stored, T0 + 60 * MIN), [["working", 0, 60]]);
  // Pauses too long to be part of a run: the hour still holds them all.
  const slow = watch();
  for (let i = 0; i <= 70; i++) {
    slow.once([agent("done", T0)], T0 + i * 65_000, HELPED);
    slow.once([agent("done", T0)], T0 + i * 65_000 + 1000);
  }
  const strip = hourOf(slow.stored, "t1", T0 + 70 * 65_000 + 1000);
  assert.ok(strip[0].from < 0.02);
  assert.ok(strip.filter(s => s.status === "working").length >= 55);
});

test("helpedAgents() finds the agents above a sub-agent at work, at any depth", () => {
  const kid = (address, parent, status, state = "live") => ({ address, parent, status, state });
  const list = [agent("idle", T0), agent("idle", T0, "t2"), agent("done", T0, "kept"), agent("idle", T0, "t3")];
  const kids = [
    { address: "t1", parent: null, status: "idle", state: "live" },
    kid("a", "t1", "idle"), kid("b", "a", "working"),
    kid("kept", "t2", "working"), // a pane: its status in agents() is the one that counts
    kid("dead", "t3", "working", "exited"), kid("failed", "t3", "error"),
  ];
  assert.deepEqual([...helpedAgents(list, kids)].sort(), ["a", "t1"]);
  assert.deepEqual([...helpedAgents(list, [kid("x", "y", "working"), kid("y", "x", "idle")])].sort(), ["x", "y"]);
});

test("finished links neither contribute work nor interrupt a live grandchild's age or strip", () => {
  const w = watch(), parent = agent("done", T0), list = [parent];
  const middle = { address: "child", parent: "t1", state: "live", status: "working" };
  const last = { address: "grand", parent: "child", state: "live", status: "working" };
  const look = m => w.look(list, T0 + m * MIN, helpedAgents(list, [middle, last]));
  look(0);
  middle.state = "exited";
  look(2);
  look(4);
  assert.equal(shownAge(parent, "working", w.stored, T0 + 4 * MIN), 4 * MIN);
  last.state = "exited";
  look(5);
  look(6);
  assert.deepEqual(minutes(w.stored, T0 + 6 * MIN), [["working", 54, 59], ["done", 59, 60]]);
  assert.equal(shownAge(parent, "done", w.stored, T0 + 6 * MIN), MIN);
});

const age = (w, a, shown, now) => Math.round(shownAge(a, shown, w.stored, now) / MIN);

test("a sub-agent's work goes on in its agent's time at work, whoever's turn it is", () => {
  const w = watch();
  w.look([agent("working", T0)], T0);
  // Its turn ends; the sub-agent is only seen at the next look, 20 s later.
  w.look([agent("done", T0 + 5 * MIN)], T0 + 5 * MIN);
  w.look([agent("done", T0 + 5 * MIN)], T0 + 5 * MIN + 20_000, HELPED);
  assert.equal(age(w, agent("done", T0 + 5 * MIN), "working", T0 + 20 * MIN), 20);
  // The sub-agent ends and wakes it.
  w.look([agent("done", T0 + 5 * MIN)], T0 + 25 * MIN);
  w.look([agent("working", T0 + 25 * MIN + 5000)], T0 + 25 * MIN + 5000);
  assert.equal(age(w, agent("working", T0 + 25 * MIN + 5000), "working", T0 + 30 * MIN), 30);
  // At rest since it stopped itself; a new prompt starts afresh, however soon.
  w.look([agent("idle", T0 + 30 * MIN)], T0 + 30 * MIN);
  assert.equal(age(w, agent("idle", T0 + 30 * MIN), "idle", T0 + 34 * MIN), 4);
  w.look([agent("working", T0 + 30 * MIN + 30_000)], T0 + 30 * MIN + 30_000);
  assert.equal(age(w, agent("working", T0 + 30 * MIN + 30_000), "working", T0 + 33 * MIN + 30_000), 3);
});

test("at rest, the time counts from the end of the last sub-agent, over an hour later too", () => {
  const w = watch(), done = agent("done", T0);
  w.look([done], T0, HELPED);
  w.look([done], T0 + 20 * MIN);
  assert.equal(age(w, done, "done", T0 + 25 * MIN), 5);
  // Another agent's changes prune what is older than the hour.
  w.look([done, agent("idle", T0 + 100 * MIN, "t2")], T0 + 100 * MIN);
  assert.equal(age(w, done, "done", T0 + 100 * MIN), 80);
});

test("an agent that needs someone counts its own time, and its work starts again after", () => {
  const w = watch();
  w.look([agent("done", T0)], T0, HELPED);
  w.look([agent("blocked", T0 + 10 * MIN)], T0 + 10 * MIN, HELPED);
  assert.equal(age(w, agent("blocked", T0 + 10 * MIN), "blocked", T0 + 12 * MIN), 2);
  // The history is a look behind, then up to date.
  const back = agent("working", T0 + 15 * MIN);
  assert.equal(age(w, back, "working", T0 + 16 * MIN), 1);
  w.look([back], T0 + 15 * MIN, HELPED);
  assert.equal(age(w, back, "working", T0 + 18 * MIN), 3);
});

test("work longer than the hour kept never counts back", () => {
  const w = watch();
  let last = 0;
  // Turns of 2 minutes and runs of 8, one after the other for five hours.
  for (let m = 0; m < 300; m += 10) {
    const turn = agent("working", T0 + m * MIN), rest = agent("done", T0 + (m + 2) * MIN);
    w.look([turn], T0 + m * MIN);
    w.look([rest], T0 + (m + 2) * MIN, HELPED);
    w.look([rest], T0 + (m + 9) * MIN, HELPED);
    const now = age(w, rest, "working", T0 + (m + 9) * MIN);
    assert.equal(now, m + 9);
    assert.ok(now > last);
    last = now;
  }
  assert.ok(w.stored.agents.t1.length + w.stored.helpers.t1.length < 40, "the marks are still pruned");
  const end = agent("idle", T0 + 300 * MIN);
  w.look([end], T0 + 300 * MIN);
  w.look([end], T0 + 310 * MIN);
  w.look([agent("working", T0 + 310 * MIN)], T0 + 310 * MIN);
  assert.equal(age(w, agent("working", T0 + 310 * MIN), "working", T0 + 311 * MIN), 1);
  assert.equal(w.stored.worked, undefined);
});

test("an agent without sub-agents keeps Herdr's own time", () => {
  for (const status of ["working", "blocked", "done", "idle"])
    assert.equal(shownAge(agent(status, T0), status, undefined, T0 + 90 * MIN), 90 * MIN);
  assert.equal(shownAge(agent("idle", null), "idle", undefined, T0), null);
  const w = watch();
  w.look([agent("working", T0)], T0);
  assert.equal(shownAge(agent("working", T0), "working", { ...w.stored, helpers: 3, worked: { t1: "x" } }, T0 + MIN), MIN);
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
