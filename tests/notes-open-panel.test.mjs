// mods/kumi-notes/open-panel.js: a reminder's click shows Notes in its half of the side panel.
import assert from "node:assert/strict";
import test from "node:test";
import { openCommands, targetOf } from "../mods/kumi-notes/open-panel.js";

const block = id => ({ id, type: "block" });
/** @param {{ low?: boolean, hidden?: boolean, upHidden?: boolean, lowHidden?: boolean }} o */
const root = ({ low = false, hidden = false, upHidden = false, lowHidden = false }) => ({ id: "root", children: [{ id: "panel", hidden, children: [
  { id: "panel-upper", hidden: upHidden, children: [{ id: "panel-body", children: low ? [block("files")] : [block("files"), block("notes")] }] },
  { id: "panel-body-2", hidden: lowHidden, children: low ? [block("notes")] : [block("sessions")] },
] }] });
const said = o => openCommands(root(o)).map(({ name, args }) => [name.slice(7), args.child ?? args.id]);

test("an open side panel keeps its other half", () => {
  assert.deepEqual(said({}), [["select", "notes"], ["show", "panel"]]);
  assert.deepEqual(said({ low: true }), [["select", "notes"], ["show", "panel"]]);
});

test("a closed one opens on Notes alone", () => {
  assert.deepEqual(said({ hidden: true }), [["select", "notes"], ["hide", "panel-body-2"], ["show", "panel"]]);
  assert.deepEqual(said({ low: true, hidden: true, lowHidden: true }), [["select", "notes"], ["show", "panel-body-2"], ["hide", "panel-upper"], ["show", "panel"]]);
});

test("its half hidden is shown again, and nothing is asked of a layout without Notes", () => {
  assert.deepEqual(said({ upHidden: true }), [["select", "notes"], ["show", "panel-upper"], ["show", "panel"]]);
  assert.deepEqual(openCommands({ id: "root", children: [] }), []);
});

test("a click goes to the task's own list, to Global for a closed space, and nowhere when it can't be shown", () => {
  const item = (id, home, global = false) => ({ id, title: id, body: "", home, global, done: false, doneAt: null, due: null, told: null });
  const data = { v: 1, items: [item("a", "s1"), item("g", null, true), item("c", "old"), item("far", "vps/s2"), item("both", "vps/s2", true)], order: {}, spaces: { "vps/s2": { name: "Loin", folder: "", machine: "vps" } } };
  const go = command => { const { list, away } = targetOf(data, command, [{ id: "s1" }], id => id === "old"); return list ?? { away }; };
  assert.deepEqual(["show:a", "show:g", "show:c", "show:both"].map(go), ["s1", "global", "global", "global"]);
  assert.deepEqual(["show:far", "show:gone"].map(go), [{ away: "Loin" }, { away: null }]);
  assert.deepEqual(["list:s1", "list:global", "list:old", "list:vps/s2"].map(go), ["s1", "global", "global", { away: "Loin" }]);
});
