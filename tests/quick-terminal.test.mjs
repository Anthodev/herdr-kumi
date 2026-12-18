import assert from "node:assert/strict";
import { test } from "node:test";
import { createQuickTerminal, lookupLocalTerminal } from "../mods/kumi-quick-terminal/controller.js";

// A fake Herdr: spaces, tabs, panes and core terminals in plain arrays, mutated by the
// commands the controller runs the way Herdr would (park drops the pane, an exit closes
// the dialog showing the terminal). Sleep is instant; the polls find their state at once.
function fakeHerdr() {
  const state = {
    spaces: [
      {
        id: "s1", machine: null, folder: "/work/a",
        tabs: [{ id: "tab-a", name: "1", named: false }],
      },
      {
        id: "s2", machine: null, folder: "/work/b",
        tabs: [{ id: "tab-b", name: "1", named: false }],
      },
      {
        id: "s3", machine: "vps", folder: "/elsewhere",
        tabs: [{ id: "tab-c", name: "1", named: false }],
      },
    ],
    panes: [
      { pane: "pane-a", terminal: "term-a", tab: "tab-a", cwd: "/work/a" },
      { pane: "pane-b", terminal: "term-b", tab: "tab-b", cwd: "/work/b" },
      { pane: "pane-c", terminal: "term-c", tab: "tab-c", cwd: "/elsewhere" },
    ],
    terminals: [
      { address: "term-a", state: "live" },
      { address: "term-b", state: "live" },
      { address: "term-c", state: "live" },
    ],
    active: { space: "s1", tab: "tab-a" },
    ready: true,
    owners: [],
    focused: { space: "s1", tab: "tab-a", pane: "pane-a", terminal: "term-a", cwd: "/work/a" },
    rows: new Map([["term-a", { total: 5, rows: [] }], ["term-b", { total: 5, rows: [] }]]),
    overlays: new Map(),
    calls: { run: [], open: [], close: [], notify: [] },
    seq: 0,
    flags: { failCreate: false, failPark: false, dieOnPark: false, throwOpen: false },
  };
  const next = (what) => {
    state.seq += 1;
    return `${what}-${state.seq}`;
  };
  const dropTab = (tabId) => {
    for (const space of state.spaces) space.tabs = space.tabs.filter((t) => t.id !== tabId);
    const gone = state.panes.filter((p) => p.tab === tabId).map((p) => p.terminal);
    state.panes = state.panes.filter((p) => p.tab !== tabId);
    state.terminals = state.terminals.filter((t) => !gone.includes(t.address));
  };
  const host = {
    focused: () => state.focused,
    spaces: () => state.spaces.map((space) => ({
      ...space, active: space.id === state.active.space,
      tabs: space.tabs.map((tab) => ({ ...tab, active: tab.id === state.active.tab })),
    })),
    ready: () => state.ready,
    load: () => structuredClone(state.owners),
    save: (owners) => { state.owners = structuredClone(owners); },
    panes: () => state.panes,
    terminals: () => state.terminals,
    lookupTerminal: async (address) => state.terminals.find((t) => t.address === address) ?? "missing",
    terminalRows: (address) => state.rows.get(address) ?? null,
    frame: () => ({ background: "#101010", border: "#f0a000", head: 32 }),
    sleep: async () => {},
    notify: (note) => state.calls.notify.push(note),
    run: (name, args) => {
      state.calls.run.push([name, args]);
      if (name === "tab.new") {
        if (state.flags.failCreate) return;
        const space = state.spaces.find((s) => s.id === args.space);
        const tab = next("tab");
        const terminal = next("term");
        space.tabs.push({ id: tab, name: args.name, named: true });
        state.panes.push({ pane: next("pane"), terminal, tab, cwd: args.folder ?? space.folder });
        state.terminals.push({ address: terminal, pid: state.seq, created_ms: state.seq, cwd: args.folder ?? space.folder, state: "live" });
      }
      if (name === "terminal.park") {
        const pane = state.panes.find((p) => p.terminal === args.terminal);
        if (state.flags.dieOnPark) {
          if (pane) dropTab(pane.tab);
          state.terminals = [
            ...state.terminals.filter((t) => t.address !== args.terminal),
            { address: args.terminal, state: "finished", exit_code: 0 },
          ];
          return;
        }
        if (state.flags.failPark) return;
        if (pane) {
          state.panes = state.panes.filter((p) => p.terminal !== args.terminal);
          for (const space of state.spaces) space.tabs = space.tabs.filter((t) => t.id !== pane.tab);
        }
      }
      if (name === "tab.close") dropTab(args.id);
      if (name === "terminal.kill") {
        const pane = state.panes.find((p) => p.terminal === args.terminal);
        if (pane) dropTab(pane.tab);
        state.terminals = state.terminals.filter((t) => t.address !== args.terminal);
      }
    },
    openOverlay: (spec) => {
      state.calls.open.push(spec);
      if (state.flags.throwOpen) throw new Error("no window");
      const id = next("ov");
      const block = spec.layout.children.find((c) => c.content?.terminal);
      state.overlays.set(id, block.content.terminal);
      state.rows.set(block.content.terminal, { total: 5, rows: [] });
      return id;
    },
    closeOverlay: (id) => {
      state.calls.close.push(id);
      const address = state.overlays.get(id);
      if (address) state.rows.set(address, null);
      state.overlays.delete(id);
    },
  };
  const inSpace = (space, tab = space.tabs[0]) => {
    const pane = state.panes.find((p) => p.tab === tab.id);
    state.active = { space: space.id, tab: tab.id };
    state.focused = {
      space: space.id, tab: tab.id, pane: pane?.pane ?? null,
      terminal: pane?.terminal ?? null, cwd: pane?.cwd ?? space.folder,
    };
  };
  // Herdr closing the dialog itself (its terminal ended, or a close by exact id elsewhere).
  const closeShown = () => {
    for (const [id, address] of state.overlays) {
      state.rows.set(address, null);
      state.overlays.delete(id);
    }
  };
  const exit = (address) => {
    state.terminals = state.terminals.filter((t) => t.address !== address);
    state.panes = state.panes.filter((p) => p.terminal !== address);
    state.rows.set(address, null);
    for (const [id, shown] of state.overlays) {
      if (shown === address) state.overlays.delete(id);
    }
  };
  return { state, host, inSpace, closeShown, exit, dropTab };
}

