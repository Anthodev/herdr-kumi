// New in this space (kumi-new): a choice launches in the space as it stands when pressed, not
// as it stood when the menu was drawn — a space closed meanwhile starts nothing, in its place
// or anywhere else.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => "data:text/javascript," + encodeURIComponent(source);
const kit = stub(`
  export const node = (kind, arg) => {
    const target = {kind, arg, props: {}, kids: []};
    const self = new Proxy(target, {
      get(t, key) {
        if (key === "children") return (...values) => { t.kids.push(...values.flat()); return self; };
        if (key in t) return t[key];
        return (value, fn) => {
          if (key === "child") t.kids.push(value);
          else if (key === "when") { if (value) fn(self); }
          else t.props[key] = value ?? true;
          return self;
        };
      }
    });
    return self;
  };
  export class View {}
  export const Background = { linear_gradient() {}, pattern_slash() {} }, PathBuilder = { fill: () => node("path") };
  globalThis.window = { paint_path: () => node("path") };
  export const div = () => node("div"), svg = src => node("svg", src), image = src => node("image", src);
`);
const herdr = stub(`
  export const state = { closed: [], runs: [], shared: {} };
  export const shared = key => state.shared[key];
  export const setShared = (key, value) => { state.shared[key] = value; };
  export const layoutOptions = () => state, settings = () => ({});
  export const theme = () => state.theme;
  export const spaces = () => state.spaces;
  export const props = () => state.toast;
  export const knownAgents = async () => [];
  export const closeOverlay = (id) => { state.closed.push(id); };
  export const run = (name, args) => { state.runs.push([name, args]); };
  export const openOverlay = () => {}, window = () => ({});
`);
const modules = {
  herdr,
  "gpui-kit": kit,
  "gpui-base": stub(`
    import { node } from "gpui-kit";
    export const h_flex = () => node("row"), v_flex = () => node("column");
  `),
};
const hooks = registerHooks({
  resolve(id, _context, next) {
    return modules[id] ? { url: modules[id], shortCircuit: true } : next(id, _context);
  },
});
const { default: NewInSpace } = await import("../mods/kumi-new/main.js").finally(() => hooks.deregister());
const { state } = await import(herdr);

const theme = { foreground: "#fff", muted: "#999", dim: "#777", popover: "#222", border: "#333", selected: "#444", accent: "#fc0", chrome: "#111", raised: "#333", solid: "#fafafa", solid_foreground: "#111" };

function walk(node, fn) {
  if (!node || typeof node !== "object") return;
  fn(node);
  for (const kid of node.kids ?? []) walk(kid, fn);
}
function findById(root, id) {
  let found = null;
  walk(root, (n) => { if (n.props?.id === id) found = n; });
  return found;
}
function render(spaces) {
  Object.assign(state, {
    closed: [], runs: [], shared: {}, theme,
    spaces,
    toast: { space: "s1", overlay: "ov" },
  });
  const view = new NewInSpace();
  view.init({}, { focus_handle: () => ({ focus() {} }), spawn: () => {}, notify() {} });
  return view.render();
}
const s1 = () => ({ id: "s1", name: "api", active: false, machine: null, tabs: [{ id: "t1" }] });

test("pressing Terminal launches in the space drawn, selecting it first", () => {
  const root = render([s1()]);
  findById(root, "new-terminal").props.on_click();
  assert.deepEqual(state.closed, ["ov"]);
  assert.deepEqual(state.runs, [["space.select", { id: "s1" }], ["tab.new", { space: "s1" }]]);
});

test("a space closed since the menu was drawn starts nothing, and no space is made instead", () => {
  const root = render([s1(), { id: "s2", name: "other", active: true, machine: null, tabs: [] }]);
  const terminal = findById(root, "new-terminal");
  state.spaces = [{ id: "s2", name: "other", active: true, machine: null, tabs: [] }];
  state.runs = []; state.closed = [];
  terminal.props.on_click();
  assert.deepEqual(state.closed, ["ov"], "the menu still closes");
  assert.deepEqual(state.runs, [], "nothing starts: no stale select, no tab.new, no new space");
});

test("a space replaced under the same id is still the launch place", () => {
  const root = render([s1()]);
  const terminal = findById(root, "new-terminal");
  state.spaces = [{ ...s1(), name: "renamed" }];
  state.runs = []; state.closed = [];
  terminal.props.on_click();
  assert.deepEqual(state.runs, [["space.select", { id: "s1" }], ["tab.new", { space: "s1" }]]);
});
