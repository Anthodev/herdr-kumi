// Parent navigation and two-click Kill in kumi-subagent's floating window, over a fake Herdr
// that records run/closeOverlay/notify instead of a live session.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "gpui-kit": stub(`
    function make() {
      const node = { kids: [], handlers: {}, backgrounds: [] };
      const api = new Proxy(node, {
        get(target, key) {
          if (key in target) return target[key];
          if (typeof key !== "string") return undefined;
          return (...args) => {
            if (key === "id") target.id = args[0];
            if (key === "tooltip") target.tip = args[0];
            if (key === "bg") target.backgrounds.push(args[0]);
            if (key === "child") target.kids.push(args[0]);
            if (key === "children" && Array.isArray(args[0])) target.kids.push(...args[0]);
            if (key === "on_click") target.handlers.click = args[0];
            if (key === "on_mouse_down") target.handlers.mouseDown = args[0];
            if (key === "when" && args[0]) args[1](api);
            return api;
          };
        },
      });
      return api;
    }
    export const div = make, image = make;
    export function svg(path) { const icon = make(); icon.icon = path; return icon; }
    export const PathBuilder = { fill: make };
    export const Background = { linear_gradient() {}, pattern_slash() {} };
    globalThis.window = { paint_path: make };
    export class View {}
  `),
  "gpui-base": stub(`
    export { div as h_flex, div as v_flex } from "gpui-kit";
    export const ScrollHandle = { new: () => ({ scroll_to_item() {}, release() {} }) };
  `),
  herdr: stub(`
    export const state = {
      props: {}, theme: {}, panes: [], spaces: [], agents: [], terminals: [],
      runs: [], closes: [], notifies: [], shared: {},
    };
    export const props = () => state.props;
    export const theme = () => state.theme;
    export const checking = () => true;
    export const settings = () => ({ font_family: "monospace", theme: "dark" });
    export const layoutOptions = () => ({});
    export const window = () => null;
    export const home = () => "/home/test";
    export const focused = () => state.focus;
    export const run = (name, args) => {
      if (state.refuse === name) throw Error("unavailable");
      state.runs.push([name, args ?? null]);
      return null;
    };
    export const closeOverlay = (id) => { state.closes.push(id); return null; };
    export const notify = (n) => { state.notifies.push(n); return null; };
    export const panes = () => state.panes;
    export const spaces = () => state.spaces;
    export const agents = () => state.agents;
    export const terminals = () => state.terminals;
    export const shared = (k) => state.shared[k] ?? null;
    export const setShared = (k, v) => { state.shared[k] = v; };
    export const exec = async () => null;
    export const watchFolder = async () => null;
    export const readTextFile = async (path) => state.files.get(path) ?? null;
    export const writeTextFile = async (path, data, expected) => {
      if (state.beforeWrite) await state.beforeWrite(data);
      if (!expected || expected !== state.files.get(path)) throw Error("stale");
      state.writes.push({ path, data, expected });
      state.files.set(path, data);
    };
    export const openOverlay = () => "overlay";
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

const C = "#112233";
const THEME = Object.fromEntries(
  ["background", "popover", "chrome", "surface", "hover", "raised", "border", "foreground", "muted",
    "dim", "accent", "accent_foreground", "solid", "solid_foreground", "blocked", "working", "done",
    "idle", "selected", "canvas", "input"].map((k) => [k, k === "canvas" ? "#09090b" : C]),
);

function fakeCx() {
  return {
    timers: [],
    jobs: /** @type {Promise<void>[]} */ ([]),
    spawn(fn) { this.jobs.push(fn(this)); },
    async drain() { while (this.jobs.length) await this.jobs.shift(); },
    focus_handle: () => ({ focus() {} }),
    notify() { this.notified = (this.notified ?? 0) + 1; },
    stop_propagation() {},
    timer: {
      after(ms, fn) {
        const h = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } };
        this.timers ??= [];
        return h;
      },
      every: () => ({ cancel() {} }),
    },
  };
}