const runs = (state, name) => state.calls.run.filter(([n]) => n === name).map(([, args]) => args);
const shown = (state) => [...state.overlays.entries()];

test("first press creates a local shell in the focused folder, parks it and opens the 70% dialog", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  const starts = runs(fake.state, "tab.new");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].space, "s1");
  assert.equal(starts[0].folder, "/work/a");
  assert.equal(starts[0].focus, false);
  assert.match(starts[0].name, /^quick-terminal-/);
  assert.equal(runs(fake.state, "terminal.park").length, 1);
  assert.equal(fake.state.panes.some((p) => p.tab === starts[0].name), false);
  assert.equal(fake.state.panes.filter((p) => p.terminal === runs(fake.state, "terminal.park")[0].terminal).length, 0);

  assert.equal(fake.state.calls.open.length, 1);
  const spec = fake.state.calls.open[0];
  assert.equal(spec.kind, "dialog");
  assert.equal(spec.modal, true);
  assert.equal(spec.frame, "none");
  assert.equal(spec.width, 0.7);
  assert.equal(spec.height, 0.7);
  assert.equal(spec.layout.background, "#101010");
  assert.deepEqual(spec.layout.border, { width: 1, color: "#f0a000" });
  assert.deepEqual(spec.layout.children[0], {
    type: "block", size: { px: 32 },
    content: { mod: "kumi-quick-terminal", props: { part: "head" } },
  });
  assert.deepEqual(spec.layout.children[1], {
    type: "block", content: { terminal: runs(fake.state, "terminal.park")[0].terminal },
  });
  assert.equal(shown(fake.state).length, 1);
  assert.equal(quick.snapshot().overlay, shown(fake.state)[0][0]);
});

test("second press closes the exact dialog without ending the shell; third reopens it", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const [firstId, address] = shown(fake.state)[0];

  await quick.toggle();
  assert.deepEqual(fake.state.calls.close, [firstId]);
  assert.equal(shown(fake.state).length, 0);
  assert.equal(fake.state.terminals.some((t) => t.address === address), true);
  assert.equal(runs(fake.state, "terminal.kill").length, 0);

  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(runs(fake.state, "terminal.park").length, 1);
  assert.equal(shown(fake.state).length, 1);
  assert.equal(shown(fake.state)[0][1], address);
  assert.notEqual(shown(fake.state)[0][0], firstId);
});

