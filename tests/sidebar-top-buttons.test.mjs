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
  export class HoverCard {}
  export const Input = { new: state => makeNode("input", state) };
  export const InputState = {
    new: ({ value }) => ({ value: () => value, set_value: v => { value = v; }, on() {} }),
  };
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
  export const io = { options: {}, window: { platform: "linux", fullscreen: false }, shared: () => undefined };
  ${HERDR_NAMES.map((n) => `export const ${n} = (...a) => io.${n} ? io.${n}(...a) : undefined;`).join("\n")}
  export const layoutOptions = () => io.options;
  io.settings = () => ({ font_family: "monospace" });
  io.window = undefined;
`);
const fsPromises = moduleUrl("export const mkdir = async () => undefined, readdir = async () => [];");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "herdr") return { url: herdr, shortCircuit: true };
    // Nothing is written on this machine's disk: the panel's files are a map.
    if (specifier === "fs/promises" && context.parentURL?.includes("/mods/")) return { url: fsPromises, shortCircuit: true };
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

test("the brand shows the version the updater installed, else the one read at the start", (t0) => {
  const { shared } = io;
  t0.after(() => { io.shared = shared; });
  const shown = () => {
    const side = new SheetSide(), texts = [];
    side.version = "3.0.0";
    const walk = (node) => {
      if (typeof node === "string") texts.push(node);
      for (const child of node?.kids ?? []) walk(child);
    };
    walk(side.top(t, false, false));
    return texts.find((text) => /^\d+\.\d+$/.test(text));
  };
  io.shared = () => undefined;
  assert.equal(shown(), "3.0");
  io.shared = (key) => (key === "kumi.update" ? { installed: "3.1.0" } : undefined);
  assert.equal(shown(), "3.1", "this mod isn't reloaded by an update that leaves it as it is");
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
  const term = eva.match(/const options = section\((\d+)\);/);
  assert.ok(term, "options height term found in lib/eva.js");
  assert.equal(Number(term[1]), rows, "one line per OPTIONS row");
});

test("Glass Light adds list backing only with gaps; the brand bar and the footer are one chrome plate, no line", async () => {
  const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
  const { default: Agents } = await import("../mods/kumi-agents/main.js");
  const { withGlassOpacity } = await import("../mods/kumi-side/glass-opacity.js");
  const spaces = new Spaces();
  spaces.grouped = () => [];
  spaces.frontRow = { follow() {} };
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
          // Spaces: a plate per space on the canvas; on Glass, whose canvas is a hole, one plate under all.
          assert.deepEqual(layers(spaces.render()), name === "kumi-light" ? [] : expected, `Spaces: ${label}`);
          // Agents: a plate per group on the canvas; on Glass, whose canvas is a hole, one plate under all.
          const agentsPlates = name === "kumi-light" ? [] : expected;
          assert.deepEqual(layers(new Agents().frame({ t: colors, collapsed }, [], [], {})), agentsPlates, `Agents: ${label}`);
          assert.deepEqual(layers(new SheetSide().top(colors, collapsed, false)), [colors.chrome], `Top: ${label}`);
          const footer = new SheetSide().footer(colors, collapsed);
          assert.deepEqual(layers(footer), [colors.chrome], `Footer: ${label}`);
          assert.equal(footer.props.border_t, undefined, `Footer separator: ${label}`);
          const buttons = collapsed ? footer.kids[0].kids : footer.kids;
          assert.deepEqual(buttons.map(b => b.props.id), ["sheet-machines", collapsed ? "sheet-settings-narrow" : "sheet-settings"], label);
          // An idle button paints nothing of its own over the plate.
          for (const button of buttons) assert.equal(button.props.bg, undefined, `${button.props.id}: ${label}`);
        }
      }
    }
  }
});

const { LayoutPanel } = await import("../mods/kumi-side/layout-panel.js");
const { MOCHA } = await import("../mods/kumi-side/theme-variants.js");
const mocha = JSON.parse(readFileSync(new URL("../mods/kumi-tabs/install/themes/catppuccin-mocha.json", import.meta.url)));
const nodes = node => [node, ...(node.kids ?? []).flatMap(nodes)];

test("Agents fits 40% of both lists, preserves native drags and resets from a separate menu", async () => {
  const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
  const { default: Agents } = await import("../mods/kumi-agents/main.js");
  const spaces = new Spaces();
  spaces.grouped = () => [];
  spaces.frontRow = { follow() {} };
  const state = new Map([["layout", "herdr-kumi"]]);
  const size = { px: 225 }; // previously saved by the old auto fit
  const writes = [], tasks = [];
  const cx = { notify() {}, spawn: fn => tasks.push(fn), sleep: async () => {} };
  Object.assign(io, {
    shared: key => state.get(key), setShared: (key, value) => state.set(key, value),
    options: {}, settings: () => ({ zoom: 1.5 }), theme: () => t, spaces: () => [],
    props: () => ({}), layout: () => ({ id: "sidebar", size: { px: 268 }, children: [{ id: "agents", size }] }),
    run: (command, args) => { assert.equal(command, "layout.resize"); writes.push(args.px); size.px = args.px; },
    closeOverlay() {},
  });
  let agents = new Agents();
  const measure = (a, b) => {
    spaces.render().props.on_size_change({ height: a }, cx);
    agents.frame({ t, collapsed: false }, [], [], {}).props.on_size_change({ height: b }, cx);
  };
  const flush = async () => { for (const task of tasks.splice(0)) await task(cx); };
  const fit = async want => { agents.fit(want, cx); await flush(); };
  measure(1462.5, 337.5);
  await fit(900);
  assert.equal(size.px, 480, "no fixed 420 ceiling on tall windows");
  measure(1080, 720);
  await fit(117);
  assert.equal(size.px, 117);
  measure(450, 150); // squeezed: rendered height differs from declared px
  await fit(500);
  assert.equal(size.px, 160);
  agents.fit(100, cx);
  size.px = 63.5; // native drag commits before the pending resize
  await flush();
  await fit(600);
  agents = new Agents();
  measure(600, 95.25);
  await fit(50);
  assert.deepEqual(writes, [480, 117, 160]);
  const menu = nodes(new Agents().sortMenu(t));
  for (const sort of ["priority", "grouped"]) {
    menu.find(n => n.props?.id === "sort-" + sort).props.on_click();
    assert.equal(state.get("agents.sort"), sort);
    await fit(300);
    assert.equal(size.px, 63.5);
  }
  menu.find(n => n.kids?.includes("Automatic height")).props.on_click();
  await fit(150);
  assert.equal(size.px, 150);
  size.px = 110;
  await fit(250);
  assert.equal(size.px, 110);
});

test("Agents distinguishes delayed acknowledgements, drags and unacknowledged resizes", async (t) => {
  const { default: Agents } = await import("../mods/kumi-agents/main.js");
  const state = new Map([["layout", "herdr-kumi"]]);
  const size = { px: 80 };
  const writes = [], tasks = [];
  const cx = { notify() {}, spawn: fn => tasks.push(fn), sleep: async () => {} };
  const { run, layout, shared, setShared } = io;
  t.after(() => Object.assign(io, { run, layout, shared, setShared }));
  Object.assign(io, {
    run: (_, args) => writes.push(args.px),
    layout: () => ({ id: "agents", size }),
    shared: key => state.get(key),
    setShared: (key, value) => state.set(key, value),
  });
  let time = 0;
  t.mock.method(Date, "now", () => time);
  const agents = new Agents();
  const flush = async () => { for (const task of tasks.splice(0)) await task(cx); };
  const fit = async want => { agents.fit(want, cx); await flush(); };

  await fit(152);
  await fit(152);
  await fit(180);
  assert.deepEqual(writes, [152], "wait for the old size to change");
  assert.notEqual(state.get("kumi.agentsManual.herdr-kumi"), true);
  size.px = 152;
  await fit(180);
  assert.deepEqual(writes, [152, 180]);
  size.px = 93;
  await fit(220);
  assert.equal(state.get("kumi.agentsManual.herdr-kumi"), true, "third size is a drag before acknowledgement");
  assert.deepEqual(writes, [152, 180]);

  state.set("kumi.agentsManual.herdr-kumi", false);
  await fit(200);
  time += 2000;
  await fit(200);
  assert.deepEqual(writes, [152, 180, 200, 200], "retry a refused resize");
  time += 2000;
  agents.fit(210, cx);
  size.px = 60;
  await flush();
  await fit(210);
  assert.deepEqual(writes, [152, 180, 200, 200], "a drag wins against a queued retry");
  assert.equal(state.get("kumi.agentsManual.herdr-kumi"), true);
});

test("both sidebar layouts allow dragging while keeping the Agents header accessible", () => {
  for (const name of ["herdr-kumi", "herdr-kumi-glass"]) {
    const layout = JSON.parse(readFileSync(new URL("../layouts/" + name + ".json", import.meta.url)));
    const find = node => node.id === "sidebar-lists" ? node : node.children?.map(find).find(Boolean);
    const lists = find(layout);
    assert.notEqual(lists.resizable, false);
    assert.ok(lists.children[1].min >= 33);
    assert.equal(lists.children[1].content.props.max, undefined);
  }
});
const GLASS_CAT = "kumi-glass-catppuccin";

async function layoutPanel({ platform = "linux", appearance = "light", opacity = null } = {}) {
  const values = { layout: "herdr-kumi", "kumi.glassOpacity": opacity };
  const layouts = {
    "herdr-kumi": { dark: "kumi-dark", light: "kumi-light" },
    "herdr-kumi-glass": { dark: "kumi-glass-dark", light: "kumi-glass-light" },
  };
  const files = { "/app/settings.json": JSON.stringify({ appearance }) };
  const palettes = ["kumi-dark", "kumi-light", "catppuccin-mocha", "kumi-glass-dark", "kumi-glass-light"];
  for (const name of palettes) {
    files[`/app/mods/kumi-tabs/install/themes/${name}.json`] =
      readFileSync(new URL(`../mods/kumi-tabs/install/themes/${name}.json`, import.meta.url), "utf8");
  }
  const commands = [];
  const palette = name => JSON.parse(files[`/app/themes/${name}.json`] ?? files[`/app/mods/kumi-tabs/install/themes/${name}.json`]);
  Object.assign(io, {
    options: {}, appHome: () => "/app", window: () => ({ platform }), updates: () => ({ app: {} }),
    layout: () => ({}), layouts: () => Object.keys(layouts),
    shared: key => values[key], setShared: (key, value) => { values[key] = value; },
    readTextFile: async path => files[path] ?? null,
    writeTextFile: async (path, text, old) => {
      assert.equal(old, files[path] ?? null);
      files[path] = text;
    },
    themes: () => palettes.map(name => ({ name, colors: palette(name).colors })),
    settings: () => {
      const pair = layouts[values.layout];
      const dark = (JSON.parse(files["/app/settings.json"]).appearance ?? "dark") === "dark";
      return { dark, theme: dark ? pair.dark : pair.light, theme_dark: pair.dark, theme_light: pair.light };
    },
    run: (command, { name }) => {
      commands.push(name);
      if (command === "layout.switch") values.layout = name;
      if (command === "app.theme") layouts[values.layout][name.includes("light") ? "light" : "dark"] = name;
    },
  });
  let task;
  const cx = { spawn: fn => { task = fn(cx); }, notify() {}, sleep: async () => {} };
  const panel = new LayoutPanel(cx);
  await task;
  const render = () => nodes(panel.render(t));
  const get = id => render().find(node => node.props?.id === id);
  const click = async id => {
    commands.length = 0;
    const node = get(id);
    assert.ok(node, id);
    node.props.on_click({}, cx);
    await task;
    return [...commands];
  };
  return { render, get, click, palette, values, files, layouts, palettes };
}

test("a click on an edited theme keeps a copy of it; when it can't, the theme stays and the click says why", async () => {
  const { click, palette, files } = await layoutPanel();
  await click("accent-teal");
  const mine = files["/app/themes/kumi-light-accent.json"] = '{"mine": true}', written = io.writeTextFile, told = [];
  io.notify = notice => told.push(notice);
  io.writeTextFile = async (path, ...rest) => { if (path.includes("/backups/")) throw new Error("read-only"); return written(path, ...rest); };
  assert.deepEqual(await click("accent-red"), []);
  assert.equal(files["/app/themes/kumi-light-accent.json"], mine);
  assert.match(told[0].body, /backup/);
  io.writeTextFile = written;
  assert.deepEqual(await click("accent-red"), ["kumi-light-accent"]);
  assert.ok(palette("kumi-light-accent").colors.accent);
  const kept = Object.keys(files).filter(path => path.startsWith("/app/kumi/backups/"));
  assert.deepEqual(kept.map(path => files[path]), [mine]);
  assert.equal(told.length, 1);
  io.notify = undefined;
});

const accentsOf = tree => tree.map(n => n.props?.id ?? "").filter(id => id.startsWith("accent-"));

test("both palette rows have three equal cards and preview each family's accent before generation", async () => {
  const { render, get, values, files, palettes } = await layoutPanel();
  const rows = render().filter(n => n.kids?.some(k => k.props?.id?.startsWith("theme-")));
  const ids = ["dark", "catppuccin", "light"];
  assert.deepEqual(rows.map(row => row.kids.map(k => k.props.id)), [
    ids.map(id => "theme-kumi-" + id), ids.map(id => "theme-kumi-glass-" + id),
  ]);
  assert.ok(rows.every(row => row.kids.every(card => card.calls.includes("flex_1") && card.props.min_w === 0)));
  const backgrounds = id => nodes(get("theme-" + id)).map(n => n.props?.bg);
  assert.ok(backgrounds(GLASS_CAT).includes("#1e1e2ed1"));
  assert.ok(backgrounds(GLASS_CAT).includes("#181825c7"));
  assert.ok(backgrounds(GLASS_CAT).includes(mocha.colors.accent));
  assert.ok(render().some(n => n.props?.tooltip === "Blur depends on your compositor"));
  for (const name of ["kumi-catppuccin", GLASS_CAT]) {
    files[`/app/themes/${name}.json`] = JSON.stringify({ colors: { accent: "#000000" } });
    palettes.push(name);
  }
  values["kumi.accent"] = "peach";
  values["kumi.accent.dark"] = "teal";
  for (const name of ["kumi-catppuccin", GLASS_CAT]) {
    assert.ok(backgrounds(name).includes("#fab387"));
    assert.ok(!backgrounds(name).includes("#000000"));
  }
  for (const name of ["kumi-dark", "kumi-glass-dark"]) assert.ok(backgrounds(name).includes("#94e2d5"), name);
  assert.ok(!backgrounds("kumi-light").includes("#94e2d5"));
});

test("one accent row, for the shown theme's family: Dark and Light also offer their own accent, first", async () => {
  const { click, render, get } = await layoutPanel();
  const mochaNames = Object.keys(MOCHA).map(name => "accent-" + name);
  for (const [card, own] of [["kumi-light", true], ["kumi-dark", true], ["kumi-catppuccin", false],
    ["kumi-glass-dark", true], [GLASS_CAT, false], ["kumi-glass-light", true]]) {
    await click("theme-" + card);
    const tree = render();
    assert.equal(tree.filter(n => n === "ACCENT").length, 1, card);
    assert.deepEqual(accentsOf(tree), own ? ["accent-theme", ...mochaNames] : mochaNames, card);
    // It never moves: under both rows of cards, whichever is picked.
    const order = tree.map(n => n.props?.id ?? "");
    assert.ok(order.indexOf("accent-lavender") > order.indexOf("theme-kumi-glass-light"), card);
    assert.equal(get(own ? "accent-theme" : "accent-lavender").props.border_color, t.foreground, `${card}: nobody's look changes`);
  }
});

