// kumi: sub-agents that run inside their parent's process (Claude Code's Agent tool, omp's tasks):
// no terminal and no process of their own, but one transcript each beside the parent's session.
// They are listed from those files, as rows shaped like proc-kids.js's (`proc: true`).
//
// - Claude Code: `<session>/subagents/agent-<id>.jsonl` with `agent-<id>.meta.json`, which holds
//   the task's description and gains `"finished": true` when the sub-agent hands back.
//   It is listed, as working, until then.
// - omp: `<session>/<Name>.jsonl`, and `<Name>.md`, its last answer, written each time it stops.
//   It then stays, at rest, to be messaged and work again (its transcript newer than its answer),
//   until its transcript ends with a `session_exit` entry.
// - One whose transcript stayed silent for STALE_MS was cut short (a crash, an interrupt) or
//   forgotten, and is left out.
// - One listing for all agents at each look (the caller's: every file's mtime, and which recent
//   omp transcripts have ended), and one read per Claude sub-agent each time its meta file changes.

const STALE_MS = 20 * 60_000;
const CLAUDE_META = /^agent-(.+)\.meta\.json$/;
// A transcript is written to a moment after its answer (a status note): newer by more than this
// is work.
const AFTER_MS = 2000;

/** Where a session's sub-agents write, or null for a tool that keeps none there.
 *  @param {string} tool @param {string} file the session's transcript */
export function kidsDir(tool, file) {
  if (!file?.endsWith(".jsonl")) return null;
  const base = file.slice(0, -".jsonl".length);
  if (tool === "claude") return `${base}/subagents`;
  return tool === "omp" ? base : null;
}

const row = (/** @type {any} */ parent, /** @type {string} */ path, /** @type {any} */ name, /** @type {any} */ program, status = "working", extra = {}) => ({ address: `file:${path}`, parent, proc: true, state: "live", name, program, status, ...extra });

// omp: transcripts not ended, working while newer than their answer.
/** @param {any} s @param {any[]} files @param {number} now */
function ompRows(s, files, now) {
  const at = new Map(files.map((/** @type {any} */ f) => [f.name, f.at]));
  return files
    .filter((/** @type {any} */ f) => f.name.endsWith(".jsonl") && f.name !== "changes.jsonl" && !f.exited && now - f.at < STALE_MS)
    .map((/** @type {any} */ f) => {
      const name = f.name.slice(0, -".jsonl".length);
      const answered = at.get(`${name}.md`);
      const working = answered === undefined || f.at - answered > AFTER_MS;
      const file = `${s.dir}/${f.name}`;
      return row(s.address, file, name, s.program, working ? "working" : "idle", { file, tool: "omp", root: s.address });
    });
}

// Claude Code: meta files not finished yet. `x.memo` keeps each one's last reading by path.
/** @param {any} s @param {any[]} files @param {number} now @param {any} x */
async function claudeRows(s, files, now, x) {
  const at = new Map(files.map((/** @type {any} */ f) => [f.name, f.at]));
  const rows = [];
  for (const f of files) {
    const id = f.name.match(CLAUDE_META)?.[1];
    if (!id || now - (at.get(`agent-${id}.jsonl`) ?? f.at) >= STALE_MS) continue;
    const path = `${s.dir}/${f.name}`;
    x.seen.add(path);
    let m = x.memo[path];
    if (m?.at !== f.at) {
      let meta = null;
      try { meta = JSON.parse(await x.read(path)); } catch { /* being written: the next look */ }
      m = x.memo[path] = { at: meta ? f.at : null, finished: Boolean(meta?.finished), name: meta?.description || meta?.agentType || null, agentType: meta?.agentType || null };
    }
    if (!m.finished && m.at !== null) {
      rows.push(row(s.address, path, m.name, s.program, "working", {
        file: `${s.dir}/agent-${id}.jsonl`,
        tool: "claude",
        root: s.address,
        ...(m.agentType ? { agentType: m.agentType } : {}),
      }));
    }
  }
  return rows;
}

