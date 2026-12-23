import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CABLE, bracketIn, cableIn, frontInk, frontPane, gutters, hasRow, paneBox, rowY, route, touching } from "../mods/kumi-spaces/cable.js";
import { leafCount, paneMap } from "../lib/pane-map.js";

const spaces = [
  { active: false, tabs: [{ id: "a", active: true }] },
  { active: true, tabs: [{ id: "b", active: false }, { id: "c", active: true }] },
];
const pane = (tab, focused, status = null) => ({ tab, focused, status });
const GAPS = [0, 4, 8, 12];
const SIDES = ["left", "top", "right", "bottom"];

test("the pane in front is the focused one of the shown tab, and sets the ink", () => {
  const front = pane("c", true, "blocked");
  assert.equal(frontPane(spaces, [pane("c", false), pane("a", true), front]), front);
  assert.equal(frontPane([], []), null);
  assert.equal(frontPane([{ active: true }], [front]), null);
  assert.equal(frontPane(spaces, [pane("c", false), pane("b", true)]), null);
  assert.equal(frontInk(front), "blocked");
  for (const status of [null, "idle", "working", "done"]) assert.equal(frontInk(pane("c", true, status)), "accent");
});

test("no row to start from in a hidden or folded sidebar, or a layout without one", () => {
  const sidebar = { id: "sidebar", size: { px: 268 } };
  assert.equal(hasRow(sidebar), true);
  assert.equal(hasRow({ size: { px: 160 } }), true);
  assert.equal(hasRow(null), false);
  assert.equal(hasRow({ ...sidebar, hidden: true }), false);
  assert.equal(hasRow({ size: { px: 44 } }), false);
});

test("a row scrolled away holds the cable at the list's edge", () => {
  assert.equal(rowY(26, 42, 0, 300), 68);
  assert.equal(rowY(26, 42, 10.4, 300), 58);
  assert.equal(rowY(26, 42, 200, 300), 30);
  assert.equal(rowY(26, 900, 0, 300), 26 + 296);
  assert.equal(rowY(26, 42, 0, 0), null, "nothing laid out yet");
});

// A left pane, and at its right one above two side by side.
const leaf = (id, weight = 1) => ({ id, type: "block", size: { weight }, content: { terminal: `t-${id}` } });
const root = { type: "row", children: [leaf("l"), { type: "column", children: [leaf("u"), { type: "row", children: [leaf("m"), leaf("r", 3)] }] }] };
const tree = paneMap(root), SIZE = { w: 1012, h: 512 };

test("a pane's box comes from the splits, the gaps between them taken off", () => {
  assert.equal(leafCount(tree), 4);
  assert.deepEqual(paneBox(tree, "l", SIZE, 12), { x: 0, y: 0, w: 500, h: 512 });
  assert.deepEqual(paneBox(tree, "u", SIZE, 12), { x: 512, y: 0, w: 500, h: 250 });
  assert.deepEqual(paneBox(tree, "m", SIZE, 12), { x: 512, y: 262, w: 122, h: 250 });
  assert.deepEqual(paneBox(tree, "r", SIZE, 12), { x: 646, y: 262, w: 366, h: 250 });
  assert.equal(paneBox(tree, "gone", SIZE, 12), null);
  assert.equal(paneBox(null, "l", SIZE, 12), null);
  assert.deepEqual(touching(paneBox(tree, "r", SIZE, 12), SIZE), { left: false, top: false, right: true, bottom: true });
});

test("the cable enters from the left, else from the top, else from the bottom, else stops at the nearest gutter", () => {
  const to = id => route(paneBox(tree, id, SIZE, 12), SIZE, 30);
  assert.deepEqual(to("l"), { by: "left", at: 16, stop: false });
  assert.deepEqual(to("u"), { by: "top", at: 512, stop: false });
  assert.deepEqual(to("m"), { by: "bottom", at: 512, stop: false });
  assert.deepEqual(route({ x: 50, y: 200, w: 100, h: 100 }, SIZE, 30), { by: "left", at: 216, stop: true });
  assert.deepEqual(route({ x: 500, y: 100, w: 100, h: 100 }, SIZE, 30), { by: "top", at: 500, stop: true });
  assert.deepEqual(route({ x: 500, y: 300, w: 100, h: 150 }, SIZE, 30), { by: "bottom", at: 500, stop: true });
});

/** A gutter's parts, in the work area's own coordinates. */
const placed = (side, parts, wide, size) => parts.map(b => ({ ...b,
  x: b.x + { left: 0, top: wide.left, right: wide.left + size.w, bottom: wide.left }[side],
  y: b.y + { left: 0, top: 0, right: 0, bottom: wide.top + size.h }[side] }));
const joined = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
/** Whether every box can be reached from the first. */
function connected(boxes) {
  const seen = [boxes[0]];
  for (const box of seen) for (const other of boxes) if (!seen.includes(other) && joined(box, other)) seen.push(other);
  return seen.length === boxes.length;
}

test("the cable is one line from the row to the pane, at every gap and by every way", () => {
  for (const gap of GAPS) for (const id of ["l", "u", "m"]) for (const from of [5, 200, 510]) {
    const wide = gutters(gap), box = paneBox(tree, id, SIZE, gap || 2), way = route(box, SIZE, 30);
    const parts = SIDES.flatMap(side => placed(side, cableIn(side, wide, SIZE, from, way), wide, SIZE));
    const where = `gap ${gap}, ${id}, from ${from}`;
    assert.ok(connected(parts), where);
    assert.equal(parts[0].x, 0, `${where}: it leaves the sidebar`);
    const pane = { x: wide.left + box.x, y: wide.top + box.y, w: box.w, h: box.h };
    assert.ok(parts.some(b => joined(b, pane)), `${where}: it reaches the pane`);
  }
});

test("the brackets close around the pane, off it where there is room, and stay in their gutter", () => {
  for (const gap of GAPS) {
    const wide = gutters(gap), of = side => placed(side, bracketIn(side, wide, SIZE), wide, SIZE);
    const [left, top, right, bottom] = SIDES.map(of);
    assert.equal(Math.min(...left.map(b => b.x)), Math.max(0, wide.left - CABLE.off));
    assert.equal(top[0].x + top[0].w, wide.left + SIZE.w);
    assert.ok(right.every(b => b.x >= wide.left + SIZE.w && b.x + b.w <= wide.left + SIZE.w + wide.right));
    assert.ok(connected([...left.slice(0, 2), ...top, ...right.slice(0, 2)]), `gap ${gap}: the top`);
    assert.ok(connected([...left.slice(2), bottom[0]]) && connected([...right.slice(2), bottom[1]]), `gap ${gap}: the feet`);
    // The four feet are as long as the legs.
    assert.equal(bottom[0].x + bottom[0].w - left[2].x, CABLE.leg);
    assert.equal(right[2].x + CABLE.line - bottom[1].x, CABLE.leg);
  }
});

test("the layout's gutters are as wide as the cable takes them to be", () => {
  const layout = JSON.parse(readFileSync(new URL("../layouts/herdr-kumi.json", import.meta.url), "utf8"));
  const sizes = {};
  (function walk(node) { sizes[node.id] = node.size?.px; node.children?.forEach(walk); })(layout);
  for (const gap of GAPS) {
    const set = gap ? layout.options.pane_gaps.set[gap] : {}, wide = gutters(gap);
    for (const side of SIDES) assert.equal(set[`gutter-${side}`]?.size.px ?? sizes[`gutter-${side}`], wide[side], `${side}, gap ${gap}`);
  }
});
