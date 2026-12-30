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

/** In-process Pi sub-agents written by `pi-context.js` into `<dir>/<terminal>.json`.
 *  A missing file or one for a different process has no rows. Read and parse failures return
 *  null so the caller can retry this parent without mistaking failure for an empty snapshot.
 *  `root` names the terminal so a click on a nested sub-agent focuses its real pane.
 *  @param {{ address: string, pid: number, program?: any }} p
 *  @param {string} dir @param {(path: string) => Promise<string | null>} read */
export async function lookPiKids(p, dir, read) {
  let f;
  try {
    const text = await read(`${dir}/${p.address}.json`);
    if (text === null) return [];
    f = JSON.parse(text);
  } catch { return null; }
  if (f?.v !== 1 || f.terminal !== p.address || f.pid !== p.pid || !Array.isArray(f.subagents)) return [];
  const ids = new Set(f.subagents.map((/** @type {any} */ s) => (typeof s?.id === "string" && s.id ? s.id : null)).filter(Boolean));
  const rows = [];
  for (const s of f.subagents) {
    if (typeof s?.id !== "string" || !s.id) continue;
    const parent = typeof s.parent === "string" && s.parent !== s.id && ids.has(s.parent) ? `pi:${p.address}:${s.parent}` : p.address;
    const name = typeof s.name === "string" && s.name ? s.name : null;
    const extra = {
      address: `pi:${p.address}:${s.id}`,
      root: p.address,
      tool: "pi",
      ...(Number.isSafeInteger(s.runnerPid) && s.runnerPid > 0 && s.runnerPid !== p.pid ? { runnerPid: s.runnerPid } : {}),
      ...(typeof s.type === "string" && s.type ? { agentType: s.type } : {}),
      ...(typeof s.file === "string" && s.file ? { file: s.file } : {}),
      ...(typeof s.output === "string" && s.output ? { output: s.output } : {}),
    };
    rows.push(row(parent, "", name, p.program, s.status === "idle" ? "idle" : "working", extra));
  }
  return rows;
}
