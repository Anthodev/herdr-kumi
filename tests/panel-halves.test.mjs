import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  atRest, closedPair, hasEmptyRoom, pairCommands, pairToKeep, pairToSave, panelHomes, panelNodes, panelTip,
  placePair, savedPair, shownPair, togglePair,
} from "../mods/kumi-tabs/panel-halves.js";

const block = id => ({ id, type: "block" });
/** A side panel, open unless told otherwise. */
function root({ upper = ["files", "search"], lower = ["sessions", "ext-one"], up, low, hidden = false, upHidden = false, lowHidden = false } = {}) {
  const stack = (id, ids, active, off) => ({ id, type: "stack", children: ids.map(block), active: active ?? ids[0], hidden: off });
  const children = [stack("panel-body", upper, up, upHidden)];
  if (lower) children.push(stack("panel-body-2", lower, low, lowHidden));
  return { id: "root", children: [{ id: "panel", hidden, children: [{ id: "panel-frame", children }] }] };
}
/** The tree after the commands: what Herdr does with them. */
function after(tree, commands) {
  const next = structuredClone(tree);
  const find = (node, id) => (node.id === id ? node : (node.children ?? []).map(child => find(child, id)).find(Boolean));
  for (const { name, args } of commands) {
    if (name === "layout.select") find(next, args.stack).active = args.child;
    else find(next, args.id).hidden = name === "layout.hide";
  }
  return next;
}
const pair = (upper, lower) => ({ upper, lower });

test("the pair shown is read from the stacks: hidden ones, an empty one and a closed column show nothing", () => {
  const shown = options => shownPair(panelNodes(root(options)));
  assert.deepEqual(shown(), pair("files", "sessions"));
  assert.deepEqual(shown({ lowHidden: true }), pair("files", null));
  assert.deepEqual(shown({ upHidden: true, low: "ext-one" }), pair(null, "ext-one"));
  assert.deepEqual(shown({ hidden: true }), closedPair());
  assert.deepEqual(shown({ lower: [] }), pair("files", null));
  assert.deepEqual(shown({ up: "gone" }), pair("files", "sessions"), "Herdr shows the first child of an unknown active");
  assert.deepEqual(shown({ lower: null }), pair("files", null), "a layout from before the split");
  assert.deepEqual(shownPair(panelNodes({ id: "root", children: [] })), closedPair());
});

test("a click opens a panel in its half, replaces what is there, and closes a lit one", () => {
  const homes = panelHomes(panelNodes(root()));
  assert.deepEqual(togglePair(closedPair(), homes, "sessions"), pair(null, "sessions"));
  assert.deepEqual(togglePair(pair("files", "sessions"), homes, "search"), pair("search", "sessions"));
  assert.deepEqual(togglePair(pair("files", "sessions"), homes, "sessions"), pair("files", null));
  assert.deepEqual(togglePair(pair("files", null), homes, "gone"), pair("files", null));
});

test("the commands show exactly the wanted pair, from any state", () => {
  const states = [];
  for (const hidden of [true, false]) for (const upHidden of [true, false]) for (const lowHidden of [true, false]) states.push({ hidden, upHidden, lowHidden });
  for (const state of states) {
    for (const want of [pair("search", "ext-one"), pair("search", null), pair(null, "ext-one"), closedPair()]) {
      const tree = root(state), done = panelNodes(after(tree, pairCommands(panelNodes(tree), want)));
      assert.deepEqual(shownPair(done), want, JSON.stringify({ state, want }));
      assert.equal(done.panel.hidden, want.upper === null && want.lower === null);
      assert.equal(hasEmptyRoom(done), false);
    }
  }
});

test("a closed column leaves the upper half alone ready, for a mod that shows it by name", () => {
  const nodes = tree => panelNodes(tree);
  const closed = after(root(), pairCommands(nodes(root()), closedPair()));
  assert.equal(nodes(closed).upper.hidden, false);
  assert.equal(nodes(closed).lower.hidden, true);
  assert.deepEqual(atRest(nodes(closed)), []);
  const onlyLower = root({ upper: [], upHidden: true });
  assert.equal(nodes(after(onlyLower, pairCommands(nodes(onlyLower), closedPair()))).lower.hidden, false);
  assert.deepEqual(atRest(nodes(root({ lower: null }))), []);
});

test("a half with only a panel whose mod is missing counts as empty", () => {
  const tree = root({ upper: ["gitlab"], lowHidden: true });
  panelNodes(tree).upper.children[0].hidden = true;
  assert.deepEqual(shownPair(panelNodes(tree)), closedPair());
  const done = panelNodes(after(tree, pairCommands(panelNodes(tree), closedPair())));
  assert.deepEqual([done.upper.hidden, done.lower.hidden], [true, false]);
});

