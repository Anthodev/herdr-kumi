// Spaces render performance: one draw reads spaces(), panes() and machines() once each, however
// many rows and machine sections it builds; event handlers still re-read fresh data, and a
// machines refresh that changes nothing does not notify. GPUI builders are recording stubs.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const BUILDER = `
  const makeNode = (kind, arg) => {
    const node = { kind, arg, props: {}, kids: [], drawn: [] };
    const proxy = new Proxy(node, {
      get(t, p) {
        if (typeof p === "symbol") return undefined;
        if (p in t) return t[p];
        return (...a) => {
          if (p === "child" || p === "trigger" || p === "content") t.kids.push(a[0]);
          else if (p === "children") t.kids.push(...a[0]);
          else if (p === "when") { if (a[0]) a[1](proxy); }
          else {
            t.props[p] = a.length === 1 ? a[0] : a;
            if (p !== "id") t.drawn.push(...a.filter((x) => typeof x === "string"));
          }
          return proxy;
        };
      },
    });
    return proxy;
  };
`;
const gpuiKit = moduleUrl(`
  ${BUILDER}
  const path = {};
  for (const k of ["move_to", "line_to", "close", "add_polygon"]) path[k] = () => path;
  path.build = () => null;
  export class View {}
  export const Background = { linear_gradient: (...args) => args, pattern_slash: (...args) => args };
  export const PathBuilder = { fill: () => path };
  export const div = () => makeNode("div");
  export const svg = (src) => makeNode("svg", src);
  export const image = (src) => makeNode("image", src);
  globalThis.window = { paint_path: div };
`);
const gpuiBase = moduleUrl(`
  ${BUILDER}
  export const HoverCard = { new: () => makeNode("hover_card") };
  export const ScrollHandle = { new: () => ({ scroll_to_item() {}, offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 0, height: 0 }) }) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
