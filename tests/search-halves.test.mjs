import assert from "node:assert/strict";
import { test } from "node:test";
import { closeCommands, holdsChild, isShown, openCommands } from "../mods/kumi-project-search/halves.js";

const search = stack => ({ id: "search", type: "block", content: { props: { back: { stack, child: "files" } } } });
const block = id => ({ id, type: "block" });
/** Search in `at`, Files in the upper half. */
function tree(at, { hidden = false, upper = {}, lower = {} } = {}) {
  const low = at === "panel-body-2";
  return { id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-frame", children: [
    { id: "panel-body", type: "stack", active: "files", children: low ? [block("files")] : [block("files"), search(at)], ...upper },
    { id: "panel-body-2", type: "stack", active: low ? "search" : "sessions", children: low ? [search(at)] : [block("sessions")], ...lower },
  ] }, { id: "panel-margin", type: "row", children: [] }] }] };
}
const show = stack => ({ stack, child: "search", panel: "panel" });
const lines = commands => commands.map(({ name, args }) => [name, args.child ?? args.id].join(" "));

test("in the half of Files, closing Search goes back to Files", () => {
  const root = tree("panel-body", { upper: { active: "search" } });
  assert.equal(isShown(root, show("panel-body")), true);
  assert.deepEqual(closeCommands(root, show("panel-body")), [{ name: "layout.select", args: { stack: "panel-body", child: "files" } }]);
});

test("in the other half, it closes that half only, and the side panel with the last one", () => {
  const at = show("panel-body-2");
  assert.deepEqual(lines(closeCommands(tree(at.stack), at)), ["layout.hide panel-body-2"]);
  assert.deepEqual(lines(closeCommands(tree(at.stack, { upper: { hidden: true } }), at)), ["layout.hide panel"]);
  assert.deepEqual(lines(closeCommands(tree(at.stack, { upper: { children: [] } }), at)), ["layout.hide panel"]);
  assert.equal(holdsChild(tree(at.stack), { stack: at.stack, child: "files" }), false, "no Files button in the header");
});

test("opening shows its stack too, and a closed side panel opens on Search alone", () => {
  const at = show("panel-body-2");
  assert.deepEqual(lines(openCommands(tree(at.stack, { lower: { hidden: true } }), at)),
    ["layout.select search", "layout.show panel-body-2", "layout.show panel"]);
  assert.deepEqual(lines(openCommands(tree(at.stack, { hidden: true }), at)),
    ["layout.select search", "layout.hide panel-body", "layout.show panel"]);
  assert.equal(isShown(tree(at.stack, { lower: { hidden: true } }), at), false);
  assert.equal(isShown(tree(at.stack, { hidden: true }), at), false);
});

test("Search above hides and shows its half's column, never panel-body", () => {
  const at = show("panel-body");
  const withRoom = (options, hidden) => {
    const root = tree("panel-body", options), frame = root.children[0].children[0];
    frame.children[0] = { id: "panel-upper", type: "column", hidden, children: [{ ...frame.children[0], active: "search", children: [search("panel-body")] }] };
    return root;
  };
  assert.deepEqual(lines(closeCommands(withRoom({}, false), at)), ["layout.hide panel-upper"]);
  assert.equal(isShown(withRoom({}, true), at), false);
  assert.deepEqual(lines(openCommands(withRoom({}, true), at)), ["layout.select search", "layout.show panel-upper", "layout.show panel"]);
  const below = show("panel-body-2"), root = tree("panel-body-2", { hidden: true }), frame = root.children[0].children[0];
  frame.children[0] = { id: "panel-upper", type: "column", children: [frame.children[0]] };
  assert.deepEqual(lines(openCommands(root, below)), ["layout.select search", "layout.hide panel-upper", "layout.show panel"]);
});

test("a layout with one stack gets upstream's commands", () => {
  const at = show("panel-body");
  const root = { id: "panel", hidden: true, children: [{ id: "panel-body", type: "stack", active: "search", children: [search("panel-body")] }] };
  assert.deepEqual(lines(openCommands(root, at)), ["layout.select search", "layout.show panel"]);
  assert.deepEqual(lines(closeCommands(root, at)), ["layout.hide panel"]);
  assert.deepEqual(openCommands(root, undefined), []);
});
