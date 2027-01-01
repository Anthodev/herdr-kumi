import assert from "node:assert/strict";
import { test } from "node:test";
import { clipText, clockTime, matchPiJarFile, parseTranscript, toolHint } from "../lib/subagent-transcript.js";

const jsonl = (...records) => records.map((r) => JSON.stringify(r)).join("\n") + "\n";

test("parses a Pi v3 session transcript with thinking, toolCall/toolResult pairing, and errors", () => {
  const text = jsonl(
    { type: "session", version: 3, cwd: "/proj/app", timestamp: "2026-04-01T10:00:00.000Z" },
    { type: "model_change", provider: "anthropic", modelId: "claude-sonnet-4" },
    { type: "session_info", name: "Auth Scout" },
    { type: "message", timestamp: "2026-04-01T10:00:01Z", message: { role: "user", content: [{ type: "text", text: "Check auth middleware" }] } },
    {
      type: "message",
      timestamp: "2026-04-01T10:00:02Z",
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Let me inspect src/auth.ts" },
          { type: "toolCall", id: "call_1", name: "read", arguments: { path: "src/auth.ts" } },
        ],
      },
    },
    {
      type: "message",
      timestamp: "2026-04-01T10:00:03Z",
      message: {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "read",
        content: [{ type: "text", text: "export function verify() {}" }],
        isError: false,
      },
    },
    {
      type: "message",
      timestamp: "2026-04-01T10:00:04Z",
      message: {
        role: "assistant",
        model: "claude-opus-4",
        content: [{ type: "text", text: "Auth looks clean." }],
        stopReason: "error",
        errorMessage: "rate limit hit",
      },
    },
  );
  const parsed = parseTranscript(text);
  assert.equal(parsed.cwd, "/proj/app");
  assert.equal(parsed.model, "claude-opus-4");
  assert.equal(parsed.sessionName, "Auth Scout");
  assert.equal(parsed.startedAt, "2026-04-01T10:00:00.000Z");
  assert.deepEqual(parsed.entries.map((e) => e.kind), ["user", "thinking", "tool", "assistant", "error"]);
  assert.equal(parsed.entries[0].text, "Check auth middleware");
  assert.equal(parsed.entries[2].name, "read");
  assert.equal(parsed.entries[2].hint, "src/auth.ts");
  assert.equal(parsed.entries[2].done, true);
  assert.equal(parsed.entries[2].isError, false);
  assert.equal(parsed.entries[2].output, "export function verify() {}");
  assert.equal(parsed.entries[4].text, "rate limit hit");
});

test("parses @tintinweb/pi-subagents .output streams (bare user/assistant/toolResult records)", () => {
  const text = jsonl(
    { type: "user", message: { role: "user", content: "List files" } },
    { type: "assistant", message: { role: "assistant", model: "gemini-3", content: [{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls -la" } }] } },
    { type: "toolResult", message: { role: "toolResult", toolCallId: "c1", toolName: "bash", content: [{ type: "text", text: "README.md" }], isError: true } },
    { type: "assistant", message: { role: "assistant", content: "Done." } },
  );
  const parsed = parseTranscript(text);
  assert.equal(parsed.model, "gemini-3");
  assert.deepEqual(parsed.entries.map((e) => e.kind), ["user", "tool", "assistant"]);
  assert.equal(parsed.entries[1].hint, "ls -la");
  assert.equal(parsed.entries[1].isError, true);
  assert.equal(parsed.entries[1].output, "README.md");
});

test("parses Claude Code sub-agent transcripts (tool_use + tool_result in user content)", () => {
  const text = jsonl(
    { type: "user", cwd: "/repo", timestamp: "2026-04-01T11:00:00Z", message: { role: "user", content: "Find routes" } },
    {
      type: "assistant",
      timestamp: "2026-04-01T11:00:01Z",
      message: {
        role: "assistant",
        model: "claude-sonnet-4-6",
        content: [{ type: "tool_use", id: "tu_1", name: "Grep", input: { pattern: "router\\." } }],
      },
    },
    {
      type: "user",
      timestamp: "2026-04-01T11:00:02Z",
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "tu_1", content: "src/app.ts:12", is_error: false }],
      },
    },
    {
      type: "assistant",
      timestamp: "2026-04-01T11:00:03Z",
      message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text: "Found 1 route." }] },
    },
  );
  const parsed = parseTranscript(text);
  assert.equal(parsed.cwd, "/repo");
  assert.equal(parsed.model, "claude-sonnet-4-6");
  assert.deepEqual(parsed.entries.map((e) => e.kind), ["user", "tool", "assistant"]);
  assert.equal(parsed.entries[1].name, "Grep");
  assert.equal(parsed.entries[1].hint, "router\\.");
  assert.equal(parsed.entries[1].done, true);
  assert.equal(parsed.entries[1].output, "src/app.ts:12");
});

