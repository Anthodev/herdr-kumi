import assert from "node:assert/strict";
import { test } from "node:test";
import { loginName, present, shown, subagentDone } from "../mods/kumi-toast-names/names.js";
import * as alias from "../mods/kumi-toast-names/alias.js";

const EMPTY = { spaces: [], machines: [], panes: [], terminals: [], agents: [], home: "/home/test" };

test("fixed-height toasts carry the complete details on hover, multiline included, with no length threshold", () => {
  const multiline = present({ title: "Build failed\nsecond line of title", body: "first\nsecond\nthird" }, EMPTY, false);
  assert.equal(multiline.details, "Build failed\nsecond line of title\nfirst\nsecond\nthird");
  assert.equal(multiline.body, "first\nsecond\nthird");

  const short = present({ title: "Hi", body: "There" }, EMPTY, false);
  assert.equal(short.details, "Hi\nThere");

  const bare = present({}, EMPTY, false);
  assert.equal(bare.details, null);
  assert.equal(bare.login, null);
});

test("fitHeight toasts draw everything and need no hover details; the click action is preserved", () => {
  const action = { name: "agent.focus", args: { terminal: "t1" } };
  const v = present({ title: "Title\nnext", body: "Body\nmore", fitHeight: true, action }, EMPTY, false);
  assert.equal(v.details, null);
  assert.equal(v.fitHeight, true);
  assert.equal(v.body, "Body\nmore");
  assert.deepEqual(v.action, action);
});

test("while names are hidden the hover details are the drawn (masked) text, never the raw one", () => {
  const world = {
    ...EMPTY,
    spaces: [{ name: "kumi-secret", tabs: [{ id: "tab-1", name: "Secret Tab" }] }],
    machines: [{ name: "vps-secret-01" }],
  };
  const v = present(
    { title: "kumi-secret failed\non vps-secret-01", body: "see Secret Tab\nin kumi-secret" },
    world,
    true,
  );
  assert.ok(!v.details.includes("kumi-secret"), v.details);
  assert.ok(!v.details.includes("vps-secret-01"), v.details);
  assert.ok(!v.details.includes("Secret Tab"), v.details);
  assert.ok(v.details.includes("\nin "), v.details);
});

test("an agent toast names its program only when action.args.terminal resolves to that agent", () => {
  const p = {
    title: "pi needs you",
    body: "kumi-secret / Secret Tab",
    action: { name: "agent.focus", args: { terminal: "t1" } },
  };
  const world = {
    ...EMPTY,
    spaces: [{ name: "kumi-secret", tabs: [{ id: "tab-1", name: "Secret Tab" }] }],
    agents: [{ address: "t1", program: { name: "pi", agent: true } }],
  };
  const there = shown(p, world);
  assert.equal(there.title, "pi needs you");
  assert.ok(!there.body.includes("kumi-secret"), there.body);

  // Another pi elsewhere is not this toast's agent.
  const other = shown(p, { ...world, agents: [{ address: "t2", program: { name: "pi", agent: true } }] });
  assert.equal(other.title, "An agent needs you");

  // No args, no terminal, or an unusable one: never infer the agent from a present pi.
  for (const action of [
    { name: "agent.focus" },
    { name: "agent.focus", args: {} },
    { name: "agent.focus", args: { terminal: "" } },
    { name: "agent.focus", args: { terminal: 42 } },
  ]) {
    assert.equal(shown({ ...p, action }, world).title, "An agent needs you");
  }

  // A shell target is not an agent, even when the title says bash.
  const bash = { ...p, title: "bash needs you" };
  const shellWorld = { ...world, agents: [], panes: [{ terminal: "t1", program: { name: "bash", shell: true } }] };
  assert.equal(shown(bash, shellWorld).title, "An agent needs you");

  // The target also resolves through its pane, with its program kept.
  const paneWorld = { ...world, agents: [], panes: [{ terminal: "t1", program: { name: "Claude Code", agent: true } }] };
  assert.equal(shown({ ...p, title: "Claude Code needs you" }, paneWorld).title, "Claude Code needs you");

  // A verified target under a custom terminal name: masked, neither raw nor "An agent".
  const custom = shown({ ...p, title: "My Secret Session needs you" }, world);
  assert.ok(!custom.title.includes("My Secret Session"), custom.title);
  assert.ok(!custom.title.startsWith("An agent"), custom.title);

  assert.equal(shown({ ...p, title: "An agent finished" }, EMPTY).title, "An agent finished");
});

