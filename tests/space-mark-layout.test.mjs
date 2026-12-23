// A space's row (kumi-spaces' head()): its badge on the bus, its number under its color or, with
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
const NAMES = 33 + 2 + 20 + 7; // NORMAL: where the panes' titles start, past their logo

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
const badge = (row) => row.kids.find((k) => k.props?.left === 8).kids[0];
const line = (row) => row.kids.find((k) => k.kind === "h_flex");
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
  assert.equal(nameX(head()), 8 + 24 + 9, "no marker anywhere: right after the badge");
  const others = { other: { emoji: "🚀" } };
  for (const marks of [emoji, icon, others]) assert.equal(nameX(head({ marks })), NAMES);
  for (const marks of [undefined, emoji, icon]) assert.equal(nameX(head({ marks, options: letter })), 8 + 24 + 9);
});

test("the same holds in compact density", () => {
  const compact = { density: "compact" };
  const x = (marks) => nameX({ ...head({ marks, options: compact }) });
  assert.equal(x(emoji), 26 + 2 + 16 + 7);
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

test("a badge carries its space's color, and the accent when it is in front", () => {
  const strip = (row) => badge(row).kids[0].props.bg;
  assert.equal(strip(head()), T.ansi6);
  assert.equal(badge(head()).props.bg === T.accent, false);
  const on = head({ w: { ...W, active: true } });
  assert.equal(strip(on), T.ansi6);
  assert.equal(badge(on).props.bg, T.accent);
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
  const numbers = ["p1", "p2", "p3", "p4"].map((id) => texts(byId(root, `pane-${id}`)).filter((x) => /^\d$/.test(x)));
  assert.deepEqual(numbers, [["1"], [], ["2"], ["3"]]);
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

test("NEED and DONE are plates, RUN is a word, a shell says its program", () => {
  const root = crewed();
  assert.ok(texts(byId(root, "pane-p3")).includes("NEED"));
  assert.ok(texts(byId(root, "pane-p1")).includes("RUN"));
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

// NORMAL's heights: a row is 28, a sub-agent's 22, 3 between two tabs' panes and between two spaces.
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
  // A's row and pane, the gap, B's row, its first tab's pane, the gap, the front tab's first pane.
  assert.equal(middle(), 28 + 28 + 3 + 28 + 28 + 3 + 28 + 14); // 160
  assert.equal(middle({}, { shut: new Set(["b"]) }), 28 + 28 + 3 + 14, "folded: its space's row");
  assert.equal(middle({}, { shut: new Set(["a"]) }), 28 + 3 + 28 + 28 + 3 + 28 + 14);
  assert.equal(middle({}, { where: { t2: { text: "main", tip: "" } } }), 160 + 17, "a line more over it");
  const kid = { address: "k", parent: "t2", state: "live", status: "working", name: "K", program: claude };
  assert.equal(middle({}, { procKids: [kid] }), 160 + 22);
  assert.equal(middle({ helpers: "folded" }, { procKids: [kid] }), 160);
  list[1].active = false;
  assert.equal(middle(), null, "no space in front");
});