test("a layout with one stack gets the commands it always had", () => {
  const nodes = panelNodes(root({ lower: null, hidden: true }));
  assert.deepEqual(pairCommands(nodes, pair("search", null)), [
    { name: "layout.select", args: { stack: "panel-body", child: "search" } }, { name: "layout.show", args: { id: "panel" } }]);
  assert.deepEqual(pairCommands(nodes, closedPair()), [{ name: "layout.hide", args: { id: "panel" } }]);
});

test("an emptied half, or a column with nothing to show, keeps no room", () => {
  assert.equal(hasEmptyRoom(panelNodes(root())), false);
  assert.equal(hasEmptyRoom(panelNodes(root({ lower: [] }))), true);
  assert.equal(hasEmptyRoom(panelNodes(root({ upHidden: true, lowHidden: true }))), true);
  assert.equal(hasEmptyRoom(panelNodes(root({ lower: [], hidden: true }))), false);
});

test("panels follow their home; of two for one half the upper one's stays", () => {
  const homes = new Map([["files", "lower"], ["search", "upper"], ["sessions", "lower"]]);
  assert.deepEqual(placePair(pair("files", "search"), homes), pair("search", "files"));
  assert.deepEqual(placePair(pair("files", "sessions"), homes), pair(null, "files"));
  assert.deepEqual(placePair(pair("gone", "sessions"), homes), pair(null, "sessions"));
  assert.deepEqual(placePair(pair("gone", "sessions"), homes, true), pair("gone", "sessions"));
});

test("a space's saved panel reads as before the split, and a pair as itself", () => {
  assert.deepEqual(savedPair("files"), pair("files", null));
  assert.deepEqual(savedPair(null), closedPair());
  assert.deepEqual(savedPair({ upper: "files", lower: "sessions" }), pair("files", "sessions"));
  assert.deepEqual(savedPair({ lower: 4 }), closedPair());
  for (const bad of [undefined, 4, true, []]) assert.equal(savedPair(bad), undefined);
  // With nothing below, an older Kumi still reads what is saved.
  assert.equal(pairToSave(pair("files", null)), "files");
  assert.equal(pairToSave(closedPair()), null);
  for (const value of [pair("files", "sessions"), pair(null, "sessions"), pair("files", null), closedPair()])
    assert.deepEqual(savedPair(JSON.parse(JSON.stringify(pairToSave(value)))), value);
});

test("a panel without a button never replaces, nor erases, a saved choice", () => {
  const available = ["files", "sessions"];
  assert.deepEqual(pairToKeep(pair("files", null), undefined, available), pair("files", null));
  assert.equal(pairToKeep(pair("search", null), undefined, available), null);
  assert.deepEqual(pairToKeep(pair("search", "sessions"), pair("files", null), available), pair("files", "sessions"));
  assert.deepEqual(pairToKeep(closedPair(), pair("ext-gone", "sessions"), available), pair("ext-gone", null));
});

test("the tooltip names the half only once a panel is lower", () => {
  const panel = { label: "Files", half: /** @type {const} */ ("upper"), movable: true };
  assert.equal(panelTip(panel, false), "Files\nRight-click or Shift-click to move");
  assert.equal(panelTip(panel, true), "Files · upper half\nRight-click or Shift-click to move");
  assert.equal(panelTip({ ...panel, label: "Git", movable: false }, false), "Git");
});

test("both layouts: two halves, a gap that adds up to the panes', a frame each and none on their parent", () => {
  const find = (node, id) => (node.id === id ? node : (node.children ?? []).map(child => find(child, id)).find(Boolean));
  for (const folder of ["../layouts/", "../mods/kumi-tabs/install/layouts/"]) for (const name of ["herdr-kumi", "herdr-kumi-glass"]) {
    const layout = JSON.parse(readFileSync(new URL(`${folder}${name}.json`, import.meta.url), "utf8"));
    const frame = find(layout, "panel-frame"), [upper, lower] = frame.children;
    assert.deepEqual([upper.children.map(({ id }) => id), upper.children[0].type], [["panel-body"], "stack"]);
    assert.deepEqual([upper.id, upper.size, upper.min, upper.hidden], ["panel-upper", { weight: 55 }, 140, undefined]);
    assert.deepEqual([lower.id, lower.size, lower.min, lower.hidden, lower.children], ["panel-body-2", { weight: 45 }, 140, true, []]);
    assert.deepEqual([frame.gap, frame.divider], [undefined, { width: 2, color: "canvas", hover: "accent" }]);
    for (const gap of [4, 8, 12]) {
      const set = layout.options.pane_gaps.set[gap];
      assert.equal(set.main.content.pane.gap, gap);
      assert.deepEqual(set["panel-frame"], { gap: gap - 2, divider: { width: 2, color: "#00000000", hover: "accent" } });
      for (const half of ["panel-upper", "panel-body-2"])
        assert.deepEqual(set[half], { background: "background", border: { width: 1, color: "border" } });
    }
  }
});
