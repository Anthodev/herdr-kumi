// The status bar: what gives way when it is short of room, and whom its plate goes to.
import assert from "node:assert/strict";
import test from "node:test";
import { barModel, fitBar, gaugeOf, timeShown, windowsShown } from "../mods/kumi-quota/lib/view.js";
import { effectivePrefs } from "../mods/kumi-quota/lib/prefs.js";
import { fitRow, longestWaiting } from "../mods/kumi-hide-names/row.js";
import { rows } from "../mods/kumi-go-to/rows.js";

const NOW = 1_000_000;
const NORMAL = { compact: false, mono: 11.5, label: 11 };
const window = (id, short, percent) => ({ id, short, long: short, percent, resetsAt: NOW + 7200, durationSec: 18000 });
const PROVIDERS = [{ id: "claude", name: "Claude", icon: "" }, { id: "antigravity", name: "Antigravity", icon: "" }];
const states = (claude, antigravity) => Object.fromEntries([["claude", claude], ["antigravity", antigravity]]
  .map(([id, windows]) => [id, { installed: true, lastGood: null, report: { status: "ok", observedAt: NOW, windows } }]));
const CALM = states([window("5h", "5h", 42), window("wk", "wk", 63), window("opus", "Opus", 50)],
  [window("5h", "Gemini 5h", 10), window("wk", "Gemini wk", 20)]);
const model = (st = CALM, prefs = {}) => barModel(st, effectivePrefs({ showRemaining: true, ...prefs }, {}), NOW, PROVIDERS);
const fit = (m, width, o = {}) => fitBar(m, { width, s: NORMAL, ...o });
const widths = Array.from({ length: 80 }, (_, i) => 1000 - i * 10);

test("with room, every window has its name and its rail", () => {
  const m = model(), f = fit(m, Infinity);
  assert.equal(f.title, "word");
  assert.deepEqual(m.groups.map((g) => windowsShown(g, f).map((x) => gaugeOf(g, x, f))), [["rail", "rail", "rail"], ["rail", "rail"]]);
});

test("names are the last to go, after windows and gauges", () => {
  const m = model();
  for (const width of widths) {
    const f = fit(m, width);
    if (f.names) continue;
    assert.deepEqual([f.windows, f.gauge, f.times], ["one", "", ""]);
  }
  assert.equal(fit(m, 250).names, true);
});

test("the tightest window of each provider stays, and is the last one with a gauge", () => {
  const m = model();
  for (const width of widths) {
    const f = fit(m, width);
    assert.ok(windowsShown(m.groups[0], f).some((x) => x.id === "wk"));
    if (f.gauge === "main") assert.equal(gaugeOf(m.groups[0], m.groups[0].segments[1], f), "rail");
  }
});

test("a spent window keeps its time when the calm ones lose theirs", () => {
  const m = model(states([window("5h", "5h", 100), window("wk", "wk", 63)], []), { showResetTime: true });
  const f = { ...fit(m, Infinity), times: "out" };
  assert.deepEqual(m.groups[0].segments.map((x) => timeShown(x, f)), [true, false]);
});

test("preferences: hidden windows, no gauges, times asked for", () => {
  const hidden = model(CALM, { hiddenWindows: ["claude:opus"], hidden: ["antigravity"] });
  assert.deepEqual(hidden.groups.map((g) => g.segments.map((x) => x.short)), [["5h", "wk"]]);
  assert.ok(widths.every((width) => fit(model(), width, { bars: false }).gauge === ""));
  // Times asked for outlive the gauges; without the preference the gauges outlive the calm times.
  const timed = model(CALM, { showResetTime: true });
  const shortest = (times, keeps) => Math.min(...widths.filter((width) => keeps(fit(timed, width, { times }))));
  assert.ok(shortest(true, (f) => f.times === "all") < shortest(false, (f) => f.times === "all"));
  assert.equal(model(CALM, { showRemaining: false }).groups[0].segments[0].shown, 42);
});

test("one family's name isn't repeated beside its provider's logo, two are told apart", () => {
  assert.deepEqual(model().groups[1].segments.map((x) => x.short), ["5h", "wk"]);
  const two = model(states([], [window("a", "Gemini 5h", 1), window("b", "Claude 5h", 1)]));
  assert.deepEqual(two.groups[1].segments.map((x) => x.short), ["Gemini 5h", "Claude 5h"]);
});

test("this session's numbers give way before the windows' names", () => {
  const numbers = [{ name: "Ctx", text: "46%" }, { name: "Calls", text: "120" }, { name: "Compacted", text: "2" }];
  const m = model();
  assert.equal(fit(m, Infinity, { numbers }).session, 3);
  for (const width of widths) {
    const f = fit(m, width, { numbers });
    if (!f.names) assert.equal(f.session, 0);
  }
});

test("this session's numbers go one at a time, the context last", () => {
  const numbers = [{ name: "Ctx", text: "46%" }, { name: "Calls", text: "120" }, { name: "Compacted", text: "2" }];
  assert.deepEqual([...new Set(widths.map((width) => fit(model(), width, { numbers }).session))], [3, 2, 1, 0]);
});

test("left part: the word COMMANDS goes first, the palette's key last", () => {
  const o = { s: NORMAL, needs: 2, key: "Ctrl ⇧ P", branch: "feat/timeouts", machine: "This computer", remote: false };
  assert.deepEqual(fitRow(Infinity, o), { words: "2 need you", commands: true, machine: true, key: true, count: true, branch: true });
  for (const width of widths) {
    const show = fitRow(width, o);
    if (!show.machine || !show.count || !show.branch) assert.equal(show.commands, false);
    if (!show.key) assert.equal(show.words, "2");
  }
});

test("the plate goes to the agent waiting longest, then to the next", () => {
  const agents = [{ address: "a", status: "blocked", since: 20 }, { address: "b", status: "blocked", since: 10 }, { address: "c", status: "working", since: 1 }];
  assert.equal(longestWaiting(agents, "c").address, "b");
  assert.equal(longestWaiting(agents, "b").address, "a");
  assert.equal(longestWaiting(agents, "a").address, "b");
  assert.equal(longestWaiting([], "a"), null);
});

test("Go To: agents by urgency, then spaces, terminals, and idle agents folded", () => {
  const tab = (id) => ({ id, index: 1, name: id, named: false });
  const spaces = [{ id: "s", index: 1, name: "Aurora", branch: "main", tabs: ["t1", "t2", "t3", "t4"].map(tab) }];
  const agent = (address, status, title) => ({ address, status, title, tab: `t${address}`, space: "s", since: 1, program: { name: "Claude" } });
  const agents = [agent("1", "working", "Run"), agent("2", "blocked", "Ask"), agent("3", "idle", "Rest")];
  const ask = (query, expanded = false) => rows({ spaces, panes: [], agents, terminals: [], marks: {}, hidden: false, query, expanded });
  assert.deepEqual(ask("").map((r) => r.title), ["Agents", "Ask", "Run", "Spaces", "Aurora", "Terminals", "Aurora", "Idle"]);
  assert.equal(ask("", true).at(-1).title, "Rest");
  assert.equal(ask("rest").at(-1).title, "Rest");
  assert.deepEqual(ask("zzz"), []);
  assert.deepEqual(ask("").find((r) => r.space).action, ["space.select", { id: "s" }]);
});