test("rapid presses settle one at a time: one creation, then open and close in order", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await Promise.all([quick.toggle(), quick.toggle(), quick.toggle()]);
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(shown(fake.state).length, 1);

  const address = shown(fake.state)[0][1];
  await Promise.all([quick.toggle(), quick.toggle()]);
  assert.equal(shown(fake.state).length, 1);
  assert.equal(shown(fake.state)[0][1], address);
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(fake.state.calls.close.length, 2);

  await quick.toggle();
  assert.equal(shown(fake.state).length, 0);
});

test("a dialog closed outside the controller reopens on the next press, same shell", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const address = shown(fake.state)[0][1];

  fake.closeShown();
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(shown(fake.state).length, 1);
  assert.equal(shown(fake.state)[0][1], address);
});

test("a shell exited while hidden is recreated in the focused folder on the next press", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const address = shown(fake.state)[0][1];
  await quick.toggle();
  fake.exit(address);

  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 2);
  assert.equal(shown(fake.state).length, 1);
  assert.notEqual(shown(fake.state)[0][1], address);
});

test("a shell exited while its dialog is open is recreated on the next press", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const address = shown(fake.state)[0][1];
  fake.exit(address);
  assert.equal(shown(fake.state).length, 0);

  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 2);
  assert.equal(shown(fake.state).length, 1);
  assert.notEqual(shown(fake.state)[0][1], address);
});

for (const replacing of [false, true]) {
  const reason = replacing ? "replacement after exit" : "first open";
  test(`${reason} survives terminal snapshot lag before and after the park lands`, async () => {
    const fake = fakeHerdr();
    const quick = createQuickTerminal(fake.host);
    if (replacing) {
      await quick.toggle();
      fake.exit(quick.snapshot().terminal);
    }

    const { run, terminals } = fake.host;
    let address;
    let park;
    let polls = 0;
    fake.host.run = (name, args) => {
      if (name === "terminal.park") park = () => run(name, args);
      else run(name, args);
      if (name === "tab.new") address = terminals().at(-1).address;
    };
    fake.host.terminals = () => {
      // First absent with the pane already published, then live but still attached,
      // then absent again after the asynchronous park drops the pane.
      if (polls === 1 || polls >= 4) return terminals();
      return terminals().filter((t) => t.address !== address);
    };
    fake.host.sleep = async () => {
      if (!address) return;
      polls++;
      assert.equal(shown(fake.state).length, 0);
      if (polls === 2) park();
    };
    await quick.toggle();

    const expectedStarts = replacing ? 2 : 1;
    assert.equal(polls, 4, "must wait for both the pane removal and the live terminal snapshot");
    assert.equal(runs(fake.state, "tab.new").length, expectedStarts);
    assert.deepEqual(runs(fake.state, "terminal.park").slice(-1), [{ terminal: address }]);
    assert.equal(runs(fake.state, "terminal.park").length, expectedStarts);
    assert.equal(quick.snapshot().terminal, address);
    assert.equal(shown(fake.state)[0][1], address);
    assert.equal(fake.state.calls.notify.length, 0);
  });
}

test("a short snapshot gap on the next press does not discard a published parked shell", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const { terminal, overlay } = quick.snapshot();

  const { terminals } = fake.host;
  fake.host.terminals = () => terminals().filter((t) => t.address !== terminal);
  fake.host.sleep = async () => { fake.host.terminals = terminals; };
  await quick.toggle();
  assert.deepEqual(fake.state.calls.close, [overlay]);
  assert.equal(quick.snapshot().terminal, terminal);
  assert.equal(runs(fake.state, "tab.new").length, 1);
});