test("an agent body in space / tab form never leaks a raw segment while names are hidden", () => {
  const p = {
    title: "pi needs you",
    body: "private-space / private-tab",
    action: { name: "agent.focus", args: { terminal: "t1" } },
  };
  const v = shown(p, EMPTY);
  assert.equal(v.body, `${alias.project("private-space")} / ${alias.label("private-tab")}`);
  assert.ok(!v.body.includes("private-space"), v.body);
  assert.ok(!v.body.includes("private-tab"), v.body);

  const odd = shown({ ...p, body: "one-secret / two-secret / three-secret" }, EMPTY);
  assert.equal(odd.body, "… / …");
});

test("login detection accepts real machine names the old pattern excluded, and nothing beyond them", () => {
  assert.equal(loginName("MyVPS-01 needs login; run hc machine login MyVPS-01"), "MyVPS-01");
  assert.equal(loginName("my_long_build_server_42 needs login; run hc machine login my_long_build_server_42"), "my_long_build_server_42");
  const long = "a".repeat(40) + "-east-01";
  assert.equal(loginName(`${long} needs login; run hc machine login ${long}`), long);
  assert.equal(loginName("vps.example.com needs login; run hc machine login vps.example.com"), "vps.example.com");

  // Both names must be the same machine, and the command must end there.
  assert.equal(loginName("vps-a needs login; run hc machine login vps-b"), null);
  assert.equal(loginName("vps needs login; run hc machine login vps; rm -rf /"), null);
  assert.equal(loginName("vps needs login; run hc machine login vps extra"), null);
  assert.equal(loginName("-vps needs login; run hc machine login -vps"), null);
  assert.equal(loginName("vps needs a login; run hc machine login vps"), null);
});

test("a real login keeps the title Herdr gave it, draws the command, and copies the real one", () => {
  const p = {
    title: "Couldn't create the space",
    body: "MyVPS-01 needs login; run hc machine login MyVPS-01",
  };
  const v = present(p, EMPTY, false);
  assert.equal(v.title, "Couldn't create the space");
  assert.equal(v.body, null);
  assert.deepEqual(v.login, {
    name: "MyVPS-01",
    drawn: "hc machine login MyVPS-01",
    command: "hc machine login MyVPS-01",
  });
  assert.equal(v.details, "Couldn't create the space\nhc machine login MyVPS-01");
});

test("a drawn login masks the machine in the title and the command, while Copy still copies the real command", () => {
  const p = {
    title: "Space on MyVPS-01 failed",
    body: "MyVPS-01 needs login; run hc machine login MyVPS-01",
  };
  const fake = alias.machine("MyVPS-01");
  const v = present(p, EMPTY, true);
  assert.equal(v.title, `Space on ${fake} failed`);
  assert.equal(v.login.drawn, `hc machine login ${fake}`);
  assert.equal(v.login.command, "hc machine login MyVPS-01");
  assert.ok(!v.details.includes("MyVPS-01"), v.details);
  assert.equal(v.details, `Space on ${fake} failed\nhc machine login ${fake}`);
});

test("a drawn login masks the machine at any case and before a sentence period, without touching other identifiers", () => {
  const body = "MyVPS-01 needs login; run hc machine login MyVPS-01";
  const fake = alias.machine("MyVPS-01");
  for (const [title, expected] of [
    ["space on myvps-01 failed", `space on ${fake} failed`],
    ["Could not reach MyVPS-01.", `Could not reach ${fake}.`],
    ["MyVPS-01-BACKUP and xMyVPS-01 are other hosts", "MyVPS-01-BACKUP and xMyVPS-01 are other hosts"],
  ]) {
    const v = present({ title, body }, EMPTY, true);
    assert.equal(v.title, expected);
    assert.equal(v.login.command, "hc machine login MyVPS-01");
    assert.equal(v.details, `${expected}\nhc machine login ${fake}`);
  }

  const fqdn = "vps.example.com";
  const fv = present(
    { title: `Host ${fqdn}. is down, ${fqdn} too`, body: `${fqdn} needs login; run hc machine login ${fqdn}` },
    EMPTY,
    true,
  );
  const ff = alias.machine(fqdn);
  assert.equal(fv.title, `Host ${ff}. is down, ${ff} too`);
  assert.equal(fv.login.command, `hc machine login ${fqdn}`);
});

