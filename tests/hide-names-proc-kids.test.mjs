// The status bar counts a waiting destination from the live terminals and agents, and from
// kumi-spaces' pane-less helpers (shared "kumi-spaces.procKids"). That shared value outlives a
// restart: with the sidebar hidden at startup kumi-spaces never starts, so a stale blocked
// helper would count forever. Like kumi-tabs' keeper, the helpers are trusted only once the
// sidebar has shown in this run and kumi-spaces has had 12 s for its first looks; once started,
// they keep counting while the sidebar is hidden again. Live terminals/agents always count.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const moduleUrl = source => `data:text/javascript,${encodeURIComponent(source)}`;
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
  export const ScrollHandle = { new: () => ({}) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
`);
const HERDR = "agents focused appHome checking exec hc keys layout layoutOptions nextCommand notify openOverlay props readTextFile run setShared settings shared spaces terminals theme watchFolder window".split(" ");
const herdr = moduleUrl(`export const io = {}; ${HERDR.map((n) => `export const ${n} = (...a) => io.${n}?.(...a);`).join("\n")}`);
const modules = { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase };
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { default: Status } = await import("../mods/kumi-hide-names/main.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

let now = 1_000_000;
let sidebarHidden = true;
const clicks = [];
const store = {
  // Stale from before a restart: both helpers blocked, but only a2 depends on them alone.
  "kumi-spaces.procKids": [
    { address: "proc-a1", parent: "a1", root: "a1", state: "live", status: "blocked", status_ms: 15 },
    { address: "proc-a2", parent: "a2", root: "a2", state: "live", status: "blocked", status_ms: 20 },
  ],
};
Object.assign(io, {
  agents: () => [
    { address: "a1", status: "working", since: 5 },
    { address: "a2", status: "idle", since: 5 },
  ],
  // A live terminal (not a persisted helper) already waiting on a1: counted from the start.
  terminals: () => [{ address: "live-a1", parent: "a1", state: "live", status: "blocked", status_ms: 10 }],
  spaces: () => [{ id: "s1", active: true, branch: "main" }],
  focused: () => ({ terminal: clicks.at(-1)?.[1].terminal }),
  layout: () => ({ id: "root", children: [{ id: "sidebar", hidden: sidebarHidden }] }),
  layoutOptions: () => ({}),
  props: () => ({}),
  settings: () => ({ zoom: 1 }),
  theme: () => new Proxy({}, { get: () => "#808080" }),
  window: () => ({ platform: "linux" }),
  keys: () => [],
  checking: () => false,
  shared: k => store[k],
  setShared: () => {},
  run: (...a) => clicks.push(a),
});

const flat = n => (n === null || typeof n !== "object" ? [n] : [n, ...(n.kids ?? []).flatMap(flat)]);
const nodes = root => flat(root).filter(n => n && typeof n === "object");
const texts = root => [...flat(root).filter(x => typeof x === "string"), ...nodes(root).flatMap(n => n.drawn)];
const plateOf = root => nodes(root).find(n => n.props.id === "needs-you");
const countOf = root => {
  const plate = plateOf(root);
  assert.ok(plate, "the needs-you plate is drawn");
  return texts(plate).includes("2") ? 2 : 1;
};

test("procKids: hidden startup ignores stale helpers, first show starts a 12 s grace, hidden again keeps them", t => {
  const realNow = Date.now;
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });

  const bar = Object.assign(Object.create(Status.prototype), { width: 1200, hint: () => "" });
  const render = () => bar.render({});

  // Hidden at startup: only the live terminal's destination (a1) counts, however long it stays hidden.
  sidebarHidden = true;
  let plate = plateOf(render());
  assert.equal(countOf(render()), 1, "stale procKids do not add a2 while the sidebar has never shown");
  plate.props.on_click();
  plate.props.on_click();
  assert.deepEqual(clicks.map(c => c[1].terminal), ["a1", "a1"], "clicks cycle over live waiters only");
  now += 60_000;
  assert.equal(countOf(render()), 1, "time passing while hidden does not start the grace");

  // First show: the grace runs from this moment, so the stale helpers still do not count.
  sidebarHidden = false;
  assert.equal(countOf(render()), 1, "first show: grace has just started");
  now += 11_999;
  plate = plateOf(render());
  assert.equal(countOf(render()), 1, "still inside the 12 s grace");

  // Grace over: a click rechecks the guard as of now, even on a plate drawn during the grace.
  now += 1;
  plate.props.on_click();
  assert.equal(clicks.at(-1)[1].terminal, "a2", "click after the grace reaches the procKid's owner");
  assert.equal(countOf(render()), 2, "render after the grace counts one destination per waiting agent");

  // Hidden again: kumi-spaces started at the first show and runs on, so its helpers keep counting.
  sidebarHidden = true;
  assert.equal(countOf(render()), 2, "hidden again after the first show: helpers are live, not stale");
  plateOf(render()).props.on_click();
  assert.equal(clicks.at(-1)[1].terminal, "a1", "and clicks still cycle over both destinations");
});
