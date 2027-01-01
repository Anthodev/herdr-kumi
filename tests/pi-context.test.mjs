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

const rpc = "subagents:rpc:v1";
const step = (id, agent, state = "running") => ({ kind: "step", id, agent, state });
const run = (id, label, children) => ({ kind: "subagent", state: "running", id, label, children });
function nicobailon(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const home = mkdtempSync(join(tmpdir(), "kumi-v1-"));
  const file = join(home, ".cache", "herdr-roundup", "context", "pi", "t9.json");
  const ctx = tuiCtx("current");
  const sessionId = "/sessions/current.jsonl";
  ctx.sessionManager.getSessionFile = () => sessionId;
  const pi = makePi();
  const requests = [];
  pi.events.on(`${rpc}:request`, req => requests.push(req));
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t9", KUMI_PI_STOP: "0", PI_SUBAGENTS_TEMP_ROOT: home }, pid: 7 });
  pi.fire("session_start", {}, ctx);
  t.after(() => {
    pi.fire("session_shutdown", {});
    rmSync(home, { recursive: true, force: true });
  });
  const read = () => JSON.parse(readFileSync(file, "utf8")).subagents ?? [];
  const reply = (runs, req = requests.at(-1), overrides = {}) => {
    assert.equal(req?.method, "status");
    assert.equal(req.version, 1);
    const asyncSnapshot = { kind: "pi-subagents.async-status-snapshot", version: 1, runs };
    const data = { asyncSnapshot, fleet: { entries: [{ key: "secret", goal: "secret" }] }, text: "secret" };
    pi.events.emit(`${rpc}:reply:${req.requestId}`, { ...req, success: true, data, ...overrides });
  };
  return { pi, ctx, sessionId, read, reply, requests, home, file };
}

function writeRunStatus(home, sessionId, id, props) {
  const dir = join(home, "async-subagent-runs", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: id, sessionId, state: "running", ...props }));
}

// A background workflow whose steps carry no runId in the snapshot: only the
// workflow's own status.json links each workflowKey to its runner runId.
function backgroundWorkflow(t, { count = 6, rootsFirst = false, nested = false, extra = false } = {}) {
  const ctx = nicobailon(t);
  const { home, sessionId } = ctx;
  const steps = Array.from({ length: count }, (_, i) => ({
    workflowKey: `task-${i + 1}`, runId: `child-${i + 1}`, agent: "worker",
  }));
  writeRunStatus(home, sessionId, "wf", { mode: "workflow", steps });
  steps.forEach((s, i) => writeRunStatus(home, sessionId, s.runId, {
    mode: "single", pid: 101 + i,
    steps: [{ agent: "worker", label: `Worker ${i + 1}`, sessionFile: `/s/${s.runId}.jsonl` }],
  }));
  const wf = { ...run("wf", "workflow", steps.map(s => step(s.workflowKey, "worker"))), kind: "workflow" };
  const roots = steps.map((s, i) => {
    const root = run(s.runId, `Worker ${i + 1}`);
    if (nested && i === 0) root.children = [run("nested", "reviewer")];
    return root;
  });
  const runs = rootsFirst ? [...roots, wf] : [wf, ...roots];
  if (extra) {
    writeRunStatus(home, sessionId, "extra", { mode: "single", pid: 999,
      steps: [{ agent: "worker", sessionFile: "/s/extra.jsonl" }] });
    runs.push(run("extra", "worker"));
  }
  ctx.reply(runs);
  return { ...ctx, steps };
}

test("v1 restores a bounded tree without fleet, host steps, duplicate self steps or private material", async t => {
  const { read, reply, pi } = nicobailon(t);
  const lane = { ...step("review", "reviewer"), runId: "child", progressText: "secret",
    children: [run("nested", "worker")] };
  reply([
    run("s", "scout", [step("step:0", "scout")]),
    { ...run("w", "workflow", [lane, { kind: "host-step", id: "host", state: "running" }]), kind: "workflow" },
    { ...run("w2", "workflow", [step("review", "tester", "queued")]), kind: "workflow" },
    run("p", "a, b", [step("step:0", "a"), step("step:1", "b", "complete")]),
    { ...run("old", "gone"), state: "paused" },
  ]);
  assert.deepEqual(read().map(k => [k.id, k.parent, k.status]), [
    ["v1:s", undefined, "working"], ["v1:w", undefined, "working"],
    ["v1:w/review", "v1:w", "working"], ["v1:w/review/nested", "v1:w/review", "working"],
    ["v1:w2", undefined, "working"], ["v1:w2/review", "v1:w2", "idle"],
    ["v1:p", undefined, "working"], ["v1:p/step:0", "v1:p", "working"],
  ]);
  assert.equal(read()[2].name, "reviewer");
  assert.doesNotMatch(JSON.stringify(read()), /secret|"stop"|"output"/);
  pi.events.emit("subagents:created", { id: "s", type: "legacy", status: "running" });
  pi.events.emit("subagent:jobs-changed", { version: 1 });
  t.mock.timers.tick(250);
  reply([]);
  assert.deepEqual(read().map(k => k.id), ["s"]);
});

