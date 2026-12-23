import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { dialogLayout } from "../mods/kumi-quick-terminal/controller.js";

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const kit = stub(`
  export class View {}
  export const Background = { linear_gradient() {}, pattern_slash() {} }, PathBuilder = { fill: () => div() };
  export const svg = () => div(), image = svg;
  globalThis.window = { paint_path: () => div() };
  export const div = () => new Proxy({ props: {} }, {
    get(target, key, self) {
      if (key in target) return target[key];
      return value => {
        target.props[key] = value;
        return self;
      };
    },
  });
`);
const herdr = stub(`
  export const state = {};
  export const theme = () => state.theme, props = () => state.props, layoutOptions = () => ({});
  export const checking = () => false, closeOverlay = null, exec = null, focused = null,
    keys = () => [], machines = null, nextCommand = null, notify = null, openOverlay = null, panes = null,
    run = null, setShared = null, shared = null, spaces = null, terminalRows = null,
    terminals = null, settings = null, window = null;
`);
const modules = { herdr, "gpui-kit": kit, "gpui-base": stub('export { div as h_flex } from "gpui-kit";') };
const hooks = registerHooks({
  resolve(id, context, next) {
    return modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context);
  },
});
const { default: QuickTerminal } = await import("../mods/kumi-quick-terminal/main.js").finally(() => hooks.deregister());
const { state } = await import(herdr);

test("the dialog paints popover on Glass and raised otherwise, behind both header and terminal", () => {
  state.props = {};
  const view = new QuickTerminal();
  view.init({}, { spawn() {} });

  for (const [canvas, background, raised, popover, glass] of [
    ["#00000000", "#0b0b0e00", "#ffffff24", "#0b0b0ed9", true],
    ["#ffffff00", "#ffffff80", "#0000001f", "#ffffffec", true],
    ["#00000000", "#1e1e2ec2", "#ffffff24", "#1e1e2e", true],
    ["#00000000", "#0b0b0eff", "#ffffff24", "#1b1b1f", true],
    ["#09090b", "#09090b", "#27272a", "#18181b", false],
    ["#09090bff", "#09090b80", "#27272a", "#18181b", false],
    ["#00000000", "#09090b", "#27272a", "#18181b", false],
  ]) {
    state.theme = { canvas, background, raised, popover, accent: "#d5b465" };
    const dialog = dialogLayout(view.quick.host.frame(), "t1");
    assert.equal(dialog.background, glass ? popover : raised, background);
    assert.equal(dialog.children[1].background, undefined);

    state.props = dialog.children[0].content.props;
    const header = new QuickTerminal();
    header.init();
    assert.equal(header.render().props.bg, undefined, background);
  }
});
