// pi: its own number from its extension (`agent-integrations.sh install pi`), else the rounded one
// on its footer on screen.
//
// - The extension (integrations/pi-context.js) runs in pi's own process and writes
//   ~/.cache/herdr-roundup/context/pi/<t>.json with ctx.getContextUsage() (tokens, contextWindow,
//   percent unrounded), the session and the model. It counts only if its pid is pi's own
//   process: the terminal's foreground, or the pi child of a launcher shell above it. pi's
//   `tokens` is its last answer's usage plus an estimate of what came
//   after it: pi's own number, the one its footer shows, so exact here. Right after a compaction it
//   is unknown until the next answer: no meter then.
// - Without it, pi's footer: its stats line ends in `8.6%/66k (auto)` (percent with one decimal of
//   the window, which is rounded: formatTokens), `?/66k` while unknown, before the model on the
//   right. Only that line counts, directly below the footer's folder line, among the last lines of
//   the screen: never numbers from the conversation. No tokens are worked back from it, and no
//   model (the right side is cut to the width without a mark). While a dialog covers the footer
//   the last reading of the same process stands, with its time.
//
// pi's session files are not used: nothing ties them safely to the terminal (pi appends with
// appendFileSync, so lsof doesn't see them open).

import { NO_ANSWER, foreground, observeTerminalFile, normalizedReading } from "../locate.js";
import { NO_READING } from "../tail.js";

// kumi: only the fish launcher needs a walk. Cap total proc reads, not just depth:
// an interactive shell can have many children and the reader shares its queue with other panes.
const PROC_READS = 16;

async function procStat(io, pid) {
  const stat = await io.readText(`/proc/${pid}/stat`);
  if (!stat?.startsWith(`${pid} (`)) return null;
  // comm may itself contain spaces and closing parentheses. After it, these are fields 3–22.
  const end = stat.lastIndexOf(")");
  if (end < 0) return null;
  const fields = stat.slice(end + 2).trim().split(/\s+/);
  const [state, parent, group, session, , foreground] = fields;
  const start = fields[19];
  if (!/^\d+$/.test(start ?? "")) return null;
  return { pid, comm: stat.slice(String(pid).length + 2, end), state, parent: Number(parent),
    group: Number(group), session: Number(session), foreground: Number(foreground), start };
}

const inForeground = (p) => p.state !== "Z" && p.state !== "X" && p.state !== "x"
  && (p.foreground <= 0 || p.foreground === p.group);

async function matchesTerminal(io, pid, terminal) {
  const env = await io.env(pid);
  return !env?.HC_TERMINAL_ID || env.HC_TERMINAL_ID === terminal;
}

// Return the process chain from the foreground to the Pi that owns the file/footer.
// A missing /proc (e.g. macOS) keeps the original direct-foreground check.
async function piChain(io, pid, terminal) {
  const root = await procStat(io, pid);
  if (root && !inForeground(root)) return null;
  const ownTerminal = await matchesTerminal(io, pid, terminal);
  if (!ownTerminal) return null;
  if (!root) return [];
  if (root.comm !== "fish") return [root];

  // fish -ic 'command pi; exec fish -i' leads the group; Pi is its child, possibly via one wrapper.
  // Search breadth first, and do not descend into children in a different group or session.
  let left = PROC_READS - 1;
  let level = [[root]];
  for (let depth = 1; depth <= 2 && left > 0; depth++) {
    const next = [];
    for (const chain of level) {
      if (left <= 0) break;
      const parent = chain.at(-1);
      left--;
      const children = await io.readText(`/proc/${parent.pid}/task/${parent.pid}/children`);
      for (const [id] of (children ?? "").matchAll(/\b[1-9]\d*\b/g)) {
        if (left <= 0) break;
        left--;
        const child = await procStat(io, Number(id));
        if (!child || child.parent !== parent.pid || child.group !== root.group || child.session !== root.session || !inForeground(child)) continue;
        const path = [...chain, child];
        if (child.comm !== "pi") { next.push(path); continue; }
        const sameTerminal = await matchesTerminal(io, child.pid, terminal);
        if (sameTerminal) return path;
      }
    }
    level = next;
  }
  return null;
}

function sameProcess(previous, current) {
  return current && inForeground(current) && previous.start === current.start && previous.comm === current.comm
    && previous.parent === current.parent && previous.group === current.group && previous.session === current.session;
}

// pi's formatTokens back to a number: "940", "9.4k", "66k", "1.2M", "10M".
export function footerTokens(s) {
  const m = /^([0-9]+(?:\.[0-9])?)([kM]?)$/.exec(s ?? "");
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * ({ k: 1e3, M: 1e6 }[m[2]] ?? 1));
}

