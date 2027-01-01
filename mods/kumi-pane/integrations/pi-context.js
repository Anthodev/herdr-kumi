// pi's context for Herdr Roundup's pane header, switched on by
// `mods/kumi-pane/integrations/agent-integrations.sh install pi` (a link to this file in ~/.pi/agent/extensions/).
// It runs in pi's own process, with the terminal's environment, and keeps pi's own number per
// Herdr terminal:
//
//   ~/.cache/herdr-roundup/context/pi/<HC_TERMINAL_ID>.json
//     { "v": 1, "terminal": "t7", "pid": <pi's pid>, "at": <ms>, "session", "model",
//       "used", "window", "percent" }
//
// `used`, `window` and `percent` are ctx.getContextUsage(), the numbers pi's footer shows unrounded
// (`used` and `percent` null right after a compaction, until pi's next answer). Written atomically
// (a temp file, then rename), only when something changed, on session start, at the end of each
// turn and when the agent settles, after a compaction, a model change or a move in the session
// tree; not per token (message_update) nor at message_end (pi calls extensions before it saves
// the message there, so the usage lags). Removed whenever its session ends (quit, /reload, /new,
// /resume, /fork): an extension still loaded writes it again at the next session start, while one
// uninstalled or broken by a /reload leaves no file that would stand frozen. Outside a Herdr
// terminal nothing is written. RPC and sub-agent children publish per-PID sidecars only.
//
// Plain JavaScript with node's own modules, nothing of pi's imported, so pi loads it as it is and
// tests/context-pi.test.mjs runs it in node. Nothing here throws into pi.

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync,
  renameSync, rmdirSync, unlinkSync, watch, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

const TERMINAL = /^[A-Za-z0-9_-]+$/;
const EVENTS = ["turn_end", "agent_settled", "session_compact", "model_select", "session_tree"];

export const contextDir = (env = process.env) => join(env.HOME || homedir(), ".cache", "herdr-roundup", "context", "pi");

const count = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
const text = (f) => {
  try {
    const v = f();
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
};

// The file's content for this moment of pi: its session, model and context usage.
export function record(ctx, { terminal, pid, now }) {
  let usage;
  try { usage = ctx?.getContextUsage?.(); } catch { usage = undefined; }
  const window = Number.isFinite(usage?.contextWindow) && usage.contextWindow > 0 ? usage.contextWindow : null;
  return {
    v: 1,
    terminal,
    pid,
    at: now,
    session: text(() => ctx?.sessionManager?.getSessionId?.()),
    model: text(() => ctx?.model?.id),
    used: count(usage?.tokens),
    window,
    percent: count(usage?.percent),
  };
}

// Writes `content` as <dir>/<terminal>.json through a temp file `.<terminal>.<pid>` (the name the
// pane header's sweep knows). True when written.
// writeAtomic, removeOwn and TERMINAL are copied into opencode/tui.js, on purpose: pi's loader (jiti,
// transforming) resolves a relative import from the symlink's path in pi's extensions folder, so it
// wouldn't reach a shared helper beside this file. A test keeps the copies the same.
export function writeAtomic(dir, content) {
  const tmp = join(dir, `.${content.terminal}.${content.pid}`);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, `${JSON.stringify(content)}\n`);
    renameSync(tmp, join(dir, `${content.terminal}.json`));
    return true;
  } catch {
    try { unlinkSync(tmp); } catch {}
    return false;
  }
}

// Removes the terminal's file if this process wrote it (a pi started there since keeps its own).
export function removeOwn(dir, terminal, pid) {
  const path = join(dir, `${terminal}.json`);
  try {
    if (JSON.parse(readFileSync(path, "utf8"))?.pid === pid) unlinkSync(path);
  } catch {}
}

// kumi: active in-process sub-agents (@tintinweb/pi-subagents public pi.events contract),
// merged into the same terminal file so kumi-spaces, kumi-agents and kumi-subagent read them.
const LIST_RPC = "subagents:rpc:list";
const LIVE_STATUS = new Set(["queued", "running"]);

export function encodeCwd(cwd) {
  return String(cwd ?? "").replace(/[/\\]/g, "-").replace(/^[A-Za-z]:-/, "").replace(/^-+/, "");
}

export function piOutputPath(cwd, session, id, uid, tmp = tmpdir()) {
  if (!cwd || !session || !id) return null;
  return join(tmp, `pi-subagents-${uid}`, encodeCwd(cwd), session, "tasks", `${id}.output`);
}

// A list row alone never proves a detached run. Only :created supplies
// isBackground; the manager can reuse an id (including for a foreground resume).
function topLevel(info) {
  return info?.depth === 1 && info.parentAgentId === undefined && info.workflowId === undefined &&
    (info.isBackground === undefined || info.isBackground === true) &&
    info.saved === undefined && info.completedAt === undefined && LIVE_STATUS.has(info.status) &&
    Number.isSafeInteger(info.startedAt) && info.startedAt > 0;
}

const token = () => randomBytes(16).toString("hex");

