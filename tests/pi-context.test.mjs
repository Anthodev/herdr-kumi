import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync, statSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import roundupContext from "../mods/kumi-pane/integrations/pi-context.js";

function makePi() {
  const hooks = new Map();
  const bus = new Map();
  const emit = (map, event, ...args) => {
    return Promise.all([...(map.get(event) ?? [])].map((fn) => fn(...args)));
  };
  return {
    on(event, fn) {
      const list = hooks.get(event) ?? [];
      list.push(fn);
      hooks.set(event, list);
    },
    events: {
      on(event, fn) {
        const list = bus.get(event) ?? [];
        list.push(fn);
        bus.set(event, list);
        return () => {
          const cur = bus.get(event);
          if (!cur) return;
          const i = cur.indexOf(fn);
          if (i >= 0) cur.splice(i, 1);
        };
      },
      emit(event, payload) { return emit(bus, event, payload); },
    },
    fire: (event, payload, ctx) => emit(hooks, event, payload, ctx),
    bus,
  };
}

const tuiCtx = (session = "01a28384-c4a8-7357-a306-08319767638c", cwd = "/home/user/proj") => ({
  mode: "tui",
  cwd,
  sessionManager: { getSessionId: () => session },
  model: { id: "test-model" },
  getContextUsage: () => ({ tokens: 1000, contextWindow: 10000, percent: 10 }),
});

test("tracks queued, running, nested and finished sub-agents in the terminal file", (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-pi-ctx-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, ".cache", "herdr-roundup", "context", "pi", "t15.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const pi = makePi();
  let tick = 1000;
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t15", KUMI_PI_STOP: "0" }, pid: 42, uid: 1000, tmp: "/tmp", now: () => ++tick });

  pi.fire("session_start", {}, tuiCtx("sess-1", "/home/user/proj"));
  assert.equal(read().subagents, undefined);

  const outA = "/tmp/pi-subagents-1000/home-user-proj/sess-1/tasks/a.output";
  const outB = "/tmp/pi-subagents-1000/home-user-proj/sess-1/tasks/b.output";

  pi.events.emit("subagents:created", { id: "a", type: "scout", description: "Map auth", status: "queued" });
  assert.deepEqual(read().subagents, [{ id: "a", name: "Map auth", status: "idle", type: "scout", output: outA }]);

  pi.events.emit("subagents:started", { id: "a", type: "scout", description: "Map auth", status: "running", sessionFile: "/s/a.jsonl" });
  pi.events.emit("subagents:started", { id: "b", type: "librarian", description: "", status: "running", parentAgentId: "a" });
  assert.deepEqual(read().subagents, [
    { id: "a", name: "Map auth", status: "working", type: "scout", file: "/s/a.jsonl", output: outA },
    { id: "b", name: "librarian", status: "working", type: "librarian", parent: "a", output: outB },
  ]);

  pi.events.emit("subagents:completed", { id: "b", status: "completed" });
  assert.deepEqual(read().subagents, [{ id: "a", name: "Map auth", status: "working", type: "scout", file: "/s/a.jsonl", output: outA }]);

  pi.events.emit("subagents:failed", { id: "a", status: "error" });
  assert.equal(read().subagents, undefined);

  pi.fire("session_shutdown", {});
  assert.equal(existsSync(file), false);
});