// --- Attached card: space / numbered tab / message, resolved from structured data only. ---

const PI = { name: "pi", agent: true, shell: false, icon: "icons/pi.svg", tint: true };
const ZSH = { name: "zsh", agent: false, shell: true, icon: null, tint: false };
const TWO_SPACES = [
  { id: "sp1", name: "home-base", active: true, tabs: [{ id: "tab-a", index: 1, name: "1 · Shell", named: false, active: true }] },
  { id: "sp2", name: "kumi", active: false, tabs: [{ id: "tab-b", index: 2, name: "2 · kumi", named: false, active: false }] },
];
// The pi agent of tab-b (other space), its lead pane titled by its program.
const AGENT_WORLD = {
  ...EMPTY,
  spaces: TWO_SPACES,
  agents: [{ address: "t1", pane: "p1", tab: "tab-b", program: PI }],
  panes: [{ pane: "p1", terminal: "t1", tab: "tab-b", focused: true, program: PI, title: "Fix the toast" }],
};

test("an agent.focus toast attaches to its agent's tab in another space, keeping the carrier action", () => {
  const action = { name: "agent.focus", args: { terminal: "t1" } };
  const v = present({ title: "pi needs you", body: "kumi / 2 · kumi", action }, AGENT_WORLD, false);
  assert.equal(v.card.space, "kumi");
  assert.equal(v.card.spaceId, "sp2");
  assert.equal(v.card.number, "02");
  // The tab strip's own title: the lead pane's program title, not the raw tab caption.
  assert.equal(v.card.title, "Fix the toast");
  assert.equal(v.card.message, "pi needs you");
  assert.deepEqual(v.card.program, PI);
  assert.deepEqual(v.clicks, [action]);
  assert.equal(v.details, "kumi\n02 Fix the toast\npi needs you");
});

test("a pane.focus on a terminal alone promises no tab: pane.focus {terminal} prefers visible layout blocks", () => {
  const world = {
    ...AGENT_WORLD,
    panes: [
      ...AGENT_WORLD.panes,
      { pane: "p2", terminal: "t2", tab: "tab-b", focused: false, program: ZSH, title: null },
    ],
  };
  const action = { name: "pane.focus", args: { terminal: "t2" } };
  const v = present({ title: "Deploy failed", body: "Build broke\nsee log", action }, world, false);
  assert.equal(v.card, null);
  assert.equal(v.title, "Deploy failed");
  assert.equal(v.body, "Build broke\nsee log");
  // The explicit action is valid and kept as posted; only the card's promise is dropped.
  assert.deepEqual(v.clicks, [action]);
});

test("a pane.focus with an explicit resolved pane attaches and glyphs that pane", () => {
  const world = {
    ...AGENT_WORLD,
    panes: [
      ...AGENT_WORLD.panes,
      { pane: "p2", terminal: "t2", tab: "tab-b", focused: false, program: ZSH, title: null },
    ],
  };
  const action = { name: "pane.focus", args: { pane: "p2" } };
  const v = present({ title: "Deploy failed", body: "Build broke", action }, world, false);
  assert.equal(v.card.number, "02");
  assert.equal(v.card.title, "Fix the toast");
  assert.deepEqual(v.card.program, ZSH);
  assert.equal(v.card.message, "Deploy failed\nBuild broke");
  assert.deepEqual(v.clicks, [action]);
});

test("a tab.select toast goes through its space first when the tab is in another space", () => {
  const other = present(
    { title: "Update ready", body: "A new version is available", action: { name: "tab.select", args: { id: "tab-b" } } },
    AGENT_WORLD,
    false,
  );
  assert.equal(other.card.space, "kumi");
  assert.equal(other.card.number, "02");
  assert.deepEqual(other.clicks, [
    { name: "space.select", args: { id: "sp2" } },
    { name: "tab.select", args: { id: "tab-b" } },
  ]);

  const here = present(
    { title: "Update ready", action: { name: "tab.select", args: { id: "tab-a" } } },
    { ...AGENT_WORLD, panes: [{ pane: "p0", terminal: "t0", tab: "tab-a", focused: true, program: ZSH, title: null }] },
    false,
  );
  assert.equal(here.card.number, "01");
  assert.deepEqual(here.clicks, [{ name: "tab.select", args: { id: "tab-a" } }]);
});