test("times a tool call when it was made, not when its turn was written", () => {
  const start = Date.parse("2026-04-01T11:00:00Z"), written = "2026-04-01T11:09:00.000Z";
  const call = { role: "assistant", timestamp: start, durationMs: 2000, content: [{ type: "toolCall", id: "c1", name: "bash", arguments: {} }] };
  const result = { role: "toolResult", toolCallId: "c1", toolName: "bash", timestamp: start + 65_000, durationMs: 60_000, content: "ok" };
  const timeOf = (...messages) => parseTranscript(jsonl(...messages.map(message => ({ type: message.role, timestamp: written, message })))).entries[0].timestamp;
  assert.equal(timeOf(call, result), "2026-04-01T11:00:02.000Z");
  assert.equal(timeOf(result), "2026-04-01T11:00:05.000Z", "a call cut from the tail is timed from its result");
  assert.equal(timeOf({ ...call, timestamp: undefined }), written);
  assert.equal(timeOf({ ...call, timestamp: 1e20 }), written);
});

test("shows a time of day in the local time zone, dashes when unknown", () => {
  assert.equal(clockTime(new Date(2026, 3, 1, 9, 5, 59).toISOString()), "09:05");
  for (const unknown of [null, undefined, "", "soon"]) assert.equal(clockTime(unknown), "--:--");
});

test("parses OMP transcripts and handles truncated leading line and malformed JSON", () => {
  const partial = '{"type":"broken\n' + jsonl(
    { type: "title_change", title: "OMP Scout" },
    { type: "model_change", model: "openai/gpt-5" },
    { type: "message", message: { role: "assistant", content: [{ type: "text", text: "Hello from OMP" }] } },
  );
  const parsed = parseTranscript(partial, { truncated: true });
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.sessionName, "OMP Scout");
  assert.equal(parsed.model, "openai/gpt-5");
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].text, "Hello from OMP");
});

test("clips long text and extracts tool hints", () => {
  assert.equal(clipText("a".repeat(20), 10), `${"a".repeat(10)}\n… (10 chars omitted)`);
  assert.equal(toolHint("read", { file_path: "  src/a.js  " }), "src/a.js");
  assert.equal(toolHint("custom", { other: "hello\nworld" }), "hello world");
});

test("matches pi-jar child processes to their /tmp session file by cwd/worktree and start time", () => {
  const candidates = [
    { path: "/tmp/pi-jar-scout-1/a.jsonl", cwd: "/other", timestamp: 100_000, mtime: 100_000 },
    { path: "/tmp/pi-jar-scout-2/b.jsonl", cwd: "/repo", timestamp: 102_000, mtime: 102_000 },
    { path: "/tmp/pi-jar-fork-3/c.jsonl", cwd: "/repo", timestamp: 200_000, mtime: 200_000 },
  ];
  assert.equal(matchPiJarFile(candidates, { cwd: "/repo", startMs: 101_000 }), "/tmp/pi-jar-scout-2/b.jsonl");
  assert.equal(matchPiJarFile(candidates, { cwd: "/unmatched", worktree: "/other", startMs: 99_500 }), "/tmp/pi-jar-scout-1/a.jsonl");
  assert.equal(matchPiJarFile(candidates, { cwd: "/repo", startMs: 500_000 }), null);
  assert.equal(matchPiJarFile([], { cwd: "/repo", startMs: 100_000 }), null);
});

test("pi-jar fallback requires one plausible file, with matching folder and start time", () => {
  const proc = { cwd: "/repo", startMs: 100_000 };
  const first = { path: "one", cwd: "/repo", timestamp: 101_000 };
  const second = { ...first, path: "two", timestamp: 105_000 };
  assert.equal(matchPiJarFile([first, second], proc), null, "not even the closer of two");
  assert.equal(matchPiJarFile([first], { ...proc, cwd: "/wrong" }), null);
  assert.equal(matchPiJarFile([first], { cwd: "/repo" }), null);
  assert.equal(matchPiJarFile([first], { ...proc, startMs: 190_000 }), null);
  assert.equal(matchPiJarFile([{ ...first, timestamp: null }], proc), null);
  assert.equal(matchPiJarFile([{ ...first, timestamp: null, mtime: 102_000 }], proc), "one");
});