function stopRpc(events, method, params, signal, timeout = 1000) {
  return new Promise((resolve) => {
    const event = `subagents:rpc:${method}`;
    const requestId = `kumi-${token()}`;
    let off;
    const finish = (reply) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      try { off?.(); } catch {}
      if (reply?.success === false) resolve(null);
      else resolve(reply?.success === true ? reply.data : undefined);
    };
    const timer = setTimeout(finish, timeout);
    timer.unref();
    signal.addEventListener("abort", finish, { once: true });
    try {
      off = events.on(`${event}:reply:${requestId}`, finish);
      events.emit(event, { requestId, ...params });
    } catch { finish(); }
  });
}

function readOwned(path, max) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.size > max || stat.nlink !== 1) return null;
    const buf = Buffer.alloc(stat.size + 1);
    if (readSync(fd, buf, 0, buf.length, 0) !== stat.size) return null;
    return buf.toString("utf8", 0, stat.size);
  } finally { closeSync(fd); }
}

function stopTarget(raw, base, nonce, now, kids) {
  let req;
  try { req = JSON.parse(raw); } catch { return null; }
  if (!req || req.nonce !== nonce || req.session !== base.session ||
      typeof req.requestId !== "string" || !/^[a-f0-9]{32}$/.test(req.requestId) ||
      !Number.isSafeInteger(req.at) || req.at > now || now - req.at > 4000) return null;
  const kid = kids.find((k) => k.stop && req.address === `pi:${base.terminal}:${k.id}`);
  if (!kid || req.startedAt !== kid.stop.startedAt) return null;
  // Canonical encoding also rejects duplicate fields and unrelated commands.
  const { requestId, session, address, startedAt, at } = req;
  return raw === JSON.stringify({ nonce, requestId, session, address, startedAt, at }) ? kid : null;
}

