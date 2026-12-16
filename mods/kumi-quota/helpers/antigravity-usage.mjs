// Asks pi-antigravity-acp-provider's agy ACP server for `/usage` and prints
// {"usage": "<agy's markdown reply>"}. agy answers that command itself: no model turn,
// no quota spent. agy authenticates from its own token file; this script reads none.
// Mirrors the provider's fetchQuota (runtime.ts): its server, GEMINI_HOME, file-backed
// credentials and utility cwd, then removes the throwaway conversation agy saved.
// argv: <server> <gemini home> <cwd>. Exit: 0 = printed, 1 = failed or 30 s timeout.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const [server, geminiHome, cwd] = process.argv.slice(2);
const env = { ...process.env, GEMINI_HOME: geminiHome, AGY_ACP_FORCE_FILE_STORAGE: "1" };
delete env.GEMINI_API_KEY;
const child = spawn(server, process.platform === "linux" ? ["--uid="] : [], { env, cwd, stdio: ["pipe", "pipe", "ignore"] });
let buf = "";
let text = "";
let sessionId = null;
let result = 1;

const send = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ends with the server: its conversation files go only once it has exited.
function finish(code) {
  clearTimeout(timer);
  result = code;
  if (code === 0) process.stdout.write(JSON.stringify({ usage: text }) + "\n");
  child.kill();
}

function onMessage(m) {
  // Requests from the agent (permissions, files): refuse them all.
  if (m.method && m.id != null) return send({ id: m.id, error: { code: -32601, message: "not supported" } });
  if (m.method === "session/update") {
    const u = m.params?.update;
    if (u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") text += u.content.text;
    return;
  }
  if (m.error) return finish(1);
  if (m.id === 1) return send({ id: 2, method: "session/new", params: { cwd, mcpServers: [] } });
  if (m.id === 2) {
    sessionId = m.result?.sessionId ?? null;
    return send({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text: "/usage" }] } });
  }
  if (m.id === 3) finish(text ? 0 : 1);
}

child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    try {
      onMessage(JSON.parse(line));
    } catch {
      // not JSON: skip
    }
  }
});
child.on("error", () => process.exit(1));
child.on("exit", () => {
  if (sessionId && SESSION_ID.test(sessionId)) {
    for (const ext of [".db", ".db-shm", ".db-wal", ".meta"]) {
      rmSync(join(geminiHome, "antigravity-acp", "conversations", sessionId + ext), { force: true });
    }
  }
  process.exit(result);
});
const timer = setTimeout(() => finish(1), 30 * 1000);
send({ id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } });
