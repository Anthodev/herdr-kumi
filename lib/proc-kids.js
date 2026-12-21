// kumi: sub-agents Herdr can't see: an agent that delegates by starting its own program again as a
// child process on pipes (pi's delegation packages do: pi-jar, the `subagent` example) gives it no
// terminal, so terminals() has no `parent` for it. They are read from the process tree instead, as
// rows shaped like terminals() ones (`proc: true`), under the terminal whose agent started them.
//
// - A child counts when its process name is its parent's: pi clears its command line, so the mode
//   it runs in can't be read, and an agent's other children (MCP and language servers, a model
//   provider's CLI) carry other names. Those are looked through, for a child started by a
//   command the agent ran (a shell, a terminal broker).
// - No status reaches us: "working" is CPU time spent since the last look, held a moment so a
//   wait on the model doesn't read as rest.
// - Windows shares node.exe with unrelated helpers. Require pi-jar's session directory there.
import { nativeWindows, piSessionDir, powershell } from "./native-process.js";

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

// Do not return every process's command line: only candidate nodes can
// supply a session directory. Even there the command dies with parseCim().
const CIM = String.raw`
$rows = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,UserModeTime,KernelModeTime,CommandLine | ForEach-Object {
  if ($_.CreationDate) {
    $line = $null
    $pi = $_.Name -eq 'node.exe' -and $_.CommandLine -match '^(?:"[^"]+"|\S+)\s+(?:"[^"]*|[^\s"]*)[\\/]pi-coding-agent[\\/]dist[\\/]cli\.js"?(?:\s|$)'
    if ($_.Name -in 'node.exe','pi.exe' -and $_.CommandLine -like '*--session-dir*') { $line = $_.CommandLine }
    [pscustomobject]@{
      pid = $_.ProcessId; ppid = $_.ParentProcessId; name = $_.Name
      born = $_.CreationDate.ToUniversalTime().ToString('o')
      ticks = $_.UserModeTime + $_.KernelModeTime; line = $line; pi = $pi
    }
  }
})
ConvertTo-Json -Compress -InputObject $rows`;

function parseCim(text) {
  const stats = new Map();
  let rows;
  try { rows = JSON.parse(text); } catch { return stats; }
  if (!Array.isArray(rows)) return stats;
  for (const r of rows) {
    if (!Number.isInteger(r?.pid) || r.pid <= 0 || !Number.isInteger(r.ppid) || !r.born ||
        !Number.isFinite(r.ticks) || typeof r.name !== "string") continue;
    const comm = r.name.toLowerCase().replace(/\.exe$/, "");
    const sessionDir = comm === "node" || comm === "pi" ? piSessionDir(r.line) : null;
    const pi = comm === "pi" || (comm === "node" && r.pi === true);
    stats.set(r.pid, { comm, ppid: r.ppid, ticks: r.ticks, born: r.born, sessionDir, pi });
  }
  return stats;
}

function parsePs(text) {
  const stats = new Map();
  // Darwin TIME is total minutes:seconds.centiseconds. Keep comm last:
  // it may contain spaces and be a full path.
  for (const line of (text ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+):(\d\d(?:\.\d+)?)\s+(.+)$/.exec(line);
    if (!m) continue;
    const comm = m[5].trim().split("/").pop();
    const ticks = Number(m[3]) * 60 + Number(m[4]);
    stats.set(Number(m[1]), { ppid: Number(m[2]), comm, ticks });
  }
  return stats;
}

async function snapshot(windows, exec) {
  let stats;
  if (windows) stats = parseCim(await powershell(exec, CIM));
  else {
    const r = await exec("ps", ["-A", "-ww", "-o", "pid=,ppid=,time=,comm="], { timeout: 3000 }).catch(() => null);
    stats = parsePs(r?.code === 0 ? r.stdout : null);
  }
  const children = new Map();
  for (const [pid, stat] of stats) {
    const parent = stats.get(stat.ppid);
    // Windows retains the original PPID after exit, even if it is now reused.
    if (!parent || pid === stat.ppid || (windows && parent.born > stat.born)) continue;
    if (!children.has(stat.ppid)) children.set(stat.ppid, []);
    children.get(stat.ppid).push(pid);
  }
  return { windows, stats, children };
}

/** One lazy snapshot per poll, shared by launcher discovery and all trees.
 *  Linux and WSL keep the targeted /proc reads, including the Pi watchdog's reader. */
export function processLook(platform, wsl, exec) {
  const windows = nativeWindows(platform, wsl);
  if (!windows && platform !== "macos") return null;
  let pending;
  return () => {
    pending ??= snapshot(windows, exec);
    return pending;
  };
}

async function childrenOf(pid, read, tree) {
  if (tree) return tree.children.get(pid) ?? [];
  return pidsOf(await read(`/proc/${pid}/task/${pid}/children`));
}

// A launcher shell keeps the terminal's foreground group (`fish -ic 'command pi; exec fish -i'`,
// how a new space or kumi-new starts an agent): its agent is a child in the same group, and the
// files keyed by the agent's pid (pi-context.js's, Claude's sessions/<pid>.json) name that child.
const LAUNCH_DEPTH = 2;

// The foreground can be a launcher with several node.exe children. Stop at
// each potential Pi root; never promote an identified pi-jar worker to root.
function windowsPiPid(pid, tree) {
  let level = [pid];
  const candidates = [];
  for (let depth = 0; depth <= LAUNCH_DEPTH && level.length; depth++) {
    const next = [];
    for (const p of level) {
      const stat = tree.stats.get(p);
      if (!stat || stat.sessionDir) continue;
      if (stat.comm === "pi" || stat.comm === "node") candidates.push(p);
      else next.push(...tree.children.get(p) ?? []);
    }
    level = next;
  }
  if (candidates.includes(pid)) return pid;
  const proven = candidates.filter(p => tree.stats.get(p).pi || hasWorker(p, tree, DEPTH));
  return proven.length === 1 ? proven[0] : null;
}