test("reconciles against subagents:rpc:list and drops stale replies", (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-pi-ctx-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, ".cache", "herdr-roundup", "context", "pi", "t9.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const pi = makePi();
  let live = [];
  const pending = [];
  pi.events.on("subagents:rpc:list", ({ requestId }) => pending.push(requestId));

  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t9", KUMI_PI_STOP: "0" }, pid: 7, uid: 1000, tmp: "/tmp", now: () => 500 });
  pi.fire("session_start", {}, tuiCtx("sess-9", "/proj"));
  const outR1 = "/tmp/pi-subagents-1000/proj/sess-9/tasks/r1.output";
  // Reply to the session_start sync with an already-running agent.
  live = [{ id: "r1", type: "scout", description: "Scan", status: "running" }];
  pi.events.emit(`subagents:rpc:list:reply:${pending.pop()}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents, [{ id: "r1", name: "Scan", status: "working", type: "scout", output: outR1 }]);

  // First usage event for an agent missing sessionFile triggers one RPC sync to pick it up.
  pi.events.emit("subagents:usage", { id: "r1" });
  assert.equal(pending.length, 1);
  live = [{ id: "r1", type: "scout", description: "Scan", status: "running", sessionFile: "/s/r1.jsonl" }];
  pi.events.emit(`subagents:rpc:list:reply:${pending.pop()}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents, [{ id: "r1", name: "Scan", status: "working", type: "scout", file: "/s/r1.jsonl", output: outR1 }]);

  // Queued agent aborted without emitting `failed`: turn_end sync removes it.
  pi.events.emit("subagents:created", { id: "q1", type: "scout", description: "Queued", status: "queued" });
  assert.equal(read().subagents.length, 2);
  pi.fire("turn_end", {}, tuiCtx("sess-9", "/proj"));
  pi.events.emit(`subagents:rpc:list:reply:${pending.pop()}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents, [{ id: "r1", name: "Scan", status: "working", type: "scout", file: "/s/r1.jsonl", output: outR1 }]);

  // A lifecycle event emitted before a slow reply arrives invalidates that reply.
  pi.fire("turn_end", {}, tuiCtx("sess-9", "/proj"));
  const staleReq = pending.pop();
  pi.events.emit("subagents:started", { id: "r2", type: "reviewer", description: "Check", status: "running" });
  pi.events.emit(`subagents:rpc:list:reply:${staleReq}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents.map((s) => s.id), ["r1", "r2"]);

  // disposed clears everything.
  pi.events.emit("subagents:disposed", {});
  assert.equal(read().subagents, undefined);
});

test("headless RPC child does not touch terminal file and writes its own proc sidecar", (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-pi-ctx-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".cache", "herdr-roundup", "context", "pi");
  const termFile = join(dir, "t3.json");
  const sidecar = join(dir, "proc-9.json");
  const pi = makePi();
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t3" }, pid: 9, now: () => 123 });
  pi.fire("session_start", {}, {
    mode: "rpc",
    sessionManager: { getSessionFile: () => "/tmp/pi-jar-scout-1/session.jsonl" },
  });
  pi.events.emit("subagents:started", { id: "c1", type: "scout", description: "Child", status: "running" });
  assert.equal(existsSync(termFile), false);
  assert.deepEqual(JSON.parse(readFileSync(sidecar, "utf8")), {
    v: 1,
    pid: 9,
    terminal: "t3",
    file: "/tmp/pi-jar-scout-1/session.jsonl",
    at: 123,
  });
  pi.fire("session_shutdown", {});
  assert.equal(existsSync(sidecar), false);
});

test("headless --no-session child dumps its in-memory branch to proc-<pid>.jsonl", (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-pi-ctx-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".cache", "herdr-roundup", "context", "pi");
  const sidecar = join(dir, "proc-77.json");
  const dump = join(dir, "proc-77.jsonl");
  const pi = makePi();
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t3", PI_JAR_SUBAGENT_NAME: "direct" }, pid: 77, now: () => 456 });
  const branch = [{ type: "message", message: { role: "user", content: "Inspect auth" } }];
  pi.fire("session_start", {}, { mode: "rpc", sessionManager: { getSessionFile: () => null, getBranch: () => [] } });
  assert.equal(existsSync(sidecar), false);
  pi.fire("turn_end", {}, { mode: "rpc", sessionManager: { getSessionFile: () => null, getBranch: () => branch } });
  assert.equal(JSON.parse(readFileSync(sidecar, "utf8")).file, dump);
  assert.equal(readFileSync(dump, "utf8").trim(), JSON.stringify(branch[0]));
  pi.fire("session_shutdown", {});
  assert.equal(existsSync(sidecar), false);
  assert.equal(existsSync(dump), false);
});

const detached = { id: "agent-1", status: "running", startedAt: 1234, depth: 1, isBackground: true };

function fakeHerdr(home, { status, ls }) {
  const app = join(home, "app home");
  mkdirSync(app);
  writeFileSync(join(app, "status"), JSON.stringify(status));
  writeFileSync(join(app, "ls"), JSON.stringify(ls));
  writeFileSync(join(home, "herdr-app"), `#!${process.execPath}
const fs = require("node:fs");
const dir = process.env.HERDR_APP_HOME;
const [cmd, ...args] = process.argv.slice(2);
if (args.length || !["status", "ls"].includes(cmd)) process.exit(1);
fs.appendFileSync(dir + "/calls", cmd + "\\n");
const text = fs.readFileSync(dir + "/" + cmd, "utf8");
if (text === '"timeout"') setTimeout(() => {}, 10000);
else if (text === '"error"') process.exit(1);
else if (text === '"invalid"') process.stdout.write("{");
else process.stdout.write(text);
`, { mode: 0o700 });
  return app;
}

