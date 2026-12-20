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
// terminal, and in pi's headless modes (print, json, rpc), nothing is written.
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
import { dirname, join } from "node:path";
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
  const parent = text(() => info.parentAgentId);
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

function trackSubagents(pi, onChange, getMeta) {
  let active = new Map();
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
    if (active.size === 0) return;
    active.clear();
    onChange();
  });
  listen("subagents:ready", sync);
  return {
    list: (channel) => [...active.values()].map((entry) => publicEntry(entry, channel)),
    size: () => active.size,
    clear: () => { cancel(); gen += 1; active.clear(); askedFile.clear(); },
    sync,
  };
}

// kumi: per-PID sidecar for headless Pi sub-agent processes (e.g. pi-jar RPC children),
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
  const subs = trackSubagents(pi, flush, () => ({ cwd, session: base?.session ?? null, uid, tmp }));
  const write = (ctx) => {
    try {
      if (!tui) return;
      cwd = text(() => ctx?.cwd) || cwd;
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
    last = null;
    subs.clear();
  };
  // /new, /resume, /fork and /reload end the old session and start the next in the same process.
  on("session_start", (_event, ctx) => {
    tui = ctx?.mode === "tui";
    child = !tui && (ctx?.mode === "rpc" || Boolean(env.PI_JAR_CHILD || env.PI_JAR_SUBAGENT_NAME));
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
        if (subs.size() > 0) subs.sync();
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
