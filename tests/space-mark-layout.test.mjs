// A space's row (kumi-spaces' head()): its number over the bus, beside a tick of its color, or, with
// `space_marks: letter`, its own marker or initial. In the default mode a chosen emoji or icon
// stands beside the number, never in its place, and every row then keeps that column, so names
// line up. Then its panes' rows: which are drawn, what each says, what a folded space keeps.
// GPUI builders are recording stubs (the pattern of spaces-pi-poll.test.mjs).
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const BUILDER = `
  const makeNode = (kind, arg) => {
    const node = { kind, arg, props: {}, calls: [], kids: [] };
    const proxy = new Proxy(node, {
      get(t, p) {
        if (typeof p === "symbol") return undefined;
        if (p in t) return t[p];
        return (...a) => {
          t.calls.push(p);
          if (p === "child" || p === "trigger") t.kids.push(a[0]);
          else if (p === "children") t.kids.push(...a[0]);
          else if (p === "when") { if (a[0]) a[1](proxy); }
          else t.props[p] = a.length === 1 ? a[0] : a;
          return proxy;
        };
      },
      set(t, p, v) { t[p] = v; return true; },
    });
    return proxy;
  };
`;
const pathStub = `
  const path = {};
  path.move_to = () => path; path.line_to = () => path; path.close = () => path; path.build = () => null; path.add_polygon = () => path;
`;
const gpuiKit = moduleUrl(`
  export class View {}
  export const Background = { linear_gradient: (...args) => args, pattern_slash: (...args) => args };
  export const PathBuilder = { fill: () => path };
  export const div = () => makeNode("div");
  globalThis.window = { paint_path: div };
  export const svg = (src) => makeNode("svg", src);
  export const image = (src) => makeNode("image", src);
  ${pathStub}
  ${BUILDER}
`);
const gpuiBase = moduleUrl(`
  export const HoverCard = { new: () => makeNode("hover_card") };
  export const ScrollHandle = { new: () => ({}) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
  ${BUILDER}
`);
const HERDR_NAMES = "agents appHome checking exec hc home layout machines openOverlay panes props readTextFile run setShared spaces terminals theme watchFolder window".split(" ");
const herdr = moduleUrl(`
  export const io = { marks: {}, colors: {}, options: {}, settings: { font_family: "monospace" } };
  ${HERDR_NAMES.map((n) => `export const ${n} = (...a) => io.${n}(...a);`).join("\n")}
  export const layoutOptions = () => io.options;
  export const settings = () => io.settings;
  export const shared = (k) => (k === "space.marks" ? io.marks : io.colors);
`);
const modules = { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase };
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
const { FrontRow } = await import("../mods/kumi-spaces/front-row.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const T = {
  ansi6: "#00ffff", selected: "#111111", raised: "#222222", accent: "#ff0000", accent_foreground: "#010101",
  foreground: "#eeeeee", muted: "#aaaaaa", dim: "#777777", hover: "#333333", canvas: "#050505",
  input: "#555555", chrome: "#000000", working: "#ffee00", blocked: "#ff3333", done: "#33ff33", solid_foreground: "#020202",
};
const ICON = "mods/kumi-side/icons/lucide/rocket.svg";
const BRANCH = "mods/workspace-chrome/branch.svg";
const LOGOS = 16 + 22 + 2; // NORMAL: where the panes' logos start, past their tab's number and wires
const NAMES = LOGOS + 20 + 7; // and their titles

function setup({ marks = {}, options = {} } = {}) {
  io.marks = marks;
  io.colors = {};
  io.options = options;
  io.settings = { font_family: "monospace" };
}
const flat = (n, out = []) => {
  if (n && typeof n === "object") {
    out.push(n);
    for (const c of n.kids ?? []) flat(c, out);
  } else if (n !== undefined) out.push(n);
  return out;
};
const texts = (n) => flat(n).filter((x) => typeof x === "string");
const nodes = (n) => flat(n).filter((x) => typeof x === "object");
const svgs = (n) => nodes(n).filter((x) => x.kind === "svg").map((x) => x.arg);
const byId = (n, id) => nodes(n).find((x) => x.props.id === id);