// The stats line: optional usage items (↑in ↓out Rread Wwrite CHhit% $cost), then the context
// item, then " • xp" maybe, then the model after two spaces or more, or nothing (no room).
const ITEM = String.raw`(?:[↑↓RW][0-9]+(?:\.[0-9])?[kM]?|CH[0-9]+\.[0-9]%|\$[0-9]+\.[0-9]{3}(?: \(sub\))?)`;
const STATS = new RegExp(String.raw`^\s*(?:${ITEM} )*(\?|[0-9]+\.[0-9]%)\/([0-9]+(?:\.[0-9])?[kM]?)(?: \(auto\))?(?: • xp)?(?: {2,}\S.*)?\s*$`);
// The folder line above it: the cwd, ~ for the home, maybe cut with "...".
const FOLDER = /^\s*(?:~|\/)\S*/;
const LAST = 4; // the footer's lines are the screen's last: folder, stats, maybe extension statuses

// → { percent, window } (percent null for `?`), or null: no footer of pi's form at the end.
export function parseFooter(screen) {
  if (typeof screen !== "string") return null;
  const lines = screen.split("\n").map((l) => l.replace(/\s+$/, "")).filter(Boolean).slice(-LAST);
  for (let i = lines.length - 1; i >= 1; i--) {
    const m = STATS.exec(lines[i]);
    if (!m || !FOLDER.test(lines[i - 1])) continue;
    const window = footerTokens(m[2]);
    if (!window) return null;
    const percent = m[1] === "?" ? null : parseFloat(m[1]);
    return { percent: Number.isFinite(percent) ? percent : null, window };
  }
  return null;
}

export default {
  id: "pi",
  matches: ["pi"],
  // The extension's file decides alone (read whole, its stat taken first): without a number it
  // stays so until the file changes.
  keepsNoReading: true,

  async locate(agent, io, memo = {}) {
    const fg = await foreground(io, agent.terminal);
    if (!fg || fg === NO_ANSWER) return fg;
    const chain = await piChain(io, fg.pid, agent.terminal);
    if (!chain) return null;
    const pid = chain.at(-1)?.pid ?? fg.pid;
    const processKey = chain.length ? chain.map((p) => `${p.pid}:${p.start}`).join("/") : String(pid);
    const base = { id: "pi", terminal: agent.terminal, pid, foregroundPid: fg.pid, chain, processKey };
    const ext = await observeTerminalFile(io, "pi", agent.terminal, pid);
    if (ext.file) {
      memo.footer = null;
      return { ...base, session: ext.file.session ?? null, file: ext.file, how: "extension", files: [ext.path], observed: { [ext.path]: ext.stat } };
    }
    const screen = await io.screen(agent.terminal);
    if (screen === null) return NO_ANSWER; // hc gave no screen: nothing known, the reading stands
    const footer = parseFooter(screen);
    if (!footer) {
      // Covered (a dialog, a selector) or not drawn yet: a reading of this process stands; none
      // of another process (pi restarted in the terminal) or of none at all.
      return memo.footer?.processKey === processKey ? NO_ANSWER : null;
    }
    // The time the footer first showed this value (of this process): an unchanged footer gives the
    // same reading, so the header isn't drawn again on every look.
    const seen = memo.footer;
    const same = seen && seen.processKey === processKey && seen.percent === footer.percent && seen.window === footer.window;
    if (!same) memo.footer = { processKey, percent: footer.percent, window: footer.window, at: io.now() };
    return { ...base, footer, at: memo.footer.at, how: "screen", files: [], fresh: true };
  },

  // The fish PID may not change when Pi exits or is replaced. Recheck just the located chain,
  // not the walk, after reading the file/screen. Start times detect PID reuse during a look.
  async stillSame(source, _fg, io) {
    const live = await Promise.all(source.chain.map((p) => procStat(io, p.pid)));
    return source.chain.every((p, i) => sameProcess(p, live[i]));
  },

  // Before its first answer pi counts 0 (`0.0%`): its system prompt isn't in that number, so it
  // is no reading (an agent just started shows nothing, R5).
  async read(source) {
    if (source.how === "extension") {
      const r = normalizedReading(source.file, "extension");
      return r && (r.used ?? r.percent) > 0 ? r : NO_READING;
    }
    const f = source.footer;
    if (!f || !(f.percent > 0)) return NO_READING; // `?`: unknown until pi's next answer; 0: none yet
    return { used: null, window: f.window, percent: f.percent, model: null, at: source.at, source: "screen", exact: false, windowRounded: true };
  },
};
