// kumi: sub-agents Herdr can't see: an agent that delegates by starting its own program again as a
// child process on pipes (pi's delegation packages do: pi-jar, the `subagent` example) gives it no
// terminal, so terminals() has no `parent` for it. They are read from Linux's /proc instead, as
// rows shaped like terminals() ones (`proc: true`), under the terminal whose agent started them.
//
// - A child counts when its process name is its parent's: pi clears its command line, so the mode
//   it runs in can't be read, and an agent's other children (MCP and language servers, a model
//   provider's CLI) carry other names. Those are looked through, for a child started by a
//   command the agent ran (a shell, a terminal broker).
// - No status reaches us: "working" is CPU time spent since the last look, held a moment so a
//   wait on the model doesn't read as rest.
// - One small read per process under an agent at each look, DEPTH levels down; no process is
//   started. Where /proc
//   is absent (macOS), the reads answer null and nothing is listed.

/** shared(): the rows, published by kumi-spaces for kumi-agents. */
export const PROC_KIDS = "kumi-spaces.procKids";

const DEPTH = 4;
const HOLD_MS = 12_000;
// Environment names a delegation package gives its child's label under (pi-jar's).
const NAME_ENV = ["PI_JAR_SUBAGENT_NAME"];

/** `/proc/<pid>/stat`: the process name (it may hold spaces and parentheses) and its CPU ticks.
 *  @param {string | null} text @returns {{ comm: string, ticks: number } | null} */
export function parseStat(text) {
  const open = text?.indexOf("(") ?? -1;
  const close = text?.lastIndexOf(")") ?? -1;
  if (open < 0 || close < open) return null;
  const rest = text.slice(close + 2).split(" ");
  // After the name: state, ppid, … utime and stime are the 14th and 15th fields of the line.
  const ticks = Number(rest[11]) + Number(rest[12]);
  return Number.isFinite(ticks) ? { comm: text.slice(open + 1, close), ticks } : null;
}

/** @param {string | null} text a NUL-separated environment @param {string[]} keys */
function envOf(text, keys) {
  for (const entry of (text ?? "").split("\u0000")) {
    const eq = entry.indexOf("=");
    if (eq > 0 && keys.includes(entry.slice(0, eq)) && entry.length > eq + 1) return entry.slice(eq + 1);
  }
  return null;
}

/** @param {string | null} text a NUL-separated environment */
export function nameIn(text) {
  return envOf(text, NAME_ENV);
}

const pidsOf = (/** @type {any} */ text) => (text ?? "").split(" ").filter((/** @type {string} */ p) => /^\d+$/.test(p)).map(Number);

// A launcher shell keeps the terminal's foreground group (`fish -ic 'command pi; exec fish -i'`,
// how a new space or kumi-new starts an agent): its agent is a child in the same group, and the
// files keyed by the agent's pid (pi-context.js's, Claude's sessions/<pid>.json) name that child.
const LAUNCH_DEPTH = 2;

/** The agent's own process at or under a terminal's foreground one: the first, breadth first,
 *  whose process name is one of `names`; else the foreground's.
 *  @param {number} pid @param {string[]} names @param {(path: string) => Promise<string | null>} read */
export async function agentPid(pid, names, read) {
  const safe = (/** @type {string} */ path) => read(path).catch(() => null);
  const wanted = names.filter(Boolean).map((n) => String(n).slice(0, 15));
  let level = [pid];
  for (let depth = 0; depth <= LAUNCH_DEPTH && level.length > 0; depth++) {
    const next = [];
    for (const p of level) {
      const comm = parseStat(await safe(`/proc/${p}/stat`))?.comm;
      if (comm && wanted.includes(comm)) return p;
      if (depth < LAUNCH_DEPTH) next.push(...pidsOf(await safe(`/proc/${p}/task/${p}/children`)));
    }
    level = next;
  }
  return pid;
}

// One child of `parent` (a pid running `comm`): its row and those under it, or none.
/** @param {string | number} pid @param {string} comm @param {string} parent @param {number} depth @param {any} x */
async function kidRows(pid, comm, parent, depth, x) {
  let m = x.memo[pid];
  if (m?.other) {
    x.seen.add(pid);
    return under(pid, comm, parent, depth + 1, x);
  }
  const stat = parseStat(await x.read(`/proc/${pid}/stat`));
  if (!stat) return [];
  x.seen.add(pid);
  if (stat.comm !== comm) {
    x.memo[pid] = { other: true };
    return under(pid, comm, parent, depth + 1, x);
  }
  if (!m) {
    const env = await x.read(`/proc/${pid}/environ`);
    m = x.memo[pid] = { ticks: stat.ticks, busyAt: x.now, name: nameIn(env), worktree: envOf(env, ["PI_JAR_WORKTREE_ROOT"]) };
  }
  if (stat.ticks > m.ticks) m.busyAt = x.now;
  m.ticks = stat.ticks;
  const address = `proc:${pid}`;
  const row = {
    address, parent, root: x.root, pid: Number(pid), proc: true, state: "live", name: m.name, program: x.program,
    tool: x.program?.key ?? null,
    ...(m.worktree ? { worktree: m.worktree } : {}),
    status: x.now - m.busyAt < HOLD_MS ? "working" : "idle",
  };
  return [row, ...(await under(pid, comm, address, depth + 1, x))];
}

/** @param {any} pid @param {any} comm @param {string} parent @param {number} depth @param {any} x */
async function under(pid, comm, parent, depth, x) {
  if (depth > DEPTH) return [];
  const pids = pidsOf(await x.read(`/proc/${pid}/task/${pid}/children`));
  const rows = [];
  for (const kid of pids) rows.push(...(await kidRows(kid, comm, parent, depth, x)));
  return rows;
}

/** The sub-agents running as child processes of each agent.
 *  @param {{ address: string, pid: number, program?: any }[]} parents an agent's terminal and its process
 *  @param {(path: string) => Promise<string | null>} read
 *  @param {Record<string, any>} memo the caller's, kept between looks
 *  @param {number} [now] */
export async function lookProcKids(parents, read, memo, now = Date.now()) {
  const safe = (/** @type {string} */ path) => read(path).catch(() => null);
  const seen = new Set();
  const rows = [];
  for (const p of parents) {
    const x = { read: safe, memo, seen, now, program: p.program, root: p.address };
    const pids = pidsOf(await safe(`/proc/${p.pid}/task/${p.pid}/children`));
    if (pids.length === 0) continue;
    const self = (memo[`comm:${p.pid}`] ??= parseStat(await safe(`/proc/${p.pid}/stat`))?.comm ?? null);
    if (!self) continue;
    for (const kid of pids) rows.push(...(await kidRows(kid, self, p.address, 1, x)));
  }
  const parentKeys = new Set(parents.map((p) => `comm:${p.pid}`));
  for (const k of Object.keys(memo)) if (!parentKeys.has(k) && !seen.has(Number(k))) delete memo[k];
  return rows;
}