// The real render() over a changing spaces() list: a partial list (at startup, or a
// machine away) must not erase stored colors/marks for the spaces it does not show.
const freshView = () => Object.assign(Object.create(Spaces.prototype), {
  git: {}, shown: new Set(), first: new Set(), born: {}, start: Date.now(),
  pressed: null, over: null, shut: new Set(), cards: {}, machines: [],
  reconnecting: {}, procKids: [], kin: { all: [], listed: new Map(), parentOf: new Map() },
  scroll: { scroll_to_item() {} }, frontRow: Object.assign(new FrontRow(null, () => 0), { follow() {} }), activeAt: -1, quiet: false, left: true,
  foldable: new Set(), width: 0, hotHead: null, subsFolded: new Set(), titles: {}, where: {},
});
function stageHost(getList) {
  io.spaces = () => getList();
  io.panes = () => [];
  io.agents = () => [];
  io.terminals = () => [];
  io.machines = () => [];
  io.layout = () => ({});
  io.props = () => ({});
  io.home = () => "";
  io.window = () => null;
  io.theme = () => ({ ...T, ansi1: "#f00", ansi2: "#0f0", ansi3: "#ff0", ansi4: "#00f", ansi5: "#f0f", ansi6: "#0ff" });
  io.setShared = (key, value) => { if (key === "space.marks") io.marks = value; else io.colors = value; };
}
const showsIcon = (root) => flat(root).some((n) => typeof n === "object" && n.kind === "svg" && n.arg === ICON);

test("render keeps stored colors and marks for spaces missing from a partial list, then shows them restored", () => {
  const marks = { rocket: { emoji: "🚀" }, star: { icon: ICON } };
  setup({ marks });
  io.colors = { rocket: "ansi4", star: "ansi2" };
  let list = [{ id: "fresh", name: "Fresh", active: true }];
  stageHost(() => list);
  const v = freshView();
  const partial = v.render();
  assert.ok(texts(partial).includes("Fresh"));
  assert.ok(!texts(partial).includes("🚀"), "a missing space is not drawn");
  // The partial draw erased nothing, and the new visible space got an automatic color.
  assert.deepEqual(io.marks, marks);
  assert.equal(io.colors.rocket, "ansi4");
  assert.equal(io.colors.star, "ansi2");
  const freshColor = io.colors.fresh;
  assert.ok(freshColor, "the visible new space still gets an automatic color");
  list = [
    { id: "fresh", name: "Fresh", active: true },
    { id: "rocket", name: "Rocket", active: false },
    { id: "star", name: "Star", active: false },
  ];
  const restored = v.render();
  assert.ok(texts(restored).includes("🚀"), "the stored emoji shows again");
  assert.ok(showsIcon(restored), "the stored icon shows again");
  assert.deepEqual(io.marks, marks);
  assert.equal(io.colors.rocket, "ansi4");
  assert.equal(io.colors.star, "ansi2");
  assert.equal(io.colors.fresh, freshColor);
});

test("render balances automatic colors on the visible spaces only, absent stored colors aside", () => {
  setup({});
  io.colors = { v1: "ansi6", v2: "ansi3", gone1: "ansi4", gone2: "ansi4" };
  const list = [
    { id: "v1", name: "One", active: true },
    { id: "v2", name: "Two", active: false },
    { id: "fresh", name: "Fresh", active: false },
  ];
  stageHost(() => list);
  freshView().render();
  // Visible uses: ansi6 and ansi3 once each, so the least-used visible tone is ansi4:
  // the absent ansi4 entries stay stored but do not weigh on the balance.
  assert.equal(io.colors.fresh, "ansi4");
  assert.equal(io.colors.gone1, "ansi4");
  assert.equal(io.colors.gone2, "ansi4");
  assert.equal(io.colors.v1, "ansi6");
  assert.equal(io.colors.v2, "ansi3");
});

// One space, its number `i + 1`, as head() draws it.
const W = { id: "s1", name: "Home", active: false };
const head = ({ marks, options, tree = false, i = 0, w = W } = {}) => {
  setup({ marks, options });
  stageHost(() => [w]);
  const view = freshView();
  view.marked = Object.keys(marks ?? {}).length > 0;
  return view.head({ w, i, g: null, tree, at: null }, T, [], { panes: 0, shown: false, lit: false, front: false });
};
const badge = (row) => row.kids.find((k) => k.props?.left === 0 && k.kids[0]?.kind === "h_flex").kids[0];
const line = (row) => row.kids.find((k) => k.kind === "h_flex");
const nameLeft = (density) => (density === "compact" ? 13 + 17 + 2 : LOGOS);
/** Where the name starts: past the row's padding, and its marker's column when it has one. */
const nameX = (row) => {
  const at = line(row).kids.findIndex((k) => k.kids?.includes("Home"));
  return row.props.pl + line(row).kids.slice(0, at).reduce((x, k) => x + k.props.w + line(row).props.gap, 0);
};
const emoji = { s1: { emoji: "🚀" } }, icon = { s1: { icon: ICON } }, letter = { space_marks: "letter" };

