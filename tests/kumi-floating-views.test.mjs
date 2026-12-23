// Record the transcript's GPUI tree without starting timers or file reads.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "gpui-kit": stub(`
    export const div = () => new Proxy({ backgrounds: [], kids: [] }, {
      get(node, key, self) {
        if (key in node) return node[key];
        return (value, fn) => {
          if (key === "bg") node.backgrounds.push(value);
          if (key === "child") node.kids.push(value);
          if (key === "when" && value) fn(self);
          return self;
        };
      },
    });
    export class View {}
    export const svg = div, image = div, PathBuilder = { fill: div }, Background = { linear_gradient() {}, pattern_slash() {} };
    globalThis.window = { paint_path: div };
  `),
  "gpui-base": stub(`
    export { div as h_flex, div as v_flex } from "gpui-kit";
    export const ScrollHandle = { new: () => ({}) };
  `),
  herdr: stub(`
    export const state = {}, props = () => state.props, theme = () => state.theme;
    export const checking = () => true, settings = () => ({}), layoutOptions = settings;
    export let closeOverlay, exec, focused, home, notify, openOverlay, panes, readTextFile, writeTextFile, run,
      setShared, shared, spaces, watchFolder, window;
    export const agents = () => [], terminals = () => [];
  `),
};
const hooks = registerHooks({
  resolve(id, context, next) {
    return modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context);
  },
});
const [{ state }, { default: Subagent }] = await Promise.all([
  import("herdr"), import("../mods/kumi-subagent/main.js"),
]).finally(() => hooks.deregister());

test("only floating Glass transcripts use popover, with or without messages", () => {
  for (const floating of [false, true]) {
    state.props = floating ? { overlay: "window" } : {};
    const view = new Subagent();
    view.init({}, { focus_handle() {} });
    for (const entries of [[], [{ kind: "assistant", text: "Hello" }]]) {
      view.parsed.entries = entries;
      for (const [canvas, background, popover, glass] of [
        ["#00000000", "#0b0b0e00", "#0b0b0ed9", true],
        ["#ffffff00", "#ffffff80", "#ffffffec", true],
        ["#00000000", "#1e1e2eff", "#1e1e2e", true],
        ["#09090b", "#09090b", "#18181b", false],
        ["#09090bff", "#09090b80", "#18181b", false],
      ]) {
        state.theme = { canvas, background, popover };
        const root = view.render();
        assert.deepEqual(root.backgrounds, [floating && glass ? popover : background]);
        assert.deepEqual(root.kids.at(-1).backgrounds, [], "no second fill behind the body");
      }
    }
  }
});
