import assert from "node:assert/strict";
import { test } from "node:test";

import {
  IllegalTransition, InvalidJournal, MAX_RESUMES, SCRIPT_STATES, STATES, advance, canReach, canTransition, createJournal,
  parseJournal, resumeAction, serializeJournal, transition,
} from "../mods/kumi-tabs/update/journal.js";

const T0 = "2026-12-18T09:00:00.000Z";
const T1 = "2026-12-18T09:05:00.000Z";
const START = { id: "20261218T090000Z-1.3.9-1.4.0", mode: "copy", from: "1.3.9", to: "1.4.0", at: T0 };
const ALLOWED = {
  idle: ["downloading", "aborted"],
  downloading: ["verified", "aborted"],
  verified: ["planned", "aborted"],
  planned: ["staged", "aborted"],
  staged: ["swapping", "aborted"],
  swapping: ["swapped", "rolling-back"],
  swapped: ["finishing", "rolling-back"],
  finishing: ["done"],
  done: ["rolling-back"],
  "rolling-back": ["rolled-back"],
  "rolled-back": [],
  aborted: [],
};

const journalIn = (state, fields = {}) => ({ ...createJournal(START), state, ...fields });

test("a new journal starts idle", () => {
  assert.deepEqual(createJournal(START), {
    v: 1, id: START.id, state: "idle", mode: "copy", from: "1.3.9", to: "1.4.0", pid: null, attempts: 0, undo: false,
    error: null, createdAt: T0, updatedAt: T0,
  });
  assert.ok(Number.isFinite(Date.parse(createJournal({ ...START, at: undefined }).createdAt)));
  const bad = [
    ["id with a slash", { id: "a/b" }], ["id ..", { id: ".." }], ["empty id", { id: "" }], ["long id", { id: "a".repeat(101) }],
    ["mode", { mode: "git" }], ["from", { from: "v1.3.9" }], ["to", { to: "1.4" }], ["time", { at: "soon" }],
  ];
  for (const [label, fields] of bad) assert.throws(() => createJournal({ ...START, ...fields }), InvalidJournal, label);
});

test("transitions follow the state machine (every pair)", () => {
  assert.deepEqual([...STATES], Object.keys(ALLOWED));
  for (const from of STATES) {
    for (const to of STATES) {
      const allowed = from === to || ALLOWED[from].includes(to);
      assert.equal(canTransition(from, to), allowed, `${from} → ${to}`);
      const move = () => transition(journalIn(from), to, {}, T1);
      if (allowed) assert.equal(move().state, to, `${from} → ${to}`);
      else assert.throws(move, IllegalTransition, `${from} → ${to}`);
    }
  }
  assert.equal(canTransition("idle", "paused"), false);
  assert.equal(canTransition("paused", "idle"), false);
});

test("advance follows apply.sh several states ahead, never backwards", () => {
  const reach = {
    staged: ["staged", "swapping", "swapped", "finishing", "done", "rolling-back", "rolled-back", "aborted"],
    swapping: ["swapping", "swapped", "finishing", "done", "rolling-back", "rolled-back"],
    swapped: ["swapped", "finishing", "done", "rolling-back", "rolled-back"],
    finishing: ["finishing", "done", "rolling-back", "rolled-back"],
    done: ["done", "rolling-back", "rolled-back"],
    "rolling-back": ["rolling-back", "rolled-back"],
    "rolled-back": ["rolled-back"],
    aborted: ["aborted"],
  };
  for (const [from, reachable] of Object.entries(reach)) {
    for (const to of STATES) {
      assert.equal(canReach(from, to), reachable.includes(to), `${from} ⇒ ${to}`);
      const move = () => advance(journalIn(from), to, { pid: 42 }, T1);
      if (reachable.includes(to)) assert.deepEqual(move(), { ...journalIn(from), state: to, pid: 42, updatedAt: T1 });
      else assert.throws(move, IllegalTransition, `${from} ⇒ ${to}`);
    }
  }
  assert.ok(SCRIPT_STATES.every(state => canReach("staged", state)));
  assert.equal(canReach("idle", "paused"), false);
  assert.throws(() => advance(journalIn("staged"), "done", { id: "x" }, T1), InvalidJournal);
});