function makeView(props, world = {}) {
  state.props = props;
  state.theme = THEME;
  state.runs = [];
  state.focus = null;
  state.refuse = null;
  state.closes = [];
  state.notifies = [];
  state.panes = world.panes ?? [];
  state.spaces = world.spaces ?? [];
  state.agents = world.agents ?? [];
  state.terminals = world.terminals ?? [];
  state.shared = {};
  state.files = new Map();
  state.writes = [];
  state.beforeWrite = null;
  const view = new Subagent();
  const cx = fakeCx();
  cx.timer.after = (ms, fn) => {
    const h = { ms, fn, cancelled: false, cancel() { this.cancelled = true; } };
    cx.timers.push(h);
    return h;
  };
  view.init({}, cx);
  return { view, cx };
}

const FLOAT = { overlay: "win-1", address: "t-sub", root: "t-parent", name: "Scout", status: "working" };

const PARENT_WORLD = {
  panes: [
    { pane: "p-parent", terminal: "t-parent", tab: "tab-parent" },
    { pane: "p-other", terminal: "t-other", tab: "tab-other" },
  ],
  spaces: [
    { id: "sp-other", active: true, tabs: [{ id: "tab-other", active: true }] },
    { id: "sp-parent", active: false, tabs: [{ id: "tab-parent", active: false }] },
  ],
  agents: [{ address: "t-parent", pane: "p-parent", tab: "tab-parent", space: "sp-parent", status: "working" }],
  terminals: [
    { address: "t-parent", state: "live" },
    { address: "t-sub", parent: "t-parent", state: "live" },
  ],
};

function walk(node, out = []) {
  if (!node || typeof node !== "object") return out;
  out.push(node);
  for (const kid of node.kids ?? []) walk(kid, out);
  return out;
}

function chip(root, text) {
  return walk(root).find((n) => (n.kids ?? []).some((k) => k === text)) ?? null;
}

function click(node, cx) {
  assert.ok(node?.handlers?.click, "chip has a click handler");
  node.handlers.click(null, cx);
}

const parentFocus = { pane: "p-parent", tab: "tab-parent", space: "sp-parent" };

function confirmFocus(cx, focus = parentFocus) {
  assert.deepEqual(state.closes, [], "run does not acknowledge the focus");
  state.focus = focus;
  cx.timers.at(-1).fn(cx);
}

test("Parent in another space shows its space and tab, focuses its pane, then closes the window", () => {
  const { view, cx } = makeView(FLOAT, PARENT_WORLD);
  view.goParent(cx);
  assert.deepEqual(state.runs, [
    ["space.select", { id: "sp-parent" }],
    ["tab.select", { id: "tab-parent" }],
    ["pane.focus", { pane: "p-parent" }],
  ]);
  confirmFocus(cx, { ...parentFocus, pane: "p-other" });
  confirmFocus(cx);
  assert.deepEqual(state.closes, ["win-1"]);
  assert.deepEqual(state.notifies, []);
});

test("Parent already shown only focuses its pane, then closes the window", () => {
  const world = structuredClone(PARENT_WORLD);
  world.spaces[0].active = false;
  world.spaces[1].active = true;
  world.spaces[1].tabs[0].active = true;
  const { view, cx } = makeView(FLOAT, world);
  view.goParent(cx);
  assert.deepEqual(state.runs, [["pane.focus", { pane: "p-parent" }]]);
  confirmFocus(cx);
  assert.deepEqual(state.closes, ["win-1"]);
});