test("in the default mode the badge is the number, a chosen emoji or icon stands beside it", () => {
  assert.deepEqual(texts(badge(head({ i: 1 }))), ["02"]);
  for (const [marks, has] of [[emoji, (n) => texts(n).includes("🚀")], [icon, (n) => svgs(n).includes(ICON)]]) {
    const row = head({ marks, i: 1 });
    assert.deepEqual(texts(badge(row)), ["02"], "the number keeps its place");
    assert.ok(!has(badge(row)) && has(line(row)), "the marker has its own");
  }
});

test("names start at the same x whatever the marker, over the panes' titles once a space has one", () => {
  assert.equal(nameX(head()), LOGOS, "no marker anywhere: over the panes' logos");
  const others = { other: { emoji: "🚀" } };
  for (const marks of [emoji, icon, others]) assert.equal(nameX(head({ marks })), NAMES);
  for (const marks of [undefined, emoji, icon]) assert.equal(nameX(head({ marks, options: letter })), LOGOS);
});

test("the same holds in compact density", () => {
  const compact = { density: "compact" };
  const x = (marks) => nameX({ ...head({ marks, options: compact }) });
  assert.equal(x(emoji), 13 + 17 + 2 + 16 + 7);
  assert.equal(x(icon), x(emoji));
});

test("in the letter mode the badge takes the marker or the initial, and no row shows a number", () => {
  assert.deepEqual(texts(badge(head({ options: letter, i: 1 }))), ["H"]);
  assert.deepEqual(texts(badge(head({ options: letter, marks: emoji, i: 1 }))), ["🚀"]);
  assert.deepEqual(svgs(badge(head({ options: letter, marks: icon, i: 1 }))), [ICON]);
  for (const marks of [undefined, emoji, icon]) assert.ok(!texts(head({ options: letter, marks, i: 1 })).includes("02"));
});

test("a worktree's badge is its branch, without a number", () => {
  const box = badge(head({ tree: true, i: 1 }));
  assert.deepEqual(svgs(box), [BRANCH]);
  assert.deepEqual(texts(box), []);
});

test("a space's color is its tick's alone; the one shown has the accent's band, not a filled number", () => {
  const strip = (row) => badge(row).kids[0].props.bg;
  assert.equal(strip(head()), T.ansi6);
  const on = head({ w: { ...W, active: true } });
  assert.equal(strip(on), T.ansi6);
  assert.equal(badge(on).props.bg, undefined);
  assert.ok(nodes(on).some((n) => n.props.bg === `${T.accent}4d` && n.props.h === 28));
  for (const options of [{}, letter]) {
    const row = head({ marks: icon, options });
    assert.equal(nodes(row).find((n) => n.arg === ICON).props.text_color === T.ansi6, false, "an icon is grey");
    assert.equal(badge(head({ options })).props.text_color, T.dim);
  }
});

test("on the rail a chosen marker takes the number's place, in one centred box", () => {
  for (const [marks, shown] of [[{}, "01"], [emoji, "🚀"], [icon, null]]) {
    setup({ marks });
    const cell = freshView().compact({ w: W, i: 0 }, T);
    if (shown) assert.deepEqual(texts(cell), [shown]);
    else assert.deepEqual(svgs(cell), [ICON]);
    if (marks !== emoji && marks !== icon) continue;
    const box = nodes(cell).find((n) => n.props.size === 18);
    assert.ok(box.calls.includes("items_center") && box.calls.includes("justify_center"));
  }
});