async function stopFixture(t, { app, flag = app ? undefined : "1", features = ["list", "owned-lifecycle", "stop-settles"] } = {}) {
  const home = mkdtempSync(join(tmpdir(), "kumi-stop-"));
  const dir = join(home, ".cache", "herdr-roundup", "context", "pi");
  const file = join(dir, "t15.json");
  const read = (path = file) => JSON.parse(readFileSync(path, "utf8"));
  const pi = makePi();
  t.after(() => {
    pi.fire("session_shutdown");
    rmSync(home, { recursive: true, force: true });
  });
  const state = { agents: [], stops: [], result: { success: true, data: { settled: true } } };
  const rpc = (name, handler) => {
    const event = "subagents:rpc:" + name;
    pi.events.on(event, (req) => pi.events.emit(event + ":reply:" + req.requestId, handler(req)));
  };
  rpc("ping", () => ({ success: true, data: { version: 2, features } }));
  rpc("list", () => ({ success: true, data: { agents: state.agents } }));
  rpc("stop", (req) => { state.stops.push(req); return state.result; });
  const env = { HOME: home, HC_TERMINAL_ID: "t15", PATH: home };
  if (app) env.HERDR_APP_HOME = fakeHerdr(home, app);
  if (flag !== undefined) env.KUMI_PI_STOP = flag;
  roundupContext(pi, { env });
  pi.fire("session_start", {}, tuiCtx("sess-1"));
  if (app) await pi.events.emit("subagents:ready");
  await new Promise((resolve) => setImmediate(resolve));
  state.agents.push(detached);
  pi.events.emit("subagents:created", detached);
  const channel = read().subagents[0].stop?.channel;
  const path = join(dir, ".stop-" + channel, "request");
  const request = () => ({
    nonce: read(path).nonce, requestId: randomBytes(16).toString("hex"),
    session: "sess-1", address: "pi:t15:agent-1", startedAt: 1234, at: Date.now(),
  });
  const send = async (payload) => {
    writeFileSync(path + ".new", typeof payload === "string" ? payload : JSON.stringify(payload));
    renameSync(path + ".new", path);
    await t.waitFor(() => {
      const response = read(path);
      assert.match(response.nonce, /^[a-f0-9]{32}$/);
      assert.notEqual(response.nonce, payload.nonce);
      assert.ok(response.result);
    }, { timeout: 1500, interval: 10 });
    return read(path);
  };
  const calls = join(home, "app home", "calls");
  return { pi, read, request, send, path, channel, state, calls };
}

test("Pi stop requires the owning, settling RPC and a detached creation in this session", async (t) => {
  for (const opts of [{ flag: "0" }, { features: ["list"] }]) {
    const { channel } = await stopFixture(t, opts);
    assert.equal(channel, undefined);
  }
  const { pi, read, channel, path } = await stopFixture(t);
  assert.match(channel, /^[a-f0-9]{32}$/);
  assert.equal(statSync(join(path, "..")).mode & 0o777, 0o700);
  assert.deepEqual(read().subagents[0].stop, { channel, startedAt: 1234 });
  for (const changes of [{ isBackground: false }, { workflowId: "wf" }, { parentAgentId: "a" }, { depth: 2 }]) {
    pi.events.emit("subagents:created", { ...detached, ...changes });
    assert.equal(read().subagents[0].stop, undefined);
  }
  pi.fire("session_shutdown");
  assert.equal(existsSync(path), false);
});

const localSpace = { machine: null, tabs: [{ terminals: [{ terminal: "t15" }] }] };
const app = { status: { layout: "herdr-kumi" }, ls: { spaces: [localSpace] } };

test("Pi stop detects local terminals in either Kumi layout once per session", async (t) => {
  for (const layout of ["herdr-kumi", "herdr-kumi-glass"]) {
    const { pi, channel, calls } = await stopFixture(t, { app: { ...app, status: { layout } } });
    assert.match(channel, /^[a-f0-9]{32}$/);
    pi.fire("turn_end", {}, tuiCtx("sess-1"));
    await pi.events.emit("subagents:ready");
    assert.equal(readFileSync(calls, "utf8"), "status\nls\n");
  }
});

test("Pi stop honors explicit settings without querying the client", async (t) => {
  for (const flag of ["0", "1", "", "yes"]) {
    const { channel, calls } = await stopFixture(t, { app, flag });
    assert.equal(Boolean(channel), flag === "1");
    assert.equal(existsSync(calls), false);
  }
});