test("v1 needs_attention blocks running background agents, including collapsed and merged steps", t => {
  const { read, reply } = nicobailon(t);
  const activity = { state: "needs_attention" };
  reply([
    { ...run("direct", "worker"), activity },
    run("single", "worker", [{ ...step("step:0", "worker"), activity }]),
    { ...run("queued", "worker"), state: "queued", activity },
    run("wf", "workflow", [{ ...step("lane", "worker"), runId: "child" }]),
    { ...run("child", "worker"), activity },
  ]);
  assert.deepEqual(read().map(row => [row.id, row.status]), [
    ["v1:direct", "blocked"], ["v1:single", "blocked"], ["v1:queued", "idle"],
    ["v1:wf", "working"], ["v1:wf/lane", "blocked"],
  ]);
});

test("v1 needs_attention follows foreground progress and clears when work resumes", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  reply([]);
  const update = details => pi.fire("tool_execution_update", {
    toolName: "subagent", toolCallId: "call", partialResult: { details: { mode: "parallel", runId: "p", ...details } },
  }, ctx);
  const waiting = { agent: "worker", status: "running", activityState: "needs_attention" };
  update({ results: [{ index: 0, progress: waiting }, { index: 1, progress: { ...waiting, status: "pending" } }] });
  assert.deepEqual(read().map(row => row.status), ["working", "blocked", "idle"]);
  update({ progress: [{ index: 0, ...waiting, activityState: "active" }] });
  assert.equal(read()[1].status, "working");
});

test("v1 skips completed intermediates but retains descendants under the nearest live ancestor within budget", t => {
  const { read, reply } = nicobailon(t);
  const done = { ...step("lane", "worker", "complete"), children: [run("leaf", "worker")] };
  done.children.push(done);
  const finished = { ...run("finished", "worker", [done]), state: "complete" };
  const old = { ...run("old", "worker", [run("orphan", "worker")]), state: "complete" };
  const wide = Array.from({ length: 500 }, (_, i) => ({ ...run("past" + i, "worker"), state: "complete" }));
  reply([run("root", "workflow", [finished]), old, ...wide, run("beyond", "worker")]);
  assert.deepEqual(read().map(row => [row.id, row.parent]), [
    ["v1:root", undefined], ["v1:root/leaf", "v1:root"], ["v1:orphan", undefined],
  ]);
});

test("v1 follows deep children, including collapsed self steps, but bounds cycles and oversized trees", t => {
  const { read, reply } = nicobailon(t);
  const root = run("root", "worker");
  let leaf = root;
  for (let i = 0; i < 12; i++) {
    const next = run("child" + i, "worker");
    leaf.children = [{ ...step("step:0", "worker"), children: [next] }];
    leaf = next;
  }
  leaf.children = [root];
  reply([root, ...Array.from({ length: 2000 }, (_, i) => run("wide" + i, "reviewer"))]);
  const rows = read();
  assert.equal(rows[12].id, "v1:root" + Array.from({ length: 12 }, (_, i) => "/child" + i).join(""));
  assert.equal(rows[12].parent, rows[11].id);
  assert.equal(rows[13].id, "v1:wide0");
  assert.ok(rows.length <= 400);
});

test("v1 dedup cannot reparent a root into its own descendant", t => {
  const { read, reply } = nicobailon(t);
  reply([run("root", "worker", [run("nested", "worker", [{ ...step("lane", "worker"), runId: "root" }])])]);
  assert.deepEqual(read().map(row => row.parent), [undefined, "v1:root", "v1:root/nested"]);
});