// A space of three tabs: an agent split with a shell, an agent that started another, a shell.
const agentOf = (key) => ({ key, name: key, icon: `icons/${key}.svg`, tint: true, agent: true });
const SHELL = { key: "shell", name: "bash", shell: true };
function crewed({ front = "p1", options = {}, shut = false, kept = false, folded = false } = {}) {
  setup({ options });
  const w = { id: "s1", name: "Home", active: true, status: "blocked", tabs: ["a", "b", "c"].map((id) => ({ id, active: front in { a, b, c }[id] })) };
  stageHost(() => [w]);
  io.home = () => "/home/me";
  const all = [["p1", "a", "working", agentOf("claude")], ["p2", "a", null, SHELL], ["p3", "b", "blocked", agentOf("pi")], ["p4", "c", null, SHELL]];
  if (kept) all.push(["p5", "b", "working", agentOf("pi")]);
  const list = all.map(([pane, tab, status, program]) => ({ pane, tab, terminal: `t-${pane}`, status, program, title: `title ${pane}`, cwd: "/home/me", focused: pane === front, name: null }));
  io.panes = () => list;
  io.agents = () => list.filter((p) => p.status).map((p) => ({ address: p.terminal, pane: p.pane, tab: p.tab, space: "s1", status: p.status, program: p.program }));
  io.terminals = () => [...(kept ? [{ address: "t-p5", parent: "t-p3", state: "live", status: "working", program: agentOf("pi") }] : []),
    { address: "k1", parent: "t-p1", state: "live", status: "working", name: "helper", program: agentOf("claude") }];
  const view = freshView();
  view.shown.add("s1"); // its git has answered
  if (shut) view.shut.add("s1");
  if (folded) view.subsFolded = new Set(["t-p3"]);
  return view.render();
}
const [a, b, c] = [{ p1: 1, p2: 1 }, { p3: 1, p5: 1 }, { p4: 1 }];
const rowIds = (root) => nodes(root).map((n) => n.props.id).filter((id) => /^(pane|sub)-/.test(id ?? ""));
const lit = (root) => nodes(root).filter((n) => n.props.bg === T.selected).map((n) => n.props.id);
/** The accent lines of a row, as "left top height". */
const circuit = (row) => nodes(row).filter((n) => n.props.w === 2 && n.props.bg === T.accent).length;

test("panes are listed tab by tab, each tab numbered once, an agent's sub-agents under it", () => {
  const root = crewed();
  assert.deepEqual(rowIds(root), ["pane-p1", "sub-k1", "pane-p2", "pane-p3", "pane-p4"]);
  assert.deepEqual(["a", "b", "c"].map((id) => texts(byId(root, `tab-${id}`))), [["1"], ["2"], ["3"]]);
  assert.deepEqual(rowIds(crewed({ options: { helpers: "folded" } })), ["pane-p1", "pane-p2", "pane-p3", "pane-p4"]);
});

test("only the front pane's row is selected, and the circuit stops there", () => {
  for (const [front, on] of [["p1", ["p1"]], ["p2", ["p1", "p2"]], ["p3", ["p1", "p2", "p3"]], ["p4", ["p1", "p2", "p3", "p4"]]]) {
    const root = crewed({ front });
    assert.deepEqual(lit(root), [`pane-${front}`], front);
    const crossed = ["p1", "p2", "p3", "p4"].filter((id) => circuit(byId(root, `pane-${id}`)) > 0);
    assert.deepEqual(crossed, on, front);
  }
});

test("a tab's number is as high as its rows, its sub-agents' included, and only the shown tab's is lit", () => {
  const cells = (root) => ["a", "b", "c"].map((id) => byId(root, `tab-${id}`).props);
  // A row is 28, a sub-agent's 22: two panes and a sub-agent, an agent, a shell.
  assert.deepEqual(cells(crewed()).map((c) => c.h), [28 + 22 + 28, 28, 28]);
  assert.deepEqual(cells(crewed({ options: { helpers: "folded" } })).map((c) => c.h), [56, 28, 28]);
  assert.deepEqual(cells(crewed({ options: { density: "compact" } })).map((c) => [c.w, c.h]), [[13, 57], [13, 20], [13, 20]]);
  assert.deepEqual(cells(crewed({ front: "p3" })).map((c) => c.bg), [`${T.raised}99`, `${T.accent}33`, `${T.raised}99`]);
  assert.deepEqual(cells(crewed({ front: "p3" })).map((c) => c.w), [16, 16, 16]);
});

test("NEED and DONE are plates, an agent at work a breathing mark, a shell says its program", () => {
  const root = crewed();
  assert.ok(texts(byId(root, "pane-p3")).includes("NEED"));
  assert.ok(!texts(root).includes("RUN"));
  const breathes = (id) => nodes(byId(root, id).kids.at(-1)).filter((n) => n.props.loop).length;
  assert.deepEqual(["pane-p1", "pane-p2", "sub-k1"].map(breathes), [1, 0, 1]);
  assert.ok(texts(byId(root, "pane-p2")).includes("bash"));
});