// Herdr replaces an existing file only if its text still matches. Watch the
// directory, not the replaced inode. A private, one-use challenge serializes
// requests; the next challenge also carries the previous request's receipt.
function stopMailbox(dir, home, handle, onError) {
  for (let path = dir; ; path = dirname(path)) {
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o022)) return null;
    if (path === home) break;
    if (path === dirname(path)) return null;
  }
  const channel = token();
  const folder = join(dir, `.stop-${channel}`);
  const path = join(folder, "request");
  const temp = join(folder, "new");
  let watcher;
  let busy = false;
  let ready;
  let nonce;
  const close = () => {
    watcher?.close();
    watcher = null;
    try { unlinkSync(path); } catch {}
    try { unlinkSync(temp); } catch {}
    try { rmdirSync(folder); } catch {}
  };
  const publish = (result, raw) => {
    // Bind the receipt to the exact request (including address and requestId)
    // without echoing a potentially long address into the 256-byte slot.
    const reply = raw ? createHash("sha256").update(raw).digest("hex") : undefined;
    nonce = token();
    ready = JSON.stringify({ nonce, reply, result });
    writeFileSync(temp, ready, { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  };
  const receive = async (_event, file) => {
    if (!watcher || busy || (file && file !== "request")) return;
    busy = true;
    try {
      const raw = readOwned(path, 1024);
      if (raw === ready) return;
      let result = "rejected";
      try { result = await handle(raw, nonce); } catch {}
      if (watcher) publish(result, raw);
    } catch { onError(); }
    finally { busy = false; }
  };
  mkdirSync(folder, { mode: 0o700 });
  try {
    publish();
    watcher = watch(folder, { persistent: false }, receive);
    watcher.on("error", onError);
    return { channel, close };
  } catch { close(); return null; }
}

// A manually started Pi inherits the terminal ID, not the layout. Ask the
// client for this window once per session, never infer ownership from focus.
async function localKumiTerminal(env, signal) {
  const terminal = env.HC_TERMINAL_ID;
  if (!/^t[1-9][0-9bcdfghjkmnpqrstvwxyz]{0,6}$/.test(terminal)) return false;
  const run = promisify(execFile);
  const options = { env, signal, timeout: 1000, killSignal: "SIGKILL", maxBuffer: 1_048_576 };
  try {
    const status = await run("herdr-app", ["status"], options);
    const layout = JSON.parse(status.stdout)?.layout;
    if (layout !== "herdr-kumi" && layout !== "herdr-kumi-glass") return false;
    const list = await run("herdr-app", ["ls"], options);
    const spaces = JSON.parse(list.stdout)?.spaces;
    return Array.isArray(spaces) && spaces.some((space) =>
      space?.machine === null && Array.isArray(space.tabs) && space.tabs.some((tab) =>
        Array.isArray(tab?.terminals) && tab.terminals.some((row) => row?.terminal === terminal)));
  } catch { return false; }
}

function supportsStop(pong) {
  const needs = ["list", "owned-lifecycle", "stop-settles"];
  return pong?.version === 2 && Array.isArray(pong.features) &&
    needs.every((feature) => pong.features.includes(feature));
}

function stopBridge(pi, env, dir, ctx, now, getSnapshot, flush) {
  const session = text(() => ctx.sessionManager.getSessionId());
  if (env.KUMI_PI_STOP !== undefined && env.KUMI_PI_STOP !== "1") return null;
  if (!session || !TERMINAL.test(session) || session.length > 128) return null;
  const controller = new AbortController();
  const { signal } = controller;
  const enabled = env.KUMI_PI_STOP === "1" || localKumiTerminal(env, signal);
  let mailbox;
  const close = () => {
    controller.abort();
    mailbox?.close();
    mailbox = null;
  };
  const handle = async (raw, nonce) => {
    const current = () => {
      const snapshot = getSnapshot();
      if (signal.aborted || !snapshot || snapshot.session !== session ||
          ctx.sessionManager.getSessionId() !== session || !snapshot.subagents) return null;
      const path = join(dir, `${snapshot.terminal}.json`);
      if (readOwned(path, 1_048_576) !== `${JSON.stringify(snapshot)}\n`) return null;
      return stopTarget(raw, snapshot, nonce, now(), snapshot.subagents);
    };
    const kid = current();
    if (!kid) return "rejected";
    const list = await stopRpc(pi.events, "list", {}, signal);
    const matches = list?.agents?.filter((a) => a.id === kid.id);
    if (matches?.length !== 1 || !topLevel(matches[0]) || matches[0].startedAt !== kid.stop.startedAt ||
        !current()) return "rejected";
    const result = await stopRpc(pi.events, "stop", { agentId: kid.id, settleTimeoutMs: 3000 }, signal, 4000);
    if (result === null) return "rejected";
    return result?.settled === true ? "settled" : "unconfirmed";
  };
  const start = async () => {
    if (!(await enabled) || mailbox || signal.aborted) return;
    try {
      const pong = await stopRpc(pi.events, "ping", {}, signal);
      if (mailbox || signal.aborted || !supportsStop(pong)) return;
      mailbox = stopMailbox(dir, join(env.HOME || homedir()), handle, () => { close(); flush(); });
      flush();
    } catch { close(); }
  };
  return { start, close, channel: () => mailbox?.channel };
}

function subagentEntry(info, meta, prev, event = "list") {
  if (!info || typeof info.id !== "string" || !info.id || !LIVE_STATUS.has(info.status)) return null;
  const name = text(() => info.description) || text(() => info.type);
  const type = text(() => info.type);
  const parent = text(() => info.parentAgentId) || text(() => info.workflowId);
  const file = text(() => info.sessionFile) || prev?.file || null;
  const output = piOutputPath(meta.cwd, meta.session, info.id, meta.uid, meta.tmp) || prev?.output || null;
  // Taking a queue slot resets startedAt. Otherwise a changed time means a new run.
  const continues = prev?.run && (prev.run === info.startedAt || (event === "started" && prev.status === "idle"));
  const detached = event === "created" ? info.isBackground === true : continues;
  const entry = { id: info.id, name, status: info.status === "queued" ? "idle" : "working" };
  if (detached && topLevel(info)) entry.run = info.startedAt;
  if (type) entry.type = type;
  if (parent && parent !== info.id) entry.parent = parent;
  if (file) entry.file = file;
  if (output) entry.output = output;
  return entry;
}

function publicEntry({ run, ...entry }, channel) {
  if (run && channel && entry.id.length <= 128 && TERMINAL.test(entry.id)) {
    return { ...entry, stop: { channel, startedAt: run } };
  }
  return entry;
}

function reconcile(agents, meta, active) {
  const next = new Map();
  for (const info of agents) {
    const entry = subagentEntry(info, meta, active.get(info?.id));
    if (entry) next.set(entry.id, entry);
  }
  return next;
}

function workflowGroup(info) {
  if (!validId(info?.id)) return null;
  // The provider uses the id as the default name for a structural wrapper.
  const fallback = text(() => info.name)?.trim();
  const name = text(() => info.label)?.trim() || (fallback !== info.id ? fallback : null);
  const file = jsonl(info.sessionFile) ? info.sessionFile : null;
  if (!name && !file) return null;
  const group = { id: info.id, name: name?.slice(0, 160) || "workflow", type: "workflow", status: "working" };
  if (file) group.file = file;
  if (validId(info.parentAgentId) && info.parentAgentId !== info.id) group.parent = info.parentAgentId;
  return group;
}

function listenWorkflows(listen, groups, onChange) {
  listen("subagents:workflow_started", info => {
    const group = workflowGroup(info);
    if (!group) return;
    groups.set(group.id, group);
    onChange();
  });
  listen("subagents:workflow_settled", info => {
    if (groups.delete(info?.id)) onChange();
  });
}

function trackTintinweb(pi, onChange, getMeta) {
  let active = new Map();
  // Manager list snapshots contain agents only, not the workflow lifecycle.
  const groups = new Map();
  const askedFile = new Set();
  let gen = 0;
  let seq = 0;
  let unsub = null;
  let delay = null;
  const cancel = () => {
    try { unsub?.(); } catch {}
    unsub = null;
    if (delay) { clearTimeout(delay); delay = null; }
  };
  const listen = (event, handler) => {
    try { pi?.events?.on?.(event, handler); } catch {}
  };
  const applyList = (agents) => {
    const next = reconcile(agents, getMeta(), active);
    if (JSON.stringify([...active.values()]) === JSON.stringify([...next.values()])) return;
    active = next;
    onChange();
  };
  // Reconciles against the manager (e.g. a queued agent aborted before starting, or async sessionFile).
  const sync = () => {
    if (!pi?.events?.on || !pi?.events?.emit) return;
    cancel();
    const reqGen = gen;
    const requestId = `kumi-${++seq}`;
    try {
      const stop = pi.events.on(`${LIST_RPC}:reply:${requestId}`, (reply) => {
        if (unsub === stop) unsub = null;
        try { stop?.(); } catch {}
        if (gen !== reqGen || !reply?.success || !Array.isArray(reply.data?.agents)) return;
        applyList(reply.data.agents);
      });
      unsub = typeof stop === "function" ? stop : null;
      pi.events.emit(LIST_RPC, { requestId });
    } catch { cancel(); }
  };
  const scheduleSync = () => {
    if (delay) clearTimeout(delay);
    delay = setTimeout(() => { delay = null; sync(); }, 250);
    delay.unref?.();
  };
  const upsert = (info, event) => {
    const prev = active.get(info?.id);
    const entry = subagentEntry(info, getMeta(), prev, event);
    if (!entry) return;
    gen += 1;
    const changed = !prev || JSON.stringify(prev) !== JSON.stringify(entry);
    if (changed) { active.set(entry.id, entry); onChange(); }
    if (event === "started" && !entry.file) scheduleSync();
  };
  const drop = (info) => {
    const id = typeof info?.id === "string" ? info.id : null;
    if (!id) return;
    gen += 1;
    askedFile.delete(id);
    if (active.delete(id)) onChange();
  };
  listenWorkflows(listen, groups, onChange);
  listen("subagents:created", (info) => upsert(info, "created"));
  listen("subagents:started", (info) => upsert(info, "started"));
  listen("subagents:usage", (info) => {
    const id = typeof info?.id === "string" ? info.id : null;
    if (!id || askedFile.has(id)) return;
    const entry = active.get(id);
    if (!entry || entry.file) return;
    askedFile.add(id);
    sync();
  });
  listen("subagents:completed", drop);
  listen("subagents:failed", drop);
  listen("subagents:disposed", () => {
    gen += 1;
    askedFile.clear();
    groups.clear();
    active.clear();
    onChange();
  });
  listen("subagents:ready", sync);
  return {
    list: (channel) => [...groups.values(), ...[...active.values()]
      .filter(entry => !groups.has(entry.id)).map(entry => publicEntry(entry, channel))],
    size: () => active.size + groups.size,
    clear: () => { cancel(); gen += 1; active.clear(); groups.clear(); askedFile.clear(); },
    sync,
  };
}

// nicobailon/pi-subagents: status describes the background tree, whereas
// foreground runs only appear on the lifecycle bus and in tool updates.
const RPC_V1 = "subagents:rpc:v1";
const validId = (id) => typeof id === "string" && /^[\w][\w.:-]{0,159}$/.test(id);
// Foreground workflow keys are opaque encodeIndexSegment(toolCallId) values:
// URI-encoded or prefixed with ~sha256-. Never decode them or use them as disk run IDs.
const validWorkflowId = (id) => typeof id === "string" && id.length <= 255 && id !== "." && id !== ".." &&
  /^(?:[\w.!~*'():-]|%[\da-fA-F]{2})+$/.test(id);
const runKey = (id) => `v1:${id}`;
const jsonl = (file) => typeof file === "string" && file.length <= 4096 && isAbsolute(file) &&
  file.endsWith(".jsonl") && !/[\x00-\x1f]/.test(file) && !file.split(/[/\\]/).includes("..");

// The public snapshot deliberately has no session paths. Consult only the
// exact run's local status artifact (also on reconnect); never glob or read
// a path from tool arguments. A pending launch may not have a status yet.
function runStatus(root, id, session) {
  if (!process.getuid || !validId(id)) return null;
  try {
    const dir = join(root, "async-subagent-runs", id);
    for (const path of [root, dirname(dir), dir]) {
      const stat = lstatSync(path);
      if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o022)) return null;
    }
    const data = JSON.parse(readOwned(join(dir, "status.json"), 262144));
    if (data?.runId === id && data.sessionId === session && LIVE_STATUS.has(data.state)) return data;
  } catch {}
  return null;
}

// The explicit launch label titles the row; the agent role stays its type
// and is the fallback title. A label equal to the role, to the lane/run id,
// or the redaction marker is technical, not explicit. Never prompt,
// description or sessionName: only fields named `label` are consulted.
function taskLabel(value, agent, id) {
  if (typeof value !== "string") return null;
  const label = value.trim();
  if (!label || label === "[prompt redacted]" || label === id) return null;
  if (typeof agent === "string" && label === agent.trim()) return null;
  return label.slice(0, 160);
}

// An explicit name already published (name differs from the role in `type`)
// survives later updates that carry no label.
const keptLabel = (row, agent, id) =>
  row && row.name !== row.type ? taskLabel(row.name, agent, id) : null;

function runRow(id, parent, agent, state, file, runnerPid, label, needsAttention = false) {
  const role = typeof agent === "string" && agent.trim() ? agent.slice(0, 160) : null;
  const name = taskLabel(label, role, id) ?? role ?? "subagent";
  let status = "idle";
  if (state === "running") status = needsAttention ? "blocked" : "working";
  const row = { id, name, type: role ?? name, status };
  if (parent) row.parent = parent;
  if (jsonl(file)) row.file = file;
  if (Number.isSafeInteger(runnerPid) && runnerPid > 0) row.runnerPid = runnerPid;
  return row;
}

// A lane and its root agent share one status.json: read it once per call,
// so a wide workflow does not spend the bounded reads twice per agent.
function cachedStatus(meta) {
  const statuses = new Map();
  const maxReads = 20;
  return (runId) => {
    if (!validId(runId)) return null;
    if (!statuses.has(runId)) {
      if (statuses.size >= maxReads) return null;
      statuses.set(runId, runStatus(meta.root, runId, meta.sessionFile || meta.session));
    }
    return statuses.get(runId);
  };
}

// Bound the work as well as the published rows: malformed entries and
// collapsed self steps also consume the budget. The bus can pass cyclic JS.
const MAX_NODES = 400;
function backgroundRows(runs, previous, meta) {
  const rows = new Map();
  const statusFor = cachedStatus(meta);
  const seen = new Set();
  let remaining = MAX_NODES;
  function visitAll(nodes, parent, parentSteps, self) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (remaining-- <= 0) break;
      if (!node || seen.has(node)) continue;
      seen.add(node);
      if (node === self) visitAll(node.children, parent);
      else visit(node, parent, parentSteps);
    }
  }
  function visit(node, parent, parentSteps) {
    if (!validId(node.id) || node.kind === "host-step") return;
    if (!LIVE_STATUS.has(node.state)) return visitAll(node.children, parent);
    const id = parent ? `${parent}/${node.id}` : runKey(node.id);
    if (id.length > 1024) return;
    const step = parentSteps?.find((s, i) => (s?.workflowKey || `step:${s?.index ?? i}`) === node.id);
    // Unlinked steps expose only the lane id; the workflow status still names the runner.
    const runId = node.kind === "step" ? node.runId ?? step?.runId : node.id;
    const status = statusFor(runId);
    const steps = Array.isArray(status?.steps) ? status.steps : [];
    const children = Array.isArray(node.children) ? node.children.slice(0, remaining) : [];
    const lanes = children.filter(child => child?.kind === "step");
    // A single run's step:0 describes the run itself, not another agent.
    const self = node.kind === "subagent" && lanes.length === 1 && lanes[0].id === "step:0" &&
      !lanes[0].runId && (!status || status.mode === "single") ? lanes[0] : null;
    rows.set(id, backgroundEntry(node, id, parent, previous.get(id), { runId, status, step, self }));
    visitAll(children, id, steps, self);
  }
  visitAll(runs, null);
  return rows;
}

