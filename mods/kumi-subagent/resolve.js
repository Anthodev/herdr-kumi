// kumi: resolves and reads a sub-agent's transcript file across all 4 sources:
// Pi (@tintinweb/pi-subagents sessionFile or .output), pi-jar (proc-<pid>.json sidecar or
// /tmp/pi-jar-{scout,fork}-*/*.jsonl match), Claude Code, and OMP.
import { exec, home, readTextFile, shared } from "herdr";
import { matchPiJarFile } from "./subagent-transcript.js";

export const PROC_KIDS = "kumi-spaces.procKids";
const TAIL_BYTES = 524_288;

// Shell probe for lean pi-jar scouts (which run with --no-extensions, so pi-context.js isn't loaded):
// prints child cwd, elapsed seconds, and each /tmp/pi-jar-{scout,fork}-*/*.jsonl header line.
const PROBE_PI_JAR = [
  'pid="$1"',
  'cwd=$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)',
  'up=$(ps -o etimes= -p "$pid" 2>/dev/null | tr -d " " || true)',
  'printf "CWD\\t%s\\nUP\\t%s\\n" "$cwd" "$up"',
  'for f in /tmp/pi-jar-scout-*/*.jsonl /tmp/pi-jar-fork-*/*.jsonl; do',
  '  [ -f "$f" ] || continue',
  '  mt=$(stat -c %Y "$f" 2>/dev/null || echo 0)',
  '  hdr=$(head -n 1 "$f" 2>/dev/null || true)',
  '  printf "FILE\\t%s\\t%s\\t%s\\n" "$mt" "$f" "$hdr"',
  'done',
].join("\n");

/** @param {string} address */
export function liveKid(address) {
  const list = /** @type {any[]} */ (shared(PROC_KIDS) ?? []);
  return list.find((k) => k?.address === address) ?? null;
}

/** @param {string | null} path */
export function dirnameOf(path) {
  if (!path) return null;
  const idx = path.lastIndexOf("/");
  return idx > 0 ? path.slice(0, idx) : null;
}

/** @param {string | null} path */
export function tildePath(path) {
  if (!path) return "";
  const h = home();
  return h && path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

/** Read a transcript file safely (readTextFile under $HOME, `tail -c` fallback for /tmp or >1 MiB).
 *  @param {string | null} path
 *  @returns {Promise<{ text: string, truncated: boolean } | null>} */
export async function readTranscriptFile(path) {
  if (!path) return null;
  const h = home();
  if (h && path.startsWith(`${h}/`)) {
    try {
      const text = await readTextFile(path);
      if (typeof text === "string" && text.length > 0) return { text, truncated: false };
    } catch { /* fall through to tail (e.g. > 1 MiB) */ }
  }
  const r = await exec("tail", ["-c", String(TAIL_BYTES), "--", path]).catch(() => null);
  if (!r || r.code !== 0 || !r.stdout) return null;
  return { text: r.stdout, truncated: r.stdout.length >= TAIL_BYTES - 1024 };
}

/** Parse the output of PROBE_PI_JAR and pick the best matching file.
 *  @param {string} stdout @param {string | null} worktree @param {number} now */
function parseProbe(stdout, worktree, now) {
  let cwd = null;
  let startMs = null;
  const candidates = [];
  for (const line of (stdout ?? "").split("\n")) {
    if (line.startsWith("CWD\t")) {
      cwd = line.slice(4) || null;
      continue;
    }
    if (line.startsWith("UP\t")) {
      const up = Number(line.slice(3));
      if (Number.isFinite(up) && up >= 0) startMs = now - up * 1000;
      continue;
    }
    if (!line.startsWith("FILE\t")) continue;
    const parts = line.split("\t");
    const mtime = Number(parts[1]) * 1000;
    const path = parts[2];
    const hdrText = parts.slice(3).join("\t");
    if (!path) continue;
    let hdr = null;
    try { hdr = JSON.parse(hdrText); } catch {}
    const ts = typeof hdr?.timestamp === "string" ? Date.parse(hdr.timestamp) : NaN;
    candidates.push({
      path,
      cwd: typeof hdr?.cwd === "string" ? hdr.cwd : null,
      timestamp: Number.isFinite(ts) ? ts : null,
      mtime: Number.isFinite(mtime) && mtime > 0 ? mtime : null,
    });
  }
  return matchPiJarFile(candidates, { cwd, worktree, startMs });
}

/** Resolve a transcript path for a `/proc/<pid>` sub-agent (pi-jar sidecar, else /tmp/pi-jar-* probe).
 *  @param {number} pid @param {string | null} worktree */
async function resolveProcFile(pid, worktree) {
  const sidecar = `${home()}/.cache/herdr-roundup/context/pi/proc-${pid}.json`;
  try {
    const raw = await readTextFile(sidecar);
    const parsed = raw ? JSON.parse(raw) : null;
    if (typeof parsed?.file === "string" && parsed.file) return parsed.file;
  } catch {}
  const r = await exec("sh", ["-c", PROBE_PI_JAR, "sh", String(pid)]).catch(() => null);
  if (!r || r.code !== 0) return null;
  return parseProbe(r.stdout, worktree, Date.now());
}

/** Resolve the best readable transcript for `target` ({ file, output, pid, worktree }).
 *  Prefers `file` (native Pi/Claude/OMP JSONL) over `output` (pi-subagents `.output` fallback).
 *  @param {{ file?: string | null, output?: string | null, pid?: number | null, worktree?: string | null }} target */
export async function loadTranscript(target) {
  let primary = target.file || null;
  if (!primary && target.pid) primary = await resolveProcFile(target.pid, target.worktree ?? null);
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
