// kumi: the title of the session each agent runs on this machine, as the Sessions popup
// (kumi-sessions) heads it: the session's own name, else the first sentence of its first prompt.
// kumi-spaces looks every few seconds (lookSessions) and publishes the result in
// shared(SESSION_TITLES), `{ terminal address: title }`, for kumi-agents and kumi-tabs. Prompts that
// open alike (one template, several agents) are titled by what follows (tell-apart.js).
//
// Which session a terminal runs:
// - pi: the context integration's file (~/.cache/herdr-roundup/context/pi/<terminal>.json, kumi-pane's
//   `agent-integrations.sh install pi`), which follows /new and /resume; else `pi --session <id|file>`.
// - Claude Code: <claude home>/sessions/<pid>.json; else `claude --resume <id>`.
// - Codex, omo, omp: `resume <id>`, `--session`/`--resume <file>` on the command line.
// - omp, exactly: the transcript it keeps open (Linux `/proc/<pid>/fd`, else `lsof -Fn` on Unix),
//   which beats a stale `--resume` after an in-process /new or /resume. Native Windows has neither:
//   there an explicit id is named by a PowerShell lookup by name, else a process-start/file-mtime
//   heuristic under omp's slug folder stands in.
// - pi, omo, omp otherwise: the newest transcript of the folder they keep for the working folder,
//   written since the process started, when no other agent of the same tool works in that folder.
// Another machine's agents (`vps/t7`) get none: their files are there.
//
// Mods can't import each other: harnessOf, resumedId, homes, cleanPrompt, shortTitle and the
// grep patterns are kumi-sessions' (sessions.js), trimmed to what this needs.