function backgroundEntry(node, id, parent, prev, { runId, status, step, self }) {
  const single = status?.mode === "single" ? status.steps?.[0] : null;
  const file = single?.sessionFile || step?.sessionFile;
  const priorPid = prev?.runId === runId ? prev?.runnerPid : null;
  const runnerPid = status?.mode === "workflow" ? null : status?.pid ?? priorPid;
  const agent = node.agent || self?.agent || step?.agent || single?.agent ||
    (node.kind !== "step" ? node.label : null);
  const label = taskLabel(single?.label, agent, node.id) ??
    taskLabel(step?.label, agent, node.id) ??
    taskLabel(node.kind === "step" ? node.label : self?.label, agent, node.id) ??
    keptLabel(prev, agent, node.id);
  const needsAttention = node.activity?.state === "needs_attention" ||
    (self?.state === "running" && self.activity?.state === "needs_attention");
  return { ...runRow(id, parent, agent, node.state, file, runnerPid, label, needsAttention), runId };
}

function statusReader(pi, current, apply) {
  let pending = null;
  let delay = null;
  let dirty = false;
  // One bounded request at a time. A notification during a read schedules
  // a trailing read; its older snapshot must not undo a start or completion.
  const schedule = () => {
    if (pending) { dirty = true; return; }
    if (delay) return;
    delay = setTimeout(sync, 250);
    delay.unref?.();
  };
  function sync(retry = true) {
    if (!current() || !pi.events?.on || !pi.events.emit) return;
    if (pending) { dirty = true; return; }
    clearTimeout(delay);
    delay = null;
    const requestId = `kumi-${token()}`;
    const event = `${RPC_V1}:reply:${requestId}`;
    let off;
    const finish = (reply) => {
      if (pending !== finish) return;
      pending = null;
      clearTimeout(timeout);
      try {
        if (typeof off === "function") off();
        else pi.events.off?.(event, finish);
      } catch {}
      if (dirty) { dirty = false; schedule(); return; }
      const snapshot = reply?.data?.asyncSnapshot;
      if (reply?.success !== true || reply.version !== 1 || reply.requestId !== requestId ||
          (reply.method && reply.method !== "status") || snapshot?.version !== 1 ||
          snapshot.kind !== "pi-subagents.async-status-snapshot" || !Array.isArray(snapshot.runs)) return;
      apply(snapshot.runs);
    };
    pending = finish;
    const timeout = setTimeout(() => {
      finish();
      // A lifecycle notification already schedules its own fresh read.
      if (retry && !delay) {
        delay = setTimeout(() => sync(false), 250);
        delay.unref?.();
      }
    }, 1000);
    timeout.unref?.();
    try {
      off = pi.events.on(event, finish);
      pi.events.emit(`${RPC_V1}:request`, { version: 1, requestId, method: "status" });
    } catch { finish(); }
  }
  return {
    sync, schedule,
    clear() {
      dirty = false;
      pending?.();
      clearTimeout(delay);
      delay = null;
    },
  };
}