test("the accent row says what is on screen, even when Herdr's theme menu picked the plain theme", async () => {
  const { click, get, layouts } = await layoutPanel();
  await click("accent-teal");
  assert.equal(get("accent-teal").props.border_color, t.foreground);
  layouts["herdr-kumi"].light = "kumi-light";
  assert.equal(get("accent-theme").props.border_color, t.foreground);
  assert.notEqual(get("accent-teal").props.border_color, t.foreground);
  assert.deepEqual(await click("theme-kumi-light"), ["kumi-light-accent"], "its card brings the remembered one back");
});

test("a theme that isn't Kumi's has no accent row", async () => {
  const { render, layouts } = await layoutPanel();
  layouts["herdr-kumi"].light = "noctalia-light";
  assert.deepEqual(accentsOf(render()), []);
});

test("Dark and Light remember an accent each, shared by their Glass twin, under names of their own", async () => {
  const { click, palette, values, files, get } = await layoutPanel();
  const shipped = Object.fromEntries(Object.entries(files).filter(([path]) => path.includes("/install/")));
  assert.deepEqual(await click("accent-teal"), ["kumi-light-accent"]);
  assert.deepEqual([values["kumi.accent.light"], values["kumi.accent.dark"], values["kumi.accent"]], ["teal", undefined, undefined]);
  const light = JSON.parse(files["/app/mods/kumi-tabs/install/themes/kumi-light.json"]);
  const worn = palette("kumi-light-accent").colors;
  assert.deepEqual({ ...worn, accent: 0, accent_foreground: 0 }, { ...light.colors, accent: 0, accent_foreground: 0 }, "states included");
  assert.notEqual(worn.accent, light.colors.accent);
  assert.equal(get("theme-kumi-light").props.border_color, t.accent, "its card stays the chosen one");
  assert.deepEqual(await click("theme-kumi-glass-light"), ["herdr-kumi-glass", "kumi-glass-dark", "kumi-glass-light-accent"]);
  assert.deepEqual(await click("theme-kumi-glass-dark"), ["kumi-glass-dark", "kumi-glass-light-accent"]);
  assert.deepEqual(await click("accent-mauve"), ["kumi-glass-dark-accent", "kumi-glass-light-accent"]);
  assert.equal(palette("kumi-glass-dark-accent").colors.accent, MOCHA.mauve);
  assert.deepEqual(await click("theme-kumi-dark"), ["herdr-kumi", "kumi-dark-accent"]);
  assert.equal(palette("kumi-dark-accent").colors.accent, MOCHA.mauve);
  // Back to the theme's own: the shipped theme itself, never written through.
  assert.deepEqual(await click("accent-theme"), ["kumi-dark"]);
  assert.equal(values["kumi.accent.dark"], "theme");
  for (const [path, text] of Object.entries(shipped)) assert.equal(files[path], text, path);
  for (const name of ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light", "catppuccin-mocha"]) {
    assert.equal(files[`/app/themes/${name}.json`], undefined, name);
  }
});