test("Automatic Pi stop skips the client without a valid local terminal ID", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-stop-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = fakeHerdr(home, app);
  for (const id of [undefined, "", "remote/t15", "not-a-terminal"]) {
    const pi = makePi();
    roundupContext(pi, { env: { HOME: home, PATH: home, HERDR_APP_HOME: dir, HC_TERMINAL_ID: id } });
    pi.fire("session_start", {}, tuiCtx());
    await pi.events.emit("subagents:ready");
    pi.fire("session_shutdown");
    assert.equal(existsSync(join(dir, "calls")), false);
  }
});

test("Pi stop defaults off without exact layout and local terminal membership", { timeout: 5000 }, async (t) => {
  for (const override of [
    { status: { layout: "herdr-kumi-copy" } }, { status: "invalid" }, { status: "error" },
    { ls: { spaces: [{ ...localSpace, machine: "remote" }] } },
    { ls: { spaces: [{ tabs: localSpace.tabs }] } },
    { ls: { spaces: [{ machine: null, tabs: [{ terminals: [{ terminal: "t150" }] }] }] } },
    { ls: { spaces: {} } }, { ls: "invalid" }, { ls: "timeout" },
    { ls: { ...app.ls, padding: "x".repeat(1_048_576) } },
  ]) {
    const { channel } = await stopFixture(t, { app: { ...app, ...override } });
    assert.equal(channel, undefined);
  }
});

test("Pi stop authenticates one bounded request, checks a fresh list and reports only settled success", async (t) => {
  const { request, send, state } = await stopFixture(t);
  const good = request();
  const reply = await send(good);
  assert.equal(reply.reply, createHash("sha256").update(JSON.stringify(good)).digest("hex"));
  assert.ok(JSON.stringify(reply).length <= 256);
  assert.equal(reply.result, "settled");
  assert.equal(state.stops.length, 1);
  assert.equal(state.stops[0].agentId, "agent-1");
  assert.ok(state.stops[0].settleTimeoutMs > 0 && state.stops[0].settleTimeoutMs <= 5000);
  await send(good);
  for (const changes of [
    { address: "pi:t16:agent-1" }, { address: "pi:t15:agent-2" }, { address: "t15" },
    { session: "sess-2" }, { startedAt: 1240 }, { nonce: "a".repeat(32) }, { pid: 10 },
    { requestId: undefined }, { requestId: "x".repeat(32) }, { requestId: "a".repeat(33) },
    { at: Date.now() - 15000 }, { at: Date.now() + 15000 },
  ]) await send({ ...request(), ...changes });
  await send("x".repeat(10000));
  for (const changes of [
    { status: "completed" }, { workflowId: "w" }, { parentAgentId: "p" }, { startedAt: 5678 }, { isBackground: false },
  ]) {
    state.agents = [{ ...detached, ...changes }];
    assert.equal((await send(request())).result, "rejected");
  }
  assert.equal(state.stops.length, 1);
  state.agents = [detached];
  state.result = { success: false, error: "Agent not found" };
  assert.equal((await send(request())).result, "rejected");
  state.result = { success: true, data: { settled: false } };
  assert.equal((await send(request())).result, "unconfirmed");
});

test("Pi rechecks the published snapshot after list and cannot inherit a detached run across sessions", async (t) => {
  const { pi, read, request, send, path, channel, state } = await stopFixture(t);
  pi.events.emit("subagents:created", { ...detached, status: "queued", startedAt: 1200 });
  assert.equal(read().subagents[0].stop.startedAt, 1200);
  const started = { ...detached, isBackground: undefined };
  pi.events.emit("subagents:started", started);
  state.agents = [started];
  pi.fire("turn_end", {}, tuiCtx("sess-1"));
  assert.equal(read().subagents[0].stop.startedAt, 1234);
  const off = pi.events.on("subagents:rpc:list", () => pi.events.emit("subagents:completed", detached));
  assert.equal((await send(request())).result, "rejected");
  assert.deepEqual(state.stops, []);
  off();
  pi.fire("session_shutdown");
  pi.fire("session_start", {}, tuiCtx("sess-1"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(existsSync(path), false);
  assert.equal(read().subagents[0].stop, undefined, "a list alone cannot authorize stop");
  pi.events.emit("subagents:created", detached);
  assert.notEqual(read().subagents[0].stop.channel, channel);
});

test("Pi stop times out when the RPC disappears, without leaving a reply listener", async (t) => {
  const { pi, request, send, state } = await stopFixture(t);
  pi.bus.delete("subagents:rpc:list");
  assert.equal((await send(request())).result, "rejected");
  assert.deepEqual(state.stops, []);
  for (const [event, listeners] of pi.bus) {
    if (event.includes(":reply:")) assert.equal(listeners.length, 0, event);
  }
});
