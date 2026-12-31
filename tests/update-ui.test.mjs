import assert from "node:assert/strict";
import test from "node:test";

import {
  UPDATE_MODES, checkedLabel, conflictKind, effectiveMode, hasDetails, keyGroups, modeNote, readUpdate, statusLine, updateActions,
} from "../mods/kumi-side/update-state.js";

const status = fields => readUpdate({ state: "idle", installed: "1.3.0", latest: null, checkedAt: null, mode: "copy", ...fields });
const ids = u => updateActions(u).map(a => a.id);

test("an absent or malformed status reads as idle and never checked", () => {
  for (const raw of [undefined, null, "available", [], 42, { state: "nonsense", notes: "x", conflicts: {}, canUndo: "yes" }]) {
    const u = readUpdate(raw);
    assert.equal(u.state, "idle");
    assert.equal(u.checkedAt, null);
    assert.equal(u.install, "unknown");
    assert.deepEqual([u.notes, u.conflicts, u.newKeys], [[], [], []]);
    assert.equal(u.canUndo, false);
    assert.deepEqual(statusLine(u).text, "Not checked yet");
  }
});

test("only well-formed notes, conflicts and new keys are kept", () => {
  const u = readUpdate({
    state: "conflict",
    notes: [{ version: "1.4.0", markdown: "### Fixes" }, { version: "", markdown: "x" }, { version: "1.3.1" }, null],
    conflicts: [{ path: "mods/kumi-side/main.js", kind: "merge" }, { path: "" }, { kind: "merge" }, { path: "mods/a.js" }],
    newKeys: [{ section: "layout:herdr-kumi", key: "alt-shift-u", action: "kumi-tabs:update" }, { key: "alt-x" }, "alt-y"],
    manual: "  ",
    error: "",
  });
  assert.deepEqual(u.notes, [{ version: "1.4.0", markdown: "### Fixes" }]);
  assert.deepEqual(u.conflicts, [{ path: "mods/kumi-side/main.js", kind: "merge" }, { path: "mods/a.js", kind: "" }]);
  assert.deepEqual(u.newKeys, [{ section: "layout:herdr-kumi", key: "alt-shift-u", action: "kumi-tabs:update" }]);
  assert.equal(u.manual, null);
  assert.equal(u.error, null);
});

test("each state has its status line, versions in the terminal font", () => {
  const cases = [
    [{ state: "idle", checkedAt: "2026-12-18T08:00:00Z" }, "quiet", "Up to date"],
    [{ state: "checking" }, "busy", "Checking…"],
    [{ state: "available", latest: "1.4.0" }, "news", "Kumi 1.4.0 available"],
    [{ state: "downloading", latest: "1.4.0" }, "busy", "Downloading Kumi 1.4.0"],
    [{ state: "staged", latest: "1.4.0" }, "news", "Kumi 1.4.0 ready at next start"],
    [{ state: "applying", latest: "1.4.0" }, "busy", "Updating to Kumi 1.4.0"],
    [{ state: "updated", installed: "1.4.0", latest: null }, "done", "Updated to Kumi 1.4.0"],
    [{ state: "conflict", conflicts: [{ path: "a" }, { path: "b" }] }, "alert", "2 conflicts with your edits"],
    [{ state: "conflict", conflicts: [{ path: "a" }] }, "alert", "1 conflict with your edits"],
    [{ state: "error", error: "the download failed" }, "alert", "Error: the download failed"],
    [{ state: "manual", latest: "1.4.0" }, "news", "Manual update to 1.4.0 needed"],
    [{ state: "manual" }, "news", "Manual update needed"],
  ];
  for (const [fields, tone, text] of cases) {
    const line = statusLine(status(fields));
    assert.equal(line.tone, tone, fields.state);
    assert.equal(line.text, text);
  }
  assert.deepEqual(statusLine(status({ state: "available", latest: "1.4.0" })).parts,
    [{ text: "Kumi" }, { mono: "1.4.0" }, { text: "available" }]);
});

