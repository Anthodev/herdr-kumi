// kumi: the title of the session each agent runs on this machine, as the Sessions popup
// (kumi-sessions) heads it: the session's own name, else the first sentence of its first prompt.
// kumi-spaces looks every few seconds (lookSessions) and publishes the result in
// shared(SESSION_TITLES), `{ terminal address: title }`, for kumi-agents and kumi-tabs.
//
// Which session a terminal runs:
// - pi: the context integration's file (~/.cache/herdr-roundup/context/pi/<terminal>.json, kumi-pane's
//   `agent-integrations.sh install pi`), which follows /new and /resume; else `pi --session <id|file>`.
// - Claude Code: <claude home>/sessions/<pid>.json; else `claude --resume <id>`.
// - Codex, omo, omp: `resume <id>`, `--session`/`--resume <file>` on the command line.
// - pi, omo, omp otherwise: the newest transcript of the folder they keep for the working folder,
//   written since the process started, when no other agent of the same tool works in that folder.
// Another machine's agents (`vps/t7`) get none: their files are there.
//
// Mods can't import each other: harnessOf, resumedId, homes, cleanPrompt, shortTitle and the
// grep patterns are kumi-sessions' (sessions.js), trimmed to what this needs.

import { agents, appHome, exec, hc, home, readTextFile, terminals } from "herdr";
import { agentPid } from "./proc-kids.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
// One JSON string character: anything but a quote or backslash, or an escape pair (grep -E).
const CH = String.raw`([^"\\]|\\.)`;
const PI_LIKE = ["omo", "omp", "pi"];
const TOOLS = ["claude", "codex", ...PI_LIKE];
// A known session's title is read again after this long (pi's /name, Claude's ai-title).
const REREAD_MS = 30_000;

const expand = (/** @type {string} */ p) => (p === "~" || p.startsWith("~/") ? home() + p.slice(1) : p);
const basename = (/** @type {string} */ p) => p.replace(/\/+$/, "").replace(/^.*\//, "") || p;
const readJson = async (/** @type {string} */ path) => {
  try { return JSON.parse(await readTextFile(path)); } catch { return null; }
};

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

// The heading: the session's own title, else its first typed prompt, shortened. Null: none yet.
/** @param {string} title @param {any[]} prompts */
function headline(title, prompts) {
  const own = title ? title.replace(GLYPHS, "").replace(/\s+/g, " ").trim() : "";
  if (own) return own;
  const kept = prompts.map((/** @type {any} */ p) => cleanPrompt(unescape(p))).filter(Boolean);
  const first = kept.find((/** @type {any} */ p) => !p.command) ?? kept[0];
  if (!first) return null;
  return first.command ? first.text : shortTitle(first.raw.replace(/^(\[Image[^\]]*\]\s*)+/, "")) || null;
}