function wouldCycle(rows, root, lane) {
  const seen = new Set([root]);
  for (let id = lane; id; id = rows.get(id)?.parent) {
    if (seen.has(id)) return true;
    seen.add(id);
  }
  return false;
}

// A foreground workflow can own an async run that the background-only
// snapshot reports as a root. Keep the workflow lane and reparent its tree.
function mergedRuns(foreground, background) {
  const rows = new Map();
  const lanes = new Map();
  for (const { runId, ...row } of [...foreground.values(), ...background.values()]) {
    if (row.parent && !rows.has(row.parent) && !background.has(row.parent)) {
      rows.set(row.parent, runRow(row.parent, null, "workflow", "running"));
    }
    if (row.parent && validId(runId)) lanes.set(runKey(runId), row.id);
    const existing = rows.get(row.id);
    const kept = existing && row.name === row.type ? keptLabel(existing, row.type, row.id) : null;
    rows.set(row.id, { ...existing, ...row, ...(kept ? { name: kept } : {}) });
  }
  for (const [root, lane] of lanes) {
    const duplicate = rows.get(root);
    if (!duplicate || duplicate.parent || wouldCycle(rows, root, lane)) continue;
    const laneRow = rows.get(lane);
    const kept = laneRow.name === laneRow.type ? taskLabel(duplicate.name, laneRow.type, lane) : null;
    const status = duplicate.status === "blocked" ? "blocked" : laneRow.status;
    rows.set(lane, { ...duplicate, ...laneRow, status, ...(kept ? { name: kept } : {}) });
    rows.delete(root);
    for (const row of rows.values()) if (row.parent === root) row.parent = lane;
  }
  return [...rows.values()];
}