test("a park timeout retains the owned shell and a later toggle recovers it without another tab", async () => {
  const fake = fakeHerdr();
  const { run, terminals } = fake.host;
  let parked;
  fake.host.run = (name, args) => {
    run(name, args);
    if (name === "terminal.park") parked = args.terminal;
  };
  fake.host.terminals = () => terminals().filter((t) => t.address !== parked);
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  assert.ok(parked);
  assert.equal(quick.snapshot().terminal, parked);
  assert.equal(shown(fake.state).length, 0);
  assert.equal(fake.state.calls.notify.length, 1);
  assert.doesNotMatch(fake.state.calls.notify[0].body, /exited/);
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(shown(fake.state).length, 0);

  fake.host.terminals = terminals;
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(runs(fake.state, "terminal.park").length, 1);
  assert.equal(runs(fake.state, "terminal.kill").length, 0);
  assert.equal(runs(fake.state, "tab.close").length, 0);
  assert.equal(shown(fake.state)[0][1], parked);
});

test("pressing from a remote space does not create a shell", async () => {
  const fake = fakeHerdr();
  fake.inSpace(fake.state.spaces[2]);
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  assert.equal(runs(fake.state, "tab.new").length, 0);
  assert.equal(fake.state.calls.open.length, 0);
  assert.equal(fake.state.calls.notify.length, 1);
  assert.match(fake.state.calls.notify[0].body, /local/);
});

test("tabs in one space own distinct shells; splits and layout remounts reuse the same process and cwd", async () => {
  const fake = fakeHerdr();
  const { state, host, inSpace } = fake;
  const [space] = state.spaces;
  const [tabA] = space.tabs;
  const tabB = state.spaces[1].tabs.pop();
  space.tabs.push(tabB);
  let quick = createQuickTerminal(host);
  const shell = () => state.terminals.find((t) => t.address === shown(state)[0][1]);

  await quick.toggle();
  const a = shell();
  assert.equal(a.cwd, "/work/a");
  a.cwd = "/tmp/cd-inside-a";
  await quick.toggle();

  inSpace(space, tabB);
  await quick.toggle();
  const b = shell();
  assert.equal(b.cwd, "/work/b");
  assert.notEqual(b.address, a.address);
  assert.notEqual(b.pid, a.pid);
  b.cwd = "/tmp/cd-inside-b";
  quick.dispose();
  assert.deepEqual(shown(state), []);

  const split = { pane: "pane-a-split", terminal: "term-a-split", tab: tabA.id, cwd: "/work/split", focused: true };
  state.panes.push(split);
  state.focused = { ...split, space: space.id };
  state.active = { space: space.id, tab: tabA.id };
  quick = createQuickTerminal(host);
  await quick.toggle();
  assert.equal(shell(), a);
  assert.equal(shell().cwd, "/tmp/cd-inside-a");
  await quick.toggle();

  inSpace(space, tabB);
  await quick.toggle();
  assert.equal(shell(), b);
  assert.equal(shell().cwd, "/tmp/cd-inside-b");
  assert.deepEqual(state.calls.run.map(([name]) => name), ["tab.new", "terminal.park", "tab.new", "terminal.park"]);
  await quick.toggle();

  fake.exit(a.address);
  state.focused = { ...split, space: space.id };
  state.active = { space: space.id, tab: tabA.id };
  await quick.toggle();
  assert.notEqual(shell().address, a.address);
  assert.notEqual(shell().pid, a.pid);
  assert.equal(shell().cwd, "/work/split");
  await quick.toggle();

  inSpace(space, tabB);
  await quick.toggle();
  assert.equal(shell(), b);
  assert.equal(shell().cwd, "/tmp/cd-inside-b");
});

test("the first press uses a focused split and overlay focus cannot redirect a press", async () => {
  const fake = fakeHerdr();
  const { state, host } = fake;
  const split = { pane: "pane-a-split", terminal: "term-a-split", tab: "tab-a", cwd: "/work/split", focused: true };
  state.panes.push(split);
  state.focused = { ...split, space: "s1" };
  const quick = createQuickTerminal(host);
  await quick.toggle();
  const [[id, address]] = shown(state);
  assert.equal(runs(state, "tab.new")[0].folder, "/work/split");

  // A native layout terminal has no model pane, and its cwd is not the seed.
  state.focused = { space: "s2", tab: "tab-b", pane: null, terminal: address, cwd: "/inside-dialog" };
  split.focused = false;
  await quick.toggle();
  assert.deepEqual(state.calls.close, [id]);
  await quick.toggle();
  assert.equal(shown(state)[0][1], address);

  // Simulate the overlay terminal remaining focused in the closing snapshot.
  // Refresh the actual underlying pane's cwd, not the parked shell's cwd.
  state.focused = { ...split, space: "s1" };
  await quick.toggle();
  await quick.toggle();
  state.focused = { space: "s2", tab: "tab-b", pane: null, terminal: address, cwd: "/inside-dialog" };
  split.cwd = "/work/split-current";
  fake.exit(address);
  await quick.toggle();
  assert.equal(runs(state, "tab.new")[1].folder, "/work/split-current");
});