test("a sub-agent kept as a pane hangs under its agent; folded, that agent takes its selection", () => {
  const open = crewed({ front: "p5", kept: true });
  assert.deepEqual(rowIds(open), ["pane-p1", "sub-k1", "pane-p2", "pane-p3", "sub-t-p5", "pane-p4"]);
  assert.deepEqual(lit(open), ["sub-t-p5"], "one selection: its own row, not its agent's");
  assert.deepEqual(lit(crewed({ front: "p5", kept: true, folded: true })), ["pane-p3"]);
});

test("a folded space keeps its agents' nodes, how many other panes, its worst state, and the selection", () => {
  const root = crewed({ shut: true });
  assert.deepEqual(rowIds(root), []);
  assert.deepEqual(lit(root), ["space-s1"]);
  const crew = byId(root, "crew-s1");
  assert.deepEqual(texts(crew), ["2", "NEED"]);
  assert.ok(byId(root, "add-s1") && byId(root, "fold-s1"));
});

// NORMAL's heights: a row is 28, a sub-agent's and a one-line space's 22, 2 above each tab, 7 between two spaces.
test("the front pane's row is found from the heights of what stands above it", () => {
  const tab = (id, active = false) => ({ id, active });
  const claude = { key: "claude", name: "Claude", agent: true }, shell = { key: "zsh", name: "zsh", shell: true };
  const pane = (id, tab, terminal, more = {}) => ({ pane: id, tab, terminal, title: "", cwd: "/p", program: claude, status: "idle", focused: false, ...more });
  const list = [
    { id: "a", name: "A", active: false, tabs: [tab("a1", true)] },
    { id: "b", name: "B", active: true, tabs: [tab("b1"), tab("b2", true)] },
  ];
  const all = [pane("p1", "a1", "t1"), pane("p2", "b1", "t2"), pane("p3", "b2", "t3"), pane("p4", "b2", "t4", { focused: true, program: shell, status: null })];
  const middle = (options = {}, change = {}) => {
    setup({ options });
    stageHost(() => list);
    io.panes = () => all;
    const view = Object.assign(freshView(), { shown: new Set(["a", "b"]) }, change);
    view.render();
    return view.frontRow.middle;
  };
  // A's row and pane, the gap, B's row, its first tab's pane, the front tab's first pane.
  const usual = 28 + 2 + 28 + 7 + 28 + 2 + 28 + 2 + 28 + 14;
  assert.equal(middle(), usual);
  assert.equal(middle({}, { shut: new Set(["b"]) }), 28 + 2 + 28 + 7 + 14, "folded: its space's row");
  assert.equal(middle({}, { shut: new Set(["a"]) }), 22 + 7 + 28 + 2 + 28 + 2 + 28 + 14);
  assert.equal(middle({}, { shut: new Set(["a", "b"]) }), 22 + 4 + 14, "two on one line each");
  assert.equal(middle({ density: "compact" }), 20 + 2 + 20 + 5 + 20 + 2 + 20 + 2 + 20 + 10);
  assert.equal(middle({}, { where: { t2: { text: "main", tip: "" } } }), usual + 17, "a line more over it");
  const kid = { address: "k", parent: "t2", state: "live", status: "working", name: "K", program: claude };
  assert.equal(middle({}, { procKids: [kid] }), usual + 22);
  assert.equal(middle({ helpers: "folded" }, { procKids: [kid] }), usual);
  list[1].active = false;
  assert.equal(middle(), null, "no space in front");
});

test("the list knows where each space stands, gaps apart", () => {
  setup({});
  stageHost(() => [{ id: "a", name: "A", active: true }, { id: "b", name: "B", active: false }, { id: "c", name: "C", active: false }]);
  const view = Object.assign(freshView(), { shown: new Set(["a", "b", "c"]) });
  view.render();
  assert.deepEqual(view.frontRow.spans, [{ at: 0, top: 0, bottom: 28 }, { at: 1, top: 32, bottom: 54 }, { at: 2, top: 58, bottom: 80 }]);
});