function updateForeground(rows, id, mode, progress, launch) {
  const title = keptLabel(launch, launch?.type, id);
  if (mode !== "single") rows.set(id, runRow(id, null, mode, "running", null, null, title));
  for (const item of progress) {
    const child = item?.progress ?? item;
    if (!child) continue;
    const index = item.index ?? child.index;
    const step = Number.isSafeInteger(index) && index >= 0 ? `step:${index}` : null;
    const lane = mode === "workflow" ? child.childId : step;
    if (mode !== "single" && !validId(lane)) continue;
    const key = mode === "single" ? id : `${id}/${lane}`;
    const state = child.status ?? child.state;
    if (state === "pending" || LIVE_STATUS.has(state)) {
      const file = child.sessionFile || item.sessionFile || rows.get(key)?.file;
      const agent = child.agent || item.agent || (key === id ? launch?.type : null);
      const label = taskLabel(child.label ?? item.label, agent, key) ?? keptLabel(rows.get(key), agent, key) ??
        (key === id ? title : null);
      const row = runRow(key, key === id ? null : id, agent, state, file, undefined, label,
        child.activityState === "needs_attention");
      rows.set(key, { ...row, runId: child.runId });
    } else if (state) rows.delete(key);
  }
}

function foregroundLaunch(event) {
  const args = event.args;
  if (args?.async !== false || !text(() => event.toolCallId)) return null;
  let mode = "single";
  if (event.toolName === "subagent_workflow") mode = "workflow";
  else if (Array.isArray(args.tasks)) mode = "parallel";
  else if (Array.isArray(args.chain)) mode = "chain";
  else if (!text(() => args.agent.trim())) return null;
  const type = mode === "single" ? args.agent : mode;
  const label = mode === "workflow" ? args.options?.label ?? args.label : args.label;
  return { mode, launch: runRow("call:" + token(), null, type, "running", null, null, label) };
}

// Lifecycle starts can precede the update that links a call to a run ID.
// Suppress redundant placeholders only; never bind a run by its role.
function pendingLaunches(calls, rows, detached) {
  const unclaimed = new Map();
  for (const row of rows.values()) {
    if (!detached.has(row.id)) unclaimed.set(row.parent || row.id, row.parent ? "workflow" : row.type);
  }
  for (const call of calls.values()) if (call.id) unclaimed.delete(call.id);
  const pending = [];
  for (const { id, launch } of calls.values()) {
    if (id || !launch) continue;
    const match = [...unclaimed].find(([, type]) => type === launch.type);
    if (match) unclaimed.delete(match[0]);
    else pending.push(launch);
  }
  return pending;
}

