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

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
// One JSON string character: anything but a quote or backslash, or an escape pair (grep -E).
const CH = String.raw`([^"\\]|\\.)`;
const PI_LIKE = ["omo", "omp", "pi"];
const TOOLS = ["claude", "codex", ...PI_LIKE];
// A known session's title is read again after this long (pi's /name, Claude's ai-title).
const REREAD_MS = 30_000;

const expand = (p) => (p === "~" || p.startsWith("~/") ? home() + p.slice(1) : p);
const basename = (p) => p.replace(/\/+$/, "").replace(/^.*\//, "") || p;
const readJson = async (path) => {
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
  const at = (name, fallback) => expand(cfg[name] ?? fallback).replace(/\/+$/, "");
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
function harnessOf(a) {
  if (a.app === "claude-code") return "claude";
  for (const k of [a.program?.key, a.app]) if (TOOLS.includes(k)) return k;
  return null;
}

// The session id a command line resumes (file names carry the id).
function resumedId(argv) {
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    const eq = a.match(/^--(resume|session-id|session)=(.+)$/);
    if (eq && UUID.test(eq[2])) return eq[2].match(UUID)[0];
    if (["--resume", "-r", "--session-id", "--session", "resume"].includes(a) && UUID.test(argv[i + 1] ?? "")) return String(argv[i + 1]).match(UUID)[0];
  }
  return null;
}

function unescape(s) {
  try { return JSON.parse(`"${s}"`); } catch { /* a cut escape: by hand */ }
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, (_, c) => ({ n: "\n", t: "\t", r: "" })[c] ?? c)
    .replace(/\\u?[0-9a-fA-F]{0,3}$/, "");
}

// What the person typed, or null for what the tool injected as a "user" message.
const SKIP = ["Another Claude session", "This session is being continued", "Stop hook feedback",
  "Caveat:", "[Request interrupted", "# AGENTS.md instructions",
  // kumi: what pi and its extensions inject, mirrored into Claude's transcript by pi-claude-bridge.
  "[Your context was compacted", "--- Current Memory ---", "[pi-lens automated", "[trail]", "[PI-JAR SUBAGENT]"];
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
function chosenTitle(custom, cwd) {
  if (!custom || !cwd) return custom || null;
  const b = basename(cwd);
  return custom === b || custom.startsWith(`${b} (`) ? null : custom;
}

// The heading: the session's own title, else its first typed prompt, shortened. Null: none yet.
function headline(title, prompts) {
  const own = title ? title.replace(GLYPHS, "").replace(/\s+/g, " ").trim() : "";
  if (own) return own;
  const kept = prompts.map((p) => cleanPrompt(unescape(p))).filter(Boolean);
  const first = kept.find((p) => !p.command) ?? kept[0];
  if (!first) return null;
  return first.command ? first.text : shortTitle(first.raw.replace(/^(\[Image[^\]]*\]\s*)+/, "")) || null;
}

// What `patterns` match in `file` (grep -E -o), from at most `max` lines.
async function grepFile(file, patterns, max) {
  const args = ["-o", "-E", "-s", "-m", String(max), ...patterns.flatMap((p) => ["-e", p]), "--", file];
  const r = await exec("grep", args).catch(() => null);
  return r ? r.stdout.split("\n").filter(Boolean) : [];
}

// The session's file, found by its id (an id is hex and dashes: safe in a -name pattern).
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
  return headline(chosenTitle(title, cwd), said.map((m) => m.replace(/^.*?"text":"/, "")));
}

// Claude Code: its ai-title, a custom title that says more than the folder, or an old summary.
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
  return headline(got.aiTitle || chosenTitle(got.customTitle, cwd) || got.summary, said.map((m) => m.replace(/^"role":"user","content":(\[\{"type":"text","text":)?"/, "")));
}

// Codex: its thread name (session_index.jsonl, the newest last), else the first prompt.
async function codexTitle(file, id, h) {
  const index = await exec("tail", ["-c", "1000000", `${h.codex}/session_index.jsonl`]).catch(() => null);
  let name = null;
  for (const line of index?.stdout.split("\n") ?? []) {
    try { const j = JSON.parse(line); if (j.id === id && j.thread_name) name = j.thread_name; } catch { /* a cut line */ }
  }
  if (name) return headline(name, []);
  const said = await grepFile(file, [String.raw`"role":"user","content":\[\{"type":"input_text","text":"${CH}{0,240}`], 20);
  return headline(null, said.map((m) => m.replace(/^.*?"text":"/, "")));
}

// pi-like, from its folder: the id of the newest transcript in `<agent dir>/sessions/<slug>/`
// (pi's slug: the folder, `/` `\` `:` as `-`, between `--`) written since the process started.
// Only while the tool itself is in front (its name, or a word of its command line): a shell left
// after it quit would otherwise get the last session run there.
async function newestPiLike(tool, fg, h) {
  const front = fg.name === tool || (fg.argv ?? []).some((w) => basename(String(w)) === tool);
  if (!front || !fg.cwd || !fg.pid) return null;
  const dir = `${h[tool]}/sessions/--${fg.cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
  const script = 'up=$(ps -o etimes= -p "$2" | tr -d " ") && [ -n "$up" ] && start=$(( $(date +%s) - up )) && ' +
    'find "$1" -maxdepth 1 -name "*.jsonl" -type f -newermt "@$start" -printf "%T@ %f\\n" 2>/dev/null | sort -rn | head -1';
  const r = await exec("sh", ["-c", script, "sh", dir, String(fg.pid)]).catch(() => null);
  return r?.stdout.match(UUID)?.[0] ?? null;
}

// The id of the session a local agent terminal runs, or null. `alone`: no other agent of this
// tool works in its folder (the pi-like fallback can't tell two apart).
async function sessionId(a, tool, fg, h, alone) {
  let id = resumedId((fg.argv ?? []).map(String));
  if (tool === "pi" && fg.pid) {
    const c = await readJson(`${home()}/.cache/herdr-roundup/context/pi/${a.address}.json`);
    if (c?.pid === fg.pid && UUID.test(String(c.session ?? ""))) id = String(c.session).match(UUID)[0];
  } else if (tool === "claude" && fg.pid) {
    const s = await readJson(`${h.claude}/sessions/${fg.pid}.json`);
    if (UUID.test(String(s?.sessionId ?? ""))) id = String(s.sessionId).match(UUID)[0];
  }
  if (!id && alone && PI_LIKE.includes(tool)) id = await newestPiLike(tool, fg, h);
  return id;
}

// One terminal's title. `memo` keeps, per terminal, the session last seen: its key (tool and id),
// file, title and when it was read; the file is looked for once per session.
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
  const folder = (a, i) => `${harnessOf(a)}\u0000${fgs[i]?.cwd ?? ""}`;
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