test("remote tabs never display an existing local shell", async () => {
  const fake = fakeHerdr();
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  const [[id, address]] = shown(fake.state);
  fake.inSpace(fake.state.spaces[2]);
  await quick.toggle();
  assert.deepEqual(fake.state.calls.close, [id]);
  assert.deepEqual(shown(fake.state), []);
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(fake.state.calls.notify.length, 1);
  assert.match(fake.state.calls.notify[0].body, /local/);
  fake.inSpace(fake.state.spaces[0]);
  await quick.toggle();
  assert.equal(shown(fake.state)[0][1], address);
});

test("queued presses keep their own tab and pane folder while a different tab parks", async () => {
  const fake = fakeHerdr();
  const { state, host, inSpace } = fake;
  const { run } = host;
  let landPark;
  let resumePoll;
  host.run = (name, args) => {
    if (name === "terminal.park" && !landPark) landPark = () => run(name, args);
    else run(name, args);
  };
  host.sleep = () => new Promise((resolve) => { resumePoll = resolve; });
  const quick = createQuickTerminal(host);
  const a = quick.toggle();
  await new Promise(setImmediate);
  assert.ok(landPark);
  assert.ok(resumePoll);

  inSpace(state.spaces[1]);
  state.focused.cwd = "/work/b-at-press";
  const b = quick.toggle();
  state.focused.cwd = "/work/b-after-press";
  landPark();
  resumePoll();
  await Promise.all([a, b]);

  const [aPark, bPark] = runs(state, "terminal.park");
  assert.deepEqual(runs(state, "tab.new").map(({ folder }) => folder), ["/work/a", "/work/b-at-press"]);
  assert.deepEqual(state.calls.open.map((spec) => spec.layout.children[1].content.terminal), [bPark.terminal]);
  assert.notEqual(aPark.terminal, bPark.terminal);
});

test("closing the owner during an asynchronous park forgets it without killing the shell", async () => {
  const fake = fakeHerdr();
  const { state, host, inSpace, dropTab } = fake;
  const { run } = host;
  host.run = (name, args) => {
    run(name, args);
    if (name === "terminal.park") {
      dropTab("tab-a");
      inSpace(state.spaces[1]);
    }
  };
  const quick = createQuickTerminal(host);
  await quick.toggle();
  const [{ terminal }] = runs(state, "terminal.park");
  assert.deepEqual(state.owners, []);
  assert.deepEqual(shown(state), []);
  assert.ok(state.terminals.some((t) => t.address === terminal));
  assert.equal(runs(state, "terminal.kill").length, 0);
});

test("inventory refresh drops closed owners, closes the exact overlay and leaves the process recoverable", async () => {
  const fake = fakeHerdr();
  const { state, host, inSpace, dropTab } = fake;
  const quick = createQuickTerminal(host);
  await quick.toggle();
  const [[id, address]] = shown(state);
  dropTab("tab-a");
  inSpace(state.spaces[1]);
  state.ready = false;
  await quick.refresh();
  assert.equal(state.owners.length, 1, "an unavailable layout is not evidence of closure");

  state.ready = true;
  await quick.refresh();
  assert.deepEqual(state.owners, []);
  assert.deepEqual(shown(state), []);
  assert.deepEqual(state.calls.close, [id]);
  assert.equal(runs(state, "terminal.kill").length, 0);
  assert.ok(state.terminals.some((t) => t.address === address));

  await quick.toggle();
  assert.notEqual(shown(state)[0][1], address);
});

test("a focused mod pane creates in its space folder", async () => {
  const fake = fakeHerdr();
  fake.state.focused = { space: "s1", tab: "tab-a", pane: null, terminal: null, cwd: null };
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  assert.equal(runs(fake.state, "tab.new")[0].folder, "/work/a");
  assert.equal(shown(fake.state).length, 1);
});