function trackNicobailon(pi, onChange, getMeta) {
  let background = new Map();
  const foreground = new Map();
  const detached = new Set();
  const current = (session) => {
    const meta = getMeta();
    return meta.session && (!session || session === meta.session || session === meta.sessionFile);
  };
  const listen = (event, handler) => {
    try { pi.events?.on(event, (info) => { if (current(info?.sessionId)) handler(info); }); } catch {}
  };
  const reader = statusReader(pi, current, runs => {
    background = backgroundRows(runs, background, getMeta());
    onChange();
  });
  const { sync, schedule } = reader;
  listen(`${RPC_V1}:ready`, info => {
    if (current(info?.session?.sessionFile || info?.session?.sessionId)) sync();
  });
  for (const event of ["jobs-changed", "child-status", "process-terminal"]) listen(`subagent:${event}`, schedule);
  const remove = (rows, key) => {
    for (const id of rows.keys()) if (id === key || id.startsWith(key + "/")) rows.delete(id);
  };
  const keys = (info) => {
    const parent = validWorkflowId(info.parentWorkflowRunId) ? runKey(info.parentWorkflowRunId) : null;
    const id = parent && validId(info.workflowKey) ? `${parent}/${info.workflowKey}` : runKey(info.id);
    return { id, parent };
  };
  listen("subagent:async-started", info => {
    schedule();
    if (!validId(info?.id) || !info.sessionId) return;
    const { id, parent } = keys(info);
    if (background.has(id)) return;
    const pid = info.mode !== "workflow" ? info.pid : null;
    background.set(id, { ...runRow(id, parent, info.agent, "running", null, pid, info.label), runId: info.id });
    onChange();
  });
  listen("subagent:async-complete", info => {
    schedule();
    if (!validId(info?.runId)) return;
    for (const row of background.values()) if (row.runId === info.runId) remove(background, row.id);
    onChange();
  });

  listen("task:subagent:lifecycle", info => {
    if (info?.mode !== "foreground" || !validId(info.id)) return;
    const { id, parent } = keys(info);
    if (info.status === "started") {
      const prev = foreground.get(id);
      const label = taskLabel(info.label, info.agent, id) ?? keptLabel(prev, info.agent, id);
      const row = runRow(id, parent, info.agent, "running", prev?.file, undefined, label);
      foreground.set(id, { ...row, runId: info.id });
    } else if (["completed", "failed", "aborted"].includes(info.status)) {
      detached.delete(id);
      remove(foreground, id);
    }
    onChange();
  });
  const calls = trackCalls(pi, current, onChange, foreground, detached, remove);
  return {
    list: () => [...pendingLaunches(calls, foreground, detached), ...mergedRuns(foreground, background)],
    size: () => foreground.size + background.size,
    clear() {
      reader.clear();
      background.clear();
      foreground.clear();
      detached.clear();
      calls.clear();
    },
    sync,
  };
}

function trackCalls(pi, current, onChange, foreground, detached, remove) {
  const calls = new Map();
  const isTool = (event, ctx) => current(text(() => ctx?.sessionManager?.getSessionId?.())) &&
    (event?.toolName === "subagent" || event?.toolName === "subagent_workflow");
  pi.on("tool_execution_start", (event, ctx) => {
    if (!isTool(event, ctx)) return;
    const call = foregroundLaunch(event);
    if (!call) return;
    calls.set(event.toolCallId, call);
    onChange();
  });
  pi.on("tool_execution_update", (event, ctx) => {
    if (!isTool(event, ctx)) return;
    const d = event.partialResult?.details;
    const workflow = d?.mode === "workflow";
    const validRun = workflow ? validWorkflowId : validId;
    if (!validRun(d?.runId) || d.asyncId) return;
    const id = runKey(d.runId);
    const progress = workflow ? d.workflowChildren?.children : d.progress ?? d.results;
    if (!Array.isArray(progress) || !["workflow", "single", "chain", "parallel"].includes(d.mode)) return;
    const launch = calls.get(event.toolCallId)?.launch;
    calls.set(event.toolCallId, { id, mode: d.mode, launch });
    updateForeground(foreground, id, d.mode, progress, launch);
    onChange();
  });
  pi.on("tool_execution_end", (event, ctx) => {
    if (!isTool(event, ctx)) return;
    const call = calls.get(event.toolCallId);
    if (!call) return;
    calls.delete(event.toolCallId);
    // Detach ends the tool call, not the child. Its lifecycle reports the exit.
    const result = event.result?.details;
    const id = call.id || (validId(result?.runId) ? runKey(result.runId) : null);
    if (id && call.mode === "single" && result?.results?.[0]?.detached === true) detached.add(id);
    else if (id) remove(foreground, id);
    onChange();
  });
  pi.on("agent_end", (_event, ctx) => {
    if (!current(text(() => ctx?.sessionManager?.getSessionId?.()))) return;
    calls.clear();
    for (const id of foreground.keys()) if (!detached.has(id)) foreground.delete(id);
    onChange();
  });
  return calls;
}

// Both packages can be absent, or loaded together. Only the Tintinweb
// adapter knows how to advertise a settled-stop channel.
function trackSubagents(pi, onChange, getMeta) {
  const adapters = [trackTintinweb, trackNicobailon].map(create => create(pi, onChange, getMeta));
  return {
    list: channel => adapters.flatMap(adapter => adapter.list(channel)),
    size: () => adapters.reduce((n, adapter) => n + adapter.size(), 0),
    clear: () => adapters.forEach(adapter => adapter.clear()),
    sync: (activeOnly = false) => adapters.forEach(adapter => {
      if (!activeOnly || adapter.size()) adapter.sync();
    }),
  };
}

