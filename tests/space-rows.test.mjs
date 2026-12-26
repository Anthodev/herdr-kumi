// space-rows.js: what stands between two spaces, which are out of view, which wires pass each pane's
// row, what a folded space says, what goes beside a space's name and fits there. A row is written "up down into next", F for the front pane.
import assert from "node:assert/strict";
import test from "node:test";
import { foldedSpace, headFit, headPlace, outOfView, pageOf, spacing, subLines, titleFit, whereParts, wiring } from "../mods/kumi-spaces/space-rows.js";

const panes = tabs => [...tabs].map(id => ({ tab: { id } }));
const show = rows => rows.map(r => `${r.first ? "node" : "side"} ${r.up}${r.down}${r.into}${r.next}${r.front ? " F" : ""}`);
const subs = rows => rows.map(r => `${r.subs.bus}${r.subs.split}`);

test("a single pane is one node, lit when it is the front one", () => {
  assert.deepEqual(show(wiring(panes("a"), -1)), ["node 1000"]);
  assert.deepEqual(show(wiring(panes("a"), 0)), ["node 2000 F"]);
});

test("nothing listed (a folded space, a lone shell) has no wires", () => {
  assert.deepEqual(wiring([], -1), []);
});

test("a tab's other panes hang from the second line, never from the main bus", () => {
  assert.deepEqual(show(wiring(panes("aaa"), -1)), ["node 1001", "side 0011", "side 0010"]);
});

