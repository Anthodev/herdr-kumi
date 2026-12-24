// kumi: parses sub-agent JSONL transcripts from Pi v3 sessions, @tintinweb/pi-subagents `.output`
// files, Claude Code sub-agents, and OMP sub-agents into one flat list of conversation entries.
// Pure JS (no Herdr imports) so tests run in Node and mods/kumi-subagent imports a synced copy.

const MAX_ARGS = 2400;
const MAX_OUTPUT = 4000;
const MAX_TEXT = 16000;
const HINT_KEYS = ["path", "file_path", "filePath", "command", "cmd", "pattern", "query", "url", "description", "prompt", "name", "id", "target"];

/** @param {string} s @param {number} max */
export function clipText(s, max) {
  const clean = String(s ?? "").replace(/\r\n?/g, "\n").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}\n… (${clean.length - max} chars omitted)`;
}

/** @param {string} s */
function oneLine(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

/** Short single-line hint for a tool call from its arguments object.
 *  @param {string} _name @param {any} args */
export function toolHint(_name, args) {
  if (typeof args === "string") return oneLine(args).slice(0, 96);
  if (!args || typeof args !== "object") return "";
  for (const k of HINT_KEYS) {
    const v = args[k];
    if (typeof v === "string" && v.trim()) return oneLine(v).slice(0, 96);
  }
  for (const v of Object.values(args)) {
    if (typeof v === "string" && v.trim()) return oneLine(v).slice(0, 96);
  }
  return "";
}

/** @param {any} args */
export function formatArgs(args) {
  if (args == null) return "";
  if (typeof args === "string") return clipText(args, MAX_ARGS);
  try { return clipText(JSON.stringify(args, null, 2), MAX_ARGS); } catch { return clipText(String(args), MAX_ARGS); }
}

/** When a tool call was made. Pi stamps a message when it starts and gives its duration; the record's
 *  own time comes later in a pi-subagents `.output`, written once the whole turn is over.
 *  @param {any} msg @param {string | null} timestamp */
function callTime(msg, timestamp) {
  if (!Number.isFinite(msg.timestamp)) return timestamp;
  const span = Number.isFinite(msg.durationMs) ? msg.durationMs : 0;
  const date = new Date(msg.role === "toolResult" ? msg.timestamp - span : msg.timestamp + span);
  return Number.isNaN(date.getTime()) ? timestamp : date.toISOString();
}

/** A time of day, `14:05`, in the person's time zone; dashes when it is unknown.
 *  @param {string | null | undefined} timestamp */
export function clockTime(timestamp) {
  const date = new Date(timestamp ?? NaN);
  if (Number.isNaN(date.getTime())) return "--:--";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Extract plain text from a string or an array of content blocks.
 *  @param {any} content */
function blocksText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const b of content) {
    if (typeof b === "string") parts.push(b);
    else if (b?.type === "text" && typeof b.text === "string") parts.push(b.text);
  }
  return parts.join("\n");
}

/** @param {string} line */
function parseJson(line) {
  if (!line || !line.startsWith("{")) return null;
  try { return JSON.parse(line); } catch { return null; }
}

/** @param {any} state @param {any} entry */
function pushEntry(state, entry) {
  entry.index = state.entries.length;
  state.entries.push(entry);
  return entry;
}

/** @param {any} state @param {string | undefined} id @param {string} name @param {any} args @param {string | null} timestamp */
function addToolCall(state, id, name, args, timestamp) {
  const entry = pushEntry(state, {
    kind: "tool",
    callId: id || null,
    name: name || "tool",
    hint: toolHint(name || "", args),
    args: formatArgs(args),
    output: "",
    isError: false,
    done: false,
    timestamp,
  });
  if (entry.callId) state.tools.set(entry.callId, entry);
}

/** @param {any} state @param {string | undefined} id @param {string} output @param {boolean} isError @param {string | null} toolName @param {string | null} timestamp */
function applyToolResult(state, id, output, isError, toolName, timestamp) {
  const existing = id ? state.tools.get(id) : null;
  const text = clipText(output, MAX_OUTPUT);
  if (existing) {
    existing.output = text;
    existing.isError = Boolean(isError);
    existing.done = true;
    return;
  }
  pushEntry(state, {
    kind: "tool",
    callId: id || null,
    name: toolName || "tool",
    hint: "",
    args: "",
    output: text,
    isError: Boolean(isError),
    done: true,
    timestamp,
  });
}

/** @param {any} state @param {any} msg @param {string | null} timestamp */
function handleUserMessage(state, msg, timestamp) {
  if (Array.isArray(msg.content)) {
    const textParts = [];
    for (const b of msg.content) {
      if (b?.type === "tool_result") {
        applyToolResult(state, b.tool_use_id, blocksText(b.content), Boolean(b.is_error), null, timestamp);
      } else if (b?.type === "text" && typeof b.text === "string") {
        textParts.push(b.text);
      }
    }
    const text = clipText(textParts.join("\n"), MAX_TEXT);
    if (text) pushEntry(state, { kind: "user", text, timestamp });
    return;
  }
  const text = clipText(blocksText(msg.content), MAX_TEXT);
  if (text) pushEntry(state, { kind: "user", text, timestamp });
}

/** @param {any} state @param {any} msg @param {string | null} timestamp */
function handleAssistantMessage(state, msg, timestamp) {
  if (typeof msg.model === "string" && msg.model && msg.model !== "<synthetic>") state.model = msg.model;
  if (typeof msg.content === "string") {
    const text = clipText(msg.content, MAX_TEXT);
    if (text) pushEntry(state, { kind: "assistant", text, timestamp });
  } else if (Array.isArray(msg.content)) {
    for (const b of msg.content) {
      if (!b || typeof b !== "object") continue;
      if (b.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim()) {
        pushEntry(state, { kind: "thinking", text: clipText(b.thinking, MAX_TEXT), timestamp });
      } else if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
        pushEntry(state, { kind: "assistant", text: clipText(b.text, MAX_TEXT), timestamp });
      } else if (b.type === "toolCall" || b.type === "tool_use") {
        addToolCall(state, b.id, b.name, b.arguments ?? b.input, callTime(msg, timestamp));
      }
    }
  }
  if ((msg.stopReason === "error" || msg.stop_reason === "error") && typeof msg.errorMessage === "string" && msg.errorMessage.trim()) {
    pushEntry(state, { kind: "error", text: clipText(msg.errorMessage, MAX_OUTPUT), timestamp });
  }
}

/** @param {any} state @param {any} j */
function applyMeta(state, j) {
  if (j.type === "session") {
    if (typeof j.cwd === "string" && j.cwd) state.cwd = j.cwd;
    if (typeof j.timestamp === "string" && j.timestamp) state.startedAt = j.timestamp;
    return true;
  }
  if (j.type === "model_change") {
    if (typeof j.model === "string" && j.model) state.model = j.model;
    else if (typeof j.modelId === "string" && j.modelId) state.model = j.provider ? `${j.provider}/${j.modelId}` : j.modelId;
    return true;
  }
  if (j.type === "session_info" || j.type === "title" || j.type === "title_change") {
    const title = j.name ?? j.title;
    if (typeof title === "string" && title) state.sessionName = title;
    return true;
  }
  return false;
}

/** @param {any} state @param {any} j */
function applyRecord(state, j) {
  if (applyMeta(state, j)) return;
  if (typeof j.cwd === "string" && j.cwd && !state.cwd) state.cwd = j.cwd;
  const ts = typeof j.timestamp === "string" ? j.timestamp : null;
  if (j.type === "message" || j.type === "user" || j.type === "assistant" || j.type === "toolResult") {
    const msg = j.message;
    if (!msg || typeof msg !== "object") return;
    if (msg.role === "user") handleUserMessage(state, msg, ts);
    else if (msg.role === "assistant") handleAssistantMessage(state, msg, ts);
    else if (msg.role === "toolResult") {
      applyToolResult(state, msg.toolCallId, blocksText(msg.content), Boolean(msg.isError), msg.toolName || null, callTime(msg, ts));
    }
  }
}

/** Parse a JSONL transcript from Pi, pi-subagents `.output`, Claude Code, or OMP.
 *  @param {string | null} text
 *  @param {{ truncated?: boolean }} [opts] */
export function parseTranscript(text, opts = {}) {
  const state = { model: null, cwd: null, sessionName: null, startedAt: null, entries: [], tools: new Map(), truncated: Boolean(opts.truncated) };
  if (!text) return { model: null, cwd: null, sessionName: null, startedAt: null, entries: [], truncated: state.truncated };
  const lines = text.split("\n");
  if (opts.truncated && lines.length > 0 && !parseJson(lines[0])) lines.shift();
  for (const line of lines) {
    const j = parseJson(line);
    if (j) applyRecord(state, j);
  }
  return {
    model: state.model,
    cwd: state.cwd,
    sessionName: state.sessionName,
    startedAt: state.startedAt,
    entries: state.entries,
    truncated: state.truncated,
  };
}

/** @param {{ timestamp?: number | null, mtime?: number | null }} c */
function candidateTime(c) {
  if (Number.isFinite(c.timestamp)) return Number(c.timestamp);
  if (Number.isFinite(c.mtime)) return Number(c.mtime);
  return null;
}

/** Match a `pi-jar` child process to its `/tmp/pi-jar-{scout,fork}-<id>/<session>.jsonl` file.
 *  Prefers candidates whose cwd matches the child's cwd or worktree, then picks the one whose
 *  session header timestamp (or mtime) is closest to `proc.startMs` (within 60s).
 *  @param {{ path: string, cwd?: string | null, timestamp?: number | null, mtime?: number | null }[]} candidates
 *  @param {{ cwd?: string | null, worktree?: string | null, startMs?: number | null }} proc */
export function matchPiJarFile(candidates, proc) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const cwds = new Set([proc?.cwd, proc?.worktree].filter((c) => typeof c === "string" && c));
  const byCwd = cwds.size > 0 ? candidates.filter((c) => c.cwd && cwds.has(c.cwd)) : [];
  const pool = byCwd.length > 0 ? byCwd : candidates;
  if (pool.length === 1 && (byCwd.length > 0 || !proc?.startMs)) return pool[0].path;
  const start = Number.isFinite(proc?.startMs) ? Number(proc.startMs) : null;
  if (start === null) return [...pool].sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))[0]?.path ?? null;
  let best = null;
  let bestDiff = Infinity;
  for (const c of pool) {
    const t = candidateTime(c);
    if (t === null) continue;
    const diff = Math.abs(t - start);
    if (diff < bestDiff && diff <= 60_000) { bestDiff = diff; best = c; }
  }
  return best?.path ?? null;
}