test("an accent, a Glass opacity and Follow system combine", async () => {
  const { click, get, palette, values } = await layoutPanel({ opacity: 57 });
  values["kumi.accent.dark"] = "red";
  assert.deepEqual(await click("theme-kumi-glass-dark"), ["herdr-kumi-glass", "kumi-glass-dark-accent-57", "kumi-glass-light-57"]);
  assert.equal(io.settings().theme, "kumi-glass-dark-accent-57");
  assert.ok(get("glass-opacity-custom"));
  assert.ok(palette("kumi-glass-dark-accent-57").colors.chrome.endsWith("91"));
  assert.equal(palette("kumi-glass-dark-accent-57").colors.accent, MOCHA.red);
  await click("layout-follow");
  assert.ok(nodes(get("theme-kumi-glass-dark")).includes("NIGHT"));
  assert.ok(nodes(get("theme-kumi-glass-light")).includes("DAY"));
  assert.deepEqual(await click("glass-opacity-default"), ["kumi-glass-dark-accent", "kumi-glass-light"]);
  assert.deepEqual(await click("accent-theme"), ["kumi-glass-dark", "kumi-glass-light"]);
});

test("Catppuccin clicks share one accent but apply it only to the selected layout", async () => {
  const { click, get, palette, values } = await layoutPanel();
  assert.deepEqual(await click("theme-" + GLASS_CAT), ["herdr-kumi-glass", GLASS_CAT, "kumi-glass-light"]);
  assert.equal(get("theme-" + GLASS_CAT).props.border_color, t.accent);
  assert.ok(get("glass-opacity-custom"));
  assert.equal(palette(GLASS_CAT).colors.accent, "#b4befe");
  assert.deepEqual(palette(GLASS_CAT).ansi, mocha.ansi);
  assert.equal(palette(GLASS_CAT).colors.chrome, "#181825c7");
  assert.deepEqual(await click("accent-green"), [GLASS_CAT, "kumi-glass-light"]);
  assert.equal(values["kumi.accent"], "green");
  assert.equal(palette(GLASS_CAT).colors.accent, "#a6e3a1");
  assert.deepEqual(await click("theme-kumi-catppuccin"), ["herdr-kumi", "kumi-catppuccin"]);
  assert.equal(palette("kumi-catppuccin").colors.accent, "#a6e3a1");
  assert.equal(get("glass-opacity-custom"), undefined);
  assert.deepEqual(await click("accent-rosewater"), ["kumi-catppuccin"]);
  assert.deepEqual(palette("kumi-catppuccin"), { ...mocha, colors: { ...mocha.colors, accent: "#f5e0dc" } });
  await click("theme-" + GLASS_CAT);
  assert.equal(palette(GLASS_CAT).colors.accent, "#f5e0dc");
});

