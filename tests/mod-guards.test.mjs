// What asks for a mod that is off (lib/mod-switches.js), over a fake Herdr: Kumi's own views and link handler, each
// refusing or going to the mod that is on.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { menuItems } from "../mods/kumi-files/input.js";
import { MOD_SWITCHES_KEY, offNotice } from "../lib/mod-switches.js";
import { PANEL_SETTINGS_KEY } from "../lib/panel-settings.js";

const USERS = ["kumi-agents", "kumi-editor-links", "kumi-file-editor", "kumi-files", "kumi-go-to", "kumi-go-to-file",
  "kumi-hide-names", "kumi-project-search", "kumi-spaces", "kumi-tabs"];
const mods = new URL("../mods/", import.meta.url);
/** Every name these mods import from one of the host's modules. */
function imported(from) {
  const names = new Set();
  for (const mod of USERS) for (const file of readdirSync(new URL(mod, mods), { recursive: true }).filter(name => /\.m?js$/.test(name) && !name.includes("install/"))) {
    const text = readFileSync(new URL(`${mod}/${file}`, mods), "utf8");
    for (const [, list] of text.matchAll(new RegExp(`import \\{([^}]*)\\} from "${from}"`, "g"))) {
      for (const name of list.split(",")) if (name.trim()) names.add(name.trim().split(" as ")[0]);
    }
  }
  return [...names];
}
const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const herdr = stub(`export const io = {};
  ${imported("herdr").map(name => `export const ${name} = (...args) => io.${name}?.(...args);`).join("\n")}`);
const drawn = stub("const any = new Proxy(function () {}, { get: (_t, key) => (key === Symbol.toPrimitive ? () => '' : any), apply: () => any, construct: () => any }); export default any;");
const kit = from => stub(`import any from ${JSON.stringify(drawn)}; export class View {}
  ${imported(from).filter(name => name !== "View").map(name => `export const ${name} = any;`).join("\n")}`);
const modules = { herdr, "gpui-kit": kit("gpui-kit"), "gpui-base": kit("gpui-base") };
const hooks = registerHooks({
  resolve: (specifier, context, next) => (modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context)),
});
const load = path => import(`../mods/${path}`);
const [Tabs, Files, GoTo, GoToFile, Search, Editor, links, subagents, features] = await Promise.all([
  ...["kumi-tabs", "kumi-files", "kumi-go-to", "kumi-go-to-file", "kumi-project-search", "kumi-file-editor"]
    .map(mod => load(`${mod}/main.js`).then(module => module.default)),
  load("kumi-editor-links/link.js"), load("kumi-spaces/subagent-open.js"), load("kumi-hide-names/feature-blocks.js"),
]).finally(() => hooks.deregister());
const { io } = await import(herdr);

const terminal = { pane: "p1", tab: "t1", terminal: "a1", focused: true };
const editor = { pane: "p2", tab: "t1", mod: "kumi-file-editor" };
/** A Herdr with these features off; what is asked of it is recorded. */
function fake({ off = [], panels = null, panes = [terminal] } = {}) {
  const store = new Map(/** @type {[string, any][]} */ ([[MOD_SWITCHES_KEY, { v: 1, off }], [PANEL_SETTINGS_KEY, panels]]));
  const seen = { runs: [], notices: [], closed: [], opened: [], store };
  for (const name of Object.keys(io)) delete io[name];
  Object.assign(io, {
    shared: key => store.get(key), setShared: (key, value) => { store.set(key, value); },
    run: (name, args) => { seen.runs.push([name, args]); }, notify: notice => { seen.notices.push(notice.title); },
    openOverlay: spec => { seen.opened.push(spec.mod); return "o1"; }, closeOverlay: id => { seen.closed.push(id); },
    panes: () => panes, focused: () => ({ tab: "t1", pane: "p1" }), checking: () => false, appHome: () => "/app",
    props: () => ({ overlay: "o1" }), window: () => ({ platform: "linux" }), readTextFile: async () => "{}",
    exec: async () => ({ code: 0, stdout: "", stderr: "" }), settings: () => ({}), layoutOptions: () => ({}),
  });
  return seen;
}
/** A mod's copy without its init(). */
const copy = (View, fields = {}) => Object.assign(Object.create(View.prototype), fields);
const later = () => {
  const tasks = [];
  const cx = { notify() {}, spawn: body => { tasks.push(body(cx)); }, timer: { after: (_ms, handler) => { tasks.push(Promise.resolve().then(() => handler(cx))); return { cancel() {} }; } } };
  return { cx, settled: async () => { while (tasks.length) await tasks.shift(); } };
};
const panesOpened = seen => seen.runs.filter(([name]) => name === "pane.split" || name === "tab.new").map(([name, { mod }]) => [name, mod]);