test("with nothing focused it only notifies", async () => {
  const fake = fakeHerdr();
  fake.state.focused = null;
  fake.state.active = {};
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  assert.equal(runs(fake.state, "tab.new").length, 0);
  assert.equal(fake.state.calls.notify.length, 1);
});

test("a failed park leaves the live starter intact and retries its exact address", async () => {
  const fake = fakeHerdr();
  fake.state.flags.failPark = true;
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();

  const [{ terminal }] = runs(fake.state, "terminal.park");
  assert.deepEqual(shown(fake.state), []);
  assert.equal(runs(fake.state, "terminal.kill").length, 0);
  assert.equal(runs(fake.state, "tab.close").length, 0);
  assert.equal(fake.state.calls.notify.length, 1);
  assert.ok(fake.state.panes.some((p) => p.terminal === terminal));

  fake.state.flags.failPark = false;
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.deepEqual(runs(fake.state, "terminal.park"), [{ terminal }, { terminal }]);
  assert.equal(shown(fake.state)[0][1], terminal);
});

test("a park that lands after the timeout is reused without a second command or cleanup", async () => {
  const fake = fakeHerdr();
  fake.state.flags.failPark = true;
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  assert.deepEqual(shown(fake.state), []);

  const [{ terminal }] = runs(fake.state, "terminal.park");
  const pane = fake.state.panes.find((p) => p.terminal === terminal);
  fake.state.panes = fake.state.panes.filter((p) => p !== pane);
  fake.state.spaces[0].tabs = fake.state.spaces[0].tabs.filter((t) => t.id !== pane.tab);
  await quick.toggle();

  assert.equal(runs(fake.state, "terminal.kill").length, 0);
  assert.equal(runs(fake.state, "terminal.park").length, 1);
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(shown(fake.state)[0][1], terminal);
});

test("a layout switch during an asynchronous park reuses the recorded starter", async () => {
  const fake = fakeHerdr();
  const { host, state } = fake;
  const { run } = host;
  let landPark;
  const sleepers = [];
  host.run = (name, args) => {
    if (name === "terminal.park") landPark = () => run(name, args);
    else run(name, args);
  };
  host.sleep = () => new Promise((resolve) => { sleepers.push(resolve); });
  const a = createQuickTerminal(host);
  const oldPress = a.toggle();
  await new Promise(setImmediate);
  assert.ok(landPark);
  a.dispose();
  const b = createQuickTerminal(host);
  const newPress = b.toggle();
  await new Promise(setImmediate);
  assert.equal(sleepers.length, 2);
  assert.deepEqual(shown(state), []);

  landPark();
  for (const resolve of sleepers) resolve();
  await Promise.all([oldPress, newPress]);
  assert.equal(runs(state, "tab.new").length, 1);
  assert.equal(runs(state, "terminal.park").length, 1);
  assert.equal(state.calls.open.length, 1);
  assert.equal(shown(state)[0][1], runs(state, "terminal.park")[0].terminal);
});

test("remount before the starter is published does not dispatch a second tab.new", async () => {
  const { host, state } = fakeHerdr();
  const { run } = host;
  const creates = [];
  const sleepers = [];
  host.run = (name, args) => {
    if (name === "tab.new") creates.push(() => run(name, args));
    else run(name, args);
  };
  host.sleep = () => new Promise((resolve) => { sleepers.push(resolve); });
  const a = createQuickTerminal(host);
  const oldPress = a.toggle();
  await new Promise(setImmediate);
  a.dispose();
  const b = createQuickTerminal(host);
  const newPress = b.toggle();
  await new Promise(setImmediate);
  assert.equal(creates.length, 1);
  assert.equal(sleepers.length, 2);

  creates[0]();
  for (const resolve of sleepers) resolve();
  await Promise.all([oldPress, newPress]);
  assert.equal(runs(state, "terminal.park").length, 1);
  assert.equal(state.calls.open.length, 1);
});

test("a saved address reused by another core terminal does not adopt that process", async () => {
  const { host, state } = fakeHerdr();
  const a = createQuickTerminal(host);
  await a.toggle();
  const [[, address]] = shown(state);
  a.dispose();
  const i = state.terminals.findIndex((t) => t.address === address);
  const unrelated = { address, state: "live", created_ms: state.terminals[i].created_ms + 100, cwd: "/unrelated" };
  state.terminals[i] = unrelated;
  const b = createQuickTerminal(host);
  await b.toggle();

  assert.notEqual(shown(state)[0][1], address);
  assert.ok(state.terminals.includes(unrelated));
  assert.equal(runs(state, "terminal.kill").length, 0);
});

