// The space menu's Color rows: the original six theme swatches, a second row of six sober
// hex tones, the check on the stored tone, and left/right + click through both rows.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => "data:text/javascript," + encodeURIComponent(source);
const kit = stub(`
  export const node = (kind, arg) => new Proxy({kind, arg, props: {}, kids: []}, {
    get(target, key, self) {
      if (key === "children") return (...values) => { target.kids.push(...values.flat()); return self; };
      if (key in target) return target[key];
      return (value, fn) => {
        if (key === "child") target.kids.push(value);
        else if (key === "when") { if (value) fn(self); }
        else target.props[key] = value ?? true;
        return self;
      };
    }
  });
  export const div = () => node("div"), svg = src => node("svg", src), image = svg;
  export const Background = { linear_gradient() {}, pattern_slash() {} }, PathBuilder = { fill: () => node("path") };
  globalThis.window = { paint_path: () => node("path") };
`);
const herdr = stub(`
  export const state = { closed: [], opened: [], sharedCalls: [] };
  export const shared = key => state[key];
  export const setShared = (key, value) => { state[key] = value; state.sharedCalls.push([key, value]); };
  export const closeOverlay = () => { state.closed.push(true); };
  export const openOverlay = (opts) => { state.opened.push(opts); };
  export const run = () => {};
  export const props = () => ({ overlay: "ov" });
  export const window = () => ({ platform: "linux" });
  export const machines = () => [];
  export const keys = () => [];
  export const panes = () => state.panes;
  export const spaces = () => state.spaces;
  export const hc = async () => ({ code: 1, stdout: "" });
  export const layoutOptions = () => state.layoutOptions ?? {};
  export const settings = () => ({ font_family: "monospace" });
  export const exec = async (_cmd, args) => args.includes("--show-toplevel")
    ? { code: 0, stdout: "/repo\\n" } : { code: 0, stdout: "/repo/.git/worktrees/s1\\n" };
`);
const modules = {
  herdr,
  "gpui-kit": kit,
  "gpui-base": stub(`
    import { node } from "gpui-kit";
    export const h_flex = () => node("row"), v_flex = () => node("column");
    export class ScrollHandle { static new() { return { scroll_to_item() {} }; } }
  `),
  "./space-edit.js": stub(`export const openSpaceEditor = () => {};`),
  "./alias.js": stub(`export const machine = name => name;`),
};
const hooks = registerHooks({
  resolve(id, _context, next) {
    return modules[id] ? { url: modules[id], shortCircuit: true } : next(id, _context);
  },
});
const { SidebarMenu } = await import("../mods/kumi-side/menus.js").finally(() => hooks.deregister());
const { state } = await import(herdr);
const { PALETTE, PALETTE2, DEFAULT_COLOR, markFill } = await import("../mods/kumi-side/spaces.js");

const theme = {
  popover: "pop", foreground: "ink", selected: "sel", hover: "hov", muted: "mut",
  dim: "dim", border: "bord", chrome: "chromeCol",
  ansi6: "cyanT", ansi3: "yellowT", ansi4: "blueT", ansi5: "magentaT", ansi2: "greenT", ansi1: "redT",
};
const STRONG_VALUES = ["#1b8a7e", "#c8653a", "#3f74d9", "#7461e0", "#2f8f55", "#c24f84"];

function walk(node, fn) {
  if (!node || typeof node !== "object") return;
  fn(node);
  for (const child of node.kids ?? []) walk(child, fn);
}
function strings(root) {
  const out = [];
  walk(root, (n) => { for (const c of n.kids ?? []) if (typeof c === "string") out.push(c); });
  return out;
}
function swatches(root) {
  const out = [];
  walk(root, (n) => { if (typeof n.props?.id === "string" && n.props.id.startsWith("swatch-")) out.push(n); });
  return out;
}
const keyCx = () => ({ stopped: false, stop_propagation() { this.stopped = true; }, notify() {} });

async function makeMenu() {
  Object.assign(state, {
    closed: [], opened: [], sharedCalls: [],
    panes: [{ pane: "p1", tab: "tab1", cwd: "/repo" }],
    spaces: [{ id: "s1", name: "api", active: true, machine: null, tabs: [{ id: "tab1" }], folder: "/repo" }],
    layoutOptions: {},
  });
  delete state["space.colors"];
  const pending = [];
  const cx = { focus_handle: () => ({ focus() {} }), spawn: fn => pending.push(fn), notify() {} };
  const menu = new SidebarMenu({ menu: "space", space: "s1" }, cx);
  await pending[0]({ notify() {} }); // linked worktree, the tallest menu
  return menu;
}
const render = (menu) => menu.render(theme);
const key = (root, k) => { const cx = keyCx(); root.props.on_key_down({ key: k }, cx); return cx; };