test("a vanished agent still attaches through its exact place, clicks to the tab, and invents no agent", () => {
  const world = {
    ...EMPTY,
    spaces: [{ id: "sp9", name: "kumi-secret", active: false, tabs: [{ id: "tab-9", index: 2, name: "Secret Tab", named: true, active: false }] }],
  };
  const p = {
    title: "pi needs you",
    body: "kumi-secret / Secret Tab",
    action: { name: "agent.focus", args: { terminal: "gone" } },
  };
  const v = present(p, world, true);
  assert.equal(v.card.number, "02");
  assert.equal(v.card.message, "An agent needs you");
  assert.ok(!v.card.space.includes("kumi-secret"), v.card.space);
  assert.ok(!v.card.title.includes("Secret Tab"), v.card.title);
  assert.ok(!v.details.includes("kumi-secret"), v.details);
  assert.ok(!v.details.includes("Secret Tab"), v.details);
  assert.deepEqual(v.clicks, [
    { name: "space.select", args: { id: "sp9" } },
    { name: "tab.select", args: { id: "tab-9" } },
  ]);
});

test("a vanished agent with no resolvable tab gets no invented number and no click elsewhere", () => {
  const p = {
    title: "pi needs you",
    body: "ghost-space / ghost-tab",
    action: { name: "agent.focus", args: { terminal: "gone" } },
  };
  const v = present(p, { ...EMPTY, spaces: TWO_SPACES }, true);
  assert.equal(v.card, null);
  assert.deepEqual(v.clicks, []);
  assert.equal(v.title, "An agent needs you");
});

test("the place fallback requires an unambiguous space / tab", () => {
  const dup = (id) => ({ id, name: "dup", active: false, tabs: [{ id: `${id}-tab`, index: 1, name: "Tab", named: true, active: false }] });
  const world = { ...EMPTY, spaces: [dup("spx"), dup("spy")] };
  const v = present(
    { title: "pi needs you", body: "dup / Tab", action: { name: "agent.focus", args: { terminal: "gone" } } },
    world,
    false,
  );
  assert.equal(v.card, null);
  assert.deepEqual(v.clicks, []);
});

test("while names are hidden the attached card is masked everywhere, tooltip included", () => {
  const world = {
    ...EMPTY,
    spaces: [{ id: "sp9", name: "kumi-secret", active: false, tabs: [{ id: "tab-9", index: 2, name: "Secret Tab", named: true, active: false }] }],
    agents: [{ address: "t1", pane: "p1", tab: "tab-9", program: PI }],
    panes: [{ pane: "p1", terminal: "t1", tab: "tab-9", focused: true, program: PI, title: "Fix the toast" }],
  };
  const v = present({ title: "pi needs you", body: "kumi-secret / Secret Tab", action: { name: "agent.focus", args: { terminal: "t1" } } }, world, true);
  assert.equal(v.card.message, "pi needs you");
  assert.ok(!v.card.space.includes("kumi-secret"), v.card.space);
  assert.ok(!v.card.title.includes("Secret Tab"), v.card.title);
  assert.ok(!v.details.includes("kumi-secret"), v.details);
  assert.ok(!v.details.includes("Secret Tab"), v.details);
});

test("no text is ever read as a destination: globals, explicits and space-only actions stay unattached", () => {
  const global = present({ title: "kumi / 2 · kumi", body: "hello" }, AGENT_WORLD, false);
  assert.equal(global.card, null);
  assert.deepEqual(global.clicks, []);

  const settings = { name: "app.settings", args: { section: "updates" } };
  const explicit = present({ title: "Update ready", action: settings }, AGENT_WORLD, false);
  assert.equal(explicit.card, null);
  assert.deepEqual(explicit.clicks, [settings]);

  const spaceOnly = { name: "space.select", args: { id: "sp2" } };
  const space = present({ title: "Space ready", action: spaceOnly }, AGENT_WORLD, false);
  assert.equal(space.card, null);
  assert.deepEqual(space.clicks, [spaceOnly]);

  const missing = present({ title: "Gone", action: { name: "tab.select", args: { id: "missing" } } }, AGENT_WORLD, false);
  assert.equal(missing.card, null);
  assert.deepEqual(missing.clicks, []);
});