`);
const herdr = moduleUrl(`export const io = {}; ${"agents appHome checking closeOverlay exec focused hc home layout layoutOptions machines openOverlay panes props readTextFile run setAgentOrder setShared settings shared spaces terminals theme watchFolder window".split(" ").map((n) => `export const ${n} = (...a) => io.${n}?.(...a);`).join("\n")}`);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase }[specifier]
      ? { url: { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase }[specifier], shortCircuit: true }
      : next(specifier, context);
  },
});
const { default: Spaces } = await import("../mods/kumi-spaces/main.js").finally(() => hooks.deregister());
const { FrontRow } = await import("../mods/kumi-spaces/front-row.js");
const { io } = await import(herdr);

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };

const HOME = "/home/me";
const claude = { key: "claude", name: "Claude", agent: true }, bash = { key: "bash", name: "bash", shell: true };
const COLORS = Object.fromEntries("ansi1 ansi2 ansi3 ansi4 ansi5 ansi6 accent accent_foreground background blocked border canvas chrome dim done foreground hover idle input muted popover raised selected solid_foreground unknown working".split(" ").map((k) => [k, "#101010"]));

const tab = (id, active = false) => ({ id, index: 1, name: "1", named: false, active });
const space = (id, name, machine, active, tabId, folder) => ({ id, name, machine, active, folder, tabs: [tab(tabId, active)] });
const pane = (id, tabId, terminal, more) => ({ pane: id, tab: tabId, terminal, focused: false, name: null, ...more });
const keyOf = (machine, folder) => JSON.stringify([machine, folder]);

let data, counts, sharedMap, ran, hcImpl, isChecking;
function stage({ spacesList, panesList, machinesApi = [], agentsList = [], options = {}, side = 300 }) {
  data = { spaces: spacesList, panes: panesList, machinesApi };
  counts = { spaces: 0, panes: 0, machines: 0 };
  sharedMap = { "space.colors": Object.fromEntries(spacesList.map((s, i) => [s.id, ["ansi6", "ansi3", "ansi4", "ansi5"][i % 4]])) };
  ran = [];
  isChecking = false;
  Object.assign(io, {
    agents: () => agentsList, terminals: () => [],
    spaces: () => { counts.spaces++; return data.spaces; },
    panes: () => { counts.panes++; return data.panes; },
    machines: () => { counts.machines++; return data.machinesApi; },
    home: () => HOME, checking: () => isChecking,
    layout: () => ({ id: "sidebar", size: { px: side } }), layoutOptions: () => options, props: () => ({}),
    settings: () => ({ font_family: "mono" }), theme: () => COLORS, window: () => ({ platform: "linux", active: true }),
    shared: (k) => sharedMap[k], setShared: (k, v) => { sharedMap[k] = v; }, setAgentOrder: () => {},
    run: (...a) => ran.push(a), openOverlay: (o) => ran.push(["overlay", o]),
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
    hc: (...a) => hcImpl(...a),
  });
  return counts;
}

function spacesView(more = {}) {
  return Object.assign(Object.create(Spaces.prototype), {
    git: {}, shown: new Set(), first: new Set(), born: {}, start: Date.now(), docs: {}, folded: new Set(),
    pressed: null, over: null, shut: new Set(), machines: [], procKids: [],
    reconnecting: {}, scroll: { scroll_to_item() {} },
    frontRow: Object.assign(new FrontRow(null, () => 0), { follow() {} }),
    noteHeights: {}, quiet: false, left: true, foldable: new Set(), width: 0, hotHead: null,
    subsFolded: new Set(), titles: {}, where: {}, sessionMemo: {}, peek: null, ...more,
  });
}

const flat = (n) => {
  if (n === null || typeof n !== "object") return [n];
  return [n, ...(n.kids ?? []).flatMap(flat)];
};
const nodes = (root) => flat(root).filter((n) => n && typeof n === "object");
const ids = (root) => nodes(root).map((n) => n.props.id).filter(Boolean);
const texts = (root) => [...flat(root).filter((x) => typeof x === "string"), ...nodes(root).flatMap((n) => n.drawn)];
const byId = (root, id) => nodes(root).find((n) => n.props.id === id);

const shownAll = (list) => new Set(list.map((s) => s.id));

test("one local draw reads spaces, panes and machines once each", () => {
  const list = [
    space("s1", "api", null, true, "c1", `${HOME}/proj`),
    space("s2", "plain", null, false, "c2", `${HOME}/other`),
  ];
  stage({
    spacesList: list,
    panesList: [
      pane("p1", "c1", "t1", { cwd: `${HOME}/proj`, branch: "main", program: claude, status: "working", title: "agent", focused: true }),
      pane("p2", "c2", "t2", { cwd: `${HOME}/other`, program: bash }),
    ],
    agentsList: [{ address: "t1", pane: "p1", tab: "c1", space: "s1", status: "working", program: claude }],
  });
  const git = { [keyOf(null, `${HOME}/proj`)]: { name: "proj", branch: "feat/x", ahead: 1, behind: 0, dirty: 2, repo: "r1" } };
  const view = spacesView({ git, shown: shownAll(list) });
  const root = view.render({});
  assert.deepEqual(counts, { spaces: 1, panes: 1, machines: 1 }, `getter calls in one render: ${JSON.stringify(counts)}`);
  assert.ok(ids(root).includes("space-s1") && ids(root).includes("space-s2"), ids(root).join(","));
  assert.ok(ids(root).includes("pane-p1"), "the agent pane is listed under its space");
  assert.ok(texts(root).includes("↑1 ±2"), "git counters still show");
});

test("remote sections, empty and loading machines draw from the same one-read snapshot", () => {
  const list = [
    space("s1", "api", null, true, "c1", `${HOME}/proj`),
    space("s2", "remote-a", "host-a", false, "c2", "/srv/a"),
    space("s3", "remote-b", "host-b", false, "c3", "/srv/b"),
  ];
  const hcMachines = ["host-a", "host-b", "host-c", "host-d", "host-e", "host-f"]
    .map((name) => ({ name, state: name === "host-f" ? "needs_login" : "connected" }));
  stage({
    spacesList: list,
    panesList: [
      pane("p1", "c1", "t1", { cwd: `${HOME}/proj`, program: claude, status: "working", focused: true }),
      pane("p2", "c2", "host-a/t2", { cwd: "/srv/a", program: claude, status: "done" }),
      pane("p3", "c3", "host-b/t3", { cwd: "/srv/b", program: bash }),
    ],
    machinesApi: [
      ...["host-a", "host-b", "host-c", "host-d"].map((name) => ({ name, layout: "ready" })),
      { name: "host-e", layout: "loading" },
    ],
    agentsList: [
      { address: "t1", pane: "p1", tab: "c1", space: "s1", status: "working", program: claude },
      { address: "host-a/t2", pane: "p2", tab: "c2", space: "s2", status: "done", program: claude },
    ],
  });
  const view = spacesView({
    machines: hcMachines, shown: shownAll(list), folded: new Set(["host-b"]),
    git: { [keyOf(null, `${HOME}/proj`)]: { name: "proj", branch: "main", ahead: 0, behind: 0, dirty: 0, repo: "r1" } },
  });
  const root = view.render({});
  assert.deepEqual(counts, { spaces: 1, panes: 1, machines: 1 }, `getter calls in one render: ${JSON.stringify(counts)}`);
  const drawn = ids(root);
  const at = (id) => drawn.indexOf(id);
  for (const id of ["machine-local", "machine-host-a", "machine-host-b", "machine-host-c", "machine-host-d", "machine-host-e", "machine-host-f"])
    assert.ok(drawn.includes(id), `${id} header drawn (${drawn.join(",")})`);
  assert.ok(at("space-s1") < at("machine-host-a") && at("machine-host-a") < at("space-s2"), "local first, then its remote space under its header");
  assert.ok(!drawn.includes("space-s3"), "folded host-b keeps its space hidden");
  assert.ok(drawn.includes("machine-loading-host-e"), "a still-loading machine shows its loading row");
  assert.ok(texts(root).includes("New space there"), "an empty connected machine offers a new space");
  assert.ok(texts(root).some((x) => x.includes("hc machine login host-f")), "a login machine keeps its note");

  // Same snapshot discipline on the rail.
  stage({ spacesList: list, panesList: data.panes, machinesApi: data.machinesApi, side: 44 });
  const rail = spacesView({ machines: hcMachines, shown: shownAll(list), folded: new Set(["host-b"]) });
  rail.render({});
  assert.deepEqual(counts, { spaces: 1, panes: 1, machines: 1 }, `rail getter calls: ${JSON.stringify(counts)}`);
});

test("a local list still coming shows its loading row from the snapshot", () => {
  const list = [space("s1", "api", null, true, "c1", `${HOME}/proj`)];
  stage({
    spacesList: list,
    panesList: [pane("p1", "c1", "t1", { cwd: `${HOME}/proj`, program: bash })],
  });
  const view = spacesView({ git: {}, shown: new Set(), start: Date.now() });
  const root = view.render({});
  assert.deepEqual(counts, { spaces: 1, panes: 1, machines: 1 }, `getter calls in one render: ${JSON.stringify(counts)}`);
  assert.ok(ids(root).includes("machine-loading-local"), ids(root).join(","));
  assert.ok(texts(root).includes("Loading…"));
});

test("refreshMachines notifies only when the machine list actually changes", async () => {
  stage({ spacesList: [], panesList: [] });
  const view = spacesView({ machines: [{ name: "a", state: "connected" }] });
  let pending = [], notifies = 0;
  const cx = { spawn: (fn) => pending.push(fn), notify: () => { notifies++; } };
  const run = async () => { view.refreshMachines(cx); const fn = pending.shift(); if (fn) await fn(cx); };

  hcImpl = async () => ({ code: 0, stdout: JSON.stringify({ machines: [{ name: "a", state: "connected" }] }) });
  await run();
  assert.equal(notifies, 0, "equal data: no notify");
  assert.deepEqual(view.machines, [{ name: "a", state: "connected" }]);

  hcImpl = async () => ({ code: 0, stdout: JSON.stringify({ machines: [{ name: "a", state: "connected" }, { name: "b", state: "connected" }] }) });
  await run();
  assert.equal(notifies, 1, "changed data: one notify");
  assert.deepEqual(view.machines.map((m) => m.name), ["a", "b"]);

  await run();
  assert.equal(notifies, 1, "the same answer again: still no notify");

  hcImpl = async () => ({ code: 1, stdout: "", stderr: "hc down" });
  await run();
  assert.equal(notifies, 1, "a failed look changes nothing and stays quiet");
  assert.deepEqual(view.machines.map((m) => m.name), ["a", "b"]);

  hcImpl = async () => { throw new Error("hc gone"); };
  await run();
  assert.equal(notifies, 1, "a thrown look changes nothing and stays quiet");

  // An empty first answer equals the empty start: nothing to announce.
  view.machines = [];
  hcImpl = async () => ({ code: 0, stdout: JSON.stringify({ machines: [] }) });
  await run();
  assert.equal(notifies, 1);

  // Under `herdr-app check` it never spawns at all.
  isChecking = true;
  hcImpl = async () => { throw new Error("must not run"); };
  await run();
  assert.equal(pending.length, 0);
  assert.equal(notifies, 1);
});

test("drag and fold events re-read fresh spaces instead of the render snapshot", () => {
  const list = [
    space("s1", "api", null, true, "c1", `${HOME}/proj`),
    space("s2", "plain", null, false, "c2", `${HOME}/other`),
  ];
  stage({
    spacesList: list,
    panesList: [
      pane("p1", "c1", "t1", { cwd: `${HOME}/proj`, program: claude, status: "working", focused: true }),
      pane("p2", "c2", "t2", { cwd: `${HOME}/other`, program: bash }),
    ],
  });
  const view = spacesView({ shown: shownAll(list) });
  const root = view.render({});
  assert.deepEqual(counts, { spaces: 1, panes: 1, machines: 1 }, `getter calls in one render: ${JSON.stringify(counts)}`);

  // The pressed space moves to another machine after the draw: the move handler must see that.
  data.spaces = [space("s1", "api", "host-a", true, "c1", `${HOME}/proj`), list[1]];
  view.pressed = "s1";
  view.over = "s1";
  let notifies = 0;
  const row = byId(root, "space-s2");
  assert.ok(row?.props?.on_mouse_move, "s2 row carries the drag move handler");
  counts.spaces = 0;
  row.props.on_mouse_move({}, { notify: () => { notifies++; } });
  assert.equal(view.over, null, "over the local row no longer counts once s1 is remote");
  assert.equal(notifies, 1);
  assert.equal(counts.spaces, 1, "the event read spaces() again");

  // Folding prunes against the live list, not the drawn one.
  data.spaces = [list[1]];
  view.shut = new Set(["s1", "s2"]);
  const kept = [];
  globalThis.localStorage = { getItem: () => null, setItem: (k, v) => kept.push([k, v]) };
  view.keepShut({ notify: () => {} });
  assert.deepEqual(kept, [["spaces.shut", JSON.stringify(["s2"])]]);
});