test("Parent found through agents() when panes() has no record for its terminal", () => {
  const world = {
    panes: [{ pane: "p-agent", terminal: null, tab: "tab-agent" }],
    spaces: [{ id: "sp-a", active: false, tabs: [{ id: "tab-agent", active: false }] }],
    agents: [{ address: "t-parent", pane: "p-agent", tab: "tab-agent", space: "sp-a", status: "idle" }],
    terminals: [{ address: "t-parent", state: "live" }],
  };
  const { view, cx } = makeView(FLOAT, world);
  view.goParent(cx);
  assert.deepEqual(state.runs, [
    ["space.select", { id: "sp-a" }],
    ["tab.select", { id: "tab-agent" }],
    ["pane.focus", { pane: "p-agent" }],
  ]);
  confirmFocus(cx, { pane: "p-agent", tab: "tab-agent", space: "sp-a" });
  assert.deepEqual(state.closes, ["win-1"]);
});

test("A missing or unknown parent navigates nowhere and keeps the window open", () => {
  for (const props of [{ ...FLOAT, root: "t-gone" }, { ...FLOAT, root: null }]) {
    const { view, cx } = makeView(props, { terminals: [{ address: "t-sub", parent: "t-parent", state: "live" }] });
    view.goParent(cx);
    assert.deepEqual(state.runs, []);
    assert.deepEqual(state.closes, []);
    assert.equal(state.notifies.length, 1);
    assert.equal(state.notifies[0].level, "warning");
  }
});

test("Parent requires a current pane in a known tab, even for a live terminal", () => {
  for (const change of [{ panes: [] }, { spaces: [] }, { panes: [PARENT_WORLD.panes[1]] }]) {
    const { view, cx } = makeView(FLOAT, { ...PARENT_WORLD, ...change });
    const button = chip(view.render(), "PARENT");
    assert.equal(button.handlers.click, undefined);
    assert.match(button.tip, /pane/);
    view.goParent(cx);
    assert.deepEqual(state.runs, []);
    assert.deepEqual(state.closes, []);
    assert.equal(state.notifies.at(-1).level, "warning");
  }
});

test("Parent stays open on command refusal, timeout or lost pane", () => {
  for (const cause of ["refused", "timeout", "lost"]) {
    const { view, cx } = makeView(FLOAT, PARENT_WORLD);
    if (cause === "refused") state.refuse = "pane.focus";
    view.goParent(cx);
    if (cause === "lost") {
      state.panes = [];
      state.focus = parentFocus;
    }
    for (let i = 0; i < cx.timers.length && i < 12; i++) cx.timers[i].fn(cx);
    assert.deepEqual(state.closes, [], cause);
    assert.equal(state.notifies.length, 1, cause);
    assert.equal(state.notifies[0].level, "warning");
  }
});

test("Closing a view cancels pending Parent verification", () => {
  const { view, cx } = makeView(FLOAT, PARENT_WORLD);
  view.goParent(cx);
  view.close();
  assert.ok(cx.timers.at(-1).cancelled);
  confirmFocus(cx);
  assert.deepEqual(state.closes, []);
  assert.deepEqual(state.notifies, []);
});

test("In a tab, Parent focuses the parent pane without closing anything", () => {
  const { view, cx } = makeView({ address: "t-sub", root: "t-parent", name: "Scout", status: "working" }, PARENT_WORLD);
  view.goParent(cx);
  assert.deepEqual(state.runs.at(-1), ["pane.focus", { pane: "p-parent" }]);
  assert.deepEqual(state.closes, []);
});

test("Kill needs two clicks on the same sub-agent, then ends only its terminal", () => {
  const { view, cx } = makeView(FLOAT, PARENT_WORLD);
  view.requestKill(cx);
  assert.deepEqual(state.runs, [], "first click only arms");
  assert.ok(chip(view.render(), "KILL?"), "armed chip asks for confirmation");
  view.requestKill(cx);
  assert.deepEqual(state.runs, [["terminal.kill", { terminal: "t-sub" }]]);
  assert.equal(state.notifies.length, 1);
  assert.match(state.notifies[0].title, /^Stopping /);
  assert.notEqual(state.notifies[0].level, "success", "run() gives no acknowledgement to celebrate");
  assert.deepEqual(state.closes, [], "Kill does not close the window or touch the parent");
  assert.equal(chip(view.render(), "KILL?"), null, "confirmation is consumed");
});