// What `patterns` match in `file` (grep -E -o), from at most `max` lines.
/** @param {any} file @param {any[]} patterns @param {number} max */
async function grepFile(file, patterns, max) {
  const args = ["-o", "-E", "-s", "-m", String(max), ...patterns.flatMap((/** @type {any} */ p) => ["-e", p]), "--", file];
  const r = await exec("grep", args).catch(() => null);
  return r ? r.stdout.split("\n").filter(Boolean) : [];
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
// newest winning; the prompts of `message` records.
/** @param {any} file */
async function piTitle(file) {
  const [heads, said] = await Promise.all([
    grepFile(file, [String.raw`^\{"type":"(session|session_info|title|title_change)",.*`], 10_000),
    grepFile(file, [String.raw`"role":"user","content":\[\{"type":"text","text":"${CH}{0,240}`], 20),
  ]);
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
  return headline(chosenTitle(title, cwd), said.map((/** @type {string} */ m) => m.replace(/^.*?"text":"/, "")));
}

// Claude Code: its ai-title, a custom title that says more than the folder, or an old summary.
/** @param {any} file @param {any} cwd */
async function claudeTitle(file, cwd) {
  const [heads, said] = await Promise.all([
    grepFile(file, [String.raw`^\{"type":"(ai-title|custom-title|summary)","(aiTitle|customTitle|summary)":"${CH}*"`], 10_000),
    // A prompt is a string, or an array that opens with a text block (the Agent SDK's form).
    grepFile(file, [String.raw`"role":"user","content":(\[\{"type":"text","text":)?"${CH}{0,240}`], 20),
  ]);
  const got = {};
  for (const m of heads) {
    const t = m.match(/^\{"type":"[a-z-]+","(aiTitle|customTitle|summary)":"(.*)"$/);
    if (t) got[t[1]] = unescape(t[2]);
  }
  return headline(got.aiTitle || chosenTitle(got.customTitle, cwd) || got.summary, said.map((/** @type {string} */ m) => m.replace(/^"role":"user","content":(\[\{"type":"text","text":)?"/, "")));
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
  const said = await grepFile(file, [String.raw`"role":"user","content":\[\{"type":"input_text","text":"${CH}{0,240}`], 20);
  return headline(null, said.map((/** @type {string} */ m) => m.replace(/^.*?"text":"/, "")));
}

// kumi: omp names a working folder's sessions folder after its path from the home folder
// (`-dev-api`, `-` for the home folder itself), or, outside it, pi's way (`--private-tmp--`).
/** @param {string} cwd */
function ompSlug(cwd) {
  const h = home().replace(/\/+$/, "");
  if (cwd === h || cwd.startsWith(`${h}/`)) return `-${cwd.slice(h.length + 1).replace(/[/\\:]/g, "-")}`;
  return `--${cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

// kumi: `ps -o etime=` (`[[dd-]hh:]mm:ss`, GNU and BSD alike; `etimes` is GNU's only) in seconds.
/** @param {string} text */
function etimeSeconds(text) {
  const m = String(text ?? "").trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return null;
  return ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3])) * 60 + Number(m[4]);
}

// kumi: the `YYYY-MM-DDTHH-MM-SS` stamp pi-like tools open a transcript name with, as digits.
/** @param {string} path */
function nameStamp(path) {
  const m = basename(path).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  return m ? m.slice(1).join("") : "";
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

// The id of the session a local agent terminal runs, or null. `alone`: no other agent of this
// tool works in its folder (the pi-like fallback can't tell two apart).
/** @param {any} a @param {string} tool @param {any} fg @param {any} h @param {any} alone */
async function sessionId(a, tool, fg, h, alone) {
  let id = resumedId((fg.argv ?? []).map(String));
  // A launcher shell may be in front: the files below name the agent's own pid.
  const pid = fg.pid ? await agentPid(fg.pid, [tool, a.app, a.program?.key], readTextFile) : null;
  if (tool === "pi" && pid) {
    const c = await readJson(`${home()}/.cache/herdr-roundup/context/pi/${a.address}.json`);
    if (c?.pid === pid && UUID.test(String(c.session ?? ""))) id = String(c.session).match(UUID)[0];
  } else if (tool === "claude" && pid) {
    const s = await readJson(`${h.claude}/sessions/${pid}.json`);
    if (UUID.test(String(s?.sessionId ?? ""))) id = String(s.sessionId).match(UUID)[0];
  }
  if (!id && alone && PI_LIKE.includes(tool)) id = await newestPiLike(tool, fg, h);
  return id;
}

// One terminal's title. `memo` keeps, per terminal, the session last seen: its key (tool and id),
// file, title and when it was read; the file is looked for once per session.
/**
 * @param {import("herdr").AgentInfo} a
 * @param {any} fg
 * @param {Record<string, string>} h
 * @param {Record<string, any>} memo
 * @param {boolean} alone
 */
async function titleOf(a, fg, h, memo, alone) {
  const tool = harnessOf(a);
  if (!tool || !fg) return null;
  const id = await sessionId(a, tool, fg, h, alone);
  if (!id) return null;
  const key = `${tool}:${id}`;
  let m = memo[a.address];
  if (m?.key !== key) m = memo[a.address] = { key, file: null, title: null, at: 0 };
  if (m.title && Date.now() - m.at < REREAD_MS) return m.title;
  m.file ??= await sessionFile(tool, id, h);
  if (!m.file) return null;
  let title = null;
  if (tool === "claude") title = await claudeTitle(m.file, fg.cwd ?? null);
  else if (tool === "codex") title = await codexTitle(m.file, id, h);
  else title = await piTitle(m.file);
  m.title = title;
  m.at = Date.now();
  return title;
}

/** `{ terminal address: title }` for this machine's agents whose session is known and says
 *  something. `memo` is the caller's, kept between looks.
 *  @param {Record<string, any>} memo @returns {Promise<Record<string, string>>} */
export async function lookSessions(memo) {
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
    const title = await titleOf(a, fgs[i], h, memo, count[folder(a, i)] === 1).catch(() => null);
    if (title) out[a.address] = title;
  }));
  const here = new Set(local.map((a) => a.address));
  for (const k of Object.keys(memo)) if (!here.has(k)) delete memo[k];
  return out;
}