test("an unrecorded parked shell is left alone rather than migrated into the active tab", async () => {
  const fake = fakeHerdr();
  const old = { address: "old-singleton", pid: 987, cwd: "/running", state: "live" };
  fake.state.terminals.push(old);
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  assert.ok(fake.state.terminals.includes(old));
  assert.notEqual(shown(fake.state)[0][1], old.address);
  assert.equal(runs(fake.state, "terminal.kill").length, 0);
});

test("a terminal missing from app snapshots only gets replaced after the core confirms absence", async () => {
  const { host, state } = fakeHerdr();
  const quick = createQuickTerminal(host);
  await quick.toggle();
  const [[, address]] = shown(state);
  await quick.toggle();

  const { terminals, lookupTerminal } = host;
  host.terminals = () => terminals().filter((t) => t.address !== address);
  let polls = 0;
  let probes = 0;
  host.sleep = async () => { polls++; };
  host.lookupTerminal = async () => { probes++; return null; };
  await quick.toggle();
  assert.ok(polls >= 10);
  assert.equal(probes, 1);
  assert.equal(runs(state, "tab.new").length, 1);
  assert.equal(quick.snapshot().terminal, address);
  assert.deepEqual(shown(state), []);

  host.terminals = () => terminals().map((t) => t.address === address ? { address, state: "live" } : t);
  await quick.toggle();
  assert.equal(probes, 2, "a partial record also needs proof of process identity");
  assert.equal(runs(state, "tab.new").length, 1);
  assert.deepEqual(shown(state), []);

  host.lookupTerminal = lookupTerminal;
  await quick.toggle();
  assert.equal(shown(state)[0][1], address);
  assert.equal(runs(state, "tab.new").length, 1);

  state.terminals = state.terminals.filter((t) => t.address !== address);
  state.focused.cwd = "/work/after-exit";
  await quick.toggle();
  assert.equal(runs(state, "tab.new")[1].folder, "/work/after-exit");
  assert.notEqual(shown(state)[0][1], address);
});

test("a starter that disappears while parking is recoverable after definitive absence", async () => {
  const fake = fakeHerdr();
  const { host, state, exit } = fake;
  const { run } = host;
  let first = true;
  host.run = (name, args) => {
    run(name, args);
    if (name === "terminal.park" && first) {
      first = false;
      exit(args.terminal);
    }
  };
  const quick = createQuickTerminal(host);
  await quick.toggle();
  assert.deepEqual(shown(state), []);
  assert.deepEqual(state.owners, []);
  assert.match(state.calls.notify[0].body, /exited/);

  await quick.toggle();
  assert.equal(runs(state, "tab.new").length, 2);
  assert.notEqual(shown(state)[0][1], runs(state, "terminal.park")[0].terminal);
});

test("a live but not parked core record cannot settle a starter missing from app snapshots", async () => {
  const { host, state } = fakeHerdr();
  const { run, terminals, lookupTerminal } = host;
  let address;
  host.run = (name, args) => {
    run(name, args);
    if (name === "terminal.park") address = args.terminal;
  };
  host.terminals = () => terminals().filter((t) => t.address !== address);
  let keep = true;
  host.lookupTerminal = async (id) => ({ ...await lookupTerminal(id), keep });

  const quick = createQuickTerminal(host);
  await quick.toggle();
  assert.equal(quick.snapshot().terminal, address);
  assert.deepEqual(shown(state), []);

  keep = false;
  await quick.toggle();
  assert.equal(shown(state)[0][1], address);
  assert.equal(runs(state, "tab.new").length, 1);
  assert.equal(runs(state, "terminal.park").length, 1);
});