test("Light, opacity and Follow system preserve exactly one Glass night, even with a suffix", async () => {
  const { click, render, get, palette, values } = await layoutPanel({ opacity: 57 });
  for (const night of [GLASS_CAT, "kumi-glass-dark"]) {
    const pair = suffix => [night + suffix, "kumi-glass-light" + suffix];
    values["kumi.glassOpacity"] = 57;
    const switching = values.layout !== "herdr-kumi-glass";
    const expected = switching ? ["herdr-kumi-glass", ...pair("-57")] : pair("-57");
    assert.deepEqual(await click("theme-" + night), expected);
    assert.equal(io.settings().theme, night + "-57");
    if (night === GLASS_CAT) {
      assert.deepEqual(await click("accent-red"), pair("-57"));
      assert.equal(palette(night + "-57").colors.accent, "#f38ba8");
    }
    assert.deepEqual(await click("theme-kumi-glass-light"), pair("-57"));
    assert.equal(io.settings().theme, "kumi-glass-light-57");
    assert.equal(get("accent-theme").props.border_color, t.foreground, "Light keeps its own accent");
    values["kumi.glassOpacity"] = null;
    assert.equal(get("theme-kumi-glass-light").props.border_color, t.accent);
    render().find(n => n.kind === "input").arg.set_value("0");
    assert.deepEqual(await click("glass-opacity-custom"), pair("-0"));
    assert.equal(values["kumi.glassOpacity"], 0);
    for (const name of pair("-0")) assert.ok(palette(name).colors.chrome.endsWith("00"));
    await click("layout-follow");
    assert.equal(io.settings().theme, night + "-0");
    assert.ok(nodes(get("theme-" + night)).includes("NIGHT"));
    assert.ok(nodes(get("theme-kumi-glass-light")).includes("DAY"));
    const cards = render().filter(n => n.props?.id?.startsWith("theme-"));
    assert.deepEqual(cards.filter(card => nodes(card).includes("NIGHT")).map(card => card.props.id), ["theme-" + night]);
    assert.deepEqual(await click("glass-opacity-default"), pair(""));
    await click("layout-follow");
  }
});