test("v1 uses session-file identity, reconciles bursts and ignores late replies and other sessions", t => {
  const { read, reply, pi, sessionId, requests, file } = nicobailon(t);
  const start = { id: "a", sessionId, mode: "single", agent: "scout", pid: 45, description: "secret", task: "secret" };
  pi.events.emit("subagent:async-started", { ...start, sessionId: "/other.jsonl" });
  assert.deepEqual(read(), []);
  pi.events.emit("subagent:async-started", start);
  pi.events.emit("subagent:async-started", start);
  assert.deepEqual(read().map(k => [k.id, k.runnerPid]), [["v1:a", 45]]);
  assert.doesNotMatch(JSON.stringify(read()), /secret/);
  reply([]); // The first status read predates the launch.
  assert.equal(read().length, 1);
  for (const event of ["child-status", "jobs-changed", "jobs-changed"]) pi.events.emit("subagent:" + event, {});
  t.mock.timers.tick(250);
  assert.equal(requests.length, 2);
  pi.events.emit("subagent:async-complete", { runId: "a", sessionId });
  pi.events.emit("subagent:process-terminal", { runId: "a" });
  assert.deepEqual(read(), []);
  reply([run("a", "scout")]);
  assert.deepEqual(read(), []);
  t.mock.timers.tick(250);
  assert.equal(requests.length, 3);
  const prev = requests.at(-1);
  pi.fire("session_start", {}, tuiCtx("new"));
  reply([run("a", "scout")], prev);
  assert.deepEqual(read(), []);
  reply([run("new", "reviewer")]);
  assert.equal(read()[0].id, "v1:new");
  pi.events.emit(`${rpc}:ready`, { version: 1, session: { sessionId: "new" } });
  assert.equal(requests.length, 5);
  reply([], requests.at(-1), { success: false });
  assert.equal(read().length, 1);
  pi.fire("session_shutdown", {});
  pi.events.emit("subagent:jobs-changed", {});
  t.mock.timers.tick(5000);
  assert.equal(requests.length, 5);
  assert.equal(existsSync(file), false);
  assert.ok([...pi.bus].every(([key, handlers]) => !key.startsWith(rpc + ":reply:") || !handlers.length));
});

test("v1 links live JSONL from an owned, matching status artifact, including workflow lanes", { skip: !process.getuid }, t => {
  const { home, sessionId, read, reply } = nicobailon(t);
  const status = (id, props) => {
    const dir = join(home, "async-subagent-runs", id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: id, sessionId, state: "running", mode: "single",
      steps: [{ sessionFile: join(home, id + ".jsonl"), recentOutput: ["secret"] }], ...props }));
  };
  status("child", { pid: 88 });
  status("wrong", { sessionId: "foreign" });
  status("bad", { runId: "other" });
  status("huge", { text: "x".repeat(1_100_000) });
  status("pair", { mode: "parallel", steps: [{ sessionFile: "/s/a.jsonl" }, { sessionFile: "/s/b.jsonl" }] });
  reply([{ ...run("w", "workflow", [{ ...step("lane", "scout"), runId: "child" }]), kind: "workflow" },
    run("wrong", "w"), run("bad", "b"), run("huge", "h"),
    run("pair", "a, b", [step("step:0", "a"), step("step:1", "b")])]);
  assert.deepEqual(read().filter(k => k.file).map(k => [k.id, k.file]), [
    ["v1:w/lane", join(home, "child.jsonl")], ["v1:pair/step:0", "/s/a.jsonl"], ["v1:pair/step:1", "/s/b.jsonl"],
  ]);
  assert.equal(read()[1].runnerPid, 88);
  assert.doesNotMatch(JSON.stringify(read()), /secret|"stop"|"output"/);
});

test("v1 background workflow steps without runId merge with their root agent via status.json", { skip: !process.getuid }, t => {
  const { read, steps } = backgroundWorkflow(t);
  const rows = read();
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map(k => k.id), ["v1:wf", ...steps.map(s => `v1:wf/${s.workflowKey}`)]);
  assert.deepEqual(rows.slice(1).map(k => [k.parent, k.name, k.file, k.runnerPid]),
    steps.map((s, i) => ["v1:wf", `Worker ${i + 1}`, `/s/${s.runId}.jsonl`, 101 + i]));
});

test("v1 background workflow merges root agents listed before the workflow", { skip: !process.getuid }, t => {
  const { read, steps } = backgroundWorkflow(t, { rootsFirst: true });
  const rows = read();
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map(k => k.id).sort(),
    ["v1:wf", ...steps.map(s => `v1:wf/${s.workflowKey}`)].sort());
  for (const row of rows.slice(1)) assert.equal(row.parent, "v1:wf");
});

test("v1 nested subagent of a merged root agent follows its workflow lane", { skip: !process.getuid }, t => {
  const { read } = backgroundWorkflow(t, { nested: true });
  const rows = read();
  assert.equal(rows.length, 8);
  assert.equal(rows.some(k => k.id === "v1:child-1"), false);
  const nestedRow = rows.find(k => k.id === "v1:child-1/nested");
  assert.deepEqual([nestedRow?.parent, nestedRow?.name], ["v1:wf/task-1", "reviewer"]);
});

