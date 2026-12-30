import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const herdr = moduleUrl(`
  export const io = {};
  ${"agents checking exec hc home machines panes readTextFile setShared shared spaces terminals".split(" ")
    .map((name) => `export const ${name} = (...args) => io.${name}(...args);`).join("\n")}
  export let layout, layoutOptions, openOverlay, run, theme, watchFolder;
  export const props = () => ({});
  export const window = () => ({ platform: io.platform });
  export const settings = () => ({ wsl: io.wsl });
`);
const modules = {
  herdr,
  "./session-titles.js": moduleUrl(`import { io } from ${JSON.stringify(herdr)};
    export const lookSessions = (memo) => io.lookSessions(memo);
  `),
  "gpui-kit": moduleUrl(`
    export class View {}
    export let Background, div, image, svg;
    const path = { move_to: () => path, line_to: () => path, close: () => path, build: () => null, add_polygon: () => path };
    export const PathBuilder = { fill: () => path };
  `),
  "gpui-base": moduleUrl(`
    export let h_flex, v_flex, HoverCard;
    export const ScrollHandle = { new: () => null };
  `),
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return modules[specifier] ? { url: modules[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { default: Spaces } = await import("../mods/kumi-spaces/main.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const KIDS = "kumi-spaces.procKids";
const otherRows = [
  { address: "proc:t1:91", root: "t1", proc: true },
  { address: "file:/omp/worker.jsonl", root: "t3", tool: "omp", proc: true },
];
const piAgent = (address) => ({ address, app: "pi", program: { key: "pi" } });
const piRow = (address) => ({ address: `pi:${address}:worker`, root: address, tool: "pi", proc: true });
const piPath = (address) => `/home/test/.cache/herdr-roundup/context/pi/${address}.json`;
// The extension normally omits subagents entirely when the last one leaves.
const piFile = (terminal, pid, subagents) => JSON.stringify({ v: 1, terminal, pid, subagents });
const noResult = new Promise(() => {});
const ok = { code: 0, stdout: "", stderr: "" };

function fixture(t, addresses = ["t2"], previous = [...otherRows, ...addresses.map(piRow)]) {
  t.mock.timers.enable({ apis: ["Date"], now: 100_000 });
  const state = new Map([[KIDS, previous]]);
  const disk = new Map(addresses.flatMap((address, i) => [
    [piPath(address), piFile(address, 42 + i)],
    [`/proc/${42 + i}/stat`, `${42 + i} (pi) S${" 0".repeat(12)}`],
  ]));
  const reads = [];
  const commands = [];
  const read = async (path) => {
    reads.push(path);
    return disk.get(path) ?? null;
  };
  const sharedRows = () => state.get(KIDS);
  Object.assign(io, {
    platform: 'linux', wsl: null,
    agents: () => addresses.map(piAgent),
    checking: () => false,
    lookSessions: async () => ({}),
    exec: async (cmd, args, options) => {
      commands.push({ cmd, args, options });
      if (cmd !== "sh" || args[2] !== "kumi-pi-read") return ok;
      const stdout = await read(args[3]);
      return stdout === null ? { ...ok, code: 44 } : { ...ok, stdout };
    },
    hc: async () => ok,
    home: () => "/home/test",
    machines: () => [],
    panes: () => [],
    readTextFile: read,
    setShared: (key, value) => state.set(key, value),
    shared: (key) => state.get(key),
    spaces: () => [],
    terminals: () => addresses.map((address, i) => ({ address, foreground: { pid: 42 + i }, program: { key: "pi" } })),
  });
  const timers = [];
  const cx = {
    spawn: (fn) => { void fn(cx); },
    notify: () => {},
    new: () => ({}),
    timer: { every: (ms, fn) => timers.push({ ms, fn }) },
  };
  return {
    commands, disk, reads, sharedRows,
    mount() { const view = new Spaces(); view.init({}, cx); return view; },
    async tick(ms = 5000) {
      t.mock.timers.tick(ms);
      for (const timer of timers) if (timer.ms === 5000) timer.fn(cx);
      await setImmediate();
    },
  };
}

test("Pi runner replaces only its matching process and keeps its process descendants", async t => {
  const f = fixture(t, ["a", "b"], []);
  f.disk.set(piPath("a"), piFile("a", 42, [{ id: "v1:r", name: "worker", runnerPid: 44, file: "/s/r.jsonl" }]));
  f.disk.set(piPath("b"), piFile("b", 43, [{ id: "v1:x", runnerPid: 46 }]));
  f.disk.set("/proc/42/task/42/children", "44 46");
  f.disk.set("/proc/44/task/44/children", "45");
  for (const pid of [44, 45, 46]) f.disk.set(`/proc/${pid}/stat`, `${pid} (pi) S${" 0".repeat(12)}`);
  f.mount();
  await setImmediate();
  const byId = id => f.sharedRows().find(k => k.address === id);
  assert.equal(byId("proc:44"), undefined);
  assert.equal(byId("proc:45").parent, "pi:a:v1:r");
  assert.equal(byId("proc:46").parent, "a");
  assert.equal(byId("pi:a:v1:r").file, "/s/r.jsonl");
  f.disk.set(piPath("a"), piFile("a", 42));
  await f.tick();
  assert.equal(byId("proc:45").parent, "proc:44");
  assert.equal(byId("proc:44").parent, "a");
});

test("native Windows does not scan for a parent when Herdr supplies no PID", async (t) => {
  const f = fixture(t, ["a"], []);
  io.platform = "windows";
  io.terminals = () => [{ address: "a", foreground: {} }];
  f.mount();
  await setImmediate();
  assert.ok(!f.commands.some(({ cmd }) => cmd === "powershell.exe"));
  assert.deepEqual(f.sharedRows(), []);
});

test("native Windows shares a single scan across Pi parents and polls, with hc for missing foreground PID", async (t) => {
  const f = fixture(t, ["a", "b"], []);
  io.platform = "windows";
  io.terminals = () => [{ address: "a", foreground: {} }, { address: "b", foreground: { pid: 43 } }];
  io.hc = async () => ({ ...ok, stdout: '{"foreground":{"pid":42}}' });
  let calls = 0;
  io.exec = async cmd => {
    if (cmd === "hc") return io.hc();
    if (cmd !== "powershell.exe") throw new Error("no shell");
    calls++;
    const rows = [42, 43, 44].map(pid => ({
      name: "node.exe", pid, ppid: pid === 44 ? 42 : 1, ticks: 2, born: pid,
      line: pid === 44 ? "node cli.js --session-dir C:/tmp/pi-jar-fork-01 --prompt private" : null,
    }));
    return { ...ok, stdout: JSON.stringify(rows) };
  };
  f.mount();
  await setImmediate();
  assert.equal(calls, 1);
  assert.deepEqual(f.sharedRows().map(k => [k.address, k.root, k.tool]), [["proc:44", "a", "pi"]]);
  assert.doesNotMatch(JSON.stringify(f.sharedRows()), /private/);
  assert.ok(f.reads.includes(piPath("a")));
  await f.tick();
  assert.equal(calls, 2);
});

test("a lost ps reply cannot freeze the main poll or overwrite the next generation", async (t) => {
  const f = fixture(t, ["a"], []);
  io.platform = "macos";
  const first = Promise.withResolvers();
  let calls = 0;
  io.exec = async cmd => {
    if (cmd !== "ps") return ok;
    if (++calls === 1) return first.promise;
    return { ...ok, stdout: "42 1 0:00.01 pi\n44 42 0:00.07 pi" };
  };
  const old = Promise.withResolvers();
  let titles = 0;
  io.lookSessions = async memo => {
    if (++titles === 1) {
      await old.promise;
      memo.a = { key: "late" };
      return { a: "late" };
    }
    memo.a = { key: "new" };
    return { a: "new" };
  };
  const view = f.mount();
  await setImmediate();
  for (let i = 0; i < 15; i++) await f.tick();
  assert.ok(calls <= 16);
  assert.deepEqual(f.sharedRows().map(k => k.pid), [44]);
  assert.equal(view.sessionMemo.a.key, "new");
  first.resolve({ ...ok, stdout: "42 1 0:00.01 pi\n43 42 0:00.03 pi" });
  old.resolve();
  await setImmediate();
  assert.deepEqual(f.sharedRows().map(k => k.pid), [44]);
  assert.ok(view.procMemo[44] && !view.procMemo[43]);
  assert.equal(view.sessionMemo.a.key, "new");
  assert.deepEqual(view.titles, { a: "new" });
});

test("a valid empty Pi file clears a resumed stale row even when titles and the process scan hang", async (t) => {
  const f = fixture(t);
  f.disk.set(piPath("t2"), piFile("t2", 42, []));
  io.lookSessions = () => noResult;
  f.disk.set("/proc/98/stat", noResult);
  io.agents = () => [piAgent("t2"), { address: "t1", app: "codex" }];
  const terminals = io.terminals;
  io.terminals = () => [...terminals(), { address: "t1", foreground: { pid: 98 } }];

  f.mount();
  await setImmediate();
  assert.ok(f.reads.includes("/proc/98/stat"), "the process scan must have started");
  assert.ok(f.reads.includes(piPath("t2")), "Pi must read even while titles and proc are pending");
  assert.deepEqual(f.sharedRows(), otherRows);
});

test("reload clears only in-process Pi rows while the proc scanner for a Pi agent is pending", async (t) => {
  const procPi = { address: "proc:t2:91", root: "t2", tool: "pi", proc: true };
  const f = fixture(t, ["t2"], [...otherRows, piRow("t2"), procPi]);
  f.disk.set(piPath("t2"), piFile("t2", 42, []));
  f.disk.set("/proc/42/task/42/children", noResult);

  f.mount();
  await setImmediate();

  assert.ok(f.reads.includes("/proc/42/task/42/children"), "the proc scanner must have started");
  assert.ok(f.reads.includes(piPath("t2")), "Pi must read even while proc is pending");
  assert.deepEqual(f.sharedRows(), [...otherRows, procPi]);
});

test("Pi polling continues when the Claude/OMP file listing hangs", async (t) => {
  const f = fixture(t);
  f.disk.set(piPath("t2"), piFile("t2", 42, [{ id: "worker" }]));
  const view = f.mount();
  await setImmediate();
  assert.ok(f.sharedRows().some((row) => row.tool === "pi"));

  // Stand in for a transcript located by the preceding title poll.
  view.sessionMemo.t3 = { key: "omp:example", file: "/omp/example.jsonl" };
  let listing = false;
  const exec = io.exec;
  io.exec = async (cmd, args, options) => {
    if (args.includes("/omp/example")) {
      listing = true;
      return noResult;
    }
    return exec(cmd, args, options);
  };
  f.disk.set(piPath("t2"), piFile("t2", 42));
  await f.tick();
  assert.ok(listing);
  assert.deepEqual(f.sharedRows(), []);
});

test("a hung Pi parent expires without blocking another, and a late result cannot restore it", async (t) => {
  const f = fixture(t, ["t2", "t4"]);
  const { promise, resolve } = Promise.withResolvers();
  f.disk.set(piPath("t2"), promise);
  io.lookSessions = () => noResult;
  f.mount();
  await setImmediate();

  await f.tick();
  assert.deepEqual(f.sharedRows(), [...otherRows, piRow("t2")]);

  const retry = Promise.withResolvers();
  f.disk.set(piPath("t2"), retry.promise);
  await f.tick();
  assert.deepEqual(f.sharedRows(), otherRows);
  assert.equal(f.reads.filter((path) => path === piPath("t2")).length, 2, "retry after the deadline");

  retry.resolve(piFile("t2", 42, [{ id: "fresh" }]));
  await setImmediate();
  const fresh = [...otherRows.map((row) => row.address), "pi:t2:fresh"];
  assert.deepEqual(f.sharedRows().map((row) => row.address), fresh);
  resolve(piFile("t2", 42, [{ id: "late" }]));
  await setImmediate();
  assert.deepEqual(f.sharedRows().map((row) => row.address), fresh);
});

test("a Pi parent recovers after multiple stuck jobs without accepting obsolete results", async (t) => {
  const f = fixture(t, ["t2", "t4"]);
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  f.disk.set(piPath("t2"), first.promise);
  io.lookSessions = () => noResult;
  f.mount();
  await setImmediate();

  f.disk.set(piPath("t2"), second.promise);
  await f.tick(10_000);
  f.disk.set(piPath("t2"), noResult);
  await f.tick(10_000);
  assert.deepEqual(f.sharedRows(), otherRows);

  const attempts = (address) => f.reads.filter((path) => path === piPath(address)).length;
  assert.equal(attempts("t2"), 2, "the second timeout delays the next probe");
  for (let i = 0; i < 2; i++) await f.tick();
  assert.equal(attempts("t2"), 3, "retry even while both earlier jobs are still pending");

  f.disk.set(piPath("t2"), piFile("t2", 42, [{ id: "fresh" }]));
  for (let i = 0; i < 5; i++) await f.tick();
  assert.equal(attempts("t2"), 3, "repeated timeouts increase the delay only for this parent");
  assert.equal(attempts("t4"), 10);
  await f.tick();
  const fresh = [...otherRows.map((row) => row.address), "pi:t2:fresh"];
  assert.deepEqual(f.sharedRows().map((row) => row.address), fresh);

  first.resolve(piFile("t2", 42, [{ id: "late1" }]));
  second.resolve(piFile("t2", 42, [{ id: "late2" }]));
  await setImmediate();
  assert.deepEqual(f.sharedRows().map((row) => row.address), fresh);
  const successfulAttempts = attempts("t2");
  await f.tick();
  assert.equal(attempts("t2"), successfulAttempts + 1, "success restores normal polling");
});

test("a persistently hung bridge gets one retry per capped backoff window", async (t) => {
  const f = fixture(t);
  f.disk.set(piPath("t2"), noResult);
  io.lookSessions = () => noResult;
  f.mount();
  await setImmediate();

  const offsets = [0];
  let reads = f.reads.filter((path) => path === piPath("t2")).length;
  for (let seconds = 5; seconds <= 255; seconds += 5) {
    await f.tick();
    const next = f.reads.filter((path) => path === piPath("t2")).length;
    if (reads !== next) offsets.push(seconds);
    reads = next;
  }
  assert.deepEqual(offsets, [0, 10, 30, 60, 110, 180, 250]);
});

test("Pi commands share one native timeout budget, including the foreground fallback", async (t) => {
  const f = fixture(t);
  io.terminals = () => [];
  const exec = io.exec;
  io.exec = async (cmd, args, options) => {
    const reply = await exec(cmd, args, options);
    if (cmd === "hc") {
      t.mock.timers.tick(1000);
      return { ...ok, stdout: JSON.stringify({ foreground: { pid: 42 } }) };
    }
    if (args.at(-1) === "/proc/42/stat") t.mock.timers.tick(2000);
    return reply;
  };
  f.disk.set(piPath("t2"), piFile("t2", 42, [{ id: "fresh" }]));
  f.mount();
  await setImmediate();

  const commands = f.commands.filter(({ cmd, args }) => cmd === "hc" || args[2] === "kumi-pi-read");
  assert.deepEqual(commands.map(({ cmd, args, options }) => [cmd, args.at(-1), options.timeout]), [
    ["hc", "--json", 10_000],
    ["sh", "/proc/42/stat", 9000],
    ["sh", piPath("t2"), 7000],
  ]);
  assert.ok(f.sharedRows().some((row) => row.address === "pi:t2:fresh"));
});

test("a reply that passes the deadline is ignored even before the watchdog runs", async (t) => {
  const f = fixture(t);
  const { promise, resolve } = Promise.withResolvers();
  f.disk.set(piPath("t2"), promise);
  io.lookSessions = () => noResult;
  f.mount();
  await setImmediate();

  t.mock.timers.tick(10_000);
  resolve(piFile("t2", 42, [{ id: "late" }]));
  await setImmediate();
  assert.deepEqual(f.sharedRows(), otherRows);
});

test("non-Pi refresh replaces its own snapshot without dropping resumed Pi rows", async (t) => {
  const f = fixture(t);
  const { promise, resolve } = Promise.withResolvers();
  f.disk.set(piPath("t2"), promise);
  f.mount();

  await setImmediate();
  assert.deepEqual(f.sharedRows(), [piRow("t2")]);
  resolve(null); // Missing is normal when the Pi extension is not installed.
  await setImmediate();
  assert.deepEqual(f.sharedRows(), []);
});

test("an isolated failure gets one retry, while another parent's valid empty file clears its rows", async (t) => {
  const f = fixture(t, ["t2", "t4"]);
  io.lookSessions = () => noResult;
  const exec = io.exec;
  io.exec = async (cmd, args, options) => {
    if (args.includes(piPath("t2"))) throw new Error("read failed");
    return exec(cmd, args, options);
  };

  f.mount();
  await setImmediate();
  assert.deepEqual(f.sharedRows(), [...otherRows, piRow("t2")]);
  // The next failure (now invalid JSON) must not preserve a stale row indefinitely.
  io.exec = exec;
  f.disk.set(piPath("t2"), "{");
  await f.tick();
  assert.deepEqual(f.sharedRows(), otherRows);
});

test("a disappearing parent clears a Pi row even if its file read is still pending", async (t) => {
  const addresses = ["t2"];
  const f = fixture(t, addresses);
  const { promise, resolve } = Promise.withResolvers();
  f.disk.set(piPath("t2"), promise);
  io.lookSessions = () => noResult;
  f.mount();
  await setImmediate();

  addresses.length = 0;
  await f.tick();
  assert.deepEqual(f.sharedRows(), otherRows);
  resolve(piFile("t2", 42, [{ id: "late" }]));
  await setImmediate();
  assert.deepEqual(f.sharedRows(), otherRows);
});