test("a tab's number goes to the tab; a middle click on it closes its pane, only when it has one", () => {
  const cx = { stop_propagation() {} };
  const root = crewed({ kept: true }), ran = [];
  io.run = (...a) => ran.push(a);
  const cell = (id) => byId(root, `tab-${id}`).props;
  cell("b").on_click({}, cx);
  assert.deepEqual(ran.splice(0), [["tab.select", { id: "b" }]]);
  const middle = (id) => { cell(id).on_mouse_down?.[1]({}, cx); cell(id).on_mouse_up?.[1]({}, cx); };
  for (const id of ["a", "b", "c"]) middle(id);
  assert.deepEqual(ran.splice(0), [["pane.close", { pane: "p4" }]], "two panes, a pane and a kept sub-agent, one pane");
  // Pressed on a tab's number, let go on another pane's row: nothing.
  cell("c").on_mouse_down[1]({}, cx);
  byId(root, "pane-p3").props.on_mouse_up[1]({}, cx);
  middle("a");
  assert.deepEqual(ran, []);
});

test("a title told apart has its whole one in the tooltip, a sub-agent's too", () => {
  const sessionMemo = { t0: { title: "Prototype the UI below." }, k: { title: "Prototype the UI below." } };
  const kid = { address: "k", parent: "t0", state: "live", status: "working", name: "K", program: agentOf("pi") };
  const { root } = repo({ agents: ["develop"], view: { sessionMemo, titles: { t0: "A calmer sidebar", k: "The menu" }, procKids: [kid] } });
  assert.ok(byId(root, "pane-p0").props.tooltip.startsWith("A calmer sidebar · Prototype the UI below. · pi"));
  assert.ok(byId(root, "sub-k").props.tooltip.startsWith("The menu · Prototype the UI below. · sub-agent"));
});

// A repository whose agent works in it, and maybe another in a worktree.
function repo({ agents, repos = [], name = "Home", options = {}, marks = {}, shut = false, active = false, view: more = {} }) {
  setup({ marks, options });
  const w = { id: "s1", name, active, folder: "/home/me/dev/api", tabs: [{ id: "a", active: true }] };
  stageHost(() => [w]);
  io.home = () => "/home/me";
  const ps = agents.map((text, i) => ({ pane: `p${i}`, tab: "a", terminal: `t${i}`, status: "idle", program: agentOf("pi"), title: `title ${i}`, cwd: w.folder, focused: false }));
  io.panes = () => ps;
  io.agents = () => ps.map((p) => ({ address: p.terminal, pane: p.pane, tab: p.tab, space: "s1", status: p.status, program: p.program }));
  const view = Object.assign(freshView(), { shown: new Set(["s1"]), where: Object.fromEntries(agents.map((text, i) => [`t${i}`, { text, tip: "", repo: repos[i] ?? "r" }])),
    git: { [JSON.stringify([null, w.folder])]: { name: "api", branch: "develop", ahead: 2, behind: 0, dirty: 7, repo: "r" } } });
  Object.assign(view, more);
  if (shut) view.shut.add("s1");
  const root = view.render();
  return { root, head: byId(root, "space-s1"), rows: ps.map((p) => byId(root, `pane-${p.pane}`)) };
}

test("the header says the branch only when no agent's line does; every agent keeps its own", () => {
  const same = repo({ agents: ["develop", "develop"] });
  assert.deepEqual(texts(same.head).slice(1), ["Home", "api", "↑2 ±7"]);
  assert.ok(same.rows.every((row) => texts(row).includes("develop")));
  assert.deepEqual(texts(repo({ agents: ["review · fix/x"] }).head).slice(1), ["Home", "api · develop", "↑2 ±7"]);
  assert.deepEqual(texts(repo({ agents: ["review · fix/x"], name: "API" }).head).slice(1), ["API", "develop", "↑2 ±7"], "a name that says the repository");
  assert.deepEqual(texts(repo({ agents: ["develop"], name: "API" }).head).slice(1), ["API", "↑2 ±7"]);
  assert.ok(texts(repo({ agents: ["develop"], shut: true }).head).includes("api · develop"), "folded, its agents say nothing");
  assert.deepEqual(same.head.props.tooltip, "Home · ~/dev/api · develop");
});