test("v1 agents sharing role and title without a runId link are not merged", { skip: !process.getuid }, t => {
  const { home, sessionId, read, reply } = nicobailon(t);
  writeRunStatus(home, sessionId, "wf", { mode: "workflow", steps: [
    { workflowKey: "task-1", agent: "worker", label: "Same title" },
    { workflowKey: "task-2", agent: "worker", label: "Same title" },
  ] });
  for (const id of ["twin-1", "twin-2"]) writeRunStatus(home, sessionId, id, {
    mode: "single", steps: [{ agent: "worker", label: "Same title", sessionFile: `/s/${id}.jsonl` }],
  });
  reply([
    { ...run("wf", "workflow", [step("task-1", "worker"), step("task-2", "worker")]), kind: "workflow" },
    run("twin-1", "Same title"), run("twin-2", "Same title"),
  ]);
  assert.deepEqual(read().map(k => [k.id, k.parent, k.name]), [
    ["v1:wf", undefined, "workflow"], ["v1:wf/task-1", "v1:wf", "Same title"],
    ["v1:wf/task-2", "v1:wf", "Same title"], ["v1:twin-1", undefined, "Same title"],
    ["v1:twin-2", undefined, "Same title"],
  ]);
});

test("v1 missing or foreign workflow status leaves roots separate", { skip: !process.getuid }, t => {
  const { home, sessionId, read, reply } = nicobailon(t);
  writeRunStatus(home, sessionId, "wf-foreign", { sessionId: "other", mode: "workflow", steps: [
    { workflowKey: "task-1", runId: "child-foreign", agent: "worker" },
  ] });
  for (const id of ["child-missing", "child-foreign"]) writeRunStatus(home, sessionId, id, {
    mode: "single", steps: [{ agent: "worker", sessionFile: `/s/${id}.jsonl` }],
  });
  reply([
    { ...run("wf-missing", "workflow", [step("task-1", "worker")]), kind: "workflow" },
    { ...run("wf-foreign", "workflow", [step("task-1", "worker")]), kind: "workflow" },
    run("child-missing", "worker"), run("child-foreign", "worker"),
  ]);
  assert.deepEqual(read().map(k => [k.id, k.parent]), [
    ["v1:wf-missing", undefined], ["v1:wf-missing/task-1", "v1:wf-missing"],
    ["v1:wf-foreign", undefined], ["v1:wf-foreign/task-1", "v1:wf-foreign"],
    ["v1:child-missing", undefined], ["v1:child-foreign", undefined],
  ]);
});

test("v1 step and root share one status read so a wide workflow stays under the read limit", { skip: !process.getuid }, t => {
  const { read, steps } = backgroundWorkflow(t, { count: 15, rootsFirst: true, extra: true });
  const rows = read();
  assert.equal(rows.length, 17);
  for (const s of steps) assert.equal(rows.find(k => k.id === `v1:wf/${s.workflowKey}`)?.parent, "v1:wf");
  const extra = rows.find(k => k.id === "v1:extra");
  assert.deepEqual([extra?.file, extra?.runnerPid], ["/s/extra.jsonl", 999]);
});

test("v1 reconciles an async child reported as a root while the foreground workflow owns its lane", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  const event = { toolName: "subagent_workflow", toolCallId: "workflow" };
  pi.fire("tool_execution_update", { ...event, partialResult: { details: {
    mode: "workflow", runId: "wf", workflowChildren: { version: 1, children: [
      { childId: "lane", runId: "child", state: "running", agent: "worker", sessionFile: "/s/child.jsonl" },
    ] },
  } } }, ctx);
  reply([run("child", "worker", [run("nested", "reviewer")])]);
  assert.deepEqual(read().map(k => [k.id, k.parent, k.file]), [
    ["v1:wf", undefined, undefined], ["v1:wf/lane", "v1:wf", "/s/child.jsonl"],
    ["v1:child/nested", "v1:wf/lane", undefined],
  ]);
  pi.fire("tool_execution_end", event, ctx);
  assert.deepEqual(read().map(k => k.id), ["v1:child", "v1:child/nested"]);
});

test("v1 times out unanswered requests, ignores malformed responses and shuts down without pending listeners", t => {
  const { pi, read, reply, requests } = nicobailon(t);
  const first = requests[0];
  pi.events.emit("subagent:jobs-changed", {});
  t.mock.timers.tick(2000);
  t.mock.timers.tick(250);
  assert.equal(requests.length, 2);
  reply([run("late", "scout")], first);
  reply([run("bad", "scout")], requests[1], { requestId: "not-mine" });
  assert.deepEqual(read(), []);
  pi.events.emit("subagent:jobs-changed", {});
  t.mock.timers.tick(250);
  const third = requests.at(-1);
  assert.equal(pi.bus.get(`${rpc}:reply:${third.requestId}`).length, 1);
  pi.fire("session_shutdown", {});
  assert.equal(pi.bus.get(`${rpc}:reply:${third.requestId}`).length, 0);
});

