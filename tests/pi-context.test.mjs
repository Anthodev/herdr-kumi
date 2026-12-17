import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import roundupContext from "../mods/kumi-pane/integrations/pi-context.js";

function makePi() {
  const hooks = new Map();
  const bus = new Map();
  const emit = (map, event, ...args) => {
    for (const fn of [...(map.get(event) ?? [])]) fn(...args);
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
      emit(event, payload) { emit(bus, event, payload); },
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
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t15" }, pid: 42, uid: 1000, tmp: "/tmp", now: () => ++tick });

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

  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t9" }, pid: 7, uid: 1000, tmp: "/tmp", now: () => 500 });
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
