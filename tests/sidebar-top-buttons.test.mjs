// The sidebar top bar's two buttons (Layout settings, then fold/expand by default):
// the `sidebar_icon_order` layout option keeps that order ("default") or swaps the
// pair ("reverse"), in the wide bar and the folded rail alike. On macOS with the
// native title bar hidden, the rail stays empty either way. GPUI builders are
// recording stubs, also used to check the backgrounds of the two sidebar lists.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const BUILDER = `
  const makeNode = (kind, arg) => {
    const node = { kind, arg, props: {}, calls: [], kids: [] };
    const proxy = new Proxy(node, {
      get(t, p) {
        if (typeof p === "symbol") return undefined;
        if (p === "child") return (a) => { t.calls.push(p); t.kids.push(a); return proxy; };
        if (p === "children") return (a) => { t.calls.push(p); t.kids.push(...a); return proxy; };
        if (p === "when") return (cond, fn) => { t.calls.push(p); if (cond) fn(proxy); return proxy; };
        if (p in t) return t[p];
        return (...a) => { t.calls.push(p); t.props[p] = a.length === 1 ? a[0] : a; return proxy; };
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
  export class Input {}
  export class InputState {}
  export class Scrollbar {}
  export class TextView {}
  export class VirtualListScrollHandle {}
  export const ScrollHandle = { new: () => ({}) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
  export const v_virtual_list = () => makeNode("v_virtual_list");
  ${BUILDER}
`);
const HERDR_NAMES = "agents focused home setAgentOrder terminals watchFolder appHome checking closeOverlay exec hc keys layout layouts machines nextCommand notify openOverlay panes props readTextFile run setShared settings shared spaces theme themes updates window writeTextFile".split(" ");
const herdr = moduleUrl(`
  export const io = { options: {}, window: { platform: "linux", fullscreen: false }, shared: {} };
  ${HERDR_NAMES.map((n) => `export const ${n} = (...a) => io.${n} ? io.${n}(...a) : undefined;`).join("\n")}
  export const layoutOptions = () => io.options;
  io.settings = () => ({ font_family: "monospace" });
  io.window = undefined;
`);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "herdr") return { url: herdr, shortCircuit: true };
    if (specifier === "gpui-kit") return { url: gpuiKit, shortCircuit: true };
    if (specifier === "gpui-base") return { url: gpuiBase, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { io } = await import("herdr");
const { default: SheetSide } = await import("../mods/kumi-side/main.js");

const t = {
  accent: "#a00", accent_foreground: "#fff", border: "#111", chrome: "#222",
  dim: "#333", foreground: "#eee", muted: "#444", raised: "#555",
};
const BUTTONS = ["kumi-layout", "sheet-sidebar-toggle"];
const orderIn = (tree) => {
  const ids = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (BUTTONS.includes(node.props?.id)) ids.push(node.props.id);
    for (const child of node.kids ?? []) walk(child);
  };
  walk(tree);
  return ids;
};
const top = ({ options = {}, win = { platform: "linux", fullscreen: false }, narrow = false, mac = false } = {}) => {
  io.options = options;
  io.window = () => win;
  return orderIn(new SheetSide().top(t, narrow, mac));
};

test("wide bar: the Layout button comes before fold by default, swapped when reversed", () => {
  assert.deepEqual(top(), BUTTONS, "no option set falls back to the default order");
  assert.deepEqual(top({ options: { sidebar_icon_order: "default" } }), BUTTONS);
  assert.deepEqual(top({ options: { sidebar_icon_order: "reverse" } }), [...BUTTONS].reverse());
  assert.deepEqual(top({ options: { sidebar_icon_order: "anything-else" } }), BUTTONS, "unknown values fall back too");
});

test("folded rail: the same order, so the expand button swaps with Layout", () => {
  assert.deepEqual(top({ narrow: true }), BUTTONS);
  assert.deepEqual(top({ narrow: true, options: { sidebar_icon_order: "reverse" } }), [...BUTTONS].reverse());
});

test("macOS guard: the rail stays empty under the native title bar, in either order", () => {
  const win = { platform: "macos", fullscreen: false, titlebar: "none" };
  assert.deepEqual(top({ narrow: true, mac: true, win }), []);
  assert.deepEqual(top({ narrow: true, mac: true, win, options: { sidebar_icon_order: "reverse" } }), []);
  // Wide on macOS the buttons still show (at the right, past the window buttons).
  assert.deepEqual(top({ mac: true, win }), BUTTONS);
  assert.deepEqual(top({ mac: true, win, options: { sidebar_icon_order: "reverse" } }), [...BUTTONS].reverse());
});

test("the option is declared in the root layout, default and reverse", () => {
  const layout = JSON.parse(readFileSync(new URL("../layouts/herdr-kumi.json", import.meta.url), "utf8"));
  const declared = layout.options.sidebar_icon_order;
  assert.ok(declared, "sidebar_icon_order declared");
  assert.equal(declared.kind, "choice");
  assert.equal(declared.label, "Sidebar icon order");
  assert.equal(declared.default, "default");
  assert.deepEqual(declared.choices.map((c) => c.value), ["default", "reverse"]);
  assert.deepEqual(declared.choices.map((c) => c.label), ["Default", "Reverse"]);
});

test("the Layout panel offers the option, and its popup height counts its row", () => {
  const panel = readFileSync(new URL("../mods/kumi-side/layout-panel.js", import.meta.url), "utf8");
  assert.match(panel, /key: "sidebar_icon_order", label: "Sidebar icon order"/);
  const optionsBlock = panel.match(/const OPTIONS = \[([\s\S]*?)\n\];/)[1];
  const rows = optionsBlock.match(/\{ key:/g).length;
  // openLayoutPanel() in lib/eva.js hand-sums the popup height, one term per
  // section; the options term must carry one line per row above.
  const eva = readFileSync(new URL("../lib/eva.js", import.meta.url), "utf8");
  const term = eva.match(/const options = 16 \+ (\d+) \* line \+ (\d+) \* 4;/);
  assert.ok(term, "options height term found in lib/eva.js");
  assert.equal(Number(term[1]), rows, "one line per OPTIONS row");
  assert.equal(Number(term[2]), rows - 1, "one gap between rows");
});

test("Glass Light adds list backing only with gaps, but always matches the status bar's chrome in the footer", async () => {
  const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
  const { default: Agents } = await import("../mods/kumi-agents/main.js");
  const { withGlassOpacity } = await import("../mods/kumi-side/glass-opacity.js");
  const spaces = new Spaces();
  spaces.grouped = () => [];
  io.spaces = () => [];
  io.shared = () => undefined;
  io.updates = () => ({ app: {} });

  function layers(root) {
    const colors = [];
    let node = root;
    while (node?.props.bg) {
      colors.push(node.props.bg);
      node = node.kids.length === 1 ? node.kids[0] : null;
    }
    return colors;
  }

  for (const name of ["kumi-glass-light", "kumi-glass-dark", "kumi-light"]) {
    const base = JSON.parse(readFileSync(new URL(`../themes/${name}.json`, import.meta.url)));
    for (const opacity of name === "kumi-light" ? [null] : [null, 0, 40, 100]) {
      const theme = opacity === null ? name : `${name}-${opacity}`;
      const colors = opacity === null ? base.colors : withGlassOpacity(base, opacity).colors;
      io.settings = () => ({ theme });
      io.theme = () => colors;
      for (const pane_gaps of ["off", "4", "8", "12"]) {
        io.options = { pane_gaps };
        const glassLight = name === "kumi-glass-light";
        const backed = glassLight && pane_gaps !== "off";
        const expected = backed ? [colors.background, colors.chrome] : [colors.chrome];
        for (const collapsed of [false, true]) {
          io.layout = () => ({ id: "sidebar", size: { px: collapsed ? 44 : 268 } });
          const label = `${theme}, gaps ${pane_gaps}, collapsed ${collapsed}`;
          assert.deepEqual(layers(spaces.render()), expected, `Spaces: ${label}`);
          assert.deepEqual(layers(new Agents().frame({ t: colors, collapsed }, [], [], {})), expected, `Agents: ${label}`);
          assert.deepEqual(layers(new SheetSide().top(colors, collapsed, false)), [], `Top: ${label}`);
          const footer = new SheetSide().footer(colors, collapsed);
          assert.deepEqual(layers(footer), glassLight ? [colors.chrome] : [], `Footer: ${label}`);
          assert.equal(footer.props.border_t, glassLight ? undefined : 1, `Footer separator: ${label}`);
          if (!glassLight) assert.equal(footer.props.border_color, colors.border, label);
          const buttons = collapsed ? footer.kids[0].kids : footer.kids;
          const frame = glassLight ? `${colors.chrome.slice(0, 7)}00` : colors.chrome;
          assert.equal(buttons.length, 2, label);
          for (const button of buttons) {
            assert.equal(button.props.border_color, frame, `${button.props.id}: ${label}`);
            button.props.hover(button);
            assert.equal(button.props.border_color, colors.raised, `${button.props.id} hover: ${label}`);
          }
        }
      }
    }
  }
});
