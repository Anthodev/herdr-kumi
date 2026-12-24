// kumi-tabs' mini-maps: a tab's real splits when the machine's document has these very panes, else
// a count of them, never an arrangement that isn't theirs.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "gpui-kit": stub("export const div = () => ({}), svg = div, Background = {}, PathBuilder = {};"),
  "gpui-base": stub("export const h_flex = () => ({});"),
  herdr: stub(`
    export const host = { document: null, reads: 0, platform: "linux" };
    export const settings = () => ({}), layoutOptions = () => ({}), openOverlay = null, shared = () => undefined;
    export const window = () => ({ platform: host.platform });
    export const exec = async () => {
      host.reads++;
      if (!host.document) return { code: 1, stdout: "", stderr: "down" };
      return { code: 0, stdout: JSON.stringify({ jsonrpc: "2.0", id: 1, result: { version: 1, value: host.document } }) };
    };
  `),
};
const hooks = registerHooks({
  resolve: (id, context, next) => modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context),
});
const { TabMaps, tabCells } = await import("../mods/kumi-tabs/tab-map.js").finally(() => hooks.deregister());
const { host } = await import(modules.herdr);

const block = (terminal, weight = 1) => ({ type: "block", size: { weight }, content: { terminal } });
const tree = { type: "row", children: [block("t1", 3), { type: "column", children: [block("t2"), { type: "block", content: { mod: "kumi-file-editor" } }] }] };
const documentOf = root => ({ spaces: [{ id: "s", tabs: [{ id: "a", root }] }] });
const pane = (id, terminal, status = null) => ({ pane: id, terminal, status, tab: "a" });
const members = [pane("p1", "t1", "blocked"), pane("p2", "t2"), pane("p3", null)];

test("a tab's cells take the splits' places and the agents' states, whatever the panes' order", () => {
  const cells = tabCells(documentOf(tree), "a", null, members.toReversed());
  assert.deepEqual(cells.map(c => [c.x, c.y, c.w, c.h, c.status]), [
    [0, 0, 0.75, 1, "blocked"], [0.75, 0, 0.25, 0.5, null], [0.75, 0.5, 0.25, 0.5, null],
  ]);
});

test("another machine's document names its terminals without the machine", () => {
  const remote = [pane("vps/p1", "vps/t1", "done"), pane("vps/p2", "vps/t2"), pane("vps/p3", null)];
  assert.equal(tabCells(documentOf(tree), "vps/a", "vps", remote)[0].status, "done");
  assert.equal(tabCells(documentOf(tree), "vps/a", null, remote), null);
});

test("no cells from a document that hasn't these very panes", () => {
  assert.equal(tabCells(null, "a", null, members), null);
  assert.equal(tabCells(documentOf(tree), "b", null, members), null);
  assert.equal(tabCells(documentOf(tree), "a", null, members.slice(0, 2)), null);
  assert.equal(tabCells(documentOf(tree), "a", null, [members[0], pane("p9", "t9"), members[2]]), null);
});

/** A clock and tasks run by hand, as cx gives them. */
function clock() {
  const waiting = new Set(), tasks = [];
  const cx = {
    drawn: 0,
    notify() { this.drawn++; },
    spawn(f) { tasks.push(f(cx)); },
    timer: { after(_ms, f) { const t = { f, cancel: () => waiting.delete(t) }; waiting.add(t); return t; } },
  };
  const pass = async () => {
    const due = [...waiting];
    waiting.clear();
    for (const t of due) t.f(cx);
    await Promise.all(tasks.splice(0));
  };
  return { cx, pass, waiting };
}

test("the document is read once per set of panes, a few times more while it is behind, never for lone panes", async () => {
  const maps = new TabMaps(), { cx, pass, waiting } = clock();
  const space = { id: "s", machine: null, tabs: [{ id: "a", active: true }] };
  const watch = panes => maps.watch(space, new Map([["a", panes]]), cx);
  host.document = null;
  host.reads = 0;

  watch(members.slice(0, 1));
  assert.equal(waiting.size, 0);
  assert.equal(maps.cells("a", null, members.slice(0, 1)).length, 1);

  for (let draw = 0; draw < 8; draw++) { watch(members); await pass(); }
  assert.equal(host.reads, 3);
  // Unknown splits: the panes side by side, a count.
  assert.deepEqual(maps.cells("a", null, members).map(c => c.w), [1 / 3, 1 / 3, 1 / 3]);

  host.document = documentOf(tree);
  const more = [...members, pane("p4", "t4")];
  tree.children.push(block("t4"));
  for (let draw = 0; draw < 4; draw++) { watch(more); await pass(); }
  assert.equal(host.reads, 4);
  assert.equal(maps.cells("a", null, more).length, 4);
  assert.equal(maps.cells("a", null, more)[0].w, 0.6);
});

test("Windows, without a shell to ask the core from, only counts", () => {
  const maps = new TabMaps(), { cx, waiting } = clock();
  host.platform = "windows";
  maps.watch({ id: "s", machine: null, tabs: [{ id: "a", active: true }] }, new Map([["a", members]]), cx);
  assert.equal(waiting.size, 0);
  host.platform = "linux";
});
