// The Sessions panel's scope (mods/kumi-sessions/sessions.js): "space" lists only the
// shown space's folders, "repository" also the repos those folders are in, "all" every
// session. The pure helpers are exercised here with a mocked `herdr` (the pattern of
// session-titles.test.mjs); main.js's wiring is checked by tsc and `herdr-app check`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const herdr = moduleUrl(`
  export const io = {};
  ${"agents appHome exec hc home notify readTextFile run settings terminals window".split(" ")
    .map((name) => `export const ${name} = (...args) => io.${name}(...args);`).join("\n")}
`);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return specifier === "herdr" ? { url: herdr, shortCircuit: true } : next(specifier, context);
  },
});
const { SCOPES, restoredAt, sameFolders, scopeOf, spaceFoldersOf, scopedRoots, settleTops, unaskedTops, within } = await import("../mods/kumi-sessions/sessions.js")
  .finally(() => hooks.deregister());
const { io } = await import(herdr);
io.home = () => "/home/me";

const HOME = "/home/me";
// A session started in a cwd; `within` reads only the cwd.
const at = (cwd) => ({ path: `/t/${cwd}`, cwd });

const space = (over = {}) => ({
  active: true,
  folder: "/repo",
  tabs: [{ id: "t1" }, { id: "t2" }],
  ...over,
});
const pane = (tab, cwd) => ({ tab, cwd: cwd ?? null });

test("the scopes in panel order", () => {
  assert.deepEqual(SCOPES, ["space", "repository", "all"]);
});

test("scopeOf: repository is the default, space and all are explicit", () => {
  assert.equal(scopeOf(undefined), "repository");
  assert.equal(scopeOf(null), "repository");
  assert.equal(scopeOf(""), "repository");
  assert.equal(scopeOf("bogus"), "repository");
  assert.equal(scopeOf("space"), "space");
  assert.equal(scopeOf("repository"), "repository");
  assert.equal(scopeOf("all"), "all");
});

test("spaceFoldersOf: the active space's live terminal folders, deduped and sorted", () => {
  const panes = [
    pane("t2", "/repo/sub/package"),
    pane("t1", "/repo/sub"),
    pane("t1", "/repo/sub"),
    pane("t9", "/elsewhere"), // another space's tab
    pane("t1", null), // a pane without a folder yet
  ];
  assert.deepEqual(spaceFoldersOf([space({ active: false }), space()], panes, HOME), ["/repo/sub", "/repo/sub/package"]);
});

test("spaceFoldersOf: the space's own folder, then home, when no terminal reports one", () => {
  assert.deepEqual(spaceFoldersOf([space()], [pane("t1")], HOME), ["/repo"]);
  assert.deepEqual(spaceFoldersOf([space({ folder: null })], [pane("t1")], HOME), [HOME]);
});

test("spaceFoldersOf: no active space has no folders (never silently everything)", () => {
  assert.deepEqual(spaceFoldersOf([space({ active: false })], [pane("t1", "/repo/sub")], HOME), []);
  assert.deepEqual(spaceFoldersOf([], [pane("t1", "/repo/sub")], HOME), []);
});

test("scopedRoots: space is strict, repository widens to the repo top, all is null", () => {
  const folders = ["/repo/sub"];
  const tops = { "/repo/sub": "/repo" };
  assert.equal(scopedRoots("all", folders, tops), null);
  assert.deepEqual(scopedRoots("space", folders, tops), ["/repo/sub"], "no repo widening, even with a top known");
  assert.deepEqual(scopedRoots("repository", folders, tops), ["/repo/sub", "/repo"]);
  assert.deepEqual(scopedRoots("repository", folders, {}), ["/repo/sub"], "before git answers, the folder itself");
  assert.deepEqual(scopedRoots("repository", ["/repo", "/repo/sub"], { "/repo/sub": "/repo" }), ["/repo", "/repo/sub"]);
});

test("scopedRoots: a stale top of a folder no longer shown cannot widen the list", () => {
  // git answered for the previous space after the shown space changed.
  const tops = { "/old/sub": "/old" };
  assert.deepEqual(scopedRoots("repository", ["/repo/sub"], tops), ["/repo/sub"]);
  assert.deepEqual(scopedRoots("space", [], tops), []);
  assert.deepEqual(scopedRoots("repository", [], tops), []);
});

const SESSIONS = [
  at("/repo/sub"), // in the space's folder
  at("/repo/sub/deep"), // under it
  at("/repo/other"), // in the repo, outside the folder
  at("/elsewhere"), // neither
];

test("within: each scope keeps its own sessions", () => {
  const folders = ["/repo/sub"], tops = { "/repo/sub": "/repo" };
  const cwds = (scope) => within(SESSIONS, scopedRoots(scope, folders, tops), HOME).map((s) => s.cwd);
  assert.deepEqual(cwds("space"), ["/repo/sub", "/repo/sub/deep"]);
  assert.deepEqual(cwds("repository"), ["/repo/sub", "/repo/sub/deep", "/repo/other"]);
  assert.deepEqual(cwds("all"), SESSIONS.map((s) => s.cwd));
});

test("within: no active space lists nothing under space or repository, everything under all", () => {
  assert.deepEqual(within(SESSIONS, scopedRoots("space", [], {}), HOME), []);
  assert.deepEqual(within(SESSIONS, scopedRoots("repository", [], {}), HOME), []);
  assert.deepEqual(within(SESSIONS, scopedRoots("all", [], {}), HOME), SESSIONS);
});

// A git lookup the test answers by hand, so a space change can land while it is in flight.
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
const tick = () => new Promise((r) => setImmediate(r));
const gatesFor = (folders) => new Map(folders.map((f) => [f, deferred()]));

test("pending tops are separate from resolved roots: A→B→A during the first lookup widens the current space again", async () => {
  // A and B overlap on /repo/sub; both A folders are in /repo.
  const a = ["/repo/sub", "/repo/z-other"];
  const b = ["/elsewhere/x", "/repo/sub"];
  const list = [...SESSIONS, at("/repo/z-other")];
  const gates = gatesFor([...a, ...b]);
  const lookup = (f) => gates.get(f).promise;
  const tops = {}, pending = new Set();
  let current = a;
  // What Sessions.raise's settled callback does: rescope whatever is current now.
  const seen = [];
  const onSettled = () => seen.push(within(list, scopedRoots("repository", current, tops), HOME).map((s) => s.cwd));

  const askedA = unaskedTops(tops, pending, a);
  assert.deepEqual(askedA, a);
  assert.deepEqual(tops, {}, "a pending folder is not a resolved root");
  assert.deepEqual([...pending], a);
  assert.deepEqual(scopedRoots("repository", a, tops), a, "narrow until git answers");
  const settlingA = settleTops(tops, pending, askedA, lookup, onSettled);

  current = b; // A → B while the first lookup is in flight.
  const askedB = unaskedTops(tops, pending, b);
  assert.deepEqual(askedB, ["/elsewhere/x"], "the overlapping folder is already being asked, not asked again");
  const settlingB = settleTops(tops, pending, askedB, lookup, onSettled);

  current = a; // B → A again, still before git answers.
  gates.get("/repo/sub").resolve("/repo");
  await tick();
  assert.deepEqual(seen.at(-1), ["/repo/sub", "/repo/sub/deep", "/repo/other", "/repo/z-other"],
    "the settled top rescopes the current (A) folders instead of being dropped as stale");
  assert.equal(tops["/repo/sub"], "/repo");
  assert.equal(pending.has("/repo/sub"), false);
  assert.equal(pending.has("/repo/z-other"), true, "the rest is still in flight, not cleared back to unasked");
  assert.equal(tops["/repo/z-other"], undefined);

  gates.get("/repo/z-other").resolve("/repo");
  gates.get("/elsewhere/x").resolve("/elsewhere/x");
  await Promise.all([settlingA, settlingB]);
  assert.deepEqual(tops, { "/repo/sub": "/repo", "/repo/z-other": "/repo", "/elsewhere/x": "/elsewhere/x" });
  assert.equal(pending.size, 0, "no folder stays pending after its answer lands");
  assert.deepEqual(unaskedTops(tops, pending, a), [], "resolved roots are not asked again");
  assert.deepEqual(seen.at(-1), ["/repo/sub", "/repo/sub/deep", "/repo/other", "/repo/z-other"],
    "Repository stays widened for A, it does not narrow permanently");
});

test("a top settling after the space changed scopes the current folders, and space never widens", async () => {
  const a = ["/repo/sub"];
  const b = ["/elsewhere/x", "/repo/sub"]; // overlaps A on /repo/sub
  const list = [at("/repo/sub"), at("/repo/other"), at("/elsewhere/x"), at("/elsewhere/y")];
  const gates = gatesFor([...a, ...b]);
  const lookup = (f) => gates.get(f).promise;
  const tops = {}, pending = new Set();
  let current = a;
  const seen = [];
  const onSettled = () => seen.push(within(list, scopedRoots("repository", current, tops), HOME).map((s) => s.cwd));

  const settlingA = settleTops(tops, pending, unaskedTops(tops, pending, a), lookup, onSettled);
  current = b; // the space changes (to one sharing A's folder) before git answers
  const settlingB = settleTops(tops, pending, unaskedTops(tops, pending, b), lookup, onSettled);
  gates.get("/repo/sub").resolve("/repo");
  await settlingA;
  assert.deepEqual(seen.at(-1), ["/repo/sub", "/repo/other", "/elsewhere/x"],
    "B's own folder counts, /repo widens through the shared folder, /elsewhere/y stays out");
  assert.deepEqual(within(list, scopedRoots("space", b, tops), HOME).map((s) => s.cwd), ["/repo/sub", "/elsewhere/x"],
    "space is still strict now that a top is known");

  gates.get("/elsewhere/x").resolve("/elsewhere/x");
  await settlingB;
  assert.equal(pending.size, 0);
});

test("within: the home folder itself holds only sessions started in it", () => {
  const list = [at(HOME), at(`${HOME}/repo/sub`)];
  assert.deepEqual(within(list, [HOME], HOME).map((s) => s.cwd), [HOME]);
});

test("sameFolders compares folders structurally, not by their joined string", () => {
  assert.equal(sameFolders([], []), true);
  assert.equal(sameFolders(["/a,b", "/c"], ["/a,b", "/c"]), true);
  // String(["/a,b", "/c"]) and String(["/a", "b,/c"]) are both "/a,b,/c": follow() must
  // still see this as the shown space moving to different folders.
  assert.equal(sameFolders(["/a,b", "/c"], ["/a", "b,/c"]), false);
  assert.equal(sameFolders([], [""]), false, "String([]) and String(['']) are both empty");
  assert.equal(sameFolders(["/a"], ["/a", "/b"]), false);
  assert.equal(sameFolders(["/b", "/a"], ["/a", "/b"]), false, "order is part of the folders");
});

test("restoredAt finds the selected session again, or clamps to a row that exists", () => {
  const rows = [at("/a"), at("/b")];
  assert.equal(restoredAt(rows, rows[1].path, 0), 1, "the selected path, wherever git put it");
  assert.equal(restoredAt(rows, rows[0].path, 1), 0);
  assert.equal(restoredAt(rows, "/gone", 5), 1, "clamped to the last row, so select() previews a real row");
  assert.equal(restoredAt(rows, "/gone", 0), 0);
  assert.equal(restoredAt(rows, undefined, 1), 1, "no selection to preserve: keep the index, in range");
  assert.equal(restoredAt([], "/gone", 3), 0);
  assert.equal(restoredAt(null, "/gone", 2), 2, "rows not rescoped yet (sessions not loaded): leave the index alone");
});

// The panel as main.js drives it: rows newest-first, `at` the selected index, and on a git
// answer, capture the selected path, rescope, restore the index and select() that row.
const panelOnSettled = (panel, list, folders, tops, previews) => () => {
  const path = panel.rows?.[panel.at]?.path;
  panel.rows = within(list, scopedRoots("repository", folders, tops), HOME);
  panel.at = restoredAt(panel.rows, path, panel.at);
  previews.push(panel.rows[panel.at]?.path);
};

test("raise: git inserting a newer sibling ahead of the selection keeps A selected and previewed", async () => {
  const a = at("/repo/sub"); // A, selected while the list is still narrow
  const b = at("/repo/other"); // B, a newer sibling in the same repo, ahead of A in `all`
  const list = [b, a];
  const folders = ["/repo/sub"];
  const tops = {}, pending = new Set();
  const gates = gatesFor(folders);
  const panel = { rows: within(list, scopedRoots("repository", folders, tops), HOME), at: 0 };
  assert.deepEqual(panel.rows.map((s) => s.cwd), ["/repo/sub"], "before git answers, only A's folder lists");
  assert.equal(panel.rows[panel.at], a);
  const previews = [];
  const settling = settleTops(tops, pending, unaskedTops(tops, pending, folders), (f) => gates.get(f).promise,
    panelOnSettled(panel, list, folders, tops, previews));
  gates.get("/repo/sub").resolve("/repo");
  await settling;
  assert.deepEqual(panel.rows.map((s) => s.cwd), ["/repo/other", "/repo/sub"], "git widens the list and B lands ahead of A");
  assert.equal(panel.at, 1, "the index follows A; index 0 is B now");
  assert.equal(panel.rows[panel.at], a, "selection stays on A, not the B the old index now points at");
  assert.deepEqual(previews, [a.path], "select() targets A after the rescope, not B without a preview");
});

test("raise: a selection moved while git is in flight is the one preserved, never the stale snapshot", async () => {
  const a = at("/repo/sub");
  const c = at("/repo/sub/deep");
  const b = at("/repo/other"); // newer sibling, ahead of both once git widens
  const list = [b, a, c];
  const folders = ["/repo/sub"];
  const tops = {}, pending = new Set();
  const gates = gatesFor(folders);
  const panel = { rows: within(list, scopedRoots("repository", folders, tops), HOME), at: 0 };
  const previews = [];
  const settling = settleTops(tops, pending, unaskedTops(tops, pending, folders), (f) => gates.get(f).promise,
    panelOnSettled(panel, list, folders, tops, previews));
  panel.at = 1; // the person moves from A to C while the lookup is in flight
  assert.equal(panel.rows[panel.at], c);
  gates.get("/repo/sub").resolve("/repo");
  await settling;
  assert.deepEqual(panel.rows.map((s) => s.cwd), ["/repo/other", "/repo/sub", "/repo/sub/deep"]);
  assert.equal(panel.at, 2);
  assert.equal(panel.rows[panel.at], c, "C, selected at settle time, is preserved — not A from when raise started");
  assert.deepEqual(previews, [c.path]);
});