function isChild(mode, env) {
  return env.PI_SUBAGENT_CHILD === "1" || mode === "rpc" ||
    (mode !== "tui" && Boolean(env.PI_JAR_CHILD || env.PI_JAR_SUBAGENT_NAME));
}

// kumi: per-PID sidecar for Pi sub-agent processes (e.g. pi-jar RPC children),
// so kumi-subagent can read their session file — or an in-memory branch dump when `--no-session`.
function writeFileAtomic(path, textContent) {
  const tmp = `${path}.tmp`;
  try {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(tmp, textContent);
    renameSync(tmp, path);
    return true;
  } catch {
    try { unlinkSync(tmp); } catch {}
    return false;
  }
}

function writeChildSidecar(dir, terminal, pid, ctx, now) {
  try {
    let file = text(() => ctx?.sessionManager?.getSessionFile?.());
    if (!file) {
      const branch = ctx?.sessionManager?.getBranch?.();
      if (!Array.isArray(branch) || branch.length === 0) return;
      const dump = join(dir, `proc-${pid}.jsonl`);
      const body = `${branch.map((e) => JSON.stringify(e)).join("\n")}\n`;
      if (!writeFileAtomic(dump, body)) return;
      file = dump;
    }
    writeFileAtomic(join(dir, `proc-${pid}.json`), `${JSON.stringify({ v: 1, pid, terminal, file, at: now() })}\n`);
  } catch {}
}

function removeChildSidecar(dir, pid) {
  for (const ext of ["json", "jsonl"]) {
    try { unlinkSync(join(dir, `proc-${pid}.${ext}`)); } catch {}
  }
}

export default function roundupContext(pi, { env = process.env, pid = process.pid, uid = process.getuid?.() ?? 0, tmp = tmpdir(), now = () => Date.now() } = {}) {
  const terminal = env.HC_TERMINAL_ID;
  if (typeof terminal !== "string" || !TERMINAL.test(terminal)) return;
  const dir = contextDir(env);
  let tui = false;
  let child = false;
  let cwd = null;
  let base = null; // last context snapshot, reused when only sub-agents change
  let last = null; // what was written last, without its time
  let published = null;
  let bridge = null;
  const flush = () => {
    try {
      if (!tui || !base) return;
      const kids = subs.list(bridge?.channel());
      const content = { ...base, at: now(), ...(kids.length ? { subagents: kids } : {}) };
      const key = JSON.stringify({ ...content, at: 0 });
      if (key === last) return;
      published = null;
      if (writeAtomic(dir, content)) {
        last = key;
        published = content;
      }
    } catch {}
  };
  const root = env.PI_SUBAGENTS_TEMP_ROOT?.trim() ? resolve(env.PI_SUBAGENTS_TEMP_ROOT.trim()) : join(tmp, `pi-subagents-uid-${uid}`);
  let sessionFile = null;
  const subs = trackSubagents(pi, flush, () => ({ cwd, session: base?.session, sessionFile, uid, tmp, root }));
  const write = (ctx) => {
    try {
      if (!tui) return;
      cwd = text(() => ctx?.cwd) || cwd;
      sessionFile = text(() => ctx?.sessionManager?.getSessionFile?.());
      base = record(ctx, { terminal, pid, now: now() });
      flush();
    } catch {}
  };
  const on = (event, handler) => {
    try { pi.on(event, handler); } catch {}
  };
  try { pi.events?.on?.("subagents:ready", () => bridge?.start()); } catch {}
  const reset = () => {
    bridge?.close();
    bridge = null;
    published = null;
    base = null;
    sessionFile = null;
    last = null;
    subs.clear();
  };
  // /new, /resume, /fork and /reload end the old session and start the next in the same process.
  on("session_start", (_event, ctx) => {
    child = isChild(ctx?.mode, env);
    tui = !child && ctx?.mode === "tui";
    cwd = text(() => ctx?.cwd) || text(() => env.PWD);
    reset();
    if (tui) {
      write(ctx);
      bridge = stopBridge(pi, env, dir, ctx, now, () => published, flush);
      bridge?.start();
      subs.sync();
    } else if (child) {
      writeChildSidecar(dir, terminal, pid, ctx, now);
    }
  });
  for (const event of EVENTS) {
    on(event, (_event, ctx) => {
      if (tui) {
        write(ctx);
        if (subs.size() > 0) subs.sync(true);
      } else if (child) {
        writeChildSidecar(dir, terminal, pid, ctx, now);
      }
    });
  }
  on("agent_end", (_event, ctx) => {
    if (child) writeChildSidecar(dir, terminal, pid, ctx, now);
  });
  on("session_shutdown", () => {
    reset();
    if (tui) removeOwn(dir, terminal, pid);
    if (child) removeChildSidecar(dir, pid);
    cwd = null;
    tui = false;
    child = false;
  });
}