test("the first row is untouched and the second row adds six new hex tones", () => {
  assert.deepEqual(PALETTE, [
    ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
    ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
  ]);
  assert.equal(DEFAULT_COLOR, "ansi6");
  assert.equal(PALETTE2.length, 6);
  for (const [token, name] of PALETTE2) {
    assert.match(token, /^#[0-9a-f]{6}$/, name);
    assert.ok(!STRONG_VALUES.includes(token), `${name} repeats a letter tone`);
    assert.ok(!PALETTE.some(([t]) => t === token), `${name} repeats a first-row token`);
  }
  assert.equal(new Set(PALETTE2.map(([t]) => t)).size, 6);
  assert.equal(new Set(PALETTE2.map(([, n]) => n)).size, 6);
});

test("hex tones render as themselves in both mark modes; first row keeps its fills", async () => {
  const menu = await makeMenu();
  state.layoutOptions = {};
  let list = swatches(render(menu));
  assert.equal(list.length, 0); // colors closed: no swatches yet
  menu.colors = true;
  list = swatches(render(menu));
  assert.equal(list.length, 12);
  assert.equal(list[0].kids[0].props.bg, theme.ansi6);
  assert.equal(list[6].kids[0].props.bg, PALETTE2[0][0]);
  state.layoutOptions = { space_marks: "letter" };
  list = swatches(render(menu));
  assert.equal(list[0].kids[0].props.bg, "#1b8a7e"); // first row: strong letter tone, as before
  assert.equal(list[6].kids[0].props.bg, PALETTE2[0][0]); // hex: itself, so readers agree
  assert.equal(markFill(theme, PALETTE2[3][0]), PALETTE2[3][0]);
});

test("linked menu labels, two color rows, and the check on the stored hex tone", async () => {
  const menu = await makeMenu();
  state["space.colors"] = { s1: PALETTE2[3][0] };
  menu.colors = true;
  const root = render(menu);
  assert.deepEqual(strings(root), ["Edit space…", "New worktree", "Open worktree", "Remove worktree", "Color", "Close"]);
  const list = swatches(root);
  const rows = [];
  walk(root, (node) => {
    const ids = node.kids?.map(child => child.props?.id).filter(id => id?.startsWith("swatch-"));
    if (node.kind === "row" && ids.length > 0) rows.push(ids);
  });
  assert.deepEqual(rows, [PALETTE, PALETTE2].map(row => row.map(([t]) => `swatch-${t}`)));
  const checked = list.filter(s => s.kids[0].kids.some(c => typeof c === "object" && c.arg === "mods/workspace-chrome/check.svg"));
  assert.equal(checked.length, 1);
  assert.equal(checked[0].props.id, `swatch-${PALETTE2[3][0]}`);
  assert.equal(checked[0].kids[0].kids.find(c => c.arg?.endsWith("check.svg")).props.text_color, theme.chrome);
});

test("left/right walk both rows in order, enter chooses, up/down still drive the items", async () => {
  const menu = await makeMenu();
  let root = render(menu);
  menu.at = 4; // Color
  key(root, "enter");
  assert.equal(menu.colors, true);
  assert.equal(menu.colorAt, -1);
  key(root, "right");
  assert.equal(menu.colorAt, 0);
  for (let i = 0; i < 7; i++) key(root, "right");
  assert.equal(menu.colorAt, 7); // second row, second swatch
  key(root, "enter");
  assert.equal(state["space.colors"].s1, PALETTE2[1][0]);
  assert.equal(state.closed.length, 1);
  // up/down keep moving the menu items while colors are open (no trap)
  const menu2 = await makeMenu();
  root = render(menu2);
  menu2.colors = true;
  menu2.colorAt = 3;
  key(root, "down");
  key(root, "down");
  assert.equal(menu2.at, 2);
  assert.equal(menu2.colorAt, -1);
  key(root, "enter"); // Open worktree still runs
  assert.equal(state.opened.at(-1).mod, "worktree");
  // wrap-around reaches the last second-row swatch from the left
  const menu3 = await makeMenu();
  root = render(menu3);
  menu3.at = 4;
  key(root, "enter"); // open colors through the Color item, as a user does
  key(root, "left");
  assert.equal(menu3.colorAt, 11);
  key(root, "right");
  assert.equal(menu3.colorAt, 0);
  // escape closes the colors first, then the menu
  key(root, "escape");
  assert.equal(menu3.colors, false);
  key(root, "escape");
  assert.ok(state.closed.length >= 1);
});

test("clicking a second-row swatch stores its hex and closes", async () => {
  const menu = await makeMenu();
  menu.colors = true;
  const list = swatches(render(menu));
  list[9].props.on_click();
  assert.equal(state["space.colors"].s1, PALETTE2[3][0]);
  assert.equal(state.closed.length, 1);
});