test("a transition returns a new journal with its fields and time", () => {
  const journal = createJournal(START);
  const moved = transition(journal, "downloading", { error: null, archive: "herdr-kumi-v1.4.0.tar.gz" }, T1);
  assert.deepEqual(moved, { ...journal, state: "downloading", archive: "herdr-kumi-v1.4.0.tar.gz", updatedAt: T1 });
  assert.equal(journal.state, "idle");
  const swapping = transition(journalIn("staged"), "swapping", { pid: 4242 }, T1);
  assert.equal(transition(swapping, "swapping", { attempts: 1 }, T1).attempts, 1, "staying put updates fields");
  assert.ok(Number.isFinite(Date.parse(transition(journal, "downloading").updatedAt)));
});

test("a transition can't rewrite identity fields or store bad values", () => {
  const journal = createJournal(START);
  for (const key of ["v", "id", "state", "mode", "from", "to", "createdAt", "updatedAt"]) {
    assert.throws(() => transition(journal, "downloading", { [key]: journal[key] }, T1), InvalidJournal, key);
  }
  const bad = [{ pid: 0 }, { pid: -3 }, { pid: 1.5 }, { pid: "42" }, { attempts: -1 }, { attempts: 0.5 }, { undo: "yes" }, { error: 3 }];
  for (const fields of bad) {
    assert.throws(() => transition(journal, "downloading", fields, T1), InvalidJournal, JSON.stringify(fields));
  }
  assert.throws(() => transition(journal, "downloading", {}, "later"), InvalidJournal);
  assert.throws(() => transition({ ...journal, v: 2 }, "downloading", {}, T1), InvalidJournal);
});

test("serialization sorts keys at every level, so equal journals give equal text", () => {
  const journal = transition(createJournal(START), "downloading", { plan: { removed: ["kumi-old"], added: ["kumi-new"] } }, T1);
  const text = serializeJournal(journal);
  assert.ok(text.endsWith("}\n"));
  assert.deepEqual(Object.keys(parseJournal(text)), [...Object.keys(journal)].sort());
  assert.ok(text.indexOf('"added"') < text.indexOf('"removed"'));
  const reordered = Object.fromEntries(Object.entries(journal).toReversed());
  reordered.plan = { added: ["kumi-new"], removed: ["kumi-old"] };
  assert.equal(serializeJournal(reordered), text);
  assert.deepEqual(parseJournal(text), journal);
  assert.equal(serializeJournal(parseJournal(text)), text);
  assert.throws(() => serializeJournal({ ...journal, state: "paused" }), InvalidJournal);
});

test("a bad journal.json is refused", () => {
  const good = serializeJournal(createJournal(START));
  const cases = [
    ["empty", ""], ["not JSON", "{"], ["null", "null"], ["array", "[]"], ["not text", null], ["version 2", good.replace('"v": 1', '"v": 2')],
    ["unknown state", good.replace('"state": "idle"', '"state": "paused"')],
    ["missing attempts", JSON.stringify({ ...createJournal(START), attempts: undefined })],
    ["bad from", good.replace('"from": "1.3.9"', '"from": "1.3"')],
  ];
  for (const [label, text] of cases) assert.throws(() => parseJournal(text), InvalidJournal, label);
});