test("A live terminal stays killable even when the stale view status already reads done", () => {
  // status follows the proc-kids snapshot, which real terminals are not part of.
  const { view, cx } = makeView({ ...FLOAT, status: "done" }, PARENT_WORLD);
  view.requestKill(cx);
  view.requestKill(cx);
  assert.deepEqual(state.runs, [["terminal.kill", { terminal: "t-sub" }]]);
});

test("An armed confirmation never carries to another sub-agent", () => {
  const world = {
    ...PARENT_WORLD,
    terminals: [
      { address: "t-parent", state: "live" },
      { address: "t-sub", parent: "t-parent", state: "live" },
      { address: "t-sub2", parent: "t-parent", state: "live" },
    ],
  };
  const a = makeView(FLOAT, world);
  a.view.requestKill(a.cx);
  const b = makeView({ ...FLOAT, address: "t-sub2", name: "Other" }, world);
  b.view.requestKill(b.cx);
  assert.deepEqual(state.runs, [], "arming one agent must not arm the next view");
  // Same instance showing another agent: its first click re-arms, it does not fire.
  a.view.address = "t-sub2";
  a.view.requestKill(a.cx);
  assert.deepEqual(state.runs, []);
});

test("Kill refuses synthetic, mismatched, self and unknown terminals", () => {
  const cases = [
    { props: { ...FLOAT, address: "proc:42" }, world: PARENT_WORLD },
    { props: { ...FLOAT, address: "pi:t-parent:abc123" }, world: PARENT_WORLD },
    { props: { ...FLOAT, address: "file:/tmp/agent-x.jsonl" }, world: PARENT_WORLD },
    { props: FLOAT, world: { ...PARENT_WORLD, terminals: [{ address: "t-sub", parent: "t-other", state: "live" }] } },
    { props: { ...FLOAT, address: "t-parent" }, world: PARENT_WORLD },
    { props: { ...FLOAT, root: null }, world: PARENT_WORLD },
    { props: FLOAT, world: { terminals: [{ address: "t-sub", state: "live" }] } },
    { props: FLOAT, world: { terminals: [{ address: "t-sub", parent: "t-parent" }] } },
    { props: FLOAT, world: { ...PARENT_WORLD, terminals: [] } },
    { props: { ...FLOAT, status: "done" }, world: { ...PARENT_WORLD, terminals: [] } },
    { props: FLOAT, world: { ...PARENT_WORLD, terminals: [{ address: "t-sub", parent: "t-parent", state: "finished" }] } },
  ];
  for (const { props, world } of cases) {
    const { view, cx } = makeView(props, world);
    const unavailable = chip(view.render(), "KILL");
    assert.equal(unavailable.handlers.click, undefined, props.address);
    assert.ok(unavailable.tip);
    assert.ok(unavailable.kids.some((k) => k.icon === "mods/workspace-chrome/x.svg"));
    view.requestKill(cx);
    view.requestKill(cx);
    assert.deepEqual(state.runs, [], `${props.address} must never be killed`);
    assert.ok(state.notifies.length >= 1, `${props.address} explains itself`);
  }
});

test("Kill rechecks child ownership and liveness at confirmation", () => {
  for (const change of [{ parent: null }, { parent: "another" }, { state: "finished" }, { state: undefined }]) {
    const { view, cx } = makeView(FLOAT, structuredClone(PARENT_WORLD));
    view.requestKill(cx);
    const confirm = chip(view.render(), "KILL?");
    Object.assign(state.terminals[1], change);
    click(confirm, cx);
    assert.deepEqual(state.runs, []);
    assert.equal(view.killArmedFor(), null);
    assert.equal(state.notifies.at(-1).level, "warning");
  }
});