test("macOS and Windows generate Glass Catppuccin at default opacity and respect Follow system", async () => {
  for (const platform of ["macos", "windows"]) {
    const { click, get, palette, files, render } = await layoutPanel({ platform, appearance: null, opacity: 0 });
    assert.deepEqual(await click("theme-" + GLASS_CAT), ["herdr-kumi-glass", GLASS_CAT, "kumi-glass-light"]);
    assert.equal(palette(GLASS_CAT).colors.background, "#1e1e2ed1");
    assert.equal(get("glass-opacity-custom"), undefined);
    assert.ok(get("accent-lavender"));
    assert.ok(nodes(get("theme-" + GLASS_CAT)).includes("NIGHT"));
    const note = platform === "macos" ? "Desktop shows through, blurred" : "Blur depends on your compositor";
    assert.ok(render().some(n => n.props?.tooltip === note));
    assert.deepEqual(await click("accent-sky"), [GLASS_CAT, "kumi-glass-light"]);
    assert.equal(palette(GLASS_CAT).colors.accent, "#89dceb");
    assert.equal(JSON.parse(files["/app/settings.json"]).appearance, null);
  }
});

test("a density change moves the widths still at their default, and leaves a person's own", async () => {
  const { click } = await layoutPanel();
  const run = io.run, resized = [];
  io.run = (command, args) => (command === "layout.resize" ? resized.push([args.id, args.px]) : run(command, args));
  const tree = (side, panel) => ({ id: "root", options: { density: {} }, children: [
    { id: "sidebar", size: { px: side } }, { id: "panel", hidden: true, size: { px: panel } }] });
  const option = async (from, to, layout) => {
    io.options = { density: from };
    io.layout = () => layout;
    await click(`opt-density-${to}`);
    return resized.splice(0);
  };
  assert.deepEqual(await option("normal", "compact", tree(268, 368)), [["sidebar", 236], ["panel", 300]]);
  assert.deepEqual(await option("compact", "normal", tree(236, 300)), [["sidebar", 268], ["panel", 368]]);
  assert.deepEqual(await option("normal", "compact", tree(300, 420)), []);
  assert.deepEqual(await option("normal", "compact", tree(44, 368)), [["panel", 300]], "a folded sidebar stays folded");
  const width = JSON.stringify(["sidebar.width", io.shared("layout")]);
  io.setShared(width, 268);
  await option("normal", "compact", tree(44, 368));
  assert.equal(io.shared(width), 236, "a folded sidebar reopens at the new density's width");
  io.setShared(width, 310);
  await option("compact", "normal", tree(44, 300));
  assert.equal(io.shared(width), 310, "a person's own width is kept");

  io.options = { density: "compact" };
  io.layout = () => tree(268, 368);
  resized.length = 0;
  await click(`theme-kumi-glass-dark`);
  assert.deepEqual(resized, [["sidebar", 236], ["panel", 300]], "the layout switched to follows the density");
  io.run = run;
});
