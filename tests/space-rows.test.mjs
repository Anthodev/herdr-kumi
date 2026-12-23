// space-rows.js: which wires pass each pane's row in the Spaces block, what a folded space says,
// what fits beside a space's name. A row is written "up down into next", F for the front pane.
import assert from "node:assert/strict";
import test from "node:test";
import { foldedSpace, headFit, subLines, whereParts, wiring } from "../mods/kumi-spaces/space-rows.js";

const panes = tabs => [...tabs].map(id => ({ tab: { id } }));
const show = rows => rows.map(r => `${r.first ? "node" : "side"} ${r.up}${r.down}${r.into}${r.next}${r.front ? " F" : ""}`);
const subs = rows => rows.map(r => `${r.subs.bus}${r.subs.split}`);

test("a single pane is one node, lit when it is the front one", () => {
  assert.deepEqual(show(wiring(panes("a"), -1)), ["node 1000"]);
  assert.deepEqual(show(wiring(panes("a"), 0)), ["node 2000 F"]);
  assert.deepEqual(wiring(panes("a"), 0)[0].gap, false);
});

test("nothing listed (a folded space, a lone shell) has no wires", () => {
  assert.deepEqual(wiring([], -1), []);
});

test("a tab's other panes hang from the second line, never from the main bus", () => {
  assert.deepEqual(show(wiring(panes("aaa"), -1)), ["node 1001", "side 0011", "side 0010"]);
  assert.deepEqual(wiring(panes("aaa"), -1).map(r => r.gap), [false, false, false]);
});

test("one node per tab, a gap before each tab but the first", () => {
  const rows = wiring(panes("abbc"), -1);
  assert.deepEqual(show(rows), ["node 1100", "node 1101", "side 1010", "node 1000"]);
  assert.deepEqual(rows.map(r => r.gap), [false, true, false, true]);
});

test("the circuit runs from the badge to the front pane, wherever it is, and no further", () => {
  const at = front => show(wiring(panes("aabbc"), front));
  assert.deepEqual(at(0), ["node 2101 F", "side 1010", "node 1101", "side 1010", "node 1000"]);
  assert.deepEqual(at(1), ["node 2102", "side 1020 F", "node 1101", "side 1010", "node 1000"]);
  assert.deepEqual(at(2), ["node 2201", "side 2010", "node 2101 F", "side 1010", "node 1000"]);
  assert.deepEqual(at(3), ["node 2201", "side 2010", "node 2102", "side 1020 F", "node 1000"]);
  assert.deepEqual(at(4), ["node 2201", "side 2010", "node 2201", "side 2010", "node 2000 F"]);
});

test("exactly one row is the front one, and lines agree from a row to the next", () => {
  for (const tabs of ["a", "ab", "aab", "abb", "aabbbc", "abcd"]) {
    for (let front = -1; front < tabs.length; front++) {
      const rows = wiring(panes(tabs), front), label = `${tabs} ${front}`;
      assert.equal(rows.filter(r => r.front).length, front < 0 ? 0 : 1, label);
      rows.slice(1).forEach((row, i) => {
        const above = rows[i];
        assert.equal(row.up, above.first ? above.down : above.up, `bus, ${label}`);
        if (!row.first) assert.equal(row.into, above.next, `second line, ${label}`);
      });
      if (front < 0) assert.ok(rows.every(r => ![r.up, r.down, r.into, r.next].includes(2)), label);
    }
  }
});

test("sub-agents let through what goes on under their agent", () => {
  assert.deepEqual(subs(wiring(panes("aab"), 1)), ["12", "10", "00"]);
  assert.deepEqual(subs(wiring(panes("aab"), 2)), ["21", "20", "00"]);
  assert.deepEqual(subs(wiring(panes("a"), 0)), ["00"], "nothing passes the last pane");
});

test("a folded space shows three agents, the most urgent first, and its worst state", () => {
  assert.deepEqual(foldedSpace(["idle", "working", "blocked", "done"], 6), { nodes: ["blocked", "done", "working"], rest: 3, worst: "blocked" });
  assert.deepEqual(foldedSpace(["idle", null], 3), { nodes: ["idle", "idle"], rest: 1, worst: null });
  assert.deepEqual(foldedSpace([], 2), { nodes: [], rest: 2, worst: null });
  assert.deepEqual(foldedSpace(["working", "idle"], 1), { nodes: ["working", "idle"], rest: 0, worst: "working" }, "a nested agent isn't counted as a pane");
});

test("where an agent works splits into its branch and its workspace", () => {
  assert.deepEqual(whereParts("main"), { branch: "main", tree: null });
  assert.deepEqual(whereParts("review · release-notes"), { branch: "release-notes", tree: "review" });
});

test("a sub-agent's own sub-agents keep their elders' lines", () => {
  assert.deepEqual(subLines(["├"]), { depth: 1, last: false, passing: [] });
  assert.deepEqual(subLines(["│", "└"]), { depth: 2, last: true, passing: [true] });
  assert.deepEqual(subLines(["", "│", "├"]), { depth: 3, last: false, passing: [false, true] });
});

test("a space's name goes first: its changes, then its place, only while they fit", () => {
  const s = { text: 13.5, mono: 11.5 }, o = { name: "Aurora", place: "feat/session-timeouts", changes: "↑1 ±4" };
  assert.deepEqual(headFit(s, 220, o, 7), { changes: true, place: true });
  assert.deepEqual(headFit(s, 110, o, 7), { changes: true, place: false });
  assert.deepEqual(headFit(s, 60, o, 7), { changes: false, place: false });
  assert.deepEqual(headFit(s, 110, { name: "Aurora", place: "main" }, 7), { changes: false, place: true }, "a short place whole");
  const long = headFit(s, 200, { ...o, name: "A very long name for a space that goes on" }, 7);
  assert.equal(long.changes, true, "a long name leaves 40% of the room");
});
