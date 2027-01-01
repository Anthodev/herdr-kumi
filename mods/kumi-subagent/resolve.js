// kumi: resolves and reads a sub-agent's transcript file across all 4 sources:
// Pi (@tintinweb/pi-subagents sessionFile or .output), pi-jar (proc-<pid>.json sidecar or
// pi-jar-{scout,fork}-*/*.jsonl match), Claude Code, and OMP.
import { exec, home, readTextFile, settings, shared, window } from "herdr";
import { etimeSeconds, isJarDir, nativeWindows, posixPiCommand, powershell } from "./native-process.js";
import { matchPiJarFile } from "./subagent-transcript.js";

export const PROC_KIDS = "kumi-spaces.procKids";
const TAIL_BYTES = 524_288;

const AGE = [
  'pid="$1"',
  'up=$(ps -o etime= -p "$pid" 2>/dev/null) || exit 1',
  'printf "UP\\t%s\\t%s\\n" "$up" "$(date +%s)"',
].join("\n");

// BSD ps flattens argv. Compare the entire known directory literally (including
// spaces), never split args or return them. A visible flag with no match means
// the worker has no file yet, not permission to guess a different directory.
const PROBE_PI_JAR = [
  AGE,
  'if [ -n "$3" ]; then',
  '  echo SCOPED',
  '  for f in "$3"/*.jsonl; do',
  '    [ -f "$f" ] && printf "SESSION\\t%s\\n" "$f"',
  '  done',
  '  exit 0',
  'fi',
  'scoped=no',
  'if [ "$2" = macos ]; then',
  '  args=$(ps -ww -p "$pid" -o args= 2>/dev/null) || exit 1',
  '  case " $args " in',
  '    *" --session-dir "*" --session-dir "*) exit 1 ;;',
  '    *" --session-dir "*) scoped=yes; echo SCOPED ;;',
  '  esac',
  '  if [ "$scoped" = no ]; then',
  '    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n "s/^n//p")',
  '  fi',
  'else',
  '  cwd=$(readlink -f "/proc/$pid/cwd" 2>/dev/null)',
  'fi',
  'printf "CWD\\t%s\\n" "$cwd"',
  'tmp=${TMPDIR%/}',
  'alias=""',
  'if [ -n "$tmp" ] && [ "$(cd -P "$tmp" 2>/dev/null && pwd -P)" = "$(cd -P /tmp && pwd -P)" ]; then',
  '  alias=$tmp; tmp=""',
  'fi',
  'for base in "$tmp" /tmp; do',
  '  [ -n "$base" ] || continue',
  '  for f in "$base"/pi-jar-scout-*/*.jsonl "$base"/pi-jar-fork-*/*.jsonl; do',
  '    [ -f "$f" ] || continue',
  '    if [ "$scoped" = yes ]; then',
  '      dir=${f%/*}',
  '      case " $args " in',
  '        *" --session-dir $dir "*|*" --session-dir ${alias:-$base}/${dir##*/} "*) printf "SESSION\\t%s\\n" "$f" ;;',
  '      esac',
  '      continue',
  '    fi',
  '    mt=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null || echo 0)',
  '    hdr=$(head -c 8192 "$f" 2>/dev/null | head -n 1)',
  '    printf "FILE\\t%s\\t%s\\t%s\\n" "$mt" "$f" "$hdr"',
  '  done',
  'done',
].join("\n");

// A pi-jar session directory belongs to just one child. Never search TEMP
// or pick arbitrarily when an unexpected second transcript exists.
const FIND_SESSION = `
$files = @(Get-ChildItem -LiteralPath $path -File -Filter '*.jsonl' | Select-Object -First 2)
if ($files.Count -eq 1) { [Console]::Write($files[0].FullName) }`;

// Capture the size before reading: a writer may keep appending. The first
// output byte reports truncation, independent of the decoded character count.
const READ_TAIL = `
$file = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete')
try {
  $length = $file.Length
  $count = [int][Math]::Min([long]${TAIL_BYTES}, $length)
  [void]$file.Seek($length - $count, 'Begin')
  $reader = [IO.BinaryReader]::new($file)
  $bytes = $reader.ReadBytes($count)
  [Console]::Write([int]($length -gt $count))
  [Console]::Write([Text.Encoding]::UTF8.GetString($bytes))
} finally { $file.Dispose() }`;

function windows() {
  const platform = window()?.platform;
  return nativeWindows(platform, platform === "windows" && settings()?.wsl);
}

export function underHome(path) {
  const h = home();
  if (!path || !h) return false;
  if (!windows()) return path.startsWith(`${h}/`);
  const key = (s) => s.replace(/\\/g, "/").toLowerCase();
  return key(path).startsWith(`${key(h)}/`);
}

/** @param {string} address */
export function liveKid(address) {
  const list = /** @type {any[]} */ (shared(PROC_KIDS) ?? []);
  return list.find((k) => k?.address === address) ?? null;
}

/** @param {string | null} path */
export function dirnameOf(path) {
  if (!path) return null;
  const idx = windows() ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/");
  return idx > 0 ? path.slice(0, idx) : null;
}

/** @param {string | null} path */
export function tildePath(path) {
  if (!path) return "";
  const h = home();
  return underHome(path) ? `~${path.slice(h.length)}` : path;
}

/** Prefer readTextFile under $HOME, otherwise read a bounded tail off the UI thread.
 *  @param {string | null} path
 *  @returns {Promise<{ text: string, truncated: boolean } | null>} */