/** The sub-agents at work inside each agent's session.
 *  @param {{ address: string, tool: string, dir: string, program?: any }[]} sessions an agent's terminal and its kidsDir()
 *  @param {{ dir: string, name: string, at: number, exited?: boolean }[]} files what those folders hold (parseListing)
 *  @param {(path: string) => Promise<string | null>} read
 *  @param {Record<string, any>} memo the caller's, kept between looks
 *  @param {number} [now] */
export async function lookSessionKids(sessions, files, read, memo, now = Date.now()) {
  const x = { read, memo, seen: new Set() };
  const rows = [];
  for (const s of sessions) {
    const own = files.filter((f) => f.dir === s.dir);
    if (s.tool === "claude") rows.push(...(await claudeRows(s, own, now, x)));
    else rows.push(...ompRows(s, own, now));
  }
  for (const k of Object.keys(memo)) if (!x.seen.has(k)) delete memo[k];
  return rows;
}

/** `<mtime in seconds> <path>` lines (find -printf, or BSD stat) into files, and `exit <path>`
 *  lines into the `exited` of the transcripts they name.
 *  @param {string} text @returns {{ dir: string, name: string, at: number, exited?: boolean }[]} */
export function parseListing(text) {
  const lines = (text ?? "").split("\n");
  const exited = new Set(lines.filter((l) => l.startsWith("exit ")).map((l) => l.slice(5)));
  const out = [];
  for (const line of lines) {
    const m = line.match(/^(\d+(?:\.\d+)?) ((.+)\/([^/]+))$/);
    if (!m) continue;
    const file = { dir: m[3], name: m[4], at: Math.round(Number(m[1]) * 1000) };
    out.push(exited.has(m[2]) ? { ...file, exited: true } : file);
  }
  return out;
}

// Bound both the poll and the copy that gets shared with other mods.
export const PI_LIMIT = 1 << 20;
const piId = id => typeof id === "string" && id.length <= 1024 && id.trim() && !/\p{Cc}/u.test(id);
const piLabel = s => typeof s === "string" ? s.replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 160) : "";

function piPath(path, suffix) {
  if (typeof path !== "string" || path.length > 4096 || !path.endsWith(suffix) || /\p{Cc}/u.test(path)) return false;
  const parts = path.split(/[\\/]/);
  if (parts.includes("..")) return false;
  if (/^[\\/][\\/]/.test(path)) {
    // UNC: a server, a share, then a file. The ? and . servers are device namespaces.
    const [server, share, ...rest] = parts.slice(2);
    return Boolean(server && share && rest.length && !parts.slice(2).includes(".") && !rest.includes("")
      && !/[\s:*?"<>|]/.test(server) && !/[:*?"<>|]/.test(share) && share.trim() === share);
  }
  return /^(?:\/|[a-z]:[\\/])/i.test(path);
}

function piStatus(status) {
  if (status === "blocked" || status === "error") return "blocked";
  if (status === "idle" || status === "queued" || status === "pending") return "idle";
  if (status == null || status === "running" || status === "working") return "working";
  return null;
}

function piEntry(p, s, status) {
  const agentType = piLabel(s.type);
  const name = piLabel(s.title) || piLabel(s.label) || piLabel(s.name) || agentType || null;
  const parent = piId(s.parent) && s.parent !== s.id ? s.parent : null;
  return {
    id: s.id, parent, status, name,
    ...(agentType && { agentType }),
    ...(piPath(s.file, ".jsonl") && { file: s.file }),
    ...(piPath(s.output, ".output") && { output: s.output }),
    ...(Number.isSafeInteger(s.runnerPid) && s.runnerPid > 0 && s.runnerPid !== p.pid && { runnerPid: s.runnerPid }),
  };
}

function supplement(kept, other) {
  if ((!kept.name || kept.name === kept.agentType) && other.name) kept.name = other.name;
  for (const key of ["agentType", "file", "output", "runnerPid"]) {
    if (!kept[key] && other[key]) kept[key] = other[key];
  }
  if (other.status === "blocked" || kept.status === "idle") kept.status = other.status;
}

// One run may be reported independently and as a workflow step. Keep the
// step's place, but never move an ancestor under itself.
function below(rows, child, ancestor) {
  const seen = new Set();
  for (let id = child.parent; id && !seen.has(id); id = rows.get(id)?.parent) {
    if (id === ancestor.id) return true;
    seen.add(id);
  }
  return false;
}

