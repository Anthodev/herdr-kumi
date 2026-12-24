// kumi: opens a sub-agent's conversation in kumi-subagent's floating window.
// Shared between kumi-spaces and kumi-agents (synced via scripts/sync-eva.sh).
import { openOverlay, panes, run, shared } from "herdr";
import { modLive } from "./mod-switches.js";

/** What a click on such a row does, for its tooltip. */
export const subagentHint = () => (modLive(shared, "subagent") ? "click to view conversation" : "click to go to its agent");

/** The agent a sub-agent belongs to, peeked when no pane shows it: `root` is its terminal, however deep the sub-agent
 *  is; `parent` can be another sub-agent, which has none. @param {any} k */
function goToAgent(k) {
  const terminal = k.root ?? k.parent;
  run(panes().some((p) => p.terminal === terminal) ? "pane.focus" : "terminal.peek", { terminal });
}

/** Its transcript, or with Sub-agent transcripts off its agent. @param {any} k sub-agent row (proc/session/pi kid) @param {string} name @param {string | null} [status] */
export function openSubagent(k, name, status = null) {
  if (!modLive(shared, "subagent")) {
    goToAgent(k);
    return;
  }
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
