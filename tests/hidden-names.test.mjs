// Hide Names in the Spaces and Agents lists: every text and tooltip of their real render() is
// looked at. In the fixtures every name a person chose holds "zz", which no alias has, so one that
// shows is a leak; ids, order and commands keep the real ones. GPUI builders are recording stubs.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import * as alias from "../mods/kumi-go-to/alias.js";
import { rows as goToRows } from "../mods/kumi-go-to/rows.js";
import { namesFor } from "../mods/kumi-spaces/hidden-names.js";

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
  export const ScrollHandle = { new: () => ({}) };
  export const h_flex = () => makeNode("h_flex");
  export const v_flex = () => makeNode("v_flex");
`);
const HERDR = "agents appHome checking closeOverlay exec focused hc home layout layoutOptions machines openOverlay panes props readTextFile run setAgentOrder setShared settings shared spaces terminals theme watchFolder window".split(" ");
const herdr = moduleUrl(`export const io = {}; ${HERDR.map((n) => `export const ${n} = (...a) => io.${n}?.(...a);`).join("\n")}`);
const modules = { herdr, "gpui-kit": gpuiKit, "gpui-base": gpuiBase };
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { default: Spaces } = await import("../mods/kumi-spaces/main.js");
const { FrontRow } = await import("../mods/kumi-spaces/front-row.js");
const { parseWhere, repoOf } = await import("../mods/kumi-spaces/agent-where.js");
const { default: Agents } = await import("../mods/kumi-agents/main.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const mods = new URL("../mods/", import.meta.url);

test("every alias.js is the same file, and each mod that imports it has one", () => {
  const kumi = readdirSync(mods).filter((m) => m.startsWith("kumi-"));
  const read = (m, f) => readFileSync(new URL(`${m}/${f}`, mods), "utf8");
  const uses = kumi.filter((m) => readdirSync(new URL(`${m}/`, mods)).some((f) => f.endsWith(".js") && /from "\.\/alias\.js"/.test(read(m, f))));
  assert.ok(uses.includes("kumi-spaces") && uses.includes("kumi-agents") && uses.includes("kumi-go-to"));
  for (const m of kumi) {
    const there = existsSync(new URL(`${m}/alias.js`, mods));
    assert.equal(there, uses.includes(m), `${m}/alias.js: ${there ? "unused" : "missing"}`);
    if (there) assert.equal(read(m, "alias.js"), read("kumi-go-to", "alias.js"), `${m}/alias.js differs`);
  }
});

test("a repository is known by its common git folder, from a worktree or a jj workspace too", () => {
  assert.equal(repoOf("git\n/p/tree\n/p/repo/.git\nmain\n"), "/p/repo/.git");
  assert.equal(repoOf("jj\n/p/repo\nws\nmain\nkkk\n/p/repo/.git\n"), "/p/repo/.git");
  assert.equal(repoOf("jj\n/p/repo\nws\nmain\nkkk\n"), "");
});

test("where an agent works: every form agent-where.js makes is made up, its shape kept", () => {
  const names = namesFor(true);
  const cases = [
    ["git\n/p/zzrepo\n/p/zzrepo/.git\nfeat/zz-login", alias.branch("feat/zz-login"), `git ${alias.project("zzrepo")} · branch ${alias.branch("feat/zz-login")}`],
    ["git\n/p/zztree\n/p/zzrepo/.git\nmain", `${alias.project("zztree")} · main`, `git ${alias.project("zzrepo")} · worktree ${alias.project("zztree")} · branch main`],
    ["git\n/p/zzrepo\n/p/zzrepo/.git\n@ abc1234", "@ …", `git ${alias.project("zzrepo")} · detached at …`],
    ["jj\n/p/zzrepo\nzzspace\nzz-a zz-b zz-c\nkkk", `${alias.project("zzspace")} · ${alias.branch("zz-a")}, ${alias.branch("zz-b")}, …`,
      `jj ${alias.project("zzrepo")} · workspace ${alias.project("zzspace")} · bookmark ${["zz-a", "zz-b", "zz-c"].map(alias.branch).join(", ")}`],
    ["jj\n/p/zzrepo\ndefault\n\nkkk", "@ …", `jj ${alias.project("zzrepo")} · change …`],
  ];
  for (const [out, text, tip] of cases) assert.deepEqual(names.where(parseWhere(out)), { text, tip });
  assert.equal(names.where(null), null);
  assert.deepEqual(names.where({ ...parseWhere(cases[0][0]), repo: '[null,"/p/zzrepo/.git"]' }), { text: cases[0][1], tip: cases[0][2] }, "the repository's folder stays out");
  assert.equal(names.where({ text: "x", tip: "git a · zz odd" }).tip, `git ${alias.project("a")}`, "an unknown part goes");
});

test("shown, a name is given back as it is", () => {
  const names = namesFor(false, () => assert.fail("nothing is read"));
  const at = { text: "a", tip: "b" };
  assert.equal(names.where(at), at);
  for (const k of ["project", "branch", "machine", "title", "pane", "path", "folder", "error"]) assert.equal(names[k]("zz"), "zz", k);
});

// The two views.

const HOME = "/home/zzme";
const claude = { key: "claude", name: "Claude", agent: true }, bash = { key: "bash", name: "bash", shell: true };
const tab = (id, index, name, more) => ({ id, index, name, named: true, active: false, ...more });
const SPACES = [
  { id: "s1", name: "Zzorb", folder: `${HOME}/p/zzorb`, branch: "feat/zz-login", active: true, index: 1,
    tabs: [tab("c1", 1, "zz sprint", { active: true }), tab("c2", 2, "2", { named: false }), tab("c3", 3, "3", { named: false })] },
  { id: "s2", name: "zzplain", folder: `${HOME}/p/other-zz`, active: false, index: 2, tabs: [tab("c4", 1, "1", { named: false })] },
  { id: "s3", name: "zzaway", folder: "/srv/zzaway", machine: "zzhost", active: false, index: 3, tabs: [tab("c5", 1, "1", { named: false })] },
];
const pane = (id, tabId, terminal, more) => ({ pane: id, tab: tabId, terminal, focused: false, title: terminal, name: null, ...more });
const PANES = [
  pane("p1", "c1", "t1", { cwd: `${HOME}/p/zzorb`, branch: "feat/zz-login", program: claude, status: "working", title: "✳ zz raw title", focused: true }),
  pane("p2", "c1", "t2", { cwd: `${HOME}/p/zzorb/zzsub`, branch: "zz-side", program: bash }),
  pane("p3", "c2", "t3", { cwd: `${HOME}/p/zzorb`, program: claude, status: "blocked", title: "✳ zz blocked title" }),
  pane("p4", "c2", "t4", { cwd: `${HOME}/p/zzvim`, program: { key: "vim", name: "vim" }, name: "zz named pane" }),
  pane("p5", "c3", "t5", { cwd: HOME, program: { key: "htop", name: "htop" } }),
  pane("p6", "c3", null, { mod: "kumi-preview", title: "zz-notes.md" }),
  pane("p7", "c5", "zzhost/t9", { cwd: "/srv/zzaway", program: claude, status: "done", title: "" }),
  pane("p9", "c5", "zzhost/t10", { cwd: "/srv/zzaway", program: claude, status: "blocked", title: "zz remote" }),
  pane("p8", "c4", "t8", { cwd: `${HOME}/p/other-zz`, program: bash }),
];
const agent = (address, p, space, more) => ({ address, pane: p.pane, tab: p.tab, space: space.id, space_name: space.name, title: p.title,
  program: p.program, status: p.status, focused: p.focused, since: 1, seq: 1, ...more });
const AGENTS = [
  agent("t1", PANES[0], SPACES[0]), agent("t3", PANES[2], SPACES[0]), agent("zzhost/t9", PANES[6], SPACES[2]), agent("zzhost/t10", PANES[7], SPACES[2]),
];
const TITLES = { t1: "Zz session title", t3: "Zz blocked session" };
const WHERE = {
  t1: parseWhere(`git\n${HOME}/p/zzorb\n${HOME}/p/zzorb/.git\nfeat/zz-login`),
  t3: parseWhere(`git\n${HOME}/p/zztree\n${HOME}/p/zzorb/.git\nzz-topic`),
};
const KIDS = [
  { address: `file:${HOME}/zz.jsonl`, parent: "t1", root: "t1", proc: true, state: "live", status: "working", name: "Explore zz auth", program: claude },
  { address: "t7", parent: "t3", state: "live", status: "working", template: "zz-reviewer", program: claude },
];
const MACHINES = [
  { name: "zzhost", state: "connected" },
  { name: "zzlocked", state: "needs_login" },
  { name: "zzgone", state: "unreachable" },
  { name: "zznew", state: "unreachable", why: 'a different core answers there ("zz")' },
];
const colors = Object.fromEntries("ansi1 ansi2 ansi3 ansi4 ansi5 ansi6 accent accent_foreground background blocked border canvas chrome dim done foreground hover idle input muted popover raised selected solid_foreground unknown working".split(" ").map((k) => [k, "#101010"]));

let ran = [], order = [];
function stage({ hidden, options = {}, side = 300, sort = "grouped" }) {
  ran = [];
  const shared = { "names.hidden": hidden, "kumi-spaces.sessionTitles": TITLES, "kumi-spaces.agentWhere": WHERE, "kumi-spaces.procKids": KIDS,
    "agents.sort": sort, "space.colors": { s1: "ansi6", s2: "ansi3", s3: "ansi4" } };
  Object.assign(io, {
    agents: () => AGENTS, spaces: () => SPACES, panes: () => PANES, terminals: () => [], home: () => HOME, checking: () => false,
    machines: () => [{ name: "zzhost", layout: "ready" }], focused: () => ({ agent: "t1" }),
    layout: () => ({ id: "sidebar", size: { px: side } }), layoutOptions: () => options, props: () => ({}),
    settings: () => ({ font_family: "mono" }), theme: () => colors, window: () => ({ platform: "linux", active: true }),
    shared: (k) => shared[k], setShared: () => {}, setAgentOrder: (o) => { order = o; },
    run: (...a) => ran.push(a), openOverlay: (o) => ran.push(["overlay", o]),
  });
}
const flat = (n) => {
  if (n === null || typeof n !== "object") return [n];
  return [n, ...(n.kids ?? []).flatMap(flat)];
};
const nodes = (root) => flat(root).filter((n) => n && typeof n === "object");
const texts = (root) => [...flat(root).filter((x) => typeof x === "string"), ...nodes(root).flatMap((n) => n.drawn)];
const ids = (root) => nodes(root).map((n) => n.props.id).filter(Boolean);
const byId = (root, id) => nodes(root).find((n) => n.props.id === id);

const GIT = {
  [JSON.stringify([null, `${HOME}/p/zzorb`])]: { name: "zz-repo", branch: "feat/zz-login", ahead: 1, behind: 0, dirty: 2, repo: "r1" },
  [JSON.stringify([null, `${HOME}/p/other-zz`])]: null,
  [JSON.stringify(["zzhost", "/srv/zzaway"])]: { name: "zzaway", branch: "zzaway", ahead: 0, behind: 0, dirty: 0, repo: "r2" },
};
function spacesView(more = {}) {
  return Object.assign(Object.create(Spaces.prototype), {
    git: GIT, shown: new Set(SPACES.map((s) => s.id)), first: new Set(), born: {}, start: 0, docs: {}, folded: new Set(),
    pressed: null, over: null, shut: new Set(), machines: MACHINES, procKids: KIDS,
    reconnecting: { zzbroken: { machine: { name: "zzbroken" }, error: "ssh: zzbroken.zz.example: refused" } },
    scroll: { scroll_to_item() {} }, frontRow: Object.assign(new FrontRow(null, () => 0), { follow() {} }), noteHeights: {}, quiet: false, left: true, foldable: new Set(), width: 0, hotHead: null, subsFolded: new Set(),
    titles: TITLES, where: WHERE, peek: "s1", ...more,
  });
}
const agentsView = () => Object.assign(Object.create(Agents.prototype), { folded: new Set(), pendingPins: [], fit() {} });
const cx = { stop_propagation() {}, notify() {}, write_to_clipboard: (x) => ran.push(["clipboard", x]) };

const VARIANTS = [
  {}, { side: 44 }, { options: { space_marks: "letter" } }, { options: { space_marks: "letter" }, side: 44 }, { options: { git_line: "below" } },
  { options: { inline_place: "folder" } }, { options: { helpers: "folded" } }, { options: { density: "compact" } }, { sort: "priority" },
];

test("no real name in what either list draws, whatever the options; same rows in the same order", () => {
  for (const variant of VARIANTS) {
    for (const [list, view] of [["Spaces", spacesView], ["Spaces, folded", () => spacesView({ shut: new Set(["s1", "s2", "s3"]), hotHead: "s1" })],
      ["Spaces, wide", () => spacesView({ width: 900 })], ["Agents", agentsView]]) {
      const where = `${list} ${JSON.stringify(variant)}`;
      stage({ ...variant, hidden: false });
      const real = view().render({}), was = order;
      assert.ok(texts(real).some((x) => /zz/i.test(x)), `${where}: the fixture shows real names`);
      stage({ ...variant, hidden: true });
      const v = view(), made = v.render({});
      assert.deepEqual(texts(made).filter((x) => /zz/i.test(x)), [], where);
      assert.deepEqual(ids(made), ids(real), `${where}: the same rows, in the same order`);
      assert.deepEqual(order, was);
      stage({ ...variant, hidden: false });
      assert.deepEqual(texts(v.render({})), texts(real), `${where}: shown again by the next draw`);
    }
  }
});

test("the same aliases as Go To, the tabs and the pane headers", () => {
  stage({ hidden: true, options: { git_line: "below" } });
  const spaces = texts(spacesView({ width: 900 }).render()), agents = texts(agentsView().render({}));
  // A label is drawn in upper case.
  const has = (list, text) => assert.ok(list.includes(text) || list.includes(text.toUpperCase()), `${text} in ${JSON.stringify(list)}`);
  for (const s of SPACES) has(spaces, alias.project(s.name));
  // Beside the space's name, its real one left out.
  has(spaces, alias.path(`${HOME}/p/zzorb`, HOME, "Zzorb"));
  assert.ok(!spaces.some((x) => x.includes("zz-repo") || x.includes("p/zzorb")));
  has(spaces, alias.path(`${HOME}/p/zzorb/zzsub`, HOME, "Zzorb"));
  has(spaces, alias.label("zz named pane", "vim"));
  has(spaces, alias.label("zz sprint"));
  has(spaces, alias.branch("feat/zz-login"));
  for (const list of [spaces, agents]) {
    has(list, alias.label("Zz session title", "Claude"));
    has(list, alias.machine("zzhost"));
  }
  has(agents, alias.project("Zzorb"));
  // Go To names an agent after its live title: the same one gets the same alias.
  const [row] = goToRows({ spaces: SPACES, panes: PANES, agents: [{ ...AGENTS[0], title: TITLES.t1 }], terminals: [], marks: {}, hidden: true, query: "", expanded: true })
    .filter((r) => r.id === "agent-t1");
  has(agents, row.title);
  has(agents, row.detail.split(" · ")[0]);
});

test("a letter mark is the alias's initial; a chosen marker stays", () => {
  for (const side of [300, 44]) {
    stage({ hidden: true, side, options: { space_marks: "letter" } });
    const drawn = texts(spacesView().render());
    for (const s of SPACES) assert.ok(drawn.includes(alias.project(s.name)[0].toUpperCase()), `${s.name} at ${side}px`);
    assert.ok(!drawn.includes("Z"));
    const read = io.shared;
    io.shared = (k) => (k === "space.marks" ? { s1: { emoji: "🚀" } } : read(k));
    assert.ok(texts(spacesView().render()).includes("🚀"));
  }
});

test("programs, shells and counts stay", () => {
  stage({ hidden: true });
  const drawn = texts(spacesView().render());
  for (const kept of ["bash", "htop", "~"]) assert.ok(drawn.includes(kept), kept);
  assert.ok(texts(spacesView({ width: 900 }).render()).includes("↑1 ±2"));
});

test("a click, a copy and a sub-agent's window get the real names", () => {
  stage({ hidden: true });
  const v = spacesView(), root = v.render();
  byId(root, "machine-login-copy-zzlocked").props.on_click({}, cx);
  byId(root, "machine-add-zzhost").props.on_click({}, cx);
  byId(root, `sub-${KIDS[0].address}`).props.on_click({}, cx);
  assert.deepEqual(ran[0], ["clipboard", "hc machine login zzlocked"]);
  assert.deepEqual(ran[1], ["space.new", { machine: "zzhost" }]);
  assert.equal(ran[2][1].props.name, "Explore zz auth");
});
