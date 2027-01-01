// The space menu's Close: a first press arms it in the menu's own words — with the tab count —
// and only the second closes, confirmed, so Herdr does not ask a second time. A space gone by
// then, an expired arm, or another choice in between closes nothing.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => "data:text/javascript," + encodeURIComponent(source);
const kit = stub(`
  export const node = (kind, arg) => new Proxy({kind, arg, props: {}, kids: []}, {
    get(target, key, self) {
      if (key in target) return target[key];
      return (value, fn) => {
        if (key === "child") target.kids.push(value);
        else if (key === "children") target.kids.push(...value.flat());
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
  export const state = { closed: [], runs: [], shared: {} };
  export const shared = key => state.shared[key];
  export const setShared = (key, value) => { state.shared[key] = value; };
  export const closeOverlay = () => { state.closed.push(true); };
  export const openOverlay = () => {};
  export const run = (name, args) => { state.runs.push([name, args]); };
  export const props = () => ({ overlay: "ov" });
  export const window = () => ({ platform: "linux" });
  export const machines = () => [];
  export const keys = () => [{ section: "global", keys: "ctrl-shift-x", action: "space.close" }];
  export const panes = () => state.panes;
  export const spaces = () => state.spaces;
  export const hc = async () => ({ code: 1, stdout: "" });
  export const layoutOptions = () => ({}), settings = () => ({});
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

function makeMenu(tabs = [{ id: "t1" }, { id: "t2" }, { id: "t3" }]) {
  Object.assign(state, {
    closed: [], runs: [], shared: {},
    panes: [{ pane: "p1", tab: "t1", cwd: "/repo" }],
    spaces: [{ id: "s1", name: "api", active: true, machine: null, tabs, folder: "/repo" }],
  });
  const timers = [];
  const cx = {
    focus_handle: () => ({ focus() {} }),
    spawn: () => {},
    notify() {},
    stop_propagation() {},
    timer: { after: (ms, fn) => timers.push([ms, fn]) },
  };
  return { menu: new SidebarMenu({ menu: "space", space: "s1" }, cx), cx, timers };
}
const closeItem = (menu) => menu.spaceItems().find((item) => item.separated);

test("close asks again in the menu, with its tab count, and the second press closes confirmed", () => {
  const { menu, cx, timers } = makeMenu();
  const first = closeItem(menu);
  assert.equal(first.label, "Close");
  assert.equal(first.icon, "x");
  assert.ok(first.hint, "its shortcut stands until armed");
  first.action(cx);
  assert.deepEqual(state.runs, [], "the first press closes nothing");
  assert.deepEqual(state.closed, [], "the menu stays open for the second press");
  assert.equal(timers.length, 1);
  assert.equal(timers[0][0], 4000, "the arm lasts four seconds, as elsewhere");
  const armed = closeItem(menu);
  assert.equal(armed.label, "Press again to close its 3 tabs");
  assert.equal(armed.icon, "check");
  assert.equal(armed.hint, undefined);
  armed.action(cx);
  assert.deepEqual(state.runs, [["space.close", { id: "s1", confirmed: true }]], "confirmed: Herdr asks nothing more");
  assert.equal(state.closed.length, 1);
});

test("one tab reads as closing it, not its 1 tabs", () => {
  const { menu, cx } = makeMenu([{ id: "t1" }]);
  closeItem(menu).action(cx);
  assert.equal(closeItem(menu).label, "Press again to close it");
});

test("the arm lapses, and another choice drops it: the next press arms again instead of closing", () => {
  const { menu, cx, timers } = makeMenu();
  closeItem(menu).action(cx);
  timers[0][1](cx);
  assert.equal(closeItem(menu).label, "Close", "lapsed");
  closeItem(menu).action(cx);
  assert.deepEqual(state.runs, []);
  const color = menu.spaceItems().find((item) => item.label === "Color");
  color.action(cx);
  assert.equal(closeItem(menu).label, "Close", "another choice dropped the arm");
  closeItem(menu).action(cx);
  assert.deepEqual(state.runs, [], "still only armed, not closed");
});

// The menu's real key handler, captured from its rendered root.
const keyHandler = (menu) => menu.render(new Proxy({}, { get: () => "#000000" })).props.on_key_down;

test("holding Enter arms and then only repeats: it never confirms, a deliberate second press does", () => {
  const { menu, cx } = makeMenu();
  menu.at = menu.spaceItems().findIndex((item) => item.separated);
  const onKey = keyHandler(menu);
  onKey({ key: "enter", is_held: false }, cx);
  assert.equal(closeItem(menu).label, "Press again to close its 3 tabs", "the deliberate press only arms");
  assert.deepEqual(state.runs, [], "the first press closes nothing");
  onKey({ key: "enter", is_held: true }, cx);
  onKey({ key: "enter", is_held: true }, cx);
  assert.deepEqual(state.runs, [], "auto-repeat from holding Enter closes nothing");
  assert.deepEqual(state.closed, [], "the menu is still open");
  assert.equal(closeItem(menu).label, "Press again to close its 3 tabs", "still armed after the repeats");
  onKey({ key: "enter", is_held: false }, cx);
  assert.deepEqual(state.runs, [["space.close", { id: "s1", confirmed: true }]], "a deliberate second press still closes confirmed");
  assert.equal(state.closed.length, 1);
});

test("a space gone by the second press closes nothing", () => {
  const { menu, cx } = makeMenu();
  closeItem(menu).action(cx);
  state.spaces = [];
  closeItem(menu).action(cx);
  assert.deepEqual(state.runs, []);
});