test("v1 retries a silent status once without a change notification or stale reply", t => {
  const { pi, read, reply, requests } = nicobailon(t);
  t.mock.timers.tick(1000);
  t.mock.timers.tick(250);
  assert.equal(requests.length, 2);
  reply([run("late", "scout")], requests[0]);
  assert.deepEqual(read(), []);
  reply([run("current", "scout")]);
  assert.equal(read()[0]?.id, "v1:current");
  pi.events.emit(`${rpc}:ready`, {});
  for (let i = 0; i < 10; i++) t.mock.timers.tick(1250);
  assert.equal(requests.length, 4);
  assert.equal(read()[0]?.id, "v1:current");
  assert.ok([...pi.bus].every(([key, handlers]) => !key.startsWith(rpc + ":reply:") || !handlers.length));
});

test("foreground workflow keeps encoded and hashed Codex call IDs out of disk lookup but links their lanes", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  const call = "call_id|item_id";
  const long = call.repeat(20);
  const ids = [[call, encodeURIComponent(call)], [long, "~sha256-" + createHash("sha256").update(long).digest("hex")]];
  reply(ids.map(([, id]) => run(id, "not a disk run")));
  assert.deepEqual(read(), []);
  for (const [toolCallId, runId] of ids) {
    const event = { toolName: "subagent_workflow", toolCallId };
    const child = { mode: "foreground", id: "worker", agent: "scout", parentWorkflowRunId: runId, workflowKey: "lane" };
    pi.events.emit("task:subagent:lifecycle", { ...child, status: "started" });
    assert.equal(read().find(row => row.name === "scout")?.parent, `v1:${runId}`);
    const details = { mode: "workflow", runId, workflowChildren: { version: 1, children: [
      { childId: "lane", runId: child.id, state: "running", agent: child.agent, sessionFile: "/s/worker.jsonl" },
    ] } };
    pi.fire("tool_execution_update", { ...event, partialResult: { details } }, ctx);
    assert.deepEqual(read().map(k => [k.id, k.parent, k.file]), [
      [`v1:${runId}`, undefined, undefined], [`v1:${runId}/lane`, `v1:${runId}`, "/s/worker.jsonl"],
    ]);
    pi.events.emit("task:subagent:lifecycle", { ...child, status: "completed" });
    pi.fire("tool_execution_end", event, ctx);
    assert.deepEqual(read(), []);
  }
});

test("foreground detached receipt keeps the child and transcript until its terminal lifecycle event", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  reply([]);
  const event = { toolName: "subagent", toolCallId: "call" };
  const child = { mode: "foreground", id: "child", agent: "scout" };
  const details = { mode: "single", runId: child.id };
  pi.events.emit("task:subagent:lifecycle", { ...child, status: "started" });
  pi.fire("tool_execution_update", { ...event, partialResult: { details: { ...details,
    progress: [{ index: 0, agent: child.agent, status: "running", sessionFile: "/s/child.jsonl" }],
  } } }, ctx);
  pi.fire("tool_execution_end", { ...event, result: { details: { ...details,
    results: [{ index: 0, agent: child.agent, detached: true, exitCode: -2 }],
  } } }, ctx);
  assert.deepEqual(read().map(k => [k.id, k.file]), [["v1:child", "/s/child.jsonl"]]);
  pi.fire("agent_end", {}, ctx);
  assert.deepEqual(read().map(k => k.id), ["v1:child"]);
  pi.events.emit("task:subagent:lifecycle", { ...child, status: "failed" });
  assert.deepEqual(read(), []);
});

test("agent_end clears orphaned foreground calls and lifecycle rows, not background or Tintinweb", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  reply([run("background", "scout")]);
  pi.events.emit("subagents:created", detached);
  pi.events.emit("task:subagent:lifecycle", { mode: "foreground", id: "orphan", status: "started" });
  pi.fire("tool_execution_update", { toolName: "subagent", toolCallId: "pair", partialResult: { details: {
    mode: "parallel", runId: "pair", progress: [{ index: 0, agent: "worker", status: "running" }],
  } } }, ctx);
  assert.equal(read().length, 5);
  pi.fire("agent_end", {}, ctx);
  assert.deepEqual(read().map(row => row.id), ["agent-1", "v1:background"]);
});