import { agents, appHome, exec, hc, home, readTextFile, settings, terminals, window } from "herdr";
import { agentPid } from "./proc-kids.js";
import { etimeSeconds, nativeWindows, powershell } from "./native-process.js";
import { capitalized, tellApart } from "./tell-apart.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const UUID_ANY = new RegExp(UUID.source, "i");
// One JSON string character: anything but a quote or backslash, or an escape pair (grep -E).
const CH = String.raw`([^"\\]|\\.)`;
// A title is made of a prompt's start; what tells two prompts apart is looked for further, up to PROMPT.
const START = /^(?:[^"\\]|\\.){0,240}/;
const PROMPT = 4000;
const PI_LIKE = ["omo", "omp", "pi"];
const TOOLS = ["claude", "codex", ...PI_LIKE];
// A known session's title is read again after this long (pi's /name, Claude's ai-title).
const REREAD_MS = 30_000;

const expand = (/** @type {string} */ p) => (p === "~" || p.startsWith("~/") ? home() + p.slice(1) : p);
const basename = (/** @type {string} */ p) => p.replace(/\/+$/, "").replace(/^.*\//, "") || p;
const readJson = async (/** @type {string} */ path) => {
  try { return JSON.parse(await readTextFile(path)); } catch { return null; }
};

/** Native Windows (not WSL, whose exec runs inside Linux): the window/settings reading kumi-spaces makes. */
function nativeWin() {
  const platform = window()?.platform;
  return nativeWindows(platform, platform === "windows" && settings()?.wsl);
}

/** macOS, from the same window reading `nativeWin` and proc-kids' `processLook` use. The
 *  `/proc`-vs-`lsof` route cannot say it (lsof runs on Linux too), and a Linux `/private` is a
 *  real folder of its own, never macOS's alias prefix. */
function isMac() {
  return window()?.platform === "macos";
}

/** @type {Record<string, string> | null} */
let located = null;
// Each tool's home: `sessions.json` in Herdr's home, else $CLAUDE_CONFIG_DIR / $CODEX_HOME /
// $PI_CODING_AGENT_DIR, else the usual places (kumi-sessions' homes()).
async function homes() {
  if (located) return located;
  const cfg = (await readJson(`${appHome()}/sessions.json`)) ?? {};
  let env = ["", "", ""];
  try {
    const r = await exec("sh", ["-c", 'printf "%s\\n%s\\n%s" "$CLAUDE_CONFIG_DIR" "$CODEX_HOME" "$PI_CODING_AGENT_DIR"']);
    env = r.stdout.split("\n");
  } catch { /* the usual places */ }
  const at = (/** @type {string} */ name, /** @type {string} */ fallback) => expand(cfg[name] ?? fallback).replace(/\/+$/, "");
  located = {
    claude: at("claude", env[0] || "~/.claude"),
    codex: at("codex", env[1] || "~/.codex"),
    omo: at("omo", "~/.omo/agent"),
    omp: at("omp", "~/.omp/agent"),
    pi: at("pi", env[2] || "~/.pi/agent"),
  };
  return located;
}

// Which of the five tools an agent terminal runs, or null.
/** @param {any} a */
function harnessOf(a) {
  if (a.app === "claude-code") return "claude";
  for (const k of [a.program?.key, a.app]) if (TOOLS.includes(k)) return k;
  return null;
}

// The session id a command line resumes (file names carry the id).
/** @param {string | any[]} argv */
function resumedId(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const eq = a.match(/^--(resume|session-id|session)=(.+)$/);
    if (eq && UUID.test(eq[2])) return eq[2].match(UUID)[0];
    if (["--resume", "-r", "--session-id", "--session", "resume"].includes(a) && UUID.test(argv[i + 1] ?? "")) return String(argv[i + 1]).match(UUID)[0];
  }
  return null;
}

/** @param {string} s */
function unescape(s) {
  try { return JSON.parse(`"${s}"`); } catch { /* a cut escape: by hand */ }
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (/** @type {any} */ _, /** @type {string} */ h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, (/** @type {any} */ _, /** @type {string | number} */ c) => ({ n: "\n", t: "\t", r: "" })[c] ?? c)
    .replace(/\\u?[0-9a-fA-F]{0,3}$/, "");
}

// What the person typed, or null for what the tool injected as a "user" message.
const SKIP = ["Another Claude session", "This session is being continued", "Stop hook feedback",
  "Caveat:", "[Request interrupted", "# AGENTS.md instructions",
  // kumi: what pi and its extensions inject, mirrored into Claude's transcript by pi-claude-bridge.
  "[Your context was compacted", "--- Current Memory ---", "[pi-lens automated", "[trail]", "[PI-JAR SUBAGENT]"];
/** @param {any} text */
function cleanPrompt(text) {
  let s = String(text ?? "").replace(/^\s+/, "");
  if (/^<command-(name|message)>/.test(s)) {
    const name = s.match(/<command-name>([^<]*)<\/command-name>/)?.[1]?.trim();
    const args = s.match(/<command-args>([^<]*)<\/command-args>/)?.[1]?.trim();
    if (!name) return null;
    return { text: args ? `${name} ${args}` : name, command: true, raw: s };
  }
  const tag = s.match(/^<([a-z_-]+)[\s>]/)?.[1];
  if (tag && tag !== "pasted_content") return null;
  if (SKIP.some((p) => s.startsWith(p))) return null;
  const raw = s;
  s = s.replace(/<\/?pasted_content[^>]*>/g, " ").replace(/^(\[Image[^\]]*\]\s*)+/, "").trim();
  return s ? { text: s, raw, command: false } : null;
}

// The first sentence of a prompt's first line with words, at most 80 characters.
/** @param {any} text */
function shortTitle(text) {
  let s = String(text);
  const own = s.replace(/<pasted_content[^>]*>[\s\S]*?(<\/pasted_content>|$)/g, " ");
  if (own.trim()) s = own;
  s = s.replace(/<\/?pasted_content[^>]*>/g, " ").replace(/```[\s\S]*?(```|$)/g, " ");
  const line = s.split("\n").map((l) => l.replace(/^\s*(#+|[-*>]|\d+[.)])\s+/, "").trim()).find(Boolean) ?? "";
  let t = line.match(/^.*?[.?!](?=\s|$)/)?.[0] ?? line;
  if (t.length < 16) t = line;
  t = t.replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 80).replace(/\s+\S*$/, "")}…` : t;
}

// omp prefixes its titles with a Nerd Font glyph, which the UI font doesn't have.
const GLYPHS = /[\uE000-\uF8FF]|[\u{F0000}-\u{10FFFF}]/gu;

// A title the tool or the person chose, unless it only repeats the folder ("api", "api (main)").
/** @param {string} custom @param {any} cwd */
function chosenTitle(custom, cwd) {
  if (!custom || !cwd) return custom || null;
  const b = basename(cwd);
  return custom === b || custom.startsWith(`${b} (`) ? null : custom;
}

/** `title`: null, none yet; `prompt`: the one it was made of, as typed, null for a title the tool or the person chose. @typedef {{ title: string | null, prompt: string | null }} Heading */

const typed = (/** @type {any} */ p) => (p.command ? p.text : p.raw.replace(/^(\[Image[^\]]*\]\s*)+/, ""));

// The heading: the session's own title, else its first typed prompt, shortened.
/** @param {string} title @param {any[]} prompts @returns {Heading} */
function headline(title, prompts) {
  const own = title ? title.replace(GLYPHS, "").replace(/\s+/g, " ").trim() : "";
  if (own) return { title: own, prompt: null };
  const kept = prompts.map((/** @type {string} */ p) => ({ start: cleanPrompt(unescape(p.match(START)?.[0] ?? "")), p })).filter((x) => x.start);
  const first = kept.find((x) => !x.start.command) ?? kept[0];
  if (!first) return { title: null, prompt: null };
  const text = typed(first.start), whole = cleanPrompt(unescape(wholeWords(first.p)));
  return { title: (first.start.command ? text : shortTitle(text)) || null, prompt: whole && typed(whole) };
}

// What `patterns` match in `file` (grep -E -o), from at most `max` lines.
/** @param {any} file @param {any[]} patterns @param {number} max */
async function grepFile(file, patterns, max) {
  const args = ["-o", "-E", "-s", "-m", String(max), ...patterns.flatMap((/** @type {any} */ p) => ["-e", p]), "--", file];
  const r = await exec("grep", args).catch(() => null);
  return r ? r.stdout.split("\n").filter(Boolean) : [];
}

// The first 20 user texts after `open`, still escaped, PROMPT bytes at most each; one that is whole ends
// with its quote (see wholeWords()). `cut` bounds them, not the pattern: grep takes seconds over a long
// `{0,n}`, and BSD's refuses one past 255.
/** @param {any} file @param {string} open a pattern */
async function saidIn(file, open) {
  const script = 'n=$1; shift; grep -o -E -s -m 20 -e "$1" -- "$2" | cut -b "1-$n"';
  const r = await exec("sh", ["-c", script, "sh", String(PROMPT), `${open}"${CH}*"?`, file]).catch(() => null);
  return r ? r.stdout.split("\n").filter(Boolean).map((l) => l.replace(/^"role":"user","content":(\[\{"type":"\w+","text":)?"/, "").replace(/\uFFFD+$/, "")) : [];
}

// An escaped text up to its last whole word when it was cut (no closing quote): the same prompt is cut
// elsewhere in another tool's file, and half a word would look like a difference.
/** @param {string} said */
function wholeWords(said) {
  const parts = [...said.matchAll(/[^"\\]|\\(?:u[0-9a-fA-F]{4}|[^u])/g)].map((m) => m[0]);
  const text = parts.join("");
  if (said === `${text}"`) return text;
  const last = parts.map((p) => /^(?:\s|\\[nrt])$/.test(p)).lastIndexOf(true);
  return last < 0 ? text : parts.slice(0, last).join("");
}

// The session's file, found by its id (an id is hex and dashes: safe in a -name pattern).
/** @param {string} tool @param {string} id @param {any} h */
async function sessionFile(tool, id, h) {
  let args;
  if (tool === "claude") args = [`${h.claude}/projects`, "-mindepth", "2", "-maxdepth", "2", "-name", `${id}.jsonl`];
  else if (tool === "codex") args = [`${h.codex}/sessions`, "-name", `rollout-*${id}.jsonl`];
  else args = [`${h[tool]}/sessions`, "-mindepth", "2", "-maxdepth", "2", "-name", `*_${id}.jsonl`];
  const r = await exec("find", [...args, "-type", "f", "-print", "-quit"]).catch(() => null);
  return r?.stdout.trim() || null;
}

// omo, omp and pi: the name in `session_info` (omo, pi) or `title` / `title_change` (omp), the
// newest winning; the prompts of `message` records. `captured` holds the first user texts.
function piHeadline(heads, captured, windowsPath = false) {
  let title = null, cwd = null;
  for (const m of heads) {
    let j;
    try { j = JSON.parse(m); } catch { continue; }
    if (j.type === "session") {
      cwd = j.cwd ?? cwd;
      if (j.title) title = j.title;
    } else if (j.type === "session_info" && j.name) title = j.name;
    else if (j.title) title = j.title;
  }
  const where = windowsPath ? String(cwd ?? "").replace(/\\/g, "/") || null : cwd;
  return headline(chosenTitle(title, where), captured);
}

/** @param {any} file */
async function piTitle(file) {
  const [heads, said] = await Promise.all([
    grepFile(file, [String.raw`^\{"type":"(session|session_info|title|title_change)",.*`], 10_000),
    saidIn(file, String.raw`"role":"user","content":\[\{"type":"text","text":`),
  ]);
  return piHeadline(heads, said);
}

const WIN_USER_TEXT = '"role":"user","content":[{"type":"text","text":"';
// kumi: grep's whole job in one shared stream (the writer keeps the file, we only read): the title
// records and the first user texts, as piTitle's two greps would print them. $path is the file.
const WIN_OMP_TITLE = [
  `$f = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete')`,
  `try {`,
  `  $r = [IO.StreamReader]::new($f, [Text.Encoding]::UTF8)`,
  `  $heads = 0`,
  `  $said = 0`,
  `  while ($heads -lt 10000 -or $said -lt 20) {`,
  `    $line = $r.ReadLine()`,
  `    if ($null -eq $line) { break }`,
  `    if ($heads -lt 10000 -and $line -match '^\\{"type":"(session|session_info|title|title_change)",') { [Console]::WriteLine($line); $heads++ }`,
  `    elseif ($said -lt 20 -and $line.Contains('${WIN_USER_TEXT}')) { [Console]::WriteLine($line); $said++ }`,
  `  }`,
  `} finally { if ($r) { $r.Dispose() } }`,
].join("\n");

/** piTitle's parse over the lines the PowerShell scan above prints (native Windows: no grep). */
async function windowsPiTitle(file) {
  const out = await powershell(exec, WIN_OMP_TITLE, file);
  if (!out) return { title: null, prompt: null };
  const heads = [], captured = [];
  for (const line of out.split("\n")) {
    if (/^\{"type":"(session|session_info|title|title_change)",/.test(line)) heads.push(line);
    else if (line.includes(WIN_USER_TEXT)) captured.push(line.slice(line.indexOf(WIN_USER_TEXT) + WIN_USER_TEXT.length).slice(0, PROMPT).match(/^(?:[^"\\]|\\.)*"?/)?.[0] ?? "");
  }
  return piHeadline(heads, captured, true);
}

// Claude Code: its ai-title, a custom title that says more than the folder, or an old summary.
/** @param {any} file @param {any} cwd */
async function claudeTitle(file, cwd) {
  const [heads, said] = await Promise.all([
    grepFile(file, [String.raw`^\{"type":"(ai-title|custom-title|summary)","(aiTitle|customTitle|summary)":"${CH}*"`], 10_000),
    // A prompt is a string, or an array that opens with a text block (the Agent SDK's form).
    saidIn(file, String.raw`"role":"user","content":(\[\{"type":"text","text":)?`),
  ]);
  const got = {};
  for (const m of heads) {
    const t = m.match(/^\{"type":"[a-z-]+","(aiTitle|customTitle|summary)":"(.*)"$/);
    if (t) got[t[1]] = unescape(t[2]);
  }
  return headline(got.aiTitle || chosenTitle(got.customTitle, cwd) || got.summary, said);
}

// Codex: its thread name (session_index.jsonl, the newest last), else the first prompt.
/** @param {any} file @param {string} id @param {any} h */
async function codexTitle(file, id, h) {
  const index = await exec("tail", ["-c", "1000000", `${h.codex}/session_index.jsonl`]).catch(() => null);
  let name = null;
  for (const line of index?.stdout.split("\n") ?? []) {
    try { const j = JSON.parse(line); if (j.id === id && j.thread_name) name = j.thread_name; } catch { /* a cut line */ }
  }
  if (name) return headline(name, []);
  return headline(null, await saidIn(file, String.raw`"role":"user","content":\[\{"type":"input_text","text":`));
}

// kumi: omp names a working folder's sessions folder after its path from the home folder
// (`-dev-api`, `-` for the home folder itself), or, outside it, pi's way (`--private-tmp--`).
/** @param {string} cwd */
function ompSlug(cwd) {
  const h = home().replace(/\/+$/, "");
  if (cwd === h || cwd.startsWith(`${h}/`)) return `-${cwd.slice(h.length + 1).replace(/[/\\:]/g, "-")}`;
  return `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

// kumi: the `YYYY-MM-DDTHH-MM-SS` stamp pi-like tools open a transcript name with, as digits.
/** @param {string} path */
function nameStamp(path) {
  const m = basename(path).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  return m ? m.slice(1).join("") : "";
}

/** Digits only, as a pid: built text from it is a pid, never shell syntax. */
function safePid(pid) {
  const s = String(pid ?? "").trim();
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

/** macOS resolves /tmp and /var through /private; the configured homes use the short names.
 *  Only ever applied on macOS (`isMac`): on Linux `/private/tmp/…` is a real, different path. */
const canonicalPath = (/** @type {string} */ p) => p.replace(/^\/private\/(tmp|var)\//, "/$1/");

/** omp's main transcripts among `paths`: exactly `<ompHome>/sessions/<slug>/<uuid…>.jsonl` — one
 *  slug level, no sub-agent files nested deeper, no deleted descriptors, aliases deduped.
 *  `macos` turns on the `/private` alias matching; either way the file returned is the path as
 *  printed (the actual readable one), never a rewritten string. Exported for its parsing tests. */
export function ompMainFiles(paths, ompHome, macos = false) {
  const canon = (/** @type {string} */ p) => (macos ? canonicalPath(p) : p);
  const root = `${canon(String(ompHome ?? "").replace(/\/+$/, ""))}/sessions`;
  const found = new Map();
  for (const raw of paths ?? []) {
    const file = String(raw ?? "").replace(/\r$/, "");
    const p = canon(file);
    if (!file || file.endsWith(" (deleted)") || !p.startsWith(`${root}/`)) continue;
    const parts = p.slice(root.length + 1).split("/");
    if (parts.length !== 2) continue;
    const [slug, base] = parts;
    if (!slug || slug === "." || slug === ".." || !base.endsWith(".jsonl")) continue;
    const id = base.slice(0, -".jsonl".length).match(UUID_ANY)?.[0];
    if (id && !found.has(p)) found.set(p, { file, id });
  }
  return [...found.values()];
}

/** The one main transcript `pidText` holds open: `{ file, id }`, `"many"` when several are open
 *  (a switch in flight: never pick one), else null. Linux answers from `/proc/<pid>/fd` alone;
 *  only a miss there falls through to `lsof -a -p <pid> -Fn` (the `n` lines name its files). */
async function ompOpenFile(pidText, ompHome) {
  // One multi-operand `readlink` for every descriptor at once (GNU and BusyBox alike), not one
  // process per fd per poll. Its stdout is parsed whatever the exit code: a descriptor closing
  // mid-read makes `readlink` exit nonzero after printing the rest. No probe beyond this — a
  // miss (no `/proc`, an unknown pid) is just an empty stdout and falls through to lsof.
  const proc = await exec("sh", ["-c", 'readlink /proc/$1/fd/* 2>/dev/null', "sh", pidText]).catch(() => null);
  let found = ompMainFiles((proc?.stdout ?? "").split("\n"), ompHome, isMac());
  if (!found.length) {
    const r = await exec("lsof", ["-a", "-p", pidText, "-Fn"]).catch(() => null);
    const names = (r?.stdout ?? "").split("\n").filter((l) => l.startsWith("n")).map((l) => l.slice(1));
    found = ompMainFiles(names, ompHome, isMac());
  }
  return found.length > 1 ? "many" : found[0] ?? null;
}

// kumi: the Windows temp root, asked once: `[IO.Path]::GetTempPath()` reads TMP, then TEMP,
// then USERPROFILE, then the Windows folder itself (the Win32 API behind it). `herdr`'s exec
// takes no `env` option and runs with the user's real environment, so the child PowerShell
// reads them; the shared `powershell()` helper keeps its signature for its other callers.
/** @type {string | null} */
let winTemp = null;
async function windowsTempRoot() {
  if (winTemp) return winTemp;
  const out = await powershell(exec, "[Console]::WriteLine([IO.Path]::GetTempPath())");
  winTemp = out?.trim() || null;
  return winTemp;
}

/** ompSlug for a Windows cwd, mirroring upstream omp v19.8.6 (`getDefaultSessionDirName`): the
 *  temp root wins (`-tmp…`), then home (`-…`), else the legacy absolute form (`--…--`); every
 *  `/`, `\` and `:` becomes a dash (a separator left in would nest the folder), roots compared
 *  without case. Unverified on native Windows — no harness runs there. */
function ompSlugWin(cwd, homeDir, tempDir) {
  const norm = (/** @type {any} */ s) => String(s ?? "").replace(/\\/g, "/")
    .replace(/^\/\/\?\/UNC\//i, "//").replace(/^\/\/\?\//, "").replace(/\/+$/, "");
  const c = norm(cwd);
  const rel = (/** @type {any} */ root) => {
    const r = norm(root);
    if (!r) return null;
    const lc = c.toLowerCase(), lr = r.toLowerCase();
    if (lc === lr) return "";
    return lc.startsWith(`${lr}/`) ? c.slice(r.length + 1) : null;
  };
  const enc = (/** @type {any} */ s) => String(s).replace(/[/\\:]/g, "-");
  const t = rel(tempDir);
  if (t !== null) return t ? `-tmp-${enc(t)}` : "-tmp";
  const h = rel(homeDir);
  if (h !== null) return h ? `-${enc(h)}` : "-";
  return `--${enc(c.replace(/^\//, ""))}--`;
}

// kumi: native Windows offers no open-file list, so the heuristic stands in for ompOpenFile: the
// newest transcript in the slug folder written since this process started. Process StartTime and
// files' LastWriteTime are both local times and are compared inside PowerShell; the folder is one
// literal path ($path, encoded by powershell()), the pid digits only. Never exact — alone-guarded.
async function windowsOmpFile(pidText, fg, h) {
  if (!fg?.cwd) return null;
  const dir = `${h.omp}/sessions/${ompSlugWin(fg.cwd, home(), await windowsTempRoot())}`;
  const script = [
    `$start = (Get-Process -Id ${pidText}).StartTime`,
    `Get-ChildItem -LiteralPath $path -File -Filter '*.jsonl' | ForEach-Object {`,
    `  if ($_.LastWriteTime -ge $start) { [Console]::WriteLine(([long](($_.LastWriteTime - $start).TotalMilliseconds)).ToString() + [char]9 + $_.FullName) }`,
    `}`,
  ].join("\n");
  const out = await powershell(exec, script, dir);
  if (!out) return null;
  let best = null;
  for (const line of out.split("\n")) {
    const tab = line.indexOf("\t");
    if (tab <= 0) continue;
    const file = line.slice(tab + 1).replace(/\r$/, "");
    const base = file.split(/[\\/]/).pop() ?? "";
    const id = base.slice(0, -".jsonl".length).match(UUID_ANY)?.[0];
    const age = Number(line.slice(0, tab));
    if (!file || !id || !Number.isFinite(age)) continue;
    const cand = { age, stamp: nameStamp(base), path: file, id };
    if (!best || cand.age > best.age || (cand.age === best.age && (cand.stamp > best.stamp || (cand.stamp === best.stamp && cand.path > best.path)))) best = cand;
  }
  return best ? { file: best.path, id: best.id } : null;
}

/** Native Windows, explicit id: the one main transcript whose name carries the id, among the
 *  files directly inside `<omp home>/sessions/<folder>/` — by name only, never by mtime, so a
 *  folder's age says nothing about which session an explicit `--resume` meant. The id is a
 *  validated UUID (hex and dashes only), safe inside the quoted pattern; several files naming
 *  it is ambiguity, never a pick. */
async function windowsOmpFileById(id, h) {
  const want = String(id).match(UUID_ANY)?.[0]?.toLowerCase();
  if (!want) return null;
  const script = [
    `Get-ChildItem -LiteralPath $path -Directory | ForEach-Object {`,
    `  Get-ChildItem -LiteralPath $_.FullName -File -Filter '*.jsonl' | Where-Object { $_.Name -like '*${want}*' } | ForEach-Object { [Console]::WriteLine($_.FullName) }`,
    `}`,
  ].join("\n");
  const out = await powershell(exec, script, `${h.omp}/sessions`);
  if (!out) return null;
  const found = new Map();
  for (const line of out.split("\n")) {
    const file = line.replace(/\r$/, "");
    const base = file.split(/[\\/]/).pop() ?? "";
    if (!file || !base.toLowerCase().endsWith(".jsonl")) continue;
    const got = base.slice(0, -".jsonl".length).match(UUID_ANY)?.[0]?.toLowerCase();
    if (got === want) found.set(file, { file, id: want });
  }
  return found.size === 1 ? [...found.values()][0] : null;
}

// pi-like, from its folder: the id of the newest transcript in `<agent dir>/sessions/<slug>/`
// (pi's slug: the folder, `/` `\` `:` as `-`, between `--`) written since the process started.
// Only while the tool itself is in front (its name, or a word of its command line): a shell left
// after it quit would otherwise get the last session run there.
/** @param {string} tool @param {any} fg @param {any} h */
async function newestPiLike(tool, fg, h) {
  const front = fg.name === tool || (fg.argv ?? []).some((/** @type {any} */ w) => basename(String(w)) === tool);
  if (!front || !fg.cwd || !fg.pid) return null;
  const slug = tool === "omp" ? ompSlug(fg.cwd) : `--${fg.cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
  const dir = `${h[tool]}/sessions/${slug}`;
  // kumi: probe the exact capabilities the GNU pipeline needs — GNU find's `-newermt`/`-printf`
  // and GNU ps's `etimes` on this pid — never `stat`, which says nothing about find. A plain
  // command whose exit code is read: a pipeline's last stage would mask a find failure.
  const probe = await exec("sh", ["-c",
    'find / -maxdepth 0 -newermt "@0" -printf "" >/dev/null 2>&1 && ps -o etimes= -p "$1" >/dev/null 2>&1',
    "sh", String(fg.pid)]).catch(() => null);
  if (probe?.code === 0) {
    // The original GNU pipeline unchanged: the threshold comes from the shell's own
    // `date +%s` right after its `ps`, and sort/head keep a single line in flight
    // (thousands of transcripts are not shipped to JS on Linux).
    const script = 'up=$(ps -o etimes= -p "$2" | tr -d " ") && [ -n "$up" ] && start=$(( $(date +%s) - up )) && ' +
      'find "$1" -maxdepth 1 -name "*.jsonl" -type f -newermt "@$start" -printf "%T@ %f\\n" 2>/dev/null | sort -rn | head -1';
    const r = await exec("sh", ["-c", script, "sh", dir, String(fg.pid)]).catch(() => null);
    return r?.stdout.match(UUID)?.[0] ?? null;
  }
  // BSD or mixed tools: `ps` and the wall time are captured in the same shell,
  // `date +%s` immediately after `ps` and before the traversal, so a delayed
  // delivery of this exec's result cannot move the threshold — no JS clock here.
  // BSD stat's `%F` is its floating-point output for timespec fields (`%.9F`: nanoseconds,
  // FreeBSD/macOS), probed on stat itself so a GNU stat beside a BSD find still works.
  const bsdScript = 'age=$(ps -o etime= -p "$2") || exit 1; now=$(date +%s); printf "%s\\n%s\\n" "$age" "$now"; ' +
    'if stat -f "%.9Fm %N" / >/dev/null 2>&1; then find "$1" -maxdepth 1 -name "*.jsonl" -type f -exec stat -f "%.9Fm %N" {} + 2>/dev/null; ' +
    'elif stat -f "%m" / >/dev/null 2>&1; then find "$1" -maxdepth 1 -name "*.jsonl" -type f -exec stat -f "%m %N" {} + 2>/dev/null; ' +
    'elif stat -c "%Y %n" / >/dev/null 2>&1; then find "$1" -maxdepth 1 -name "*.jsonl" -type f -exec stat -c "%Y %n" {} + 2>/dev/null; fi';
  const r = await exec("sh", ["-c", bsdScript, "sh", dir, String(fg.pid)]).catch(() => null);
  const [age, captured, ...lines] = (r?.stdout ?? "").split("\n");
  const up = etimeSeconds(age);
  const now = /^\d+$/.test((captured ?? "").trim()) ? Number(captured) : null;
  if (up === null || now === null) return null;
  // Both shell readings are whole seconds: the earliest possible start is now-up-1,
  // so a transcript from the process's first second still counts.
  const start = now - up - 1;
  let newest = null;
  for (const line of lines) {
    const m = line.match(/^(\d+(?:\.\d+)?) (.+)$/);
    if (!m || Number(m[1]) < start) continue;
    const cand = { at: Number(m[1]), stamp: nameStamp(m[2]), path: m[2] };
    // Newest mtime wins; an exact tie goes to the later name stamp (pi/omp name
    // transcripts by their second), then to the greatest path — never to find's order.
    if (!newest || cand.at > newest.at ||
      (cand.at === newest.at && (cand.stamp > newest.stamp ||
        (cand.stamp === newest.stamp && cand.path > newest.path)))) newest = cand;
  }
  if (!newest) return null;
  return basename(newest.path).match(UUID)?.[0] ?? null;
}

/** Native Windows explicit `--resume`: name its transcript by id alone (no open-file list
 *  there). An explicit id is never overridden by the mtime heuristic in `sessionId`'s `!id`
 *  branch; no hit (or several) leaves `file` as it was, fail-closed.
 *  @param {string} tool @param {string | null} id @param {string | null} file @param {any} h */
async function explicitWinOmpFile(tool, id, file, h) {
  if (file || tool !== "omp" || !id || !nativeWin()) return file;
  const hit = await windowsOmpFileById(id, h);
  if (hit) return hit.file;
  return file;
}

// The session a local agent terminal runs: `{ id, file }`, file set only when the exact source
// (omp's open transcript, the Windows explicit lookup or heuristic) already named it. `alone`:
// this tool works in its folder (the pi-like fallback can't tell two apart).
/** @param {any} a @param {string} tool @param {any} fg @param {any} h @param {any} alone */
async function sessionId(a, tool, fg, h, alone, look) {
  let id = resumedId((fg.argv ?? []).map(String));
  let file = null;
  // A launcher shell may be in front: the files below name the agent's own pid.
  const pid = fg.pid ? await agentPid(fg.pid, [tool, a.app, a.program?.key], readTextFile, look) : null;
  const pidText = pid ? safePid(pid) : null;
  if (tool === "omp" && pidText && !nativeWin()) {
    // The transcript omp keeps open is its session exactly — a launched --resume, stale after an
    // in-process /new or /resume, cannot override it. Several open at once: a switch is in flight.
    const open = await ompOpenFile(pidText, h.omp);
    if (open === "many") return { id: null, file: null, ambiguous: true };
    if (open) { id = open.id; file = open.file; }
  }
  if (tool === "pi" && pid) {
    const c = await readJson(`${home()}/.cache/herdr-roundup/context/pi/${a.address}.json`);
    if (c?.pid === pid && UUID.test(String(c.session ?? ""))) id = String(c.session).match(UUID)[0];
  } else if (tool === "claude" && pid) {
    const s = await readJson(`${h.claude}/sessions/${pid}.json`);
    if (UUID.test(String(s?.sessionId ?? ""))) id = String(s.sessionId).match(UUID)[0];
  }
  file = await explicitWinOmpFile(tool, id, file, h);
  if (!id && alone && PI_LIKE.includes(tool)) {
    if (tool === "omp" && nativeWin()) {
      const win = pidText ? await windowsOmpFile(pidText, fg, h) : null;
      if (win) { id = win.id; file = win.file; }
    } else id = await newestPiLike(tool, fg, h);
  }
  return { id, file };
}

// One terminal's title. `memo` keeps, per terminal, the session last seen: its key (tool and id),
// file, heading (`title`, `prompt`) and when it was read; the file is looked for once per session.
/**
 * @param {import("herdr").AgentInfo} a
 * @param {any} fg
 * @param {Record<string, string>} h
 * @param {Record<string, any>} memo
 * @param {boolean} alone
 */
async function titleOf(a, fg, h, memo, alone, look) {
  const tool = harnessOf(a);
  if (!tool || !fg) return null;
  const found = await sessionId(a, tool, fg, h, alone, look);
  // Confirmed ambiguity (omp switch in flight, several transcripts open): drop the memo entry
  // outright, or main.js keeps reading the old session's sub-agent folder from it.
  if (found?.ambiguous) delete memo[a.address];
  if (!found?.id) return null;
  const id = found.id;
  const key = `${tool}:${id}`;
  let m = memo[a.address];
  if (m?.key !== key) m = memo[a.address] = { key, file: null, title: null, prompt: null, at: 0 };
  if (found.file) m.file = found.file;
  if (m.title && Date.now() - m.at < REREAD_MS) return m.title;
  // Native Windows omp names its file only above (explicit lookup or heuristic); POSIX find cannot.
  if (!m.file && tool === "omp" && nativeWin()) return null;
  m.file ??= await sessionFile(tool, id, h);
  if (!m.file) return null;
  /** @type {Heading} */
  let made;
  if (tool === "claude") made = await claudeTitle(m.file, fg.cwd ?? null);
  else if (tool === "codex") made = await codexTitle(m.file, id, h);
  else if (tool === "omp" && nativeWin()) made = await windowsPiTitle(m.file);
  else made = await piTitle(m.file);
  Object.assign(m, made, { at: Date.now() });
  return m.title;
}

/** @type {{ prompts: [string, string][], apart: Record<string, string> }} the last comparison */
let compared = { prompts: [], apart: {} };

// tellApart() again only when a prompt changed: a look comes every few seconds.
/** @param {[string, string][]} prompts by address */
function apartOf(prompts) {
  const last = compared.prompts;
  const same = prompts.length === last.length && prompts.every(([k, p], i) => k === last[i][0] && p === last[i][1]);
  if (!same) compared = { prompts, apart: tellApart(Object.fromEntries(prompts)) };
  return compared.apart;
}

// Titles made of prompts that open alike say what differs instead, in `out`; `memo` keeps the whole one,
// and what an agent was told apart by: it stays its title while its prompt does, whoever comes or goes.
/** @param {Record<string, string>} out @param {Record<string, any>} memo */
function setApart(out, memo) {
  const keys = Object.keys(out).filter((k) => memo[k]?.prompt).sort();
  const apart = apartOf(keys.map((k) => [k, memo[k].prompt]));
  for (const k of keys) {
    const m = memo[k];
    if (m.apart?.of !== m.prompt) {
      const title = apart[k] ? capitalized(shortTitle(apart[k])) : "";
      m.apart = title ? { of: m.prompt, title } : null;
    }
    if (m.apart) out[k] = m.apart.title;
  }
}

/** `{ terminal address: title }` for this machine's agents whose session is known and says
 *  something. `memo` is the caller's, kept between looks; its entries' `title` is the whole one.
 *  @param {Record<string, any>} memo @returns {Promise<Record<string, string>>} */
export async function lookSessions(memo, look = null) {
  const h = await homes();
  const byAddress = Object.fromEntries(terminals().map((t) => [t.address, t]));
  const local = agents().filter((a) => !a.address.includes("/"));
  /** @type {Record<string, string>} */
  const out = {};
  const fgs = await Promise.all(local.map(async (a) => {
    const fg = byAddress[a.address]?.foreground;
    if (fg) return fg;
    const r = await hc(["get", a.address, "--json"]).catch(() => null);
    try { return JSON.parse(r.stdout).foreground ?? null; } catch { return null; }
  }));
  // How many agents of each tool work in each folder.
  const folder = (/** @type {import("herdr").AgentInfo} */ a, /** @type {number} */ i) => `${harnessOf(a)}\u0000${fgs[i]?.cwd ?? ""}`;
  const count = {};
  local.forEach((a, i) => { count[folder(a, i)] = (count[folder(a, i)] ?? 0) + 1; });
  await Promise.all(local.map(async (a, i) => {
    const title = await titleOf(a, fgs[i], h, memo, count[folder(a, i)] === 1, look).catch(() => null);
    if (title) out[a.address] = title;
  }));
  setApart(out, memo);
  const here = new Set(local.map((a) => a.address));
  for (const k of Object.keys(memo)) if (!here.has(k)) delete memo[k];
  return out;
}