test("The floating header's Parent and Kill chips drive the same actions", () => {
  const { view, cx } = makeView(FLOAT, PARENT_WORLD);
  let root = view.render();
  const kill = chip(root, "KILL");
  assert.ok(kill, "KILL chip is in the floating header");
  click(kill, cx);
  assert.deepEqual(state.runs, []);
  root = view.render();
  click(chip(root, "KILL?"), cx);
  assert.deepEqual(state.runs, [["terminal.kill", { terminal: "t-sub" }]]);

  const p = makeView(FLOAT, PARENT_WORLD);
  click(chip(p.view.render(), "PARENT"), p.cx);
  confirmFocus(p.cx);
  assert.deepEqual(state.runs.at(-1), ["pane.focus", { pane: "p-parent" }]);
  assert.deepEqual(state.closes, ["win-1"]);
});

test("Unsupported Kill is crossed and inert; unavailable Parent stays inert", () => {
  const { view } = makeView(
    { ...FLOAT, address: "proc:42", root: "t-gone" },
    { terminals: [{ address: "t-gone", state: "live" }] },
  );
  const root = view.render();
  assert.equal(chip(root, "PARENT").handlers.click, undefined, "a parked terminal has no pane");
  const kill = chip(root, "KILL");
  assert.ok(kill);
  assert.equal(kill.handlers.click, undefined);
  assert.equal(kill.handlers.mouseDown, undefined);
  assert.match(kill.tip, /No stop command/);
  const tab = makeView({ ...FLOAT, overlay: null }, PARENT_WORLD);
  assert.equal(chip(tab.view.render(), "KILL"), null);

  const gone = makeView({ ...FLOAT, address: "proc:42", root: "t-gone" }, {});
  const parent = chip(gone.view.render(), "PARENT");
  assert.ok(parent);
  assert.equal(parent.handlers.click, undefined, "a missing parent leaves Parent inert");
});

const piDir = "/home/test/.cache/herdr-roundup/context/pi";
const channel = "b".repeat(32);
const mailbox = `${piDir}/.stop-${channel}/request`;
const nonce = "a".repeat(32);

function receipt(data, result = "settled") {
  return JSON.stringify({ nonce: "c".repeat(32), reply: createHash("sha256").update(data).digest("hex"), result });
}

async function piView(id = "agent-1") {
  const kid = { ...FLOAT, address: `pi:t-parent:${id}`, tool: "pi", state: "live", output: `/tmp/sess-1/tasks/${id}.output` };
  const { view, cx } = makeView(kid, PARENT_WORLD);
  state.shared["kumi-spaces.procKids"] = [kid];
  const row = { id, output: kid.output, status: "working", stop: { channel, startedAt: 1234 } };
  const snapshot = { v: 1, terminal: "t-parent", session: "sess-1", subagents: [row] };
  const publish = () => state.files.set(`${piDir}/t-parent.json`, JSON.stringify(snapshot));
  publish();
  state.files.set(mailbox, JSON.stringify({ nonce }));
  const tick = async () => { view.tick(cx); await cx.drain(); };
  await tick();
  return { view, cx, tick, kid, row, publish, snapshot };
}

