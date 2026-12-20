// The space head's mark slot: every variant (chosen emoji or icon, worktree branch, letter
// tile, color square + number) must take the same width, so titles line up across rows. In
// the normal mode a chosen emoji or icon replaces only the color square: the number stays
// in its own column after it. In the letter mode no row shows a number. A chosen emoji and
// a chosen icon share one centred box. GPUI builders are recording
// stubs (the pattern of spaces-pi-poll.test.mjs); only the layout calls spaceMark and
// customMark make are asserted.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const BUILDER = `
  const makeNode = (kind, arg) => {
    // children stays unset until a child lands, so the builder's .children(list) call
    // (render's list container) reaches the generic method below instead of an array.
    const node = { kind, arg, props: {}, calls: [] };
    const proxy = new Proxy(node, {
      get(t, p) {
        if (typeof p === "symbol") return undefined;
        if (p in t) return t[p];
        return (...a) => {
          t.calls.push(p);
          if (p === "child") (t.children ??= []).push(a[0]);
          else if (p === "children") (t.children ??= []).push(...a[0]);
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
  path.move_to = () => path; path.line_to = () => path; path.close = () => path; path.build = () => null;
`;
const gpuiKit = moduleUrl(`
  export class View {}
  export const Background = {};
  export const PathBuilder = { fill: () => path };
  export const div = () => makeNode("div");
  export const svg = (src) => makeNode("svg", src);
  export const image = (src) => makeNode("image", src);
  ${pathStub}
  ${BUILDER}
`);
const gpuiBase = moduleUrl(`
  export class HoverCard {}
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
const { default: Spaces } = await import("../mods/kumi-spaces/main.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const view = Object.create(Spaces.prototype);
const T = {
  ansi6: "#00ffff", selected: "#111111", raised: "#222222", accent: "#ff0000",
  foreground: "#eeeeee", muted: "#aaaaaa", dim: "#777777", hover: "#333333",
  input: "#555555", chrome: "#000000",
};
const W = { id: "s1", name: "Home", active: false };
const ICON = "mods/kumi-side/icons/lucide/rocket.svg";
// NORMAL density (eva.js): row 28, mono 11.5, text 13.5. The leading glyph box is the
// chosen glyph's box (text + 1), then the gap, then the number's box.
const GLYPH_W = 13.5 + 1;
const NUMBER_W = 11.5 * 1.3;
const DEFAULT_SLOT = GLYPH_W + 6 + NUMBER_W;
const TILE_SLOT = 28 - 8;

function setup({ marks = {}, options = {} } = {}) {
  io.marks = marks;
  io.colors = {};
  io.options = options;
  io.settings = { font_family: "monospace" };
}
const flat = (n, out = []) => {
  if (n && typeof n === "object") {
    out.push(n);
    for (const c of Array.isArray(n.children) ? n.children : []) flat(c, out);
  } else if (n !== undefined) out.push(n);
  return out;
};
const texts = (n) => flat(n).filter((x) => typeof x === "string");
const spaceMark = ({ marks, options, tree = false, i = 0 } = {}) => {
  setup({ marks, options });
  return view.spaceMark(W, i, tree, T, "#999999", "2e");
};
const variants = (options) => ({
  "chosen emoji": spaceMark({ marks: { s1: { emoji: "🚀" } }, options }),
  "chosen icon": spaceMark({ marks: { s1: { icon: ICON } }, options }),
  "worktree branch": spaceMark({ options, tree: true }),
  fallback: spaceMark({ options }),
});

test("in the default mode every head mark takes the glyph box + gap + number slot", () => {
  for (const [label, mark] of Object.entries(variants({}))) {
    assert.equal(mark.props.w, DEFAULT_SLOT, label);
  }
});

test("in the letter mode every head mark takes the tile slot", () => {
  for (const [label, mark] of Object.entries(variants({ space_marks: "letter" }))) {
    assert.equal(mark.props.w, TILE_SLOT, label);
  }
});

test("head titles start at the same x whatever the mark (the screenshot case)", () => {
  view.shut = new Set();
  view.pressed = null;
  const titleX = ({ marks = {}, options = {}, tree = false, i = 0 } = {}) => {
    setup({ marks, options });
    const head = view.head({ w: W, i, g: null, tree, at: null }, T, [], "2e", false);
    return head.props.pl + head.children[0].props.w + head.props.gap;
  };
  // NORMAL density: pl 12 + slot + gap 6. Every row's title sits at
  // 12 + DEFAULT_SLOT + 6, whatever mark precedes it and at whatever index.
  const want = 12 + DEFAULT_SLOT + 6;
  assert.equal(titleX({ marks: { s1: { emoji: "🚀" } }, i: 1 }), want);
  assert.equal(titleX({ marks: { s1: { icon: ICON } }, i: 1 }), want);
  assert.equal(titleX({ i: 1 }), want);
  const tileWant = 12 + TILE_SLOT + 6;
  assert.equal(titleX({ marks: { s1: { emoji: "🚀" } }, options: { space_marks: "letter" } }), tileWant);
  assert.equal(titleX({ options: { space_marks: "letter" } }), tileWant);
});

test("the slot also holds in compact density", () => {
  // COMPACT (eva.js): row 20, text 12, mono 10.5. The tile (12) is smaller than a chosen
  // glyph's box (13), so the letter slot is the glyph box's width there.
  for (const [label, mark] of Object.entries(variants({ density: "compact" }))) {
    // COMPACT glyph box: text 12 + 1. Same glyph box + gap + number shape as NORMAL.
    assert.equal(mark.props.w, 13 + 6 + 10.5 * 1.3, label);
  }
  for (const [label, mark] of Object.entries(variants({ density: "compact", space_marks: "letter" }))) {
    assert.equal(mark.props.w, 13, label);
  }
});

test("the default fallback still shows its number, in its own box", () => {
  const mark = spaceMark({ i: 0 });
  assert.ok(texts(mark).includes("01"));
  const box = flat(mark).find((n) => typeof n === "object" && Array.isArray(n.children) && n.children.includes("01"));
  assert.equal(box.props.w, NUMBER_W);
});

// The inner row inside the slot wrapper: leading glyph, then (normal mode) the number.
const innerRow = (mark) => mark.children[0];
const leadingW = (node) => node.props.size ?? node.props.w;

test("a chosen emoji or icon replaces only the square: its number keeps the number column", () => {
  const cases = [
    ["chosen emoji", spaceMark({ marks: { s1: { emoji: "🚀" } }, i: 1 })],
    ["chosen icon", spaceMark({ marks: { s1: { icon: ICON } }, i: 1 })],
    ["fallback square", spaceMark({ i: 1 })],
  ];
  for (const [label, mark] of cases) {
    assert.ok(texts(mark).includes("02"), label);
    const row = innerRow(mark);
    assert.equal(row.props.gap, 6, label);
    assert.equal(row.children.length, 2, label);
    const [leading, number] = row.children;
    // Same leading box, same number box: the number starts at the same x on every row,
    // and the slot is exactly leading + gap + number, so glyph and number cannot overlap.
    assert.equal(leadingW(leading), GLYPH_W, label);
    assert.equal(number.props.w, NUMBER_W, label);
    assert.ok(number.children.includes("02"), label);
    assert.equal(mark.props.w, leadingW(leading) + row.props.gap + number.props.w, label);
  }
});

test("a worktree branch keeps no number, in the same leading box", () => {
  const mark = spaceMark({ i: 1, tree: true });
  assert.ok(!texts(mark).includes("02"));
  assert.equal(mark.props.w, DEFAULT_SLOT);
  assert.equal(leadingW(innerRow(mark)), GLYPH_W);
});

test("in the letter mode no row shows a number, chosen mark included", () => {
  const letter = { space_marks: "letter" };
  const cases = [
    spaceMark({ marks: { s1: { emoji: "🚀" } }, options: letter, i: 1 }),
    spaceMark({ marks: { s1: { icon: ICON } }, options: letter, i: 1 }),
    spaceMark({ options: letter, i: 1 }),
    spaceMark({ options: letter, i: 1, tree: true }),
  ];
  for (const mark of cases) {
    assert.equal(mark.props.w, TILE_SLOT);
    assert.ok(!texts(mark).includes("02"));
  }
});

test("a chosen emoji and a chosen icon share one centred square box", () => {
  setup();
  for (const mark of [{ emoji: "🚀" }, { icon: ICON }]) {
    const box = view.customMark(W, mark, T, 14.5);
    assert.equal(box.props.size, 14.5);
    assert.ok(box.calls.includes("items_center"));
    assert.ok(box.calls.includes("justify_center"));
  }
});

test("on the compact rail the chosen mark sits in that centred box too", () => {
  for (const marks of [{ s1: { emoji: "🚀" } }, { s1: { icon: ICON } }]) {
    setup({ marks });
    const mark = view.compact({ w: W, i: 0 }, T).children[0];
    assert.equal(mark.props.size, 14.5);
    assert.ok(mark.calls.includes("items_center"));
    assert.ok(mark.calls.includes("justify_center"));
  }
});

// The real render() over a changing spaces() list: a partial list (at startup, or a
// machine away) must not erase stored colors/marks for the spaces it does not show.
const freshView = () => Object.assign(Object.create(Spaces.prototype), {
  git: {}, shown: new Set(), first: new Set(), born: {}, start: Date.now(),
  pressed: null, over: null, shut: new Set(), cards: {}, machines: [],
  reconnecting: {}, procKids: [], kin: { all: [], listed: new Map(), parentOf: new Map() },
  scroll: { scroll_to_item() {} }, activeAt: -1, quiet: false, left: true,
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