test("with the Git line below, a space in a repository has its folder beside its name and its branch under it, unless an agent says it", () => {
  const below = { git_line: "below" }, path = "~/dev/api";
  const says = (o) => { const { head } = repo({ options: below, ...o }); return [head.props.h, texts(head).filter((x) => /Home|API|api|develop|~/.test(x))]; };
  assert.deepEqual(says({ agents: ["review · fix/x"] }), [28 + 17, ["Home", path, "api · develop"]], "its panes listed");
  assert.deepEqual(says({ agents: ["develop"], repos: ["other"] }), [28 + 17, ["Home", path, "api · develop"]], "said of another repository");
  assert.deepEqual(says({ agents: ["develop"], shut: true }), [22 + 17, ["Home", path, "api · develop"]], "folded");
  assert.deepEqual(says({ agents: ["develop"], shut: true, active: true }), [28 + 17, ["Home", path, "api · develop"]], "folded, the space shown");
  assert.deepEqual(says({ agents: ["review · fix/x"], name: "API" }), [28 + 17, ["API", path, "develop"]]);
  assert.deepEqual(says({ agents: ["develop"] }), [28, ["Home", path]], "said: the folder alone, without a line");
  assert.deepEqual(says({ agents: ["develop"], name: "~/dev/api" }), [28, [path]], "a name that is the path says it once");
  assert.deepEqual(says({ agents: ["develop"], name: "develop", shut: true }), [22, ["develop", path]], "the space is named after its branch");
  assert.deepEqual(says({ agents: ["develop"], shut: true, options: { ...below, density: "compact" } })[0], 17 + 13);
  assert.deepEqual(says({ agents: ["develop"], shut: true, options: { ...below, inline_place: "folder" } }), says({ agents: ["develop"], shut: true }), "nothing to choose beside the name");
});

test("a plain folder named like its space says its path with the Git line below only", () => {
  const plain = (name, options) => texts(repo({ agents: [], name, options, view: { git: { [JSON.stringify([null, "/home/me/dev/api"])]: null } } }).head);
  assert.ok(plain("api", { git_line: "below" }).includes("~/dev/api"));
  assert.ok(!plain("api", {}).includes("~/dev/api"), "inline, the name says it");
  assert.ok(plain("Home", {}).includes("~/dev/api"));
  assert.ok(!plain("herdr-layout-prototype-x", { git_line: "below" }).includes("~/dev/api"), "the name goes first");
});

test("with the Git line below, a long name keeps its width and its folder goes; the tooltip has what is missing", () => {
  const options = { git_line: "below" }, long = "herdr-gitlab-reviews-x";
  const { head: cut } = repo({ agents: ["develop"], options, name: long });
  assert.ok(!texts(cut).includes("~/dev/api"));
  assert.equal(nodes(cut).find((n) => n.kids.includes(long)).props.max_w, undefined, "alone, it has the whole row");
  assert.equal(cut.props.tooltip, `${long} · ~/dev/api · develop`);
  const { head } = repo({ agents: ["develop"], options, name: "gitlab-reviews" });
  assert.ok(texts(head).includes("~/dev/api"));
  const inline = repo({ agents: ["develop"], options: { inline_place: "folder" }, name: "gitlab-reviews" }).head;
  const most = (root) => nodes(root).find((n) => n.kids.includes("gitlab-reviews")).props.max_w;
  assert.ok(most(head) > 14 * 13.5 * 0.62 && most(inline) < 14 * 13.5 * 0.7, "it is cut at 60% inline only");
  // The repository's name, when nothing else says it.
  const named = (name, o) => repo({ agents: ["develop"], options, view: { git: { [JSON.stringify([null, "/home/me/dev/api"])]: { name, branch: "develop", ahead: 0, behind: 0, dirty: 0, repo: "r" } } }, ...o }).head.props.tooltip;
  assert.equal(named("api"), "Home · ~/dev/api · develop", "the folder says it");
  assert.equal(named("platform"), "Home · ~/dev/api · develop · platform");
  assert.equal(named("platform", { shut: true }), "Home · ~/dev/api", "the line under says both");
});

test("the branch's line is an agent's: its size, its ink, over the same column; the tick covers both", () => {
  const { head, rows: [row] } = repo({ agents: ["review · fix/x"], options: { git_line: "below" }, marks: { s1: { emoji: "🚀" } } });
  const lineOf = (root, text) => nodes(root).filter((n) => n.props.absolute && texts(n).includes(text) && n.props.h === 17).at(-1);
  const under = lineOf(head, "api · develop"), where = lineOf(row, "fix/x"), said = nodes(under).find((n) => n.kids.includes("api · develop"));
  assert.deepEqual([said.props.text_size, said.props.text_color], [where.props.text_size, where.props.text_color]);
  assert.equal(under.props.left, 16 + where.props.left, "past the tabs' numbers");
  assert.equal(under.props.top, where.props.top);
  assert.ok(texts(head).includes("↑2 ±7") && !texts(under).includes("↑2 ±7"), "the changes stay on the first line");
  assert.equal(badge(head).kids[0].props.h, 18 + 17);
  assert.equal(badge(repo({ agents: ["develop"], options: { git_line: "below" } }).head).kids[0].props.h, 18);
  // In front without a listed pane, it stands on the selected background.
  const lit = repo({ agents: ["develop"], options: { git_line: "below" }, shut: true, active: true }).head;
  assert.equal(lit.props.bg, T.selected);
  assert.equal(nodes(lit).find((n) => n.props.bg === `${T.accent}4d`).props.h, 28 + 17, "one item, one tint");
  const ink = (root, text) => nodes(root).find((n) => n.kids.includes(text)).props.text_color;
  assert.equal(ink(lit, "api · develop"), ink(repo({ agents: ["develop"], shut: true, active: true }).head, "api · develop"), "the ink it has beside the name");
});