test("an agent.focus whose terminal only exists as a terminal keeps its carrier action, without a card", () => {
  const action = { name: "agent.focus", args: { terminal: "t-orphan" } };
  const v = present({ title: "pi needs you", action }, { ...EMPTY, terminals: [{ address: "t-orphan" }] }, false);
  assert.equal(v.card, null);
  assert.deepEqual(v.clicks, [action]);
});

test("a fitHeight attached card keeps the complement whole and the space in the tooltip", () => {
  const v = present(
    { title: "pi needs you", body: "kumi / 2 · kumi\nsecond detail", fitHeight: true, action: { name: "agent.focus", args: { terminal: "t1" } } },
    AGENT_WORLD,
    false,
  );
  assert.equal(v.card.message, "pi needs you\nsecond detail");
  assert.equal(v.details, "kumi\n02 Fix the toast\npi needs you\nsecond detail");
});

test("a growing hidden card resolves the original space marker but only hints at masked names", () => {
  const v = present({
    title: "Check kumi", fitHeight: true, action: { name: "agent.focus", args: { terminal: "t1" } },
  }, AGENT_WORLD, true);
  assert.equal(v.card.spaceId, "sp2");
  assert.equal(v.details, `${alias.project("kumi")}\n02 ${v.card.title}\n${v.card.message}`);
  assert.doesNotMatch(v.details, /kumi|Fix the toast|sp2/);
});

test("a moved agent's card drops its old canonical place line, keeping only the real complement", () => {
  const world = {
    ...EMPTY,
    spaces: [
      { id: "sp-old", name: "old-secret", active: false, tabs: [{ id: "tab-old", index: 1, name: "Old Secret Tab", named: true, active: false }] },
      { id: "sp2", name: "kumi", active: true, tabs: [{ id: "tab-b", index: 2, name: "2 · kumi", named: false, active: true }] },
    ],
    agents: [{ address: "t1", pane: "p1", tab: "tab-b", program: PI }],
    panes: [{ pane: "p1", terminal: "t1", tab: "tab-b", focused: true, program: PI, title: "Fix the toast" }],
  };
  const p = {
    title: "pi needs you",
    // The agent moved: this place is canonical (it exists) but no longer its destination.
    body: "old-secret / Old Secret Tab\ncheck old-secret queue",
    action: { name: "agent.focus", args: { terminal: "t1" } },
  };
  const raw = present(p, world, false);
  assert.equal(raw.card.number, "02");
  assert.equal(raw.card.message, "pi needs you\ncheck old-secret queue");
  assert.ok(!raw.details.includes("Old Secret Tab"), raw.details);

  const masked = present(p, world, true);
  assert.equal(masked.card.message, `pi needs you\ncheck ${alias.project("old-secret")} queue`);
  assert.ok(!masked.card.message.includes("old-secret"), masked.card.message);
  assert.ok(!masked.details.includes("Old Secret Tab"), masked.details);
});

test("a moved agent's card also drops a place line whose tab no longer exists", () => {
  const p = {
    title: "pi needs you",
    body: "ghost-old / Ghost Tab\nnext step",
    action: { name: "agent.focus", args: { terminal: "t1" } },
  };
  const v = present(p, AGENT_WORLD, false);
  assert.equal(v.card.message, "pi needs you\nnext step");
  assert.ok(!v.details.includes("Ghost Tab"), v.details);
});