function mergePi(rows, a, b) {
  if (!a.parent && b.parent) [a, b] = [b, a];
  if (below(rows, a, b)) [a, b] = [b, a];
  supplement(a, b);
  rows.delete(b.id);
  for (const entry of rows.values()) if (entry.parent === b.id) entry.parent = a.id;
  return a;
}

function dedupPi(rows) {
  for (const key of ["file", "output"]) {
    const paths = new Map();
    for (const entry of rows.values()) {
      if (!entry[key]) continue;
      const prior = paths.get(entry[key]);
      paths.set(entry[key], prior ? mergePi(rows, prior, entry) : entry);
    }
  }
  const runners = new Map();
  for (const entry of rows.values()) {
    if (!entry.runnerPid) continue;
    if (!runners.has(entry.runnerPid)) runners.set(entry.runnerPid, []);
    runners.get(entry.runnerPid).push(entry);
  }
  // Several steps can share a runner. Only pair a single step and a single
  // standalone report, with no evidence of two separate conversations.
  for (const group of runners.values()) {
    const [a, b] = group;
    if (group.length !== 2 || Boolean(a.parent) === Boolean(b.parent)) continue;
    if ((a.file && b.file) || (a.output && b.output)) continue;
    if (!below(rows, a, b) && !below(rows, b, a)) mergePi(rows, a, b);
  }
}

function piTree(p, rows) {
  const address = id => `pi:${p.address}:${id}`;
  const out = [], depths = new Map();
  for (const entry of rows.values()) {
    const chain = [];
    let up = entry;
    while (up && !depths.has(up.id)) {
      depths.set(up.id, 0); // a cycle closes here
      chain.push(up);
      up = rows.get(up.parent);
    }
    let depth = depths.get(up?.id) ?? 0;
    while (chain.length) {
      const { id, parent, name, status, ...extra } = chain.pop();
      if (depth >= 32) depth = 0;
      out.push(row(depth ? address(parent) : p.address, "", name, p.program, status,
        { address: address(id), root: p.address, tool: "pi", ...extra }));
      depths.set(id, ++depth);
    }
  }
  return out;
}

function piRows(p, list) {
  const rows = new Map(), finished = new Map();
  for (const s of list.slice(0, 400)) {
    if (!piId(s?.id)) continue;
    const status = piStatus(s.status);
    if (!status) { finished.set(s.id, s.parent); continue; }
    const entry = piEntry(p, s, status), prior = rows.get(s.id);
    if (!prior) rows.set(s.id, entry);
    else {
      prior.parent ??= entry.parent;
      supplement(prior, entry);
    }
  }
  for (const entry of rows.values()) {
    const seen = new Set();
    while (!rows.has(entry.parent) && finished.has(entry.parent) && !seen.has(entry.parent)) {
      seen.add(entry.parent);
      entry.parent = finished.get(entry.parent);
    }
    if (!rows.has(entry.parent)) entry.parent = null;
  }
  dedupPi(rows);
  return piTree(p, rows);
}

/** In-process Pi sub-agents written by `pi-context.js` into `<dir>/<terminal>.json`.
 *  A missing file or one for a different process has no rows. Read and parse failures return
 *  null so the caller can retry this parent without mistaking failure for an empty snapshot.
 *  `root` names the terminal so a click on a nested sub-agent focuses its real pane.
 *  @param {{ address: string, pid: number, program?: any }} p
 *  @param {string} dir @param {(path: string) => Promise<string | null>} read */
export async function lookPiKids(p, dir, read) {
  if (typeof p.address !== "string" || !/^[A-Za-z0-9_-]+$/.test(p.address) || !Number.isSafeInteger(p.pid) || p.pid <= 0) return [];
  let f;
  try {
    const text = await read(`${dir}/${p.address}.json`);
    if (text === null) return [];
    if (text.length > PI_LIMIT) return null;
    f = JSON.parse(text);
  } catch { return null; }
  if (f?.v !== 1 || f.terminal !== p.address || f.pid !== p.pid || !Array.isArray(f.subagents)) return [];
  return piRows(p, f.subagents);
}