test("offNotice names what is off, and what a feature waits for", () => {
  const shared = off => key => (key === MOD_SWITCHES_KEY ? { v: 1, off } : null);
  assert.deepEqual(offNotice(shared(["goto"]), "goto"), { title: "Go to is off", body: "Turn it on in Layout settings › Mods.", level: "info" });
  assert.equal(offNotice(shared(["editor"]), "search").body, "It needs Editor, off in Mods.");
  assert.equal(offNotice(shared(["editor", "search"]), "search").body, "Turn it on in Layout settings › Mods.");
});

test("Go to and Go to file close at once with a notice, reading nothing", async () => {
  for (const [View, off, title] of [[GoTo, "goto", "Go to is off"], [GoToFile, "gotofile", "Go to file is off"], [GoToFile, "editor", "Go to file is off"]]) {
    const seen = fake({ off: [off] }), { cx, settled } = later();
    for (const name of ["spaces", "agents", "terminals", "exec", "hc", "keys", "nextCommand"]) io[name] = () => assert.fail(`${name}() while off`);
    const view = copy(View);
    view.init({}, cx);
    assert.doesNotThrow(() => view.render(cx));
    await settled();
    assert.deepEqual([seen.notices, seen.closed, seen.runs], [[title], ["o1"], []]);
  }
});

test("Go to file and Search split no editor in once it is off; an open one still takes the file", () => {
  const picks = {
    goto: () => copy(GoToFile, { from: { tab: "t1", pane: "p1" }, root: "/r", overlay: "o1", input: { value: () => "" } }).pick({ path: "a" }),
    search: () => Object.assign(copy(Search, { result: { root: "/r" } }), { remember() {} }).open({ path: "a" }, null),
  };
  for (const [name, title] of [["goto", "Go to file is off"], ["search", "Search is off"]]) {
    const seen = fake({ off: ["editor"] });
    picks[name]();
    assert.deepEqual([seen.runs, seen.notices, seen.store.has("file-editor.open")], [[], [title], false], name);
  }
  const on = fake({ off: ["editor"], panes: [terminal, editor] });
  picks.search();
  assert.deepEqual(on.runs, [["pane.focus", { pane: "p2" }]]);
});

test("a path clicked in a terminal goes to the next handler without Editor links or the Editor", async () => {
  const click = { link: { kind: "file", raw: "/r/a.js", path: "/r/a.js" }, source: { tab: "t1", pane: "p1" } };
  for (const off of ["links", "editor"]) {
    const seen = fake({ off: [off] });
    assert.equal(await links.handleLink(click), "pass");
    assert.deepEqual(seen.runs, []);
  }
  const seen = fake();
  assert.equal(await links.handleLink(click), "handled");
  assert.deepEqual(panesOpened(seen), [["pane.split", "kumi-file-editor"]]);
});