test("tab.select by index counts only unsettled tabs, displays the strip position, and clicks by the original index", () => {
  const world = {
    ...EMPTY,
    spaces: [{
      id: "sp1", name: "home-base", active: true,
      tabs: [
        { id: "s1", index: 1, name: "A", named: true, settled: true, active: false },
        { id: "s2", index: 2, name: "B", named: true, settled: false, active: true },
        { id: "s3", index: 3, name: "C", named: true, settled: true, active: false },
        { id: "s4", index: 4, name: "4", named: false, settled: false, active: false },
      ],
    }],
    panes: [{ pane: "p4", terminal: "t4", tab: "s4", focused: true, program: PI, title: "Dee" }],
  };
  const action = { name: "tab.select", args: { index: 2 } };
  const v = present({ title: "Update ready", action }, world, false);
  // Second unsettled tab is the fourth in the strip.
  assert.equal(v.card.number, "04");
  assert.equal(v.card.title, "Dee");
  assert.deepEqual(v.clicks, [action]);

  const beyond = present({ title: "Update ready", action: { name: "tab.select", args: { index: 3 } } }, world, false);
  assert.equal(beyond.card, null);
  assert.deepEqual(beyond.clicks, []);
});

test("an agent.focus that resolves only through its model pane clicks that pane by id, not by terminal", () => {
  const world = {
    ...EMPTY,
    spaces: TWO_SPACES,
    panes: [{ pane: "p2", terminal: "t2", tab: "tab-b", focused: true, program: ZSH, title: null }],
  };
  const v = present(
    { title: "pi needs you", body: "kumi / 2 · kumi", action: { name: "agent.focus", args: { terminal: "t2" } } },
    world,
    false,
  );
  assert.equal(v.card.number, "02");
  assert.deepEqual(v.clicks, [{ name: "pane.focus", args: { pane: "p2" } }]);
});

test("a finished sub-agent's toast is suppressed; its blocked alert and its parent's finish are not", () => {
  // A sub-agent terminal is one another terminal started (`hc run`): terminals() carries its
  // starter as `parent`. Herdr posts "<name> finished" for it like any agent; Kumi drops that one.
  const world = { ...EMPTY, terminals: [{ address: "tsub", parent: "t1" }, { address: "t1" }] };
  const finished = { title: "pi finished", body: "kumi / 2 · kumi", action: { name: "agent.focus", args: { terminal: "tsub" } } };
  assert.equal(subagentDone(finished, world), true);
  assert.equal(subagentDone({ ...finished, title: "An agent finished" }, world), true);

  // The same sub-agent needing the person keeps its alert.
  assert.equal(subagentDone({ ...finished, title: "pi needs you" }, world), false);
  // The parent's own finish keeps its toast.
  assert.equal(subagentDone({ ...finished, action: { name: "agent.focus", args: { terminal: "t1" } } }, world), false);
  // Nothing verifiable, nothing suppressed: a vanished terminal or a missing action keeps the toast.
  assert.equal(subagentDone({ ...finished, action: { name: "agent.focus", args: { terminal: "gone" } } }, world), false);
  assert.equal(subagentDone({ title: "pi finished" }, world), false);
  assert.equal(subagentDone({ ...finished, action: { name: "app.settings" } }, world), false);
});