test("one node per tab", () => {
  const rows = wiring(panes("abbc"), -1);
  assert.deepEqual(show(rows), ["node 1100", "node 1101", "side 1010", "node 1000"]);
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

test("a space that lists its panes stands apart; one-line spaces stay close", () => {
  const between = { open: 7, line: 4, other: 3 };
  assert.deepEqual(spacing(["open", "open", "line", "line", "line", "open"], between), [0, 7, 7, 4, 4, 7]);
  assert.deepEqual(spacing([null, "open", "line", null, "line"], between), [0, 3, 7, 3, 3], "a machine's row heads its spaces");
  assert.deepEqual(spacing([], between), []);
});

// Five spaces of 40 px, 10 apart, in a list that shows 100.
const spans = [0, 1, 2, 3, 4].map(at => ({ at, top: at * 50, bottom: at * 50 + 40 }));

test("only spaces wholly out of view are counted", () => {
  assert.deepEqual(outOfView(spans, 0, 100), { up: 0, down: 3 }, "one ends at the edge, the next starts at it");
  assert.deepEqual(outOfView(spans, 0, 101), { up: 0, down: 2 }, "a pixel of it shows");
  assert.deepEqual(outOfView(spans, 45, 100), { up: 1, down: 2 });
  assert.deepEqual(outOfView(spans, 140, 100), { up: 3, down: 0 });
  assert.deepEqual(outOfView(spans, 0, 0), { up: 0, down: 0 }, "not laid out yet");
});

test("a click brings the nearest of them, and as many more as fit", () => {
  assert.equal(pageOf(spans, 0, 100, true), 3, "2 and 3 fit in 100 px");
  assert.equal(pageOf(spans, 0, 30, true), 1, "too high for the list: itself");
  assert.equal(pageOf(spans, 140, 100, false), 1, "1 and 2");
  assert.equal(pageOf(spans, 140, 100, true), -1);
});

test("a repository says its branch beside its name or under it, a plain folder its path beside it", () => {
  const repo = { repo: true, git: "develop", folder: "~/dev/kumi", branch: true }, below = { below: true };
  assert.deepEqual(headPlace(repo), { beside: "develop", under: null });
  assert.deepEqual(headPlace(repo, below), { beside: "~/dev/kumi", under: "develop" });
  assert.deepEqual(headPlace({ ...repo, git: "api · develop" }, below), { beside: "~/dev/kumi", under: "api · develop" });
  assert.deepEqual(headPlace({ ...repo, folder: null }, below), { beside: null, under: "develop" }, "a name that is the path");
  for (const git of ["api", null]) assert.deepEqual(headPlace({ ...repo, git, branch: false }, below), { beside: "~/dev/kumi", under: null }, "an agent says the branch");
  const plain = { repo: false, git: null, folder: "~/dev/kumi", branch: false };
  assert.deepEqual(headPlace({ ...repo, git: "api", branch: false }), { beside: "api", under: null });
  assert.deepEqual(headPlace({ ...repo, git: null, branch: false }), { beside: null, under: null });
  for (const o of [{}, below]) assert.deepEqual(headPlace(plain, o), { beside: "~/dev/kumi", under: null });
  assert.deepEqual(headPlace(repo, { byFolder: true }), { beside: "~/dev/kumi", under: null });
});

// The two densities' sizes, as eva.js's.
const NORMAL = { compact: false, pad: 10, label: 11, mono: 11.5, kanji: 19 }, COMPACT = { compact: true, pad: 8, label: 10, mono: 10.5, kanji: 15 };

test("in a narrow sidebar the title gives up its count, then its counters; its buttons have their room", () => {
  const fit = (s, width, o = {}) => {
    const { count, counters } = titleFit(s, width, { title: "Spaces", kanji: 2, count: "12", up: 2, down: 4, buttons: 2, ...o });
    return `${count ? "count " : ""}${counters}`;
  };
  assert.deepEqual([268, 230, 200, 170, 160].map((w) => fit(NORMAL, w)), ["count each", "each", "one", "none", "none"]);
  assert.deepEqual([236, 200, 180, 160].map((w) => fit(COMPACT, w)), ["count each", "each", "one", "none"]);
  assert.deepEqual([268, 230, 200].map((w) => fit(NORMAL, w, { kanji: 0 })), ["count each", "each", "one"]);
  assert.deepEqual([236, 200, 160].map((w) => fit(COMPACT, w, { kanji: 0 })), ["count each", "count each", "one"]);
  assert.deepEqual([268, 230, 200].map((w) => fit(NORMAL, w, { count: "120", up: 60, down: 48 })), ["each", "one", "none"]);
  assert.deepEqual([300, 268, 230, 200].map((w) => fit(NORMAL, w, { count: "240", up: 100, down: 128 })), ["count each", "each", "one", "none"]);
  assert.deepEqual([200, 170].map((w) => fit(NORMAL, w, { up: 0 })), ["each", "none"], "one side alone takes the room of one");
  assert.deepEqual([200, 170].map((w) => fit(NORMAL, w, { up: 0, down: 0 })), ["count each", "each"], "nothing out of view");
});

test("the title never asks for more than its block has", () => {
  const letters = (text, size) => text.length * size * 0.62;
  for (const [s, button] of [[NORMAL, 22], [COMPACT, 18]]) for (const kanji of [0, 2]) for (const [up, down, count] of [[0, 3, "07"], [12, 30, "48"], [100, 128, "240"]]) {
    for (let width = 160; width < 400; width += 3) {
      const gap = s.compact ? 6 : 8, fit = titleFit(s, width, { title: "Spaces", kanji, count, up, down, buttons: 2 });
      const shown = { each: [up, down], one: [up + down], none: [] }[fit.counters].filter(Boolean);
      const heading = kanji ? 1260 / 960 * s.kanji + gap + letters("SPACES", s.label) : letters("SPACES", s.label + 3);
      const parts = [heading, 0, ...(fit.count ? [letters(count, s.mono)] : []), ...shown.map((n) => letters(`↓ ${n}`, s.mono) + 8), 2 * button];
      const used = s.pad * 2 - 4 + parts.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
      assert.ok(used <= width, `${width} px, ${JSON.stringify({ kanji, up, down, count, fit })}: ${used}`);
    }
  }
});

test("a whole name goes first: its folder takes what is left, then goes", () => {
  const s = { text: 10, mono: 10 }, o = { name: "herdr-gitlab-reviews", place: "~/dev/perso/reviews", whole: true }; // 20 letters: 124 px
  const place = (room, more) => headFit(s, room, { ...o, ...more }, 7).place;
  assert.deepEqual([260, 124 + 7 + 44, 124 + 7 + 43, 124].map((room) => place(room)), [true, true, false, false], "seven letters at least");
  assert.equal(place(124 + 7 + 43, { whole: false }), true, "inline, the name gives way");
  assert.equal(place(124 + 7 + 25, { place: "~/x" }), true, "a short one whole");
  // The counters count first, and stay by today's rule.
  assert.deepEqual(headFit(s, 199, { ...o, changes: "±12" }, 7), { changes: true, place: false });
  assert.deepEqual(headFit(s, 201, { ...o, changes: "±12" }, 7), { changes: true, place: true });
  assert.deepEqual(headFit(s, 120, { ...o, changes: "±12" }, 7), headFit(s, 120, { ...o, changes: "±12", whole: false, place: null }, 7));
});