test("Files opens in the mod that is on", async () => {
  const cases = [
    [[], { edit: [["pane.split", "kumi-file-editor"]], tab: [["tab.new", "kumi-preview"]], look: ["kumi-preview"] }],
    [["editor"], { edit: ["kumi-preview"], tab: [["tab.new", "kumi-preview"]], look: ["kumi-preview"] }],
    [["preview"], { edit: [["pane.split", "kumi-file-editor"]], tab: [["pane.split", "kumi-file-editor"]], look: [["pane.split", "kumi-file-editor"]] }],
    [["editor", "preview"], { edit: [], tab: [], look: [] }],
  ];
  const asks = {
    edit: (files, cx) => files.click({ rel: "a.png" }, 2, cx), tab: (files, cx) => files.activate({ rel: "a.png" }, cx),
    look: (files, cx) => files.rowKey("space", {}, { rel: "a.png" }, cx),
  };
  for (const [off, wanted] of cases) for (const [ask, want] of Object.entries(wanted)) {
    const seen = fake({ off }), { cx, settled } = later();
    asks[ask](copy(Files, { root: "/r", on: null, hasEditor: null, shown: [] }), cx);
    await settled();
    assert.deepEqual([...panesOpened(seen), ...seen.opened], want, `${ask} without ${off}`);
    assert.deepEqual(seen.notices, off.length === 2 ? ["Preview is off"] : [], `${ask} without ${off}`);
  }
});

test("Files: without the editor's mod nor Preview, a file says why it doesn't open", async () => {
  const seen = fake({ off: ["preview"] }), { cx, settled } = later();
  io.readTextFile = async () => null;
  copy(Files, { root: "/r", on: null, hasEditor: null, shown: [] }).openLook("a", cx);
  await settled();
  assert.deepEqual([seen.runs, seen.opened, seen.notices], [[], [], ["Preview is off"]]);
});

test("Files: a preview window left open doesn't follow the cursor into the editor", async () => {
  const seen = fake({ off: ["preview"] }), { cx, settled } = later();
  seen.store.set("kumi-preview.float", { file: "/r/b", on: null, token: "x", id: "o1" });
  copy(Files, { root: "/r", on: null, cursor: "a", shown: [{ rel: "a" }] }).follow(cx);
  await settled();
  assert.deepEqual([seen.runs, seen.opened], [[], []]);
});

test("Files' menu keeps the entries of the mods that are on", () => {
  const ids = m => menuItems({ local: true, ...m }, false).flat().map(([id]) => id);
  const rest = ["preview", "open", "reveal", "copy-rel", "copy-abs", "send"];
  assert.deepEqual(ids({}), ["edit", "float", "tab", ...rest]);
  assert.deepEqual(ids({ editor: true, preview: true }), ids({}));
  assert.deepEqual(ids({ editor: false, preview: true }), ["float", "tab", ...rest]);
  assert.deepEqual(ids({ editor: true, preview: false }), ["edit", ...rest]);
  assert.deepEqual(ids({ dir: true, editor: true }), ["reveal", "copy-rel", "copy-abs", "send"]);
  fake({ off: ["preview"] });
  const { editor: edit, preview } = copy(Files, { root: "/r" }).menuOf({ rel: "a" });
  assert.deepEqual([edit, preview], [true, false]);
});

test("the editor's Search key says that Search is off", () => {
  const seen = fake({ off: ["search"] });
  const view = copy(Editor, { cur: { find: {} } });
  view.doc = () => null;
  view.command("search-project", later().cx);
  assert.deepEqual([seen.runs, seen.notices, seen.store.has("project-search.toggle-ask")], [[], ["Search is off"], false]);
  const on = fake();
  view.command("search-project", later().cx);
  assert.deepEqual(on.runs.map(([name]) => name), ["kumi-project-search.toggle"]);
});