test("a branch has an icon on its line under a space's name, and nowhere else", () => {
  const icons = (root) => nodes(root).filter((n) => n.kind === "svg" && n.arg === BRANCH);
  const agents = ["review · fix/x"], below = { git_line: "below" };
  for (const [density, size, row2] of [["normal", 11.5, 17], ["compact", 10.5, 13]]) {
    for (const o of [{}, { shut: true }, { shut: true, active: true }]) {
      const { head, rows } = repo({ agents, options: { ...below, density }, ...o });
      const [mark, ...more] = icons(head), line = nodes(head).find((n) => n.kids.includes(mark)), text = line.kids[1];
      assert.deepEqual([more.length, line.kids.length, line.props.h, line.props.left], [0, 2, row2, nameLeft(density)]);
      assert.deepEqual([mark.props.size, mark.props.text_color], [size, text.props.text_color], "the text's own ink");
      assert.ok(mark.calls.includes("flex_none") && text.props.min_w === 0, "the text gives way");
      for (const row of rows.filter(Boolean)) assert.equal(icons(row).length, 0, "under an agent");
    }
  }
  assert.equal(icons(repo({ agents: ["develop"], options: below }).root).length, 0, "no line, no icon");
  for (const options of [{}, { inline_place: "folder" }]) assert.equal(icons(repo({ agents, options }).root).length, 0, "inline");
});

test("two lines count in the list: where the front row is, where each space stands", () => {
  const git = { [JSON.stringify([null, "/r"])]: { name: "r", branch: "main", ahead: 0, behind: 0, dirty: 0, repo: "r" } };
  const list = [{ id: "a", name: "A", folder: "/r", active: false }, { id: "b", name: "B", folder: "/plain", active: false }, { id: "c", name: "C", folder: "/r", active: true }, { id: "d", name: "D", folder: "/r", active: false }];
  const frontRow = (options) => {
    setup({ options });
    stageHost(() => list);
    const view = Object.assign(freshView(), { shown: new Set(["a", "b", "c", "d"]), git: { ...git, [JSON.stringify([null, "/plain"])]: null } });
    view.render();
    return [view.frontRow.middle, view.frontRow.spans.map((x) => [x.top, x.bottom])];
  };
  assert.deepEqual(frontRow({ git_line: "below" }), [39 + 4 + 22 + 4 + 14, [[0, 39], [43, 65], [69, 114], [118, 157]]]);
  assert.deepEqual(frontRow({ git_line: "below", density: "compact" }), [30 + 3 + 17 + 3 + 10, [[0, 30], [33, 50], [53, 86], [89, 119]]]);
  assert.deepEqual(frontRow({}), [22 + 4 + 22 + 4 + 14, [[0, 22], [26, 48], [52, 80], [84, 106]]]);
});

test("an agent in another repository says nothing of the space's branch, on the same name or not", () => {
  const says = (o) => texts(repo({ name: "api", ...o }).head).includes("develop");
  assert.equal(says({ agents: ["develop"], repos: ["other"] }), true);
  assert.equal(says({ agents: ["develop", "develop"], repos: ["other", "r"] }), false);
  assert.equal(says({ agents: ["review · develop"] }), false, "a worktree of it is the same repository");
});

test("a worktree comes before its branch, in a clearer ink", () => {
  const [row] = repo({ agents: ["review · fix/x"] }).rows;
  assert.deepEqual(texts(row).slice(-2), ["◇ review", "fix/x"]);
  const at = nodes(row).find((n) => n.kids.includes("◇ review")), line = nodes(row).find((n) => n.kids.includes(at));
  assert.deepEqual([at.props.text_color, line.props.text_color], [T.muted, T.dim]);
});