test("Pi at rest between pi-subagents is not finished; its true finish, needs you and others are not held back", () => {
  // Pi's sub-agents live in its own terminal (no `parent`): between sequential tasks Pi reports
  // idle while a `pi-subagents` record of that same terminal still works or waits. Done records
  // stay behind, so only a working or blocked record holds the finish back, at once, no delay.
  const rec = (state) => ({ app: "pi-subagents", state });
  const piTerminal = (records, extra = {}) => ({
    address: "t1", program: { key: "pi", name: "Pi", agent: true }, report: { app: "pi", state: "idle" }, records, ...extra,
  });
  const finished = { title: "pi finished", body: "kumi / 2 · kumi", action: { name: "agent.focus", args: { terminal: "t1" } } };
  const only = (...terminals) => ({ ...EMPTY, terminals });

  // Two working reports, and done + working / blocked: still between sub-agents.
  for (const records of [
    { run1: rec("working"), run2: rec("working") },
    { run1: rec("done"), run2: rec("working") },
    { run1: rec("done"), run2: rec("blocked") },
  ]) assert.equal(subagentDone(finished, only(piTerminal(records))), true, JSON.stringify(records));

  // The true finish: every record done (or none, or only an error one), so the banner stays.
  for (const records of [
    { run1: rec("done"), run2: rec("done") },
    { run1: rec("done") },
    { run1: rec("done"), run2: rec("error") },
    {},
    null,
  ]) assert.equal(subagentDone(finished, only(piTerminal(records))), false, JSON.stringify(records));

  // Its need is still said, even while a record waits blocked.
  assert.equal(subagentDone({ ...finished, title: "pi needs you" }, only(piTerminal({ run2: rec("blocked") }))), false);

  // Another terminal's working record does not hold this finish back.
  assert.equal(subagentDone(finished, only(piTerminal({ run1: rec("done") }), piTerminal({ run9: rec("working") }, { address: "t9" }))), false);
  // A working record of another app is not a pi-subagents.
  assert.equal(subagentDone(finished, only(piTerminal({ run: { app: "other", state: "working" } }))), false);
  assert.equal(subagentDone(finished, only(piTerminal({ run: null }))), false);
  // Another agent's finish is not Pi's, pi-subagents records or not.
  const claude = { address: "t1", program: { key: "claude", name: "Claude Code", agent: true }, report: { app: "claude-code", state: "idle" }, records: { run: rec("working") } };
  assert.equal(subagentDone({ ...finished, title: "Claude Code finished" }, only(claude)), false);

  // Pi is identified by this terminal alone, by any of its three fields -- never by a title,
  // a pane or an agent entry elsewhere.
  for (const term of [
    { address: "t1", report: { app: "pi", state: "idle" }, records: { run: rec("working") } },
    { address: "t1", app: "pi", records: { run: rec("working") } },
    { address: "t1", program: { key: "pi" }, records: { run: rec("working") } },
    { address: "t1", report: { app: "pi", state: "idle", records: { run: rec("working") } } },
  ]) assert.equal(subagentDone(finished, only(term)), true, JSON.stringify(term));
  assert.equal(subagentDone(finished, only({ address: "t1", program: { name: "Pi", agent: true }, records: { run: rec("working") } })), false, "the name alone proves nothing");
  assert.equal(subagentDone(finished, {
    ...EMPTY, terminals: [claude], agents: [{ address: "t1", app: "pi", program: PI }], panes: [{ terminal: "t1", app: "pi", program: PI }],
  }), false, "a pane or agent saying pi is not this terminal");

  // A starter (`parent`) still suppresses on its own, whatever the records say.
  assert.equal(subagentDone(finished, only(piTerminal({ run: rec("done") }, { parent: "t0" }))), true);
  assert.equal(subagentDone({ ...finished, title: "Claude Code finished" }, only({ ...claude, parent: "t0" })), true);

  // Ordinary and error notifications are never held back.
  const busy = only(piTerminal({ run: rec("working") }));
  assert.equal(subagentDone({ title: "pi finished", level: "success" }, busy), false);
  assert.equal(subagentDone({ ...finished, level: "error" }, busy), false);
  assert.equal(subagentDone({ title: "pi finished soon", level: "error", action: finished.action }, busy), false);
});

// --- Contextual source: a notification that resolves to no tab still knows its agent, terminal or tool. ---

const MAKE = { name: "Make", icon: "icons/make.svg", tint: true, agent: false, shell: false };
const SENSITIVE = { name: "secret-api", icon: "icons/secret-api.svg", tint: true, agent: false, shell: false };
const TOOL_WORLD = {
  ...EMPTY,
  spaces: TWO_SPACES,
  panes: [
    { pane: "p-make", terminal: "t-make", tab: "tab-b", focused: false, program: MAKE, title: null },
    { pane: "p-shell", terminal: "t-shell", tab: "tab-b", focused: false, program: ZSH, title: null },
    { pane: "p-bare", terminal: "t-bare", tab: "tab-b", focused: false, program: null, title: null },
    { pane: "p-mod", terminal: null, mod: "kumi-files", tab: "tab-b", title: "Files" },
    { pane: "p-dest", terminal: "t-other", tab: "tab-a", focused: true, program: ZSH, title: null },
  ],
  terminals: [
    { address: "t-make", program: MAKE },
    { address: "t-shell", program: ZSH },
    { address: "t-bare", program: null },
    { address: "t-secret", program: SENSITIVE },
    { address: "t-stray" },
  ],
};
const peek = (terminal, extra = {}) => present(
  { title: "Build finished", body: "kumi / 2 · kumi", action: { name: "terminal.peek", args: { terminal } }, ...extra },
  TOOL_WORLD,
  false,
);