test("the buttons follow the state: Update only when available, Undo when kumi-tabs can", () => {
  assert.deepEqual(ids(status({ checkedAt: "2026-12-18T08:00:00Z" })), ["check"]);
  assert.deepEqual(ids(status({ state: "available", latest: "1.4.0", notes: [{ version: "1.4.0", markdown: "x" }] })),
    ["apply", "notes", "check"]);
  assert.deepEqual(ids(status({ state: "checking", canUndo: true })), []);
  assert.deepEqual(ids(status({ state: "updated", canUndo: true, notes: [{ version: "1.4.0", markdown: "x" }] })),
    ["notes", "undo", "check"]);
  const conflict = status({ state: "conflict", conflicts: [{ path: "a", kind: "merge" }] });
  assert.deepEqual(updateActions(conflict).map(a => [a.id, a.label]), [["notes", "Details"], ["check", "Check now"]]);
  assert.equal(hasDetails(status({ state: "error", error: "offline" })), true);
  assert.equal(hasDetails(status({ notes: [{ version: "1.4.0", markdown: "x" }] })), false);
});

test("the buttons run the commands of the updater's contract", () => {
  const u = status({ state: "available", latest: "1.4.0", canUndo: true, notes: [{ version: "1.4.0", markdown: "x" }] });
  assert.deepEqual(updateActions(u).map(a => [a.id, a.command]), [
    ["apply", "kumi-tabs.update-apply"], ["notes", null], ["undo", "kumi-tabs.update-undo"], ["check", "kumi-tabs.update-check"],
  ]);
});

test("the mode is the person's choice, else notify, or off while Herdr's updates are off", () => {
  const herdr = { mode: "notify", off_because: null };
  assert.deepEqual(UPDATE_MODES, ["notify", "auto", "off"]);
  for (const mode of UPDATE_MODES) assert.deepEqual(effectiveMode({ mode }, { mode: "off" }), { mode, chosen: true, herdrOff: true });
  assert.deepEqual(effectiveMode(undefined, herdr), { mode: "notify", chosen: false, herdrOff: false });
  assert.deepEqual(effectiveMode({ mode: "sometimes" }, { mode: "auto" }), { mode: "notify", chosen: false, herdrOff: false });
  assert.deepEqual(effectiveMode(null, { mode: "off", off_because: null }), { mode: "off", chosen: false, herdrOff: true });
  assert.deepEqual(effectiveMode("auto", { mode: "auto", off_because: "HERDR_APP_NO_UPDATE" }), { mode: "off", chosen: false, herdrOff: true });
  assert.equal(modeNote(effectiveMode({ mode: "auto" }, herdr)), "");
  assert.match(modeNote(effectiveMode(undefined, herdr)), /^Default: notify/);
  assert.match(modeNote(effectiveMode(undefined, { mode: "off" })), /^Default: off/);
});

test("conflict kinds read as words, an unknown one as it is", () => {
  assert.equal(conflictKind("merge"), "edited on both sides");
  assert.equal(conflictKind("merge-failed"), "edited on both sides, could not be merged");
  assert.equal(conflictKind("binary"), "binary, edited on both sides");
  assert.equal(conflictKind("added-both"), "added on both sides");
  assert.equal(conflictKind("deleted-upstream"), "edited here, removed by the update");
  assert.equal(conflictKind("deleted-locally"), "removed here, changed by the update");
  assert.equal(conflictKind("constructor"), "constructor");
  assert.equal(conflictKind(""), "");
});

test("new keys are grouped by keys.json section, in their order", () => {
  const groups = keyGroups([
    { section: "layout:herdr-kumi", key: "alt-shift-u", action: "kumi-tabs:update" },
    { section: "global", key: "ctrl-alt-k", action: "app.palette" },
    { section: "layout:herdr-kumi", key: "alt-shift-t", action: "kumi-quick-terminal.toggle" },
  ]);
  assert.deepEqual(groups, [
    { section: "layout:herdr-kumi", keys: [{ key: "alt-shift-u", action: "kumi-tabs:update" }, { key: "alt-shift-t", action: "kumi-quick-terminal.toggle" }] },
    { section: "global", keys: [{ key: "ctrl-alt-k", action: "app.palette" }] },
  ]);
});

test("the last check shows its local time today, else its date", () => {
  const now = new Date(2026, 11, 18, 15, 30);
  assert.equal(checkedLabel(new Date(2026, 11, 18, 9, 5).toISOString(), now), "09:05");
  assert.equal(checkedLabel(new Date(2026, 11, 17, 23, 59).toISOString(), now), "2026-12-17");
  for (const bad of [null, undefined, "", "yesterday", 42]) assert.equal(checkedLabel(bad, now), "");
});