test("a late starter keeps its identity after a creation timeout and layout remount", async () => {
  const { host, state } = fakeHerdr();
  const { run } = host;
  const creates = [];
  host.run = (name, args) => {
    if (name === "tab.new") creates.push(() => run(name, args));
    else run(name, args);
  };
  const a = createQuickTerminal(host);
  await a.toggle();
  assert.equal(creates.length, 1);
  const [pending] = state.owners;
  assert.match(pending.name, /^quick-terminal-/);
  a.dispose();

  const b = createQuickTerminal(host);
  await b.toggle();
  assert.equal(creates.length, 1);
  assert.deepEqual(state.owners, [pending]);
  assert.deepEqual(shown(state), []);

  creates[0]();
  await b.toggle();
  assert.equal(creates.length, 1);
  assert.equal(runs(state, "tab.new")[0].name, pending.name);
  assert.equal(runs(state, "terminal.park").length, 1);
  assert.equal(shown(state)[0][1], runs(state, "terminal.park")[0].terminal);
});

test("core fallback accepts only exact local IDs and structured replies", async () => {
  const live = { address: "t7", state: "live", created_ms: 123 };
  const calls = [];
  let result = { code: 0, stdout: JSON.stringify(live), stderr: "" };
  const exec = async (...args) => { calls.push(args); return result; };

  assert.equal(await lookupLocalTerminal(exec, "vps/t7"), null);
  assert.equal(await lookupLocalTerminal(exec, "someone-name"), null);
  assert.equal(await lookupLocalTerminal(exec, "t7\n"), null);
  assert.deepEqual(calls, []);
  assert.deepEqual(await lookupLocalTerminal(exec, "t7"), live);
  assert.deepEqual(calls, [["hc", ["get", "t7", "--json"], { on: null, timeout: 2000 }]]);

  result = { ...result, stdout: JSON.stringify({ ...live, address: "vps/t7" }) };
  assert.equal(await lookupLocalTerminal(exec, "t7"), null);
  result = { code: 3, stdout: "", stderr: '{"error":{"kind":"not_found"}}' };
  assert.equal(await lookupLocalTerminal(exec, "t7"), "missing");
  result = { ...result, code: 5 };
  assert.equal(await lookupLocalTerminal(exec, "t7"), null);
  result = { code: 3, stdout: "", stderr: "not_found" };
  assert.equal(await lookupLocalTerminal(exec, "t7"), null);
  assert.equal(await lookupLocalTerminal(async () => { throw new Error("offline"); }, "t7"), null);
});

test("an unresolved launch does not block a different tab or outlive its owner tab", async () => {
  const fake = fakeHerdr();
  const { host, state } = fake;
  state.flags.failCreate = true;
  const quick = createQuickTerminal(host);
  await quick.toggle();

  assert.equal(runs(state, "terminal.park").length, 0);
  assert.equal(state.calls.open.length, 0);
  assert.match(state.calls.notify[0].body, /use a new tab/);
  assert.equal(state.owners.length, 1);

  state.flags.failCreate = false;
  fake.inSpace(state.spaces[1]);
  await quick.toggle();
  assert.equal(runs(state, "terminal.park").length, 1);
  assert.equal(state.owners.length, 2);

  fake.dropTab("tab-a");
  await quick.refresh();
  assert.deepEqual(state.owners.map((owner) => owner.tab), ["tab-b"]);
  assert.equal(runs(state, "terminal.kill").length, 0);
});

test("a confirmed exit during parking opens nothing and permits a fresh start", async () => {
  const fake = fakeHerdr();
  fake.state.flags.dieOnPark = true;
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  assert.equal(fake.state.calls.open.length, 0);
  assert.equal(fake.state.calls.notify.length, 1);

  assert.match(fake.state.calls.notify[0].body, /exited right away/);

  fake.state.flags.dieOnPark = false;
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 2);
  assert.equal(shown(fake.state).length, 1);
});

test("an open failure keeps the parked shell for the next press", async () => {
  const fake = fakeHerdr();
  fake.state.flags.throwOpen = true;
  const quick = createQuickTerminal(fake.host);
  await quick.toggle();
  assert.equal(shown(fake.state).length, 0);
  assert.equal(fake.state.calls.notify.length, 1);
  assert.equal(quick.snapshot().terminal, runs(fake.state, "terminal.park")[0].terminal);

  fake.state.flags.throwOpen = false;
  await quick.toggle();
  assert.equal(runs(fake.state, "tab.new").length, 1);
  assert.equal(shown(fake.state).length, 1);
  assert.equal(shown(fake.state)[0][1], runs(fake.state, "terminal.park")[0].terminal);
});