export async function readTranscriptFile(path) {
  if (!path) return null;
  if (underHome(path)) {
    try {
      const text = await readTextFile(path);
      if (typeof text === "string" && text.length > 0) return { text, truncated: false };
    } catch { /* fall through to tail (e.g. > 1 MiB) */ }
  }
  if (windows()) {
    const data = await powershell(exec, READ_TAIL, path);
    if (!data || data.length < 2 || !/^[01]/.test(data)) return null;
    return { text: data.slice(1), truncated: data[0] === "1" };
  }
  const r = await exec("tail", ["-c", String(TAIL_BYTES), "--", path], { timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0 || !r.stdout) return null;
  return { text: r.stdout, truncated: r.stdout.length >= TAIL_BYTES - 1024 };
}

function processTime(lines) {
  const age = lines.find(line => line.startsWith("UP\t"));
  if (!age) return null;
  const [, elapsed, sampled] = age.split("\t");
  const seconds = etimeSeconds(elapsed);
  if (!Number.isFinite(seconds)) return null;
  const at = Number(sampled) * 1000 || Date.now();
  return { at, startMs: at - seconds * 1000 };
}

// lsof can report the physical target of Darwin's /tmp and /var links.
const canonical = (path) => path?.replace(/^\/private\/(tmp|var)\//, "/$1/");

function otherWorkers(pid) {
  const rows = /** @type {any[]} */ (shared(PROC_KIDS) ?? []);
  return rows.some(k => k?.address?.startsWith("proc:") && k.address !== `proc:${pid}`);
}

function parseProbe(stdout, worktree, pid) {
  const lines = stdout.split("\n");
  const sessions = lines.filter(l => l.startsWith("SESSION\t")).map(l => l.slice(8));
  if (sessions.length || lines.includes("SCOPED")) return sessions.length === 1 ? sessions[0] : null;
  // A sibling may not have created its file yet. Even one matching
  // header could belong to that sibling when Pi has cleared argv.
  if (otherWorkers(pid)) return null;
  const normalize = window()?.platform === "macos" ? canonical : path => path;
  const startMs = processTime(lines)?.startMs;
  const cwd = lines.find(line => line.startsWith("CWD\t"))?.slice(4);
  const candidates = new Map();
  for (const line of lines) {
    if (!line.startsWith("FILE\t")) continue;
    const parts = line.split("\t");
    const mtime = Number(parts[1]) * 1000;
    const path = parts[2];
    const hdrText = parts.slice(3).join("\t");
    if (!path || candidates.has(normalize(path))) continue;
    let hdr = null;
    try { hdr = JSON.parse(hdrText); } catch {}
    const ts = typeof hdr?.timestamp === "string" ? Date.parse(hdr.timestamp) : NaN;
    candidates.set(normalize(path), {
      path,
      cwd: typeof hdr?.cwd === "string" ? normalize(hdr.cwd) : null,
      timestamp: Number.isFinite(ts) ? ts : null,
      mtime: Number.isFinite(mtime) && mtime > 0 ? mtime : null,
    });
  }
  return matchPiJarFile([...candidates.values()], { cwd: normalize(cwd), worktree: normalize(worktree), startMs });
}

async function probe(script, pid, dir = "") {
  const args = ["-c", script, "sh", String(pid), window()?.platform ?? "", dir];
  const r = await exec("sh", args, { timeout: 4500 }).catch(() => null);
  return r?.code === 0 ? r.stdout : null;
}

// pi-context writes v1 records atomically. PID alone outlives a crashed
// worker, so require a matching terminal and a write during this lifetime.
async function sidecarFile(pid, root) {
  const sidecar = `${home()}/.cache/herdr-roundup/context/pi/proc-${pid}.json`;
  try {
    const raw = await readTextFile(sidecar);
    const s = raw ? JSON.parse(raw) : null;
    if (s?.v !== 1 || s.pid !== pid || !root || s.terminal !== root || !Number.isFinite(s.at)
      || typeof s.file !== "string" || !s.file) return null;
    const age = await probe(AGE, pid);
    const time = age && processTime(age.split("\n"));
    // etime and date both report whole seconds.
    if (time && s.at >= time.startMs - 999 && s.at <= time.at + 999) return s.file;
  } catch { /* missing, malformed or unreadable */ }
  return null;
}

async function resolveProcFile(pid, worktree, root) {
  const kid = liveKid(`proc:${pid}`);
  if (root && kid?.root && kid.root !== root) return null;
  if (windows()) {
    if (!isJarDir(kid?.sessionDir)) return null;
    return await powershell(exec, FIND_SESSION, kid.sessionDir) || null;
  }
  const file = await sidecarFile(pid, root ?? kid?.root);
  if (file) return file;
  let dir = "";
  if (window()?.platform !== "macos") {
    const raw = await readTextFile(`/proc/${pid}/cmdline`).catch(() => null);
    const command = posixPiCommand(raw);
    if (command.scoped && !command.sessionDir) return null;
    dir = command.sessionDir ?? "";
  }
  const stdout = await probe(PROBE_PI_JAR, pid, dir);
  return stdout ? parseProbe(stdout, worktree, pid) : null;
}

/** Resolve the best readable transcript for `target` ({ file, output, pid, worktree }).
 *  Prefers `file` (native Pi/Claude/OMP JSONL) over `output` (pi-subagents `.output` fallback).
 *  @param {{ file?: string | null, output?: string | null, pid?: number | null, worktree?: string | null, root?: string | null }} target */
export async function loadTranscript(target) {
  let primary = target.file || null;
  if (!primary && target.pid) primary = await resolveProcFile(target.pid, target.worktree ?? null, target.root);
  if (primary) {
    const got = await readTranscriptFile(primary);
    if (got) return { path: primary, ...got };
  }
  if (target.output && target.output !== primary) {
    const got = await readTranscriptFile(target.output);
    if (got) return { path: target.output, ...got };
  }
  return { path: primary || target.output || null, text: null, truncated: false };
}