test("resume: what a fresh kumi-tabs does on start", () => {
  const cases = [
    ["no journal", null, {}, "none", null],
    ["idle", journalIn("idle"), { installed: "1.3.9" }, "continue", "download"],
    ["downloading", journalIn("downloading"), { installed: "1.3.9" }, "continue", "download"],
    ["verified", journalIn("verified"), { installed: "1.3.9" }, "continue", "plan"],
    ["planned", journalIn("planned"), { installed: "1.3.9" }, "continue", "stage"],
    ["staged", journalIn("staged"), { installed: "1.3.9" }, "continue", "swap"],
    ["staged, pid noise", journalIn("staged", { pid: 77 }), { installed: "1.3.9", pidAlive: true }, "continue", "swap"],
    ["downloading, Kumi changed", journalIn("downloading"), { installed: "1.3.8" }, "cleanup", null],
    ["staged, Kumi changed", journalIn("staged"), { installed: "1.4.0" }, "cleanup", null],
    ["planned, version unknown", journalIn("planned"), {}, "cleanup", null],
    ["swapping, script alive", journalIn("swapping", { pid: 77 }), { pidAlive: true, installed: "1.3.9" }, "wait", null],
    ["swapping, alive, new code", journalIn("swapping", { pid: 77 }), { pidAlive: true, installed: "1.4.0" }, "wait", null],
    ["swapping, script died", journalIn("swapping", { pid: 77 }), { installed: "1.3.9" }, "resume", null],
    ["swapping, resumes exhausted", journalIn("swapping", { attempts: MAX_RESUMES }), { installed: "1.3.9" }, "rollback", null],
    ["swapped, new code, script waits", journalIn("swapped", { pid: 77 }), { pidAlive: true, installed: "1.4.0" }, "ack", null],
    ["swapped, old code, script waits", journalIn("swapped", { pid: 77 }), { pidAlive: true, installed: "1.3.9" }, "wait", null],
    ["swapped, script died", journalIn("swapped", { pid: 77 }), { installed: "1.4.0" }, "resume", null],
    ["swapped, resumes left", journalIn("swapped", { attempts: MAX_RESUMES - 1 }), { installed: "1.4.0" }, "resume", null],
    ["swapped, resumes exhausted", journalIn("swapped", { attempts: MAX_RESUMES }), { installed: "1.4.0" }, "rollback", null],
    ["finishing, script alive", journalIn("finishing"), { pidAlive: true, installed: "1.4.0" }, "wait", null],
    ["finishing, script died", journalIn("finishing"), { installed: "1.4.0" }, "resume", null],
    ["finishing, resumes exhausted", journalIn("finishing", { attempts: MAX_RESUMES }), { installed: "1.4.0" }, "rollback", null],
    ["rolling back, script alive", journalIn("rolling-back"), { pidAlive: true, installed: "1.3.9" }, "wait", null],
    ["rolling back, script died", journalIn("rolling-back"), { installed: "1.3.9" }, "rollback", null],
    ["done", journalIn("done"), { installed: "1.4.0" }, "cleanup", null],
    ["done, script finishing", journalIn("done", { pid: 77 }), { pidAlive: true, installed: "1.4.0" }, "wait", null],
    ["done, Undo running", journalIn("done", { undo: true }), { pidAlive: true, installed: "1.4.0" }, "wait", null],
    ["done, Undo cut short", journalIn("done", { undo: true }), { installed: "1.4.0" }, "rollback", null],
    ["rolled back", journalIn("rolled-back"), { installed: "1.3.9" }, "cleanup", null],
    ["rolled back, script exiting", journalIn("rolled-back"), { pidAlive: true, installed: "1.3.9" }, "wait", null],
    ["aborted", journalIn("aborted", { error: "conflicts" }), { installed: "1.3.9" }, "cleanup", null],
    ["aborted after Undo flag", journalIn("aborted", { undo: true }), { installed: "1.3.9" }, "cleanup", null],
  ];
  for (const [label, journal, probe, action, step] of cases) {
    const decision = resumeAction(journal, probe);
    assert.equal(decision.action, action, label);
    assert.equal(decision.step, step, label);
    assert.equal(typeof decision.reason, "string", label);
  }
  assert.equal(resumeAction(null).action, "none");
  assert.equal(resumeAction(journalIn("staged")).action, "cleanup", "without a probe, the installed version is unknown");
  assert.throws(() => resumeAction(journalIn("paused"), {}), InvalidJournal);
});