test("a tool toast with no card carries its program as its source, its words and click untouched", () => {
  const v = peek("t-make");
  assert.equal(v.card, null);
  assert.deepEqual(v.source, { program: MAKE });
  assert.deepEqual([v.title, v.body], ["Build finished", "kumi / 2 · kumi"]);
  assert.deepEqual(v.clicks, [{ name: "terminal.peek", args: { terminal: "t-make" } }]);
  // terminal.show names the requested terminal, never the pane it would be shown in.
  const shownIn = present(
    { title: "Build finished", action: { name: "terminal.show", args: { terminal: "t-make", pane: "p-dest" } } },
    TOOL_WORLD,
    false,
  );
  assert.deepEqual(shownIn.source, { program: MAKE });
  // pane.focus by terminal alone promises no tab (no card), but still knows its program.
  const byTerminal = present(
    { title: "Deploy failed", action: { name: "pane.focus", args: { terminal: "t-make" } } },
    TOOL_WORLD,
    false,
  );
  assert.equal(byTerminal.card, null);
  assert.deepEqual(byTerminal.source, { program: MAKE });
});

test("a shell or program-less terminal is a plain terminal source; an unknown target has none", () => {
  assert.deepEqual(peek("t-shell").source, { terminal: true });
  assert.deepEqual(peek("t-bare").source, { terminal: true });
  assert.equal(peek("t-gone").source, null);
  // An orphan agent terminal (no pane, no tab) is a plain terminal, its carrier action kept.
  const orphan = present(
    { title: "pi needs you", action: { name: "agent.focus", args: { terminal: "t-stray" } } },
    TOOL_WORLD,
    false,
  );
  assert.equal(orphan.card, null);
  assert.deepEqual(orphan.source, { terminal: true });
  // A vanished agent names nobody.
  const gone = present(
    { title: "pi needs you", action: { name: "agent.focus", args: { terminal: "t-gone" } } },
    TOOL_WORLD,
    false,
  );
  assert.equal(gone.source, null);
});

test("only showing actions identify a source: kill, close, undo and a mod pane stay generic", () => {
  for (const action of [
    { name: "terminal.kill", args: { terminal: "t-make" } },
    { name: "pane.close", args: { pane: "p-make" } },
    { name: "kumi-tabs.undo", args: { terminal: "t-make" } },
    { name: "logs.show", args: { terminal: "t-make" } },
  ]) {
    assert.equal(present({ title: "Done", action }, TOOL_WORLD, false).source, null, action.name);
  }
  const mod = present({ title: "Files changed", action: { name: "pane.focus", args: { pane: "p-mod" } } }, TOOL_WORLD, false);
  assert.equal(mod.source, null, "a mod pane is no terminal");
});

test("a card already glyphs its program: no second source is carried", () => {
  const v = present(
    { title: "Deploy failed", body: "Build broke", action: { name: "pane.focus", args: { pane: "p-make" } } },
    TOOL_WORLD,
    false,
  );
  assert.ok(v.card);
  assert.deepEqual(v.card.program, MAKE);
  assert.equal(v.source, null);
});

test("hide names: a program whose own name is hidden becomes a plain terminal, never drawn raw", () => {
  const world = { ...TOOL_WORLD, spaces: [{ id: "sp9", name: "secret-api", active: true, tabs: [{ id: "tab-9", name: "Tab", named: true }] }] };
  const note = { title: "secret-api runner finished", action: { name: "terminal.peek", args: { terminal: "t-secret" } } };
  assert.deepEqual(present(note, world, true).source, { terminal: true });
  assert.deepEqual(present(note, world, false).source, { program: SENSITIVE });
  // An ordinary program stays itself while hidden, as its name already does in a title.
  assert.deepEqual(present({ title: "Build finished", action: { name: "terminal.peek", args: { terminal: "t-make" } } }, world, true).source, { program: MAKE });
});

test("a login keeps its format: no card, and Copy still holds the real command", () => {
  const v = present(
    { title: "Couldn't create the space", body: "MyVPS-01 needs login; run hc machine login MyVPS-01" },
    AGENT_WORLD,
    false,
  );
  assert.equal(v.card, null);
  assert.deepEqual(v.clicks, []);
  assert.equal(v.login.command, "hc machine login MyVPS-01");
});