test("Pi Kill sends exactly one conditional write only on confirmation and waits for a settled receipt", async () => {
  const { view, cx, tick } = await piView();
  click(chip(view.render(), "KILL"), cx);
  await cx.drain();
  assert.deepEqual(state.writes, []);
  click(chip(view.render(), "KILL?"), cx);
  await cx.drain();
  assert.deepEqual(state.runs, []);
  assert.equal(state.writes.length, 1);
  const write = state.writes[0];
  assert.equal(write.path, mailbox);
  assert.equal(write.expected, JSON.stringify({ nonce }));
  const req = JSON.parse(write.data);
  assert.match(req.requestId, /^[a-f0-9]{32}$/);
  assert.deepEqual(req, { nonce, requestId: req.requestId, session: "sess-1", address: view.address, startedAt: 1234, at: req.at });
  assert.ok(Math.abs(Date.now() - req.at) < 4000);
  assert.equal(chip(view.render(), "KILL").handlers.click, undefined);
  assert.ok(!state.notifies.some((n) => n.level === "success"));
  state.shared["kumi-spaces.procKids"] = [];
  for (const mismatch of [{ requestId: nonce }, { address: view.address + "2" }, { nonce: channel }]) {
    state.files.set(mailbox, receipt(JSON.stringify({ ...req, ...mismatch })));
    await tick();
    assert.deepEqual(state.notifies, []);
  }
  state.files.set(mailbox, receipt(write.data));
  await tick();
  assert.equal(state.notifies.at(-1).level, "success");
});

test("Two Pi windows share one nonce but only the CAS winner can confirm a stop", async () => {
  const a = await piView();
  const b = await piView("agent-2");
  state.shared["kumi-spaces.procKids"].push(a.kid);
  b.snapshot.subagents.push(a.row);
  b.publish();

  const writing = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.beforeWrite = (data) => {
    if (JSON.parse(data).address !== a.view.address) return;
    writing.resolve(JSON.parse(data));
    return release.promise;
  };
  a.view.requestKill(a.cx);
  a.view.requestKill(a.cx);
  const delayed = a.cx.jobs.shift();
  const loser = await writing.promise;
  b.view.requestKill(b.cx);
  b.view.requestKill(b.cx);
  await b.cx.drain();
  const winner = JSON.parse(state.writes[0].data);
  assert.equal(winner.address, b.view.address);
  assert.equal(winner.nonce, loser.nonce);
  state.files.set(mailbox, receipt(state.writes[0].data));
  await a.tick();
  assert.deepEqual(state.notifies, [], "no acknowledgement before the write completes");
  await b.tick();
  release.resolve();
  await delayed;
  assert.notEqual(winner.requestId, loser.requestId);
  assert.equal(state.writes.length, 1);
  assert.deepEqual(state.notifies.map((n) => [n.level, n.body]), [
    ["success", b.view.address], ["warning", a.view.address],
  ]);
});

test("Pi Kill rejects missing, stale or changed capabilities between clicks", async () => {
  for (const change of [
    ({ row }) => { delete row.stop; },
    ({ row }) => { row.stop.startedAt++; },
    ({ row }) => { row.stop.channel = "../outside"; },
    ({ snapshot }) => { snapshot.session = "next"; },
    ({ snapshot }) => { snapshot.terminal = "another"; },
    () => { state.files.delete(mailbox); },
    () => { state.shared["kumi-spaces.procKids"] = []; },
  ]) {
    const fixture = await piView();
    const { view, cx, publish, tick } = fixture;
    view.requestKill(cx);
    change(fixture);
    publish();
    view.requestKill(cx);
    await cx.drain();
    assert.deepEqual(state.writes, []);
    assert.deepEqual(state.runs, []);
    assert.ok(!state.notifies.some((n) => n.level === "success"));
    await tick();
    assert.equal(chip(view.render(), "KILL?"), null);
  }
});

test("Pi Kill never announces success for a stale receipt, timeout or unsettled tree", async () => {
  for (const stale of [false, true]) {
    const { view, cx, tick } = await piView();
    view.requestKill(cx);
    view.requestKill(cx);
    await cx.drain();
    const legacy = JSON.stringify({ nonce: "d".repeat(32), reply: nonce, result: "settled" });
    state.files.set(mailbox, stale ? legacy : receipt(state.writes[0].data, "unconfirmed"));
    await tick();
    if (stale) {
      assert.deepEqual(state.notifies, []);
      cx.timers.at(-1).fn(cx);
    }
    assert.equal(state.notifies.at(-1).level, "warning");
    assert.match(state.notifies.at(-1).title, /not confirmed/);
  }
});