test("explicit foreground starts show immediately without leaking task text or duplicating lifecycle and progress", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  reply([]);
  const event = { toolName: "subagent", toolCallId: "call|opaque" };
  const args = { async: false, agent: "scout", label: "Audit", task: "secret", sessionFile: "/secret.jsonl" };
  pi.fire("tool_execution_start", { ...event, args: { ...args, async: true } }, ctx);
  assert.deepEqual(read(), []);
  pi.fire("tool_execution_start", { ...event, args }, ctx);
  assert.deepEqual(read().map(row => [row.name, row.type, row.status]), [["Audit", "scout", "working"]]);
  assert.doesNotMatch(JSON.stringify(read()), /secret|"stop"|"output"/);
  pi.events.emit("task:subagent:lifecycle", { mode: "foreground", id: "child", agent: "scout", status: "started" });
  assert.equal(read().length, 1);
  pi.fire("tool_execution_update", { ...event, partialResult: { details: {
    mode: "single", runId: "child", progress: [{ agent: "scout", status: "running", sessionFile: "/s/child.jsonl" }],
  } } }, ctx);
  assert.deepEqual(read().map(row => [row.id, row.name, row.file]), [["v1:child", "Audit", "/s/child.jsonl"]]);
  pi.fire("tool_execution_end", event, ctx);
  assert.deepEqual(read(), []);
});

test("foreground startup errors and agent_end remove pending workflow and batch placeholders", t => {
  const { pi, ctx, read } = nicobailon(t);
  const workflow = { toolName: "subagent_workflow", toolCallId: "wf" };
  const batch = { toolName: "subagent", toolCallId: "tasks" };
  pi.fire("tool_execution_start", { ...workflow, args: { async: false, options: { label: "Release" }, script: "secret" } }, ctx);
  pi.fire("tool_execution_start", { ...batch, args: { async: false, tasks: [{ agent: "worker", task: "secret" }] } }, ctx);
  assert.deepEqual(read().map(row => row.name), ["Release", "parallel"]);
  pi.fire("tool_execution_end", { ...workflow, isError: true }, ctx);
  assert.deepEqual(read().map(row => row.name), ["parallel"]);
  pi.fire("agent_end", {}, ctx);
  assert.deepEqual(read(), []);
});

test("foreground lifecycle, parallel indexes and workflow summaries share rows and clear independently", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  reply([]);
  const lifecycle = (id, status, extra) => pi.events.emit("task:subagent:lifecycle", {
    mode: "foreground", id, agent: "scout", status, description: "secret", ...extra,
  });
  const update = (toolCallId, details, toolName = "subagent") =>
    pi.fire("tool_execution_update", { toolCallId, toolName, partialResult: { details } }, ctx);
  lifecycle("f", "started");
  assert.equal(read()[0]?.name, "scout");
  update("one", { mode: "single", runId: "f", progress: [{ index: 0, agent: "scout", status: "running", sessionFile: "/s/f.jsonl", task: "secret" }] });
  assert.deepEqual(read().map(k => [k.id, k.file]), [["v1:f", "/s/f.jsonl"]]);
  lifecycle("f", "completed");
  assert.deepEqual(read(), []);
  const rows = [{ index: 7, agent: "scout", status: "pending" }, { index: 2, agent: "scout", status: "running", sessionFile: "/s/p.jsonl" }];
  update("pair", { mode: "parallel", runId: "p", progress: rows });
  assert.deepEqual(read().map(k => [k.id, k.status, k.parent]), [
    ["v1:p", "working", undefined], ["v1:p/step:7", "idle", "v1:p"], ["v1:p/step:2", "working", "v1:p"],
  ]);
  update("pair", { mode: "parallel", runId: "p", results: [{ index: 2, agent: "scout", progress: rows[1] }, { ...rows[0], status: "failed" }] });
  assert.deepEqual(read().map(k => k.id), ["v1:p", "v1:p/step:2"]);
  lifecycle("child", "started", { parentWorkflowRunId: "wf", workflowKey: "lane" });
  update("wf-call", { mode: "workflow", runId: "wf", workflowChildren: { version: 1, children: [
    { childId: "lane", runId: "child", state: "running", agent: "scout", sessionFile: "/s/l.jsonl", sessionName: "secret" },
  ] } }, "subagent_workflow");
  pi.fire("tool_execution_end", { toolName: "subagent", toolCallId: "pair", isError: true }, ctx);
  assert.deepEqual(read().map(k => [k.id, k.parent, k.file]), [
    ["v1:wf", undefined, undefined], ["v1:wf/lane", "v1:wf", "/s/l.jsonl"],
  ]);
  assert.doesNotMatch(JSON.stringify(read()), /secret|"stop"|"output"/);
  lifecycle("child", "aborted", { parentWorkflowRunId: "wf", workflowKey: "lane" });
  pi.fire("tool_execution_end", { toolName: "subagent_workflow", toolCallId: "wf-call" }, ctx);
  assert.deepEqual(read(), []);
});

