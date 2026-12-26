// lib/draw.js: the parts of the Console shapes that decide what is said, not how it looks: which
// wires pass a row, what a tab's plan shows, where a gauge turns to danger.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "gpui-kit": stub(`
    export const node = kind => new Proxy({ kind, props: {}, kids: [] }, { get(target, key, self) {
      if (key === "child") return kid => { target.kids.push(kid); return self; };
      if (key === "children") return kids => { target.kids.push(...kids); return self; };
      if (key === "when") return (cond, fn) => { if (cond) fn(self); return self; };
      if (key in target) return target[key];
      return (...values) => { target.props[key] = values.length > 1 ? values : values[0] ?? true; return self; };
    } });
    export const div = () => node("div");
    export const Background = { pattern_slash: (...a) => ["slash", ...a], linear_gradient: (...a) => ["gradient", ...a] };
    const path = { add_polygon: () => path, build: () => "path" };
    export const PathBuilder = { fill: () => path };
    globalThis.window = { paint_path: (_path, color) => node("path").painted(color) };
  `),
  "gpui-base": stub(`import { node } from "gpui-kit"; export const h_flex = () => node("div");`),
};
const hooks = registerHooks({ resolve: (id, context, next) => (modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context)) });
const draw = await import("../lib/draw.js").finally(() => hooks.deregister());
const { paneMap } = await import("../lib/pane-map.js");

const t = { accent: "#aa0000", dim: "#777777", chrome: "#181818", raised: "#333333", canvas: "#000000", border: "#222222", muted: "#999999",
  foreground: "#ffffff", solid_foreground: "#000000", blocked: "#ff0000", done: "#0000ff", working: "#ffff00" };
const s = { row: 28, sub: 22, wire: { cell: 16, width: 22, bus: 8, split: 16, branch: 34, node: 9, gap: 2, badge: { w: 24, h: 18 } } };

/** The straight lines of a wiring: ["bus" | "split" | "branch" | "arm", from, to, lit], and its node's line. */
function lines(el, height) {
  const at = { 8: "bus", 16: "split", 34: "branch" }, out = [];
  let node = null;
  for (const { props: p } of el.kids) {
    const lit = p.bg === t.accent;
    if (p.size !== undefined) node = at[p.left + p.size / 2] ?? node;
    else if (p.w <= 2) out.push([at[p.left + p.w / 2], p.top, p.top + p.h === height ? "end" : p.top + p.h, lit]);
    else if (p.h <= 2) out.push(["arm", p.left, p.left + p.w, lit]);
  }
  return { out, node };
}

test("one node per tab on the main bus; the tab's other panes hang from the second line", () => {
  // Two tabs: an agent (in front) with a terminal split beside it, then a terminal alone.
  const first = lines(draw.wire(t, s, { height: 45, first: true, up: 2, down: 1, next: 1, front: true, status: "working" }), 45);
  assert.equal(first.node, "bus");
  assert.deepEqual(first.out, [["bus", 0, 14, true], ["bus", 14, "end", false], ["split", 14, "end", false], ["arm", 8, 21, true]]);
  const split = lines(draw.wire(t, s, { height: 28, first: false, up: 1, into: 1 }), 28);
  assert.equal(split.node, "split");
  assert.deepEqual(split.out, [["bus", 0, "end", false], ["split", 0, 14, false], ["arm", 16, 21, false]], "the main bus only passes by");
  const alone = lines(draw.wire(t, s, { height: 28, first: true, up: 1 }), 28);
  assert.equal(alone.node, "bus");
  assert.deepEqual(alone.out, [["bus", 0, 14, false], ["arm", 8, 21, false]]);
});

test("the accent circuit goes down the main bus to the tab, then along the second line to the pane", () => {
  const first = lines(draw.wire(t, s, { height: 45, first: true, up: 2, next: 2, status: "idle" }), 45).out;
  assert.deepEqual(first, [["bus", 0, 14, true], ["split", 14, "end", true], ["arm", 8, 21, false], ["arm", 8, 17, true]]);
  const front = lines(draw.wire(t, s, { height: 28, first: false, up: 0, into: 2, front: true }), 28).out;
  assert.deepEqual(front, [["split", 0, 14, true], ["arm", 16, 21, true]]);
});

test("a sub-agent's row lets both lines by; only the main bus crosses the gap above a tab, right of the numbers' cells", () => {
  const sub = lines(draw.wireSub(t, s, { status: "done", last: true, bus: 2, split: 1 }), 22).out;
  assert.deepEqual(sub, [["bus", 0, "end", true], ["split", 0, "end", false], ["branch", 0, 11, false], ["arm", 34, 45, false]]);
  assert.deepEqual(lines(draw.wireSub(t, s, { status: "done", last: false, bus: 0, split: 0 }), 22).out[0], ["branch", 0, "end", false]);
  const gap = draw.tabGap(t, s, 2);
  assert.deepEqual([gap.props.h, gap.kids.length], [2, 1]);
  assert.deepEqual([gap.kids[0].props.left, gap.kids[0].props.h, gap.kids[0].props.bg], [16 + 8 - 1, 2, t.accent]);
  assert.equal(draw.tabGap(t, s, 0).kids.length, 0);
  assert.equal(draw.wireHead(t, s, false).kids[0].props.left, 16 + 8 - 0.5, "it leaves the space's number on the same line");
});

test("a node: hollow when idle, breathing only while it works", () => {
  const node = status => draw.stateNode(t, status, 7).kids.at(-1).props;
  assert.deepEqual([node("idle").border, node("idle").border_color], [1, t.dim]);
  for (const status of ["blocked", "done", "working"]) assert.equal(node(status).bg, t[status]);
  assert.deepEqual(["blocked", "done", "working"].map(x => Boolean(node(x).loop)), [false, false, true]);
});

test("a row's wash exists for what is worth seeing, strongest first", () => {
  const alpha = status => draw.wash(t, status)?.kids[0].props.painted[2].slice(7);
  assert.deepEqual(["blocked", "done", "working", "idle", null, undefined].map(alpha), ["4d", "2e", "1c", undefined, undefined, undefined]);
});

test("a tab's plan follows its splits and their weights; an unknown one is a count, not a plan", () => {
  const terminal = (id, weight) => ({ type: "block", content: { terminal: id }, size: { weight } });
  const tree = paneMap({ type: "row", children: [terminal("t1", 3), { type: "column", size: { weight: 1 }, children: [terminal("t2", 1), { type: "block", content: { mod: "x" } }] }] });
  assert.deepEqual(draw.mapCells(tree, id => ({ t1: "working" })[id] ?? null), [
    { x: 0, y: 0, w: 0.75, h: 1, status: "working" }, { x: 0.75, y: 0, w: 0.25, h: 0.5, status: null }, { x: 0.75, y: 0.5, w: 0.25, h: 0.5, status: null }]);
  assert.deepEqual(draw.mapCells(null, () => null), []);
  assert.deepEqual(draw.rowCells(["done", null]).map(c => [c.x, c.w, c.status]), [[0, 0.5, "done"], [0.5, 0.5, null]]);
  assert.equal(draw.rowCells(Array(9).fill(null)).length, 5);
});

test("a level warns before its limit; a gauge turns to danger at it, from either end", () => {
  assert.deepEqual([50, 68, 85].map(v => draw.levelColor(t, v, 85)), [t.accent, t.working, t.blocked]);
  const bar = (value, o) => draw.gauge(t, value, { width: 110, height: 16, ...o }).kids[2].props.bg;
  assert.deepEqual([79, 80].map(v => bar(v, { limit: 80 })), [t.accent, t.blocked]);
  assert.deepEqual([11, 10].map(v => bar(v, { limit: 10, low: true })), [t.accent, t.blocked]);
});