function hasWorker(pid, tree, depth) {
  if (!depth) return false;
  return (tree.children.get(pid) ?? []).some(p =>
    tree.stats.get(p).sessionDir || hasWorker(p, tree, depth - 1));
}

/** The agent's own process at or under a terminal's foreground one: the first, breadth first,
 *  whose process name is one of `names`; else the foreground's.
 *  @param {number} pid @param {string[]} names @param {(path: string) => Promise<string | null>} read
 *  @param {ReturnType<typeof processLook>} [look] */
export async function agentPid(pid, names, read, look) {
  const tree = await look?.();
  const safe = (/** @type {string} */ path) => read(path).catch(() => null);
  const wanted = names.filter(Boolean).map((n) => tree ? String(n) : String(n).slice(0, 15));
  if (tree?.windows && wanted.includes("pi")) return windowsPiPid(pid, tree);
  let level = [pid];
  for (let depth = 0; depth <= LAUNCH_DEPTH && level.length > 0; depth++) {
    const next = [];
    for (const p of level) {
      const comm = tree ? tree.stats.get(p)?.comm : parseStat(await safe(`/proc/${p}/stat`))?.comm;
      if (comm && wanted.includes(comm)) return p;
      if (depth < LAUNCH_DEPTH) next.push(...await childrenOf(p, safe, tree));
    }
    level = next;
  }
  return pid;
}

// One child of `parent` (a pid running `comm`): its row and those under it, or none.
/** @param {string | number} pid @param {string} comm @param {string} parent @param {number} depth @param {any} x */
async function kidRows(pid, comm, parent, depth, x) {
  let m = x.memo[pid];
  if (!x.tree && m?.other) {
    x.seen.add(pid);
    return under(pid, comm, parent, depth + 1, x);
  }
  const stat = x.tree ? x.tree.stats.get(pid) : parseStat(await x.read(`/proc/${pid}/stat`));
  if (!stat) return [];
  if (x.tree && x.seen.has(pid)) return [];
  x.seen.add(pid);
  const matches = x.tree?.windows ? stat.sessionDir : stat.comm === comm;
  if (!matches) {
    if (x.tree) delete x.memo[pid];
    else x.memo[pid] = { other: true };
    return under(pid, comm, parent, depth + 1, x);
  }
  if (x.tree && (m?.born !== stat.born || m?.root !== x.root || stat.ticks < m?.ticks)) m = null;
  if (!m) {
    const env = x.tree ? null : await x.read(`/proc/${pid}/environ`);
    m = {
      root: x.root, born: stat.born, ticks: stat.ticks, busyAt: x.now,
      name: nameIn(env), worktree: envOf(env, ["PI_JAR_WORKTREE_ROOT"]),
    };
    x.memo[pid] = m;
  }
  if (stat.ticks > m.ticks) m.busyAt = x.now;
  m.ticks = stat.ticks;
  const address = `proc:${pid}`;
  const row = {
    address, parent, root: x.root, pid: Number(pid), proc: true, state: "live", name: m.name, program: x.program,
    tool: x.program?.key ?? null,
    status: x.now - m.busyAt < HOLD_MS ? "working" : "idle",
  };
  if (stat.sessionDir) row.sessionDir = stat.sessionDir;
  if (m.worktree) row.worktree = m.worktree;
  return [row, ...(await under(pid, comm, address, depth + 1, x))];
}

/** @param {any} pid @param {any} comm @param {string} parent @param {number} depth @param {any} x */
async function under(pid, comm, parent, depth, x) {
  if (depth > DEPTH) return [];
  const pids = await childrenOf(pid, x.read, x.tree);
  const rows = [];
  for (const kid of pids) rows.push(...(await kidRows(kid, comm, parent, depth, x)));
  return rows;
}

/** The sub-agents running as child processes of each agent.
 *  @param {{ address: string, pid: number, program?: any }[]} parents an agent's terminal and its process
 *  @param {(path: string) => Promise<string | null>} read
 *  @param {Record<string, any>} memo the caller's, kept between looks
 *  @param {number} [now]
 *  @param {ReturnType<typeof processLook>} [look] */
export async function lookProcKids(parents, read, memo, now = Date.now(), look) {
  const tree = parents.length ? await look?.() : null;
  const safe = (/** @type {string} */ path) => read(path).catch(() => null);
  const seen = new Set();
  const rows = [];
  for (const p of parents) {
    const x = { tree, read: safe, memo, seen, now, program: p.program, root: p.address };
    const pids = await childrenOf(p.pid, safe, tree);
    if (pids.length === 0) continue;
    const key = `comm:${p.pid}`;
    if (!tree) memo[key] ??= parseStat(await safe(`/proc/${p.pid}/stat`))?.comm ?? null;
    const self = tree ? tree.stats.get(p.pid)?.comm : memo[key];
    if (!self) continue;
    for (const kid of pids) rows.push(...(await kidRows(kid, self, p.address, 1, x)));
  }
  const parentKeys = new Set(parents.map((p) => `comm:${p.pid}`));
  for (const k of Object.keys(memo)) if (!parentKeys.has(k) && !seen.has(Number(k))) delete memo[k];
  return rows;
}
