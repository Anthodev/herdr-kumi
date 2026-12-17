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

const tuiCtx = (session = "01a28384-c4a8-7357-a306-08319767638c") => ({
  mode: "tui",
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
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t15" }, pid: 42, now: () => ++tick });

  pi.fire("session_start", {}, tuiCtx());
  assert.equal(read().subagents, undefined);

  pi.events.emit("subagents:created", { id: "a", type: "scout", description: "Map auth", status: "queued" });
  assert.deepEqual(read().subagents, [{ id: "a", name: "Map auth", status: "idle" }]);

  pi.events.emit("subagents:started", { id: "a", type: "scout", description: "Map auth", status: "running" });
  pi.events.emit("subagents:started", { id: "b", type: "librarian", description: "", status: "running", parentAgentId: "a" });
  assert.deepEqual(read().subagents, [
    { id: "a", name: "Map auth", status: "working" },
    { id: "b", name: "librarian", status: "working", parent: "a" },
  ]);

  pi.events.emit("subagents:completed", { id: "b", status: "completed" });
  assert.deepEqual(read().subagents, [{ id: "a", name: "Map auth", status: "working" }]);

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

  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t9" }, pid: 7, now: () => 500 });
  pi.fire("session_start", {}, tuiCtx());
  // Reply to the session_start sync with an already-running agent.
  live = [{ id: "r1", type: "scout", description: "Scan", status: "running" }];
  pi.events.emit(`subagents:rpc:list:reply:${pending.pop()}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents, [{ id: "r1", name: "Scan", status: "working" }]);

  // Queued agent aborted without emitting `failed`: turn_end sync removes it.
  pi.events.emit("subagents:created", { id: "q1", type: "scout", description: "Queued", status: "queued" });
  assert.equal(read().subagents.length, 2);
  pi.fire("turn_end", {}, tuiCtx());
  pi.events.emit(`subagents:rpc:list:reply:${pending.pop()}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents, [{ id: "r1", name: "Scan", status: "working" }]);

  // A lifecycle event emitted before a slow reply arrives invalidates that reply.
  pi.fire("turn_end", {}, tuiCtx());
  const staleReq = pending.pop();
  pi.events.emit("subagents:started", { id: "r2", type: "reviewer", description: "Check", status: "running" });
  pi.events.emit(`subagents:rpc:list:reply:${staleReq}`, { success: true, data: { agents: live } });
  assert.deepEqual(read().subagents.map((s) => s.id), ["r1", "r2"]);

  // disposed clears everything.
  pi.events.emit("subagents:disposed", {});
  assert.equal(read().subagents, undefined);
});

test("ignores non-TUI child sessions", (t) => {
  const home = mkdtempSync(join(tmpdir(), "kumi-pi-ctx-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, ".cache", "herdr-roundup", "context", "pi", "t3.json");
  const pi = makePi();
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t3" }, pid: 9, now: () => 1 });
  pi.fire("session_start", {}, { mode: "rpc" });
  pi.events.emit("subagents:started", { id: "c1", type: "scout", description: "Child", status: "running" });
  assert.equal(existsSync(file), false);
});