test("v1 titles a single by its status step label, keeping the role as type", { skip: !process.getuid }, t => {
  const { home, sessionId, read, reply } = nicobailon(t);
  const dir = join(home, "async-subagent-runs", "single1");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: "single1", sessionId, state: "running", mode: "single",
    steps: [{ agent: "scout", label: "Vérifier l’affichage des sous-agents dans Kumi", description: "[prompt redacted]",
      sessionName: "scout: Vérifier l’affichage des sous-agents dans Kumi", sessionFile: "/s/single1.jsonl", task: "secret-task" }] }));
  reply([run("single1", "scout", [step("step:0", "scout")])]);
  const [row] = read();
  assert.equal(row.name, "Vérifier l’affichage des sous-agents dans Kumi");
  assert.equal(row.type, "scout");
  assert.equal(row.file, "/s/single1.jsonl");
  assert.doesNotMatch(JSON.stringify(read()), /secret|prompt redacted|"name":"scout:/);
});

test("v1 titles steps by explicit snapshot/status labels and never by technical labels", { skip: !process.getuid }, t => {
  const { home, sessionId, read, reply } = nicobailon(t);
  const dir = join(home, "async-subagent-runs", "pair");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: "pair", sessionId, state: "running", mode: "parallel",
    steps: [{ agent: "a", label: "Lire la doc", sessionFile: "/s/a.jsonl" }, { agent: "b", label: "[prompt redacted]", sessionFile: "/s/b.jsonl" }] }));
  reply([
    run("solo", "scout", [{ ...step("step:0", "scout"), label: "Explorer le repo" }]),
    run("pair", "a, b", [step("step:0", "a"), step("step:1", "b")]),
    { ...run("wf", "workflow", [{ ...step("lane", "worker"), label: "lane" }]), kind: "workflow" },
  ]);
  const byId = Object.fromEntries(read().map(k => [k.id, k]));
  assert.deepEqual([byId["v1:solo"].name, byId["v1:solo"].type], ["Explorer le repo", "scout"]);
  assert.deepEqual([byId["v1:pair/step:0"].name, byId["v1:pair/step:0"].type], ["Lire la doc", "a"]);
  assert.deepEqual([byId["v1:pair/step:1"].name, byId["v1:pair/step:1"].type], ["b", "b"]);
  assert.deepEqual([byId["v1:wf/lane"].name, byId["v1:wf/lane"].type], ["worker", "worker"]);
  assert.doesNotMatch(JSON.stringify(read()), /prompt redacted/);
});

test("v1 foreground titles come from an available label only, never sessionName, task or description", t => {
  const { pi, ctx, read, reply, sessionId } = nicobailon(t);
  reply([]);
  pi.events.emit("subagent:async-started", { id: "seed", sessionId, agent: "scout", label: "Préparer le rapport", description: "secret-desc", task: "secret-task" });
  let row = read().find(k => k.id === "v1:seed");
  assert.deepEqual([row.name, row.type], ["Préparer le rapport", "scout"]);
  pi.events.emit("task:subagent:lifecycle", { mode: "foreground", id: "fg", agent: "worker", label: "Auditer le module", description: "secret-desc", status: "started" });
  const update = details => pi.fire("tool_execution_update", { toolName: "subagent", toolCallId: "fg-call", partialResult: { details } }, ctx);
  update({ mode: "single", runId: "fg", progress: [{ index: 0, agent: "worker", status: "running", sessionFile: "/s/fg.jsonl", task: "secret-task", sessionName: "worker: secret-task" }] });
  row = read().find(k => k.id === "v1:fg");
  assert.deepEqual([row.name, row.type, row.file], ["Auditer le module", "worker", "/s/fg.jsonl"]);
  update({ mode: "single", runId: "fg", progress: [{ index: 0, agent: "worker", status: "running", label: "Refactorer l’auth", sessionFile: "/s/fg.jsonl" }] });
  assert.equal(read().find(k => k.id === "v1:fg").name, "Refactorer l’auth");
  assert.doesNotMatch(JSON.stringify(read()), /secret/);
});

