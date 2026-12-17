// kumi: opens a sub-agent's conversation in kumi-subagent's floating window.
// Shared between kumi-spaces and kumi-agents (synced via scripts/sync-eva.sh).
import { openOverlay } from "herdr";

/** @param {any} k sub-agent row (proc/session/pi kid) @param {string} name @param {string | null} [status] */
export function openSubagent(k, name, status = null) {
  openOverlay({
    mod: "kumi-subagent",
    kind: "window",
    key: "kumi-subagent",
    frame: "none",
    width: 0.56,
    height: 0.72,
    props: {
      address: k.address,
      name: name || k.name || k.program?.name || k.address,
      root: k.root ?? k.parent ?? null,
      parent: k.parent ?? null,
      tool: k.tool ?? k.program?.key ?? null,
      program: k.program ?? null,
      agentType: k.agentType ?? null,
      file: k.file ?? null,
      output: k.output ?? null,
      pid: k.pid ?? null,
      worktree: k.worktree ?? null,
      status: status ?? k.status ?? "working",
    },
  });
}
