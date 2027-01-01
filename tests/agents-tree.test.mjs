// Kumi Agents helpers tree: depth-first order, connectors, effective states and
// block height stay as before, but one render scans the live terminals once
// (children indexed by parent) instead of rescanning them in every tree() call.
// `parentReads` counts every read of a terminal's `parent` while it measures.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const BUILDER = `
  const makeNode = (kind, arg) => {
    const node = { kind, arg, props: {}, kids: [], drawn: [] };
    const proxy = new Proxy(node, {
      get(t, p) {
        if (typeof p === "symbol") return undefined;
        if (p in t) return t[p];
        return (...a) => {
          if (p === "child" || p === "trigger" || p === "content") t.kids.push(a[0]);
          else if (p === "children") t.kids.push(...a[0]);
          else if (p === "when") { if (a[0]) a[1](proxy); }
          else {
            t.props[p] = a.length === 1 ? a[0] : a;
            if (p !== "id") t.drawn.push(...a.filter((x) => typeof x === "string"));
          }
          return proxy;
        };
      },
    });
    return proxy;
  };
`;
const gpuiKit = moduleUrl(`
  ${BUILDER}
  const path = {};
  for (const k of ["move_to", "line_to", "close", "add_polygon"]) path[k] = () => path;
  path.build = () => null;
  export class View {}
  export const Background = { linear_gradient: (...args) => args, pattern_slash: (...args) => args };
  export const PathBuilder = { fill: () => path };
  export const div = () => makeNode("div");
  export const svg = (src) => makeNode("svg", src);
  export const image = (src) => makeNode("image", src);
  globalThis.window = { paint_path: div };
`);
const gpuiBase = moduleUrl(`
  ${BUILDER}
  export const HoverCard = { new: () => makeNode("hover_card") };
  export const ScrollHandle = { new: () => ({}) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
`);
const HERDR = "agents appHome checking closeOverlay exec focused hc home keys nextCommand notify layout layoutOptions machines openOverlay panes props readTextFile run setAgentOrder setShared settings shared spaces terminals theme watchFolder window".split(" ");
const herdr = moduleUrl(`export const io = {}; ${HERDR.map((n) => `export const ${n} = (...a) => io.${n}?.(...a);`).join("\n")}`);
const modules = { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase };
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { default: Agents } = await import("../mods/kumi-agents/main.js");
const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
const { default: Status } = await import("../mods/kumi-hide-names/main.js");
const { byAttention, agentAction } = await import("../mods/kumi-go-to/attention.js");
const { sizes } = await import("../mods/kumi-agents/eva.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const claude = { key: "claude", name: "Claude", agent: true };
const colors = Object.fromEntries("ansi1 ansi2 ansi3 ansi4 ansi5 ansi6 accent accent_foreground background blocked border canvas chrome dim done foreground hover idle input muted popover raised selected solid_foreground unknown working".split(" ").map((k) => [k, "#101010"]));

let parentReads = 0;
// A terminal whose `parent` reads are counted: the reproducible scan counter.
function term(address, parent, more = {}) {
  const t = { address, state: "live", status: "idle", program: claude, name: address, ...more };
  Object.defineProperty(t, "parent", { enumerable: true, get() { parentReads++; return parent; } });
  return t;
}
const agent = (address, status, more = {}) => ({
  address, pane: `p-${address}`, tab: "tab1", space: "s1", space_name: "SpaceOne",
  title: "Title", program: claude, status, focused: false, since: 1, seq: 1, ...more,
});

// t1 helpers, depth first: a1 { b1 { c1 }, b2 }, a2 { b3 }; `dead` drops out but its live child stays.
function fixture() {
  const a1 = term("a1", "t1", { status: "working" });
  const dead = term("dead", "t1", { state: "dead", status: "working" });
  const underDead = term("under-dead", "dead", { status: "working" });
  const a2 = term("a2", "t1");
  const b1 = term("b1", "a1");
  const b2 = term("b2", "a1", { status: "working" });
  const c1 = term("c1", "b1", { status: "working" });
  const b3 = term("b3", "a2", { status: "blocked" });
  const d1 = term("d1", "t2", { status: "done" });
  const orphan = term("orphan", "nobody", { status: "working" });
  const fillers = Array.from({ length: 24 }, (_, i) =>
    term(`f${i}`, i % 3 ? `unused${i}` : null, { state: i % 5 ? "live" : "dead" }));
  const terminals = [
    fillers[0], a1, dead, fillers[1], underDead, a2, b1, ...fillers.slice(2, 6),
    b2, c1, b3, d1, orphan, ...fillers.slice(6),
  ];
  return { terminals, byAddress: Object.fromEntries(terminals.map((t) => [t.address, t])), a1, b1, b2, a2, c1 };
}

let current = fixture();
let currentAgents = [agent("t1", "idle"), agent("t2", "done")];
let order = [];
const store = { "agents.sort": "grouped" };
Object.assign(io, {
  agents: () => currentAgents,
  terminals: () => current.terminals,
  panes: () => [],
  spaces: () => [{ id: "s1", name: "SpaceOne", active: true, tabs: [{ id: "tab1", name: "Tab", named: true, active: true }] }],
  focused: () => ({ agent: "t1" }),
  layout: () => ({ id: "sidebar", size: { px: 300 } }),
  layoutOptions: () => ({}),
  props: () => ({}),
  settings: () => ({ zoom: 1 }),
  theme: () => colors,
  window: () => ({ platform: "linux", visible: true }),
  checking: () => false,
  shared: (k) => store[k],
  setShared: () => {},
  setAgentOrder: (o) => { order = [...o]; },
  run: () => {},
  openOverlay: () => {},
  closeOverlay: () => {},
});

function stage() {
  current = fixture();
  currentAgents = [agent("t1", "idle"), agent("t2", "done")];
  order = [];
  parentReads = 0;
}
const view = (more = {}) => Object.assign(Object.create(Agents.prototype), {
  folded: new Set(), pendingPins: [], migratingPins: new Set(), listed: new Map(),
  height: 0, width: 0, hovered: null, fitWant: null,
  fit(want) { this.fitWant = want; },
  ...more,
});
const flat = (n) => (n === null || typeof n !== "object" ? [n] : [n, ...(n.kids ?? []).flatMap(flat)]);
const nodes = (root) => flat(root).filter((n) => n && typeof n === "object");
const texts = (root) => [...flat(root).filter((x) => typeof x === "string"), ...nodes(root).flatMap((n) => n.drawn)];
const ids = (root) => nodes(root).map((n) => n.props.id).filter(Boolean);
const subIds = (root) => ids(root).filter((id) => id.startsWith("sub-"));
const byId = (root, id) => nodes(root).find((n) => n.props.id === id);
// One group (s1): head + rows, a row is `row` px plus `kids` helper rows of `sub` px.
const wantFor = (kids) => {
  const s = sizes();
  const head = s.compact ? 14 : 18;
  return s.sec + head + kids.reduce((sum, k) => sum + s.row + k * s.sub, 0) + 2 + 15;
};
const shape = (entries) => entries.map((e) => [e.t.address, e.lines]);

test("tree: depth-first order and connectors, live only, in `all` order", () => {
  stage();
  const v = view();
  assert.deepEqual(shape(v.tree(current.terminals, "t1")), [
    ["a1", ["├"]],
    ["b1", ["│", "├"]],
    ["c1", ["│", "│", "└"]],
    ["b2", ["│", "└"]],
    ["under-dead", ["├"]],
    ["a2", ["└"]],
    ["b3", ["", "└"]],
  ]);
  assert.deepEqual(shape(v.tree(current.terminals, "t2")), [["d1", ["└"]]]);
  assert.deepEqual(v.tree(current.terminals, "nobody-else"), []);
  assert.deepEqual(v.tree(current.terminals, "dead"), []);
});

test("tree: one scan of `all` whatever the subtree depth", () => {
  stage();
  const v = view();
  parentReads = 0;
  v.tree(current.terminals, "t1");
  assert.ok(parentReads > 0, "the counter saw the scan");
  assert.ok(parentReads <= current.terminals.length,
    `one scan reads each parent at most once, got ${parentReads} for ${current.terminals.length} terminals`);
});

test("render: same rows, order, statuses and height, with one scan for the whole draw", () => {
  stage();
  const v = view();
  parentReads = 0;
  const root = v.render({});
  assert.deepEqual(order, ["t1", "t2"]);
  assert.deepEqual(subIds(root), ["sub-a1", "sub-b1", "sub-c1", "sub-b2", "sub-under-dead", "sub-a2", "sub-b3", "sub-d1"]);
  assert.equal(v.fitWant, wantFor([7, 1]));
  assert.ok(parentReads <= current.terminals.length,
    `a render reads each parent at most once, got ${parentReads} for ${current.terminals.length} terminals`);
});

test("render: the next draw sees helpers come and go (no index kept across renders)", () => {
  stage();
  const v = view();
  v.render({});
  current.terminals.push(term("late", "t2", { status: "working" }));
  current.byAddress.b2.state = "dead";
  parentReads = 0;
  const root = v.render({});
  assert.deepEqual(subIds(root), ["sub-a1", "sub-b1", "sub-c1", "sub-under-dead", "sub-a2", "sub-b3", "sub-d1", "sub-late"]);
  assert.equal(v.fitWant, wantFor([6, 2]));
  assert.ok(parentReads <= current.terminals.length,
    `the second render also scans once, got ${parentReads} for ${current.terminals.length} terminals`);
});

test("render folded: helpers hidden, their count on the fold button, height without them", () => {
  stage();
  const v = view({ folded: new Set(["t1"]) });
  const root = v.render({});
  assert.deepEqual(subIds(root), ["sub-d1"]);
  assert.ok(texts(byId(root, "fold-t1")).includes("7"), "the folded count is the helper count");
  assert.equal(v.fitWant, wantFor([0, 1]));
});

test("a kept helper gets no row of its own unless pinned, as before", () => {
  stage();
  currentAgents = [agent("t1", "idle"), agent("b1", "idle"), agent("t2", "done")];
  let root = view().render({});
  assert.ok(!ids(root).includes("ag-b1"), "nested kept agent filtered out");
  assert.ok(ids(root).includes("sub-b1"), "still shown as a helper");
  assert.deepEqual(order, ["t1", "t2"]);

  currentAgents = [agent("t1", "idle"), agent("b1", "idle", { pinned: true }), agent("t2", "done")];
  root = view().render({});
  assert.ok(ids(root).includes("ag-b1"), "pinned kept agent keeps its row");
  assert.equal(order[0], "b1", "pinned first");
});

test("a working grandchild marks its parent helper in the rendered tree", () => {
  stage();
  const root = view().render({});
  const b1Row = byId(root, "sub-b1");
  assert.ok(texts(b1Row).includes("RUN"), "c1 working marks b1");
  const a2Row = byId(root, "sub-a2");
  assert.ok(!texts(a2Row).includes("RUN"), "a blocked helper alone does not mark a2 working");
});

test("a live grandchild outlasts its parent across both trees and Go To keeps each row's own state and time", () => {
  stage();
  currentAgents = [agent("t1", "done", { since: 10 })];
  current.terminals = [
    term("child", "t1", { state: "exited", status: "blocked" }),
    term("grand", "child", { status: "working", status_ms: 20 }),
  ];
  const root = view().render({});
  assert.deepEqual(subIds(root), ["sub-grand"]);
  assert.ok(texts(byId(root, "ag-t1")).includes("RUN"));
  const spaces = Object.assign(Object.create(Spaces.prototype), { procKids: [] });
  const crew = spaces.readKin();
  assert.deepEqual(spaces.subStates("t1"), ["working"]);
  assert.equal(spaces.summary(crew.s1, 1).worst, "working");
  assert.deepEqual(shape(spaces.subsOf({ terminal: "t1" })), [["grand", ["└"]]]);
  const rows = byAttention(currentAgents, current.terminals, {});
  assert.deepEqual(rows.map(a => [a.address, a.status, a.since]), [["t1", "done", 10], ["grand", "working", 20]]);
  assert.deepEqual(agentAction(rows[1]), ["terminal.peek", { terminal: "grand" }]);

  currentAgents.push(agent("grand", "blocked"));
  const ps = currentAgents.map(a => ({ terminal: a.address, tab: a.tab }));
  assert.deepEqual(spaces.readKin().s1.map(a => a.address), ["t1"]);
  assert.deepEqual([...spaces.under(io.spaces()[0], ps).kept.keys()], ["grand"]);
  assert.deepEqual(spaces.subStates("t1"), ["blocked"]);
});

test("status plate counts each waiting destination once and cycles to the closest listed owner", t => {
  stage();
  currentAgents = [agent("t1", "done"), agent("kept", "idle"), agent("t2", "idle")];
  current.terminals = [
    term("kept", "t1", { status: "blocked" }),
    term("end", "kept", { state: "exited", status: "blocked" }),
    term("a", "end", { status: "error", status_ms: 30 }),
    term("b", "kept", { status: "blocked", status_ms: 10 }),
    term("orphan", "unknown", { status: "blocked" }),
  ];
  store["kumi-spaces.procKids"] = [term("pi:t2:k", "t2", { proc: true, root: "t2", status: "blocked" })];
  t.after(() => { delete store["kumi-spaces.procKids"]; });
  const clicks = [];
  t.mock.method(io, "run", (...a) => clicks.push(a));
  t.mock.method(io, "focused", () => ({ terminal: clicks.at(-1)?.[1].terminal }));
  // The sidebar has already had time to refresh the persisted process list.
  const bar = Object.assign(Object.create(Status.prototype), { width: 1200, hint: () => "", sidebarAt: Date.now() - 13_000 });
  const plate = byId(bar.render({}), "needs-you");
  assert.ok(plate);
  assert.ok(texts(plate).includes("2"));
  plate.props.on_click();
  plate.props.on_click();
  assert.deepEqual(clicks, [["agent.focus", { terminal: "kept" }], ["agent.focus", { terminal: "t2" }]]);
  currentAgents[1].status = "blocked";
  assert.ok(texts(byId(bar.render({}), "needs-you")).includes("2"));
  currentAgents[1].status = "idle";
  current.terminals.length = 2;
  store["kumi-spaces.procKids"] = [];
  plate.props.on_click();
  assert.equal(clicks.length, 2, "stale click rechecks the current waiters");
  assert.equal(byId(bar.render({}), "needs-you"), undefined);
});