test("v1 merging a foreground lane with its async root keeps the explicit async title", t => {
  const { pi, ctx, read, reply } = nicobailon(t);
  pi.fire("tool_execution_update", { toolName: "subagent_workflow", toolCallId: "wf-call", partialResult: { details: {
    mode: "workflow", runId: "wf", workflowChildren: { version: 1, children: [
      { childId: "lane", runId: "child", state: "running", agent: "worker", sessionFile: "/s/child.jsonl" },
    ] },
  } } }, ctx);
  reply([run("child", "worker", [{ ...step("step:0", "worker"), label: "Rapport final" }])]);
  assert.deepEqual(read().map(k => k.id), ["v1:wf", "v1:wf/lane"]);
  const lane = read().find(k => k.id === "v1:wf/lane");
  assert.deepEqual([lane.name, lane.type, lane.parent], ["Rapport final", "worker", "v1:wf"]);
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

test("Tintinweb distinguishes explicit labels from workflow id fallbacks and clears groups on reset", t => {
  const { pi, read } = nicobailon(t);
  pi.events.emit("subagents:workflow_started", { id: "wrapper", name: "wrapper", description: "secret" });
  pi.events.emit("subagents:workflow_started", { id: "release", label: "release" });
  pi.events.emit("subagents:workflow_started", { id: "logs", sessionFile: "/s/logs.jsonl" });
  assert.deepEqual(read().map(row => [row.id, row.name, row.file]), [
    ["release", "release", undefined], ["logs", "workflow", "/s/logs.jsonl"],
  ]);
  pi.fire("session_start", {}, tuiCtx("next"));
  assert.deepEqual(read(), []);
});

test("Tintinweb workflow groups survive list reconciliation, parent their agents and never offer Stop", async t => {
  const { pi, read, state, request, send } = await stopFixture(t);
  const group = { ...detached, id: "batch", label: "Review", name: "fallback", description: "secret" };
  const child = { ...detached, id: "child", workflowId: "batch" };
  const nested = { ...child, id: "nested", parentAgentId: "child" };
  pi.events.emit("subagents:workflow_started", group);
  pi.events.emit("subagents:created", child);
  pi.events.emit("subagents:created", nested);
  state.agents.push(child, nested);
  pi.fire("turn_end", {}, tuiCtx("sess-1"));
  const rows = read().subagents;
  const workflow = rows.find(row => row.id === group.id);
  assert.equal(workflow?.name, "Review");
  assert.equal(workflow.type, "workflow");
  assert.equal(workflow.output, undefined);
  assert.equal(rows.find(row => row.id === "child").parent, "batch");
  assert.equal(rows.find(row => row.id === "nested").parent, "child");
  assert.deepEqual(rows.filter(row => row.stop).map(row => row.id), ["agent-1"]);
  assert.equal((await send({ ...request(), address: "pi:t15:batch" })).result, "rejected");
  assert.deepEqual(state.stops, []);
  pi.events.emit("subagents:workflow_settled", { id: "batch" });
  assert.ok(!read().subagents.some(row => row.id === "batch"));
  pi.events.emit("subagents:workflow_started", { id: "named", name: "Publish" });
  assert.ok(read().subagents.some(row => row.name === "Publish"));
  pi.events.emit("subagents:disposed");
  assert.equal(read().subagents, undefined);
});

test("PI_SUBAGENT_CHILD in TUI mode only writes and removes its own per-PID sidecar", t => {
  const { home, file } = nicobailon(t);
  const parent = readFileSync(file, "utf8");
  const sidecar = join(home, ".cache", "herdr-roundup", "context", "pi", "proc-8.json");
  const pi = makePi();
  roundupContext(pi, { env: { HOME: home, HC_TERMINAL_ID: "t9", PI_SUBAGENT_CHILD: "1" }, pid: 8 });
  const child = tuiCtx("child");
  child.sessionManager.getSessionFile = () => "/s/child.jsonl";
  pi.fire("session_start", {}, child);
  pi.fire("agent_end", {}, child);
  pi.fire("turn_end", {}, child);
  assert.equal(readFileSync(file, "utf8"), parent);
  assert.equal(JSON.parse(readFileSync(sidecar, "utf8")).file, "/s/child.jsonl");
  pi.fire("session_shutdown", {}, child);
  assert.equal(existsSync(sidecar), false);
  assert.equal(readFileSync(file, "utf8"), parent);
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

test("a live Tintinweb stop channel never controls the identically named v1 run", async t => {
  const { pi, read, request, send, state } = await stopFixture(t);
  pi.events.emit("subagent:async-started", { ...detached, sessionId: "sess-1", agent: "worker", mode: "single" });
  const [legacy, v1] = read().subagents;
  assert.ok(legacy.stop);
  assert.equal(v1.id, "v1:agent-1");
  assert.equal(v1.stop, undefined);
  assert.equal((await send({ ...request(), address: "pi:t15:" + v1.id })).result, "rejected");
  assert.deepEqual(state.stops, []);
});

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