test("the Editor button goes with its switch, but for a tab that has an editor open", () => {
  const root = { id: "panel", children: [] };
  const button = (off, panes) => {
    const seen = fake({ off, panes });
    const { editor: shown, editorOpen } = copy(Tabs, { hasEditor: true }).toolsOf(root, "t1", panes);
    return { shown, editorOpen, seen };
  };
  const state = ({ shown, editorOpen }) => [shown, editorOpen];
  assert.deepEqual(state(button([], [terminal])), [true, false]);
  assert.deepEqual(state(button(["editor"], [terminal])), [false, false]);
  assert.deepEqual(state(button(["editor"], [terminal, editor])), [true, true]);

  const { seen } = button(["editor"], [terminal, editor]), tabs = copy(Tabs, { hasEditor: true });
  tabs.command("toggle-editor");
  tabs.command("open-editor");
  assert.deepEqual(seen.runs, [["pane.close", { pane: "p2" }], ["pane.focus", { pane: "p2" }]]);
  const { seen: none } = button(["editor"], [terminal]);
  tabs.command("toggle-editor");
  assert.deepEqual([none.runs, none.notices], [[], ["Editor is off"]]);
});

test("a side panel without what it needs has no button, and Search's command isn't sent", () => {
  const block = (id, mod) => ({ id, type: "block", content: { mod } });
  const panel = { id: "panel", children: [{ id: "panel-body", type: "stack", active: "sessions",
    children: [block("files", "kumi-files"), block("search", "kumi-project-search"), block("sessions", "kumi-sessions")] }] };
  const tabs = copy(Tabs, { hasEditor: true });
  const buttons = (off, panels) => {
    fake({ off, panels });
    return tabs.toolsOf(panel, "t1", [terminal]).panelIds;
  };
  assert.deepEqual(buttons([]), ["files", "search", "sessions"]);
  assert.deepEqual(buttons(["search"]), ["files", "sessions"]);
  assert.deepEqual(buttons(["editor"]), ["files", "sessions"]);
  assert.deepEqual(buttons(["editor", "preview"]), ["sessions"]);
  assert.deepEqual(buttons([], { v: 1, items: [{ id: "files", enabled: false }] }), ["search", "sessions"]);

  for (const [off, runs] of [[["editor"], []], [[], [["kumi-project-search.open", undefined]]]]) {
    const seen = fake({ off });
    Object.assign(io, { layout: () => panel, spaces: () => [] });
    tabs.togglePanel("search");
    assert.deepEqual(seen.runs, runs);
  }
});

test("a sub-agent's row goes to its agent while transcripts are off", () => {
  const kid = { address: "pi:a1:2", parent: "pi:a1:1", root: "a1" };
  const on = fake();
  assert.match(subagents.subagentHint(), /view conversation/);
  subagents.openSubagent(kid, "Kid");
  assert.deepEqual([on.opened, on.runs], [["kumi-subagent"], []]);
  const off = fake({ off: ["subagent"] });
  assert.doesNotMatch(subagents.subagentHint(), /conversation/);
  subagents.openSubagent(kid, "Kid");
  assert.deepEqual([off.opened, off.runs], [[], [["pane.focus", { terminal: "a1" }]]]);
  const parked = fake({ off: ["subagent"], panes: [] });
  subagents.openSubagent({ address: "proc:a1:9", parent: "a1" }, "Kid");
  assert.deepEqual(parked.runs, [["terminal.peek", { terminal: "a1" }]]);
});

test("Machine stats' block, hidden in the layout file, is shown again when it comes back", async () => {
  const block = { id: "machine-stats", type: "block", hidden: true, content: { mod: "kumi-machine-stats" } };
  let children = [{ ...block, hidden: false }];
  const seen = fake();
  seen.store.set("powertools.features", {});
  seen.store.set("layout", "herdr-kumi");
  io.layout = () => ({ id: "root", children });
  const owner = {}, { cx, settled } = later();
  Object.assign(cx, { sleep: async () => undefined });
  const draw = async () => { features.followBlocks(owner, cx); await settled(); };
  await draw();
  children = [];
  await draw();
  assert.deepEqual(seen.runs, [], "nothing asked of a block that isn't there");
  children = [block];
  await draw();
  assert.deepEqual(seen.runs, [["layout.show", { id: "machine-stats" }]]);
});
