// From Herdr Roundup's roundup-spaces 0.12.0 and Orca's better-sidebar (Apache-2.0); see licenses/.
// kumi: Git enriches rows without reordering spaces.
// Prop: panes = all (default), agents, or none.
// The `helpers` option folds sub-agents by default; a fold click keeps the exception.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, HoverCard, ScrollHandle } from "gpui-base";
import { place, alpha, badge, badgeStatus, effectiveStatus, subStatus, gitWhere, changesTip, spaceAvatar, rebuilt as isRebuilt } from "./space-text.js";
import { spaces, machines, panes, terminals, agents, run, openOverlay, exec, hc, theme, settings, shared, setShared, watchFolder, window, layout, layoutOptions, checking, props, home, readTextFile } from "herdr";
import { parseStatus, parseRevParse, parseJjLog, JJ_REVS, JJ_TEMPLATE } from "./git-parse.js";
import { docValue, quicklook, fingerprint } from "./pane-map.js";
// kumi: the agents' session titles, for the pane rows and kumi-agents (shared SESSION_TITLES).
import { lookSessions } from "./session-titles.js";
import { paneGlyph, programIcon } from "./pane-glyph.js";
import { clean, paneLabel, SESSION_TITLES } from "./pane-label.js";
// kumi: where each agent works (jj bookmark or git branch, workspace or worktree), under its name.
import { lookWhere, AGENT_WHERE } from "./agent-where.js";
// kumi: a space's chosen marker (shared space.marks), apart from its name (space-mark.js).
import { SPACE_MARKS_KEY, markOf } from "./space-mark.js";
// kumi: sub-agents that are child processes of an agent, without a terminal (proc-kids.js).
import { agentPid, lookProcKids, processLook, PROC_KIDS } from "./proc-kids.js";
// kumi: sub-agents that run inside an agent's process, from their transcripts (session-kids.js).
import { kidsDir, lookPiKids, lookSessionKids, parseListing } from "./session-kids.js";
import { openSubagent } from "./subagent-open.js";
import { code, heading, monoFont, rail, sizes, treeCell, veil, withSidebarBackdrop } from "./eva.js";

// kumi: a place key (`where()`, the JSON of [machine, folder]) back to its parts. A broken one,
// which nothing here writes, reads as no place rather than throwing.
const parseKey = (/** @type {string} */ k) => {
  try { return JSON.parse(k); } catch { return [null, null]; }
};

// kumi: the pane in front, after Space Folders (jankeesvw/herdr-space-folders), where the tab in
// front takes the selection under its space: the focused pane of the shown tab of the shown space.
// Its row carries the `selected` background; the space's row keeps it only when none is listed.
/** @param {{ active: boolean }} w @param {{ tab: { active: boolean }, p: { focused: boolean } }} x */
const inFront = (w, x) => Boolean(w.active && x.tab.active && x.p.focused);

// kumi: sub-agents, after Orca's layout (better-sidebar's views/space-agents.js): terminals an
// agent started with `hc run` (their `parent` in terminals()), on tree lines under its pane row.
// One kept as a pane (`terminal.keep`) shows there only, not as a pane row of its own.
const SUB_RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const mostUrgent = (/** @type {any[]} */ sts) => sts.reduce((/** @type {string | number} */ m, /** @type {string | number} */ s) => ((SUB_RANK[s] ?? 0) > (SUB_RANK[m] ?? 0) ? s : m), null);
// Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
/** @param {any[]} all @param {any} addr @param {string[]} [lead] */
function subTree(all, addr, lead = []) {
  const kids = all.filter((/** @type {any} */ k) => k.parent === addr && k.state === "live");
  return kids.flatMap((/** @type {any} */ k, /** @type {number} */ i) => {
    const last = i === kids.length - 1;
    return [{ t: k, lines: [...lead, last ? "\u2514" : "\u251c"] }, ...subTree(all, k.address, [...lead, last ? "" : "\u2502"])];
  });
}
// kumi: a pane row's word at its end: an agent's state when it isn't idle, a shell's program, any
// other program's folder; none for a mod's pane.
/** @param {any} p @param {boolean} agent @param {string} status */
function paneSide(p, agent, status) {
  if (!p.terminal) return null;
  if (agent) return status && status !== "idle" ? WORD[status] : null;
  if (p.program?.shell) return p.program?.name;
  return p.cwd ? base(p.cwd) : null;
}
// kumi: a pane row's ink: the pane in front brightest, an agent above a shell.
/** @param {any} t @param {any} here @param {boolean} agent */
function paneInk(t, here, agent) {
  if (here) return t.foreground;
  return agent ? t.muted : t.dim;
}
// kumi: a sub-agent's name (its terminal's, its template's, its program's).
const subName = (/** @type {any} */ k) => k.name || k.template || k.program?.name || k.address;
// kumi: this machine's agents and the process each runs, for proc-kids.js. Not Claude Code's and
// omp's: their sub-agents come from their transcripts (session-kids.js), and a child process
// under their own name is a helper (omp's JS worker).
const INSIDE = new Set(["claude", "claude-code", "omp"]);
// The pid is the agent's own (agentPid), not its launcher shell's; the foreground comes from
// terminals(), else `hc get`.
/** @param {(a: import("herdr").AgentInfo) => boolean} keep */
async function localAgents(keep, look) {
  const byAddress = new Map((terminals() ?? []).map((k) => [k.address, k]));
  const found = await Promise.all(agents().filter((a) => !a.address.includes("/") && keep(a)).map((a) => localAgent(a, byAddress.get(a.address), { look })));
  return found.filter(Boolean);
}
/** @param {import("herdr").AgentInfo} a @param {ReturnType<typeof terminals>[number]} [k] */
async function localAgent(a, k, { read = readTextFile, runHc = hc, look = null } = {}) {
  const fg = k?.foreground?.pid ? k.foreground : await hcForeground(a.address, runHc);
  if (!Number.isInteger(fg?.pid) || fg.pid <= 0) return null;
  const pid = await agentPid(fg.pid, [a.app, a.program?.key, a.program?.name], read, look);
  if (!pid) return null;
  return { address: a.address, pid, program: k?.program ?? a.program };
}
/** @param {string} address @param {typeof hc} runHc */
async function hcForeground(address, runHc) {
  const r = await runHc(["get", address, "--json"]).catch(() => null);
  try { return JSON.parse(r.stdout).foreground ?? null; } catch { return null; }
}
const agentProcs = (look) => localAgents((a) => !INSIDE.has(a.app) && !INSIDE.has(a.program?.key), look);
/** @param {import("herdr").AgentInfo} a */
const isLocalPi = (a) => !a.address.includes("/") && (a.app === "pi" || a.program?.key === "pi");
// kumi: each agent's sub-agent folder (session-kids.js), from the session file session-titles.js
// found for it (its memo: `{ address: { key: "<tool>:<id>", file } }`).
/** @param {any} memo */
function agentSessions(memo) {
  const byAddress = new Map((terminals() ?? []).map((k) => [k.address, k]));
  return Object.entries(memo).map(([address, m]) => {
    const tool = String(m?.key ?? "").split(":")[0];
    return { address, tool, dir: kidsDir(tool, m?.file), program: byAddress.get(address)?.program };
  }).filter((s) => s.dir);
}
// Every file of those folders with its mtime (GNU find, else BSD stat), then `exit <path>` for
// each omp transcript written lately whose last entry is its session's exit; in one script, not
// run when no agent keeps sub-agents there.
const LIST_KIDS = 'if stat -c %Y / >/dev/null 2>&1; then find "$@" -maxdepth 1 -type f -printf "%T@ %p\\n"; ' +
  'else find "$@" -maxdepth 1 -type f -exec stat -f "%m %N" {} +; fi 2>/dev/null; ' +
  'find "$@" -maxdepth 1 -type f -name "*.jsonl" ! -name changes.jsonl ! -name "agent-*" -mmin -20 2>/dev/null | ' +
  'while IFS= read -r f; do tail -c 400 "$f" | grep -q \'"session_exit"\' && printf "exit %s\\n" "$f"; done; true';
/** @param {{}} sessionMemo @param {Record<string, any>} memo */
function sessionKids(sessionMemo, memo) {
  const sessions = agentSessions(sessionMemo);
  if (sessions.length === 0) return lookSessionKids([], [], readTextFile, memo);
  return exec("sh", ["-c", LIST_KIDS, "sh", ...sessions.map((s) => s.dir)]).catch(() => null)
    .then((r) => lookSessionKids(sessions, parseListing(r?.stdout ?? ""), readTextFile, memo));
}
// kumi: a sub-agent row's hint: one without a terminal (proc-kids / session-kids) opens its transcript.
/** @param {any} k @param {any} name @param {any} pane */
function subTip(k, name, pane) {
  if (pane) return name;
  return `${name} · ${k.proc ? "sub-agent: click to view conversation" : "sub-agent without a pane: click to peek"}`;
}
// kumi: the line under an agent's name: a branch mark and where it works (agent-where.js), in the
// row's quiet ink and the terminal font, at normal weight under a medium name.
/** @param {any} at @param {import("gpui-kit").Color} ink */
function whereLine(at, ink) {
  const s = sizes();
  return h_flex().min_w(0).gap(4).items_center().font_family(monoFont()).text_size(s.mono - 0.5).font_normal().text_color(ink)
    .child(svg("mods/workspace-chrome/branch.svg").size(s.mono - 1).flex_none())
    .child(div().min_w(0).truncate().child(at.text));
}
// kumi: a space's color (shared `space.colors`: a theme color's name or a hex), the accent by default.
/** @param {any} t @param {any} id */
function spaceFill(t, id) {
  const color = (shared("space.colors") ?? {})[id] ?? "ansi6";
  return color.startsWith("#") ? color : (t[color] ?? t.accent);
}
const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
// kumi: the `space_marks` option: a letter tile, else a color square and the space's number.
const lettersOn = () => layoutOptions().space_marks === "letter";
// kumi: the width every mark takes in a head row: the letter tile's in letter mode, else the
// leading glyph box (a chosen emoji or icon, the color square or a worktree's branch centred
// in it), its gap and the number's box — so a chosen mark replaces only the square and the
// number keeps its column, while a worktree's branch leaves the number's place empty instead
// of pulling the title left.
const markSlot = (/** @type {any} */ s, /** @type {boolean} */ letters) => (letters ? Math.max(s.row - 8, s.text + 1) : s.text + 1 + 6 + s.mono * 1.3);

/** @param {any} node @param {any} id */
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// kumi: row heights come from eva.js's sizes() (the `density` option).
// kumi: how often the agents' session titles are looked at (session-titles.js).
const SESSION_MS = 5000;
const PI_DEADLINE_MS = 10_000;
const LOOK_DEADLINE_MS = 15_000;

// Title and CPU records are updated in place. A lost host reply must not
// let an expired poll mutate the records committed by its replacement.
function copyRecords(memo) {
  const copy = {};
  for (const [k, v] of Object.entries(memo)) copy[k] = v && typeof v === "object" ? { ...v } : v;
  return copy;
}
const PI_MAX_RETRY_DELAY_MS = 60_000;
/** @typedef {{ deadline: number }} PiRead */
/** @typedef {{ active: PiRead | null, retryAt: number, retryDelay: number }} PiPoll */

// An expired host reply cannot publish or launch more work. Even if the bridge
// never settles the promise, retry this parent with a capped delay.
/** @param {PiPoll} poll @param {number} now */
function expirePiRead(poll, now) {
  poll.active = null;
  poll.retryAt = now + poll.retryDelay;
  poll.retryDelay = Math.min(PI_MAX_RETRY_DELAY_MS, Math.max(PI_DEADLINE_MS, 2 * poll.retryDelay));
}
// A folder as the person writes it: "~/Projects/api", and only its end when it is long.
/** @param {string} path */
function tilde(path) {
  if (!path) return "";
  const h = home();
  const p = h && (path === h || path.startsWith(`${h}/`)) ? `~${path.slice(h.length)}` : path;
  const parts = p.split("/");
  return parts.length > 4 ? `\u2026/${parts.slice(-2).join("/")}` : p;
}
const base = (/** @type {string} */ path) => (path ? path.replace(/\/+$/, "").split("/").pop() || "/" : "");
// The rail: each item in a cell this wide, centred (Herdr's spaces 0.1.14).
const RAIL_CELL = 32;
const railCell = (/** @type {string | number | boolean | import("gpui-kit").NativeElement | import("gpui-kit").Entity} */ el) => h_flex().flex_none().justify_center().child(el);
const where = (/** @type {import("herdr").SpaceInfo} */ s, /** @type {import("herdr").PaneInfo[]} */ ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (Herdr's spaces 0.1.16). All at once, a few hundred spaces run out of
// the app's open files (256 when started from the Dock on macOS) or past a machine core's 16
// running execs, and those spaces wait for FALLBACK. A place runs its two gits one after the other.
const AT_ONCE = 6;
// kumi: a detached HEAD asks jj (git-parse.js's parseJjLog); null when jj isn't there or isn't the
// repo's. `--ignore-working-copy`: a look never snapshots, so it writes nothing the watch would see.
async function jjBranch(cwd, on) {
  const args = ["--no-pager", "--color=never", "--ignore-working-copy", "log", "--no-graph", "-r", JJ_REVS, "-T", JJ_TEMPLATE];
  const r = await exec("jj", args, { cwd, on }).catch(() => null);
  return r?.code === 0 ? parseJjLog(r.stdout) : null;
}
// The space in front, more often: a quick command in its shell (`echo x >> f`)
// ends between two looks at its pane, and Herdr tells no shell's command end.
const ACTIVE = 10000;
// Spaces there at start wait this long, at most, for their git, then show together.
const WAIT = 1500;
// roundup-menu's overlay id while it is open: the quicklook's layer would draw above it.
const MENU_OPEN = "roundup-menu.open";
// The quicklook: as wide with pane maps, as wide without, at most this high before it scrolls.
const QUICK = 330;
const QUICK_BARE = 286;
const QUICK_HIGH = 360;
// The quicklook reads its document once the pointer has rested this long on the badge (its card
// opens at 400ms; a local read takes a few ms), and forgets its card this long after the pointer
// left badge and card (the card closes 150ms after).
const ARM = 300;
const GRACE = 200;
const WORD = { blocked: "needs you", done: "done", working: "working", idle: "idle" };

// A space speaks up only when something in it needs you.
/** @param {string} status */
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

/** @param {any} t @param {string | number} status */
export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  /** @param {any} _props @param {any} cx */
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, dirty, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.turns = {}; // pane -> its agent's turn count (a turn shorter than a look still counts)
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.front = null; // the window was in front at the last look (null: not looked yet)
    this.watching = new Map(); // local repos' git folders -> their pending folder watch
    // Spaces wait (at most a moment) for their git, so a worktree appears under its
    // repo instead of jumping there. Those there at start show together, so the list
    // doesn't grow and regroup row by row. A cache of the last run's git would show them
    // sooner but could show an old state; it can go on top of this if the wait gets long.
    this.shown = new Set();
    this.first = new Set(spaces().map((s) => s.id));
    this.start = Date.now();
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers, notes, cards, rows), -1 when not drawn
    /**
       * @type {any[]}
       */
    this.machines = [];
    // The quicklook: each machine's core document ("" here) as last read well, the machines being
    // read, those whose last read failed (logged once), the agents (fingerprint) each space's tree
    // was last read for. The hover: the space whose card has content, the one whose hover lasted
    // ARM (it may read), the badge and the card under the pointer, the agent whose row is hovered,
    // the timers that arm and drop it, and its generation (a timer of an older one does nothing).
    this.docs = {};
    this.reading = new Set();
    this.failed = new Set();
    this.tried = {};
    this.peek = null;
    this.armed = null;
    this.hot = null;
    this.cardHot = null;
    this.lit = null;
    this.arming = null;
    this.dropping = null;
    this.gen = 0;
    // A press that began on a badge (its release jumps); the card kept empty after a jump until
    // the badge is next entered or left, and while the menu is open until the badge was left.
    this.badgePress = null;
    this.jumped = false;
    this.quiet = false;
    this.left = true;
    // roundup-menu.open is the menu's own: a menu open while this mod reloads keeps it. One left by
    // a crash goes with the next menu, which writes its id and clears it on closing.
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Spaces whose panes are folded away.
    try { this.shut = new Set(JSON.parse(localStorage.getItem("spaces.shut") ?? "[]")); } catch { this.shut = new Set(); }
    // kumi: agents whose sub-agents are folded away, and the sub-agents' view of the last draw.
    try { this.subsFolded = new Set(JSON.parse(localStorage.getItem("subs.folded") ?? "[]")); } catch { this.subsFolded = new Set(); }
    this.kin = { all: [], listed: new Map(), parentOf: new Map() };
    this.procMemo = {};
    this.kidsMemo = {};
    this.procKids = /** @type {any[]} */ (shared(PROC_KIDS) ?? []);
    this.refreshMachines(cx);
    cx.timer.every(15000, (/** @type {any} */ cx) => this.refreshMachines(cx));
    // `git status` walks the whole tree, on another machine a process there:
    // only when its answer could have changed (see `due`).
    cx.timer.every(250, (/** @type {any} */ cx) => this.checkNew(cx));
    // kumi: each agent's session title (session-titles.js) and where it works (agent-where.js): its
    // pane row shows them, and kumi-agents reads them from shared(SESSION_TITLES) and
    // shared(AGENT_WHERE). One look at a time; each published only when it changed.
    this.sessionMemo = {};
    this.titles = /** @type {Record<string, string>} */ (shared(SESSION_TITLES) ?? {});
    this.whereMemo = {};
    this.where = /** @type {Record<string, { text: string, tip: string }>} */ (shared(AGENT_WHERE) ?? {});
    this.sessionLook = null;
    const look = (/** @type {any} */ cx) => {
      if (checking()) return;
      const platform = window()?.platform;
      const wsl = platform === "windows" && settings()?.wsl;
      const processes = processLook(platform, wsl, exec);
      // The independent Pi watchdog must run even when a previous title lookup hangs.
      this.pollPiKids(cx, processes, platform === "windows" && !wsl);
      if (this.sessionLook && Date.now() < this.sessionLook.deadline) return;
      const job = { deadline: Date.now() + LOOK_DEADLINE_MS };
      this.sessionLook = job;
      const sessionMemo = copyRecords(this.sessionMemo);
      const procMemo = copyRecords(this.procMemo);
      const whereMemo = { ...this.whereMemo };
      const kidsMemo = { ...this.kidsMemo };
      cx.spawn(async (/** @type {any} */ cx) => {
        try {
          const [titles, where, ownProcs, inside] = await Promise.all([
            lookSessions(sessionMemo, processes), lookWhere(whereMemo),
            agentProcs(processes).then((procs) => lookProcKids(procs, readTextFile, procMemo, Date.now(), processes)),
            sessionKids(sessionMemo, kidsMemo),
          ]);
          if (this.sessionLook !== job || Date.now() >= job.deadline) return;
          this.sessionMemo = sessionMemo;
          this.procMemo = procMemo;
          this.whereMemo = whereMemo;
          this.kidsMemo = kidsMemo;
          this.otherKids = [...ownProcs, ...inside];
          let changed = this.publishProcKids();
          if (JSON.stringify(titles) !== JSON.stringify(this.titles)) {
            this.titles = titles;
            setShared(SESSION_TITLES, titles);
            changed = true;
          }
          if (JSON.stringify(where) !== JSON.stringify(this.where)) {
            this.where = where;
            setShared(AGENT_WHERE, where);
            changed = true;
          }
          if (changed) cx.notify();
        } catch { /* the next look tries again */ } finally {
          if (this.sessionLook === job) this.sessionLook = null;
        }
      });
    };
    this.initPiKids();
    look(cx);
    cx.timer.every(SESSION_MS, look);
  }

  initPiKids() {
    this.otherKids = [];
    /** @type {Map<string, { rows: any[], missed: boolean }>} */
    this.piKids = new Map();
    /** @type {Map<string, PiPoll>} */
    this.piReads = new Map();
    for (const row of this.procKids) {
      // A Pi process child can also have tool "pi"; the address identifies the source.
      if (!row.address?.startsWith("pi:")) {
        this.otherKids.push(row);
        continue;
      }
      const last = this.piKids.get(row.root) ?? { rows: [], missed: false };
      last.rows.push(row);
      this.piKids.set(row.root, last);
    }
  }

  publishProcKids() {
    const rows = [...this.otherKids, ...Array.from(this.piKids.values()).flatMap((last) => last.rows)];
    if (JSON.stringify(rows) === JSON.stringify(this.procKids)) return false;
    this.procKids = rows;
    setShared(PROC_KIDS, rows);
    return true;
  }

  // kumi: Pi's context files do not depend on session discovery. The Herdr tick is also
  // the watchdog in case the bridge misses a subprocess reply.
  /** @param {any} cx */
  pollPiKids(cx, processes, windows, now = Date.now()) {
    const parents = new Map(agents().filter(isLocalPi).map((a) => [a.address, a]));
    let removed = false;
    for (const [address, poll] of this.piReads) {
      if (!parents.has(address)) {
        poll.active = null;
        this.piReads.delete(address);
      } else if (poll.active && now >= poll.active.deadline) {
        expirePiRead(poll, now);
        if (this.piKids.delete(address)) removed = true;
      }
    }
    for (const address of this.piKids.keys()) {
      if (!parents.has(address) && this.piKids.delete(address)) removed = true;
    }
    if (removed && this.publishProcKids()) cx.notify();

    const byAddress = new Map((terminals() ?? []).map((k) => [k.address, k]));
    for (const [address, agent] of parents) {
      const poll = this.piReads.get(address) ?? { active: null, retryAt: 0, retryDelay: 0 };
      if (poll.active || now < poll.retryAt) continue;
      const job = { deadline: now + PI_DEADLINE_MS };
      poll.active = job;
      this.piReads.set(address, poll);
      cx.spawn((/** @type {any} */ cx) => this.readPiKids(cx, agent, byAddress.get(address), poll, job, processes, windows));
    }
  }

  /** @param {any} cx @param {import("herdr").AgentInfo} agent
   *  @param {ReturnType<typeof terminals>[number]} terminal
   *  @param {PiPoll} poll @param {PiRead} job */
  async readPiKids(cx, agent, terminal, poll, job, processes, windows) {
    const { address } = agent;
    // readTextFile and hc have no timeout option. Give each Pi subprocess only
    // the time left in this job so the host can also stop the underlying work.
    /** @param {string} cmd @param {string[]} args */
    const runBounded = async (cmd, args) => {
      const timeout = job.deadline - Date.now();
      if (poll.active !== job || timeout <= 0) throw new Error("Pi poll expired");
      return exec(cmd, args, { timeout });
    };
    /** @param {string} path */
    const read = async (path) => {
      if (windows) return readTextFile(path);
      const r = await runBounded("sh", ["-c", 'if [ -e "$1" ]; then exec cat "$1"; fi; exit 44', "kumi-pi-read", path]);
      if (r.code === 44) return null;
      if (r.code !== 0) throw new Error("Pi poll could not read file");
      return r.stdout;
    };
    let rows;
    try {
      const parent = await localAgent(agent, terminal, { read, look: processes, runHc: (args) => runBounded("hc", args) });
      if (poll.active === job) {
        rows = parent ? await lookPiKids(parent, `${home()}/.cache/herdr-roundup/context/pi`, read) : [];
      }
    } catch { /* failed discovery is not an authoritative empty snapshot */ }
    if (poll.active !== job) return;

    const now = Date.now();
    const last = this.piKids.get(address);
    if (now >= job.deadline) {
      expirePiRead(poll, now);
      this.piKids.delete(address);
    } else {
      this.piReads.delete(address); // An on-time reply restores normal polling.
      if (rows?.length) this.piKids.set(address, { rows, missed: false });
      else if (rows || last?.missed) this.piKids.delete(address);
      else if (last) last.missed = true; // Allow one transient failure, never an indefinite stale row.
    }
    if (this.publishProcKids()) cx.notify();
  }

  /** @param {any} cx */
  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    this.rereadDue(sp, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  /** @param {number} now @param {import("herdr").SpaceInfo[]} sp @param {import("herdr").PaneInfo[]} ps */
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => parseKey(k)[1]));
    this.forget(keys);
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    // kumi: the other reasons to look, one step each (split out of here).
    this.dueAfterTurns(sp, ps, at, keys, due);
    this.dueMachinesBack(keys, due);
    this.dueInFront(now, sp, at, keys, due);
    return due;
  }

  // A place no space is in any more is forgotten, and a repo none of the shown places is in
  // is no longer watched (Herdr's spaces 0.1.16). `keys`: the places in use.
  /** @param {Set<any>} keys */
  forget(keys) {
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
  }

  // Where a command or an agent's turn just ended: that place and the others in its repo.
  /** @param {any} sp @param {any} ps @param {any} at @param {Set<any>} keys @param {Set<any>} due */
  dueAfterTurns(sp, ps, at, keys, due) {
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const turn = {}; // terminal -> its agent's turns so far (this computer's core)
    for (const x of terminals() ?? []) if (x?.address) turn[x.address] = x.turn;
    const busy = {}, turns = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      turns[p.pane] = turn[p.terminal];
      const ended = this.busy[p.pane] && !busy[p.pane];
      const turned = typeof turns[p.pane] === "number" && typeof this.turns[p.pane] === "number" && turns[p.pane] !== this.turns[p.pane];
      if (!ended && !turned) continue;
      for (const k of this.sameRepo(at[spaceOf[p.tab].id], keys)) due.add(k);
    }
    this.busy = busy;
    this.turns = turns;
  }

  // A machine whose layout is ready again: its places.
  /** @param {Set<any>} keys @param {Set<any>} due */
  dueMachinesBack(keys, due) {
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (parseKey(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
  }

  // Back in front: files saved outside Herdr (an editor) change no .git, so
  // look at every place again instead of waiting for the fallback.
  /** @param {number} now @param {any[]} sp @param {any} at @param {Set<any>} keys @param {Set<any>} due */
  dueInFront(now, sp, at, keys, due) {
    const front = Boolean(window()?.active);
    const back = front && this.front === false;
    this.front = front;
    if (!front) return;
    const active = at[sp.find((/** @type {any} */ s) => s.active)?.id];
    for (const k of keys) {
      const asks = this.git[k] || this.unsure.has(k);
      const every = k === active ? ACTIVE : FALLBACK;
      if (asks && !this.folded.has(parseKey(k)[0]) && (back || now - (this.checked[k] ?? 0) > every)) due.add(k);
    }
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  /** @param {any} key @param {any} keys */
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  // Not while `herdr-app check` loads the mod: init() runs for real there, and hc with it.
  /** @param {any} cx */
  refreshMachines(cx) {
    if (checking()) return;
    cx.spawn(async (/** @type {any} */ cx) => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((/** @type {any} */ m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  /** @param {any} machine */
  rebuilt(machine) { return isRebuilt(machine); }

  /** @param {any} machine @param {import("gpui-kit").Context} cx */
  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    this.reconnecting[name] ??= { machine, removed: false };
    const state = this.reconnecting[name];
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async (/** @type {any} */ cx) => {
      try {
        const ask = async (/** @type {any[]} */ args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(/** @type {any} */ (e).message ?? e); // kumi: `any`
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  /** @param {string[] | Set<any>} keys @param {any} cx */
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (/** @type {any} */ cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  /** @param {any} key @param {any} cx */
  async check(key, cx) {
    const [on, cwd] = parseKey(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // No optional locks: a status that touched the index would wake the watch again.
      // Writes nothing under .git (index lock, fsmonitor cookie): watch() would wake on it.
      const r = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v2", "--branch"], { cwd, on });
      if (r.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again, and keeps
        // what it knew: one failed look doesn't take a repo's worktrees off their card.
        if (/not a git repository/i.test(r.stderr)) this.git[key] = null;
        else {
          this.unsure.add(key);
          this.git[key] ??= null;
        }
        return;
      }
      // The repo and whether this is a worktree of it, in one process (git-parse.js).
      const rp = await exec("git", ["rev-parse", "--show-toplevel", "--path-format=absolute", "--git-common-dir"], { cwd, on });
      const { repo, name, linked } = parseRevParse(rp.stdout, rp.code);
      const info = { name, ...parseStatus(r.stdout), repo: JSON.stringify([on, repo]), linked };
      if (info.branch === "(detached)") info.branch = (await jjBranch(cwd, on)) ?? info.branch;
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  // A repo's git folder is watched while a shown place is in it: (jj's colocated operations
  // rewrite its HEAD and refs, so a jj repo's place follows too.) `watching` keeps the pending
  // watch, so due() can cancel it (a FolderWatch, Herdr 0.1.16) once no place is.
  // An answer with no paths that isn't due()'s cancel is a watch Herdr reclaimed (it keeps 64 at
  // most): no git, and no new watch at once, which would reclaim another repo's and start a ring.
  // The repo falls to due()'s timer, and check() watches it again after its next status.
  /** @param {string} repo @param {any} cx */
  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (/** @type {any} */ cx) => {
      let current = pending;
      try {
        for (;;) {
          const paths = await current;
          if (this.watching.get(repo) !== current) return;
          if (!paths?.length) break;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  /** @param {any} w @param {import("gpui-kit").Context} cx */
  menu(w, cx) {
    // kumi: kumi-side's space menu (its clone of the native one, with Edit space… in Rename's
    // place). A popup is as tall as its items; height is only the most. roundup-menu, a clone of Herdr's
    // menu, says while it is open: the quicklook's layer is above popups.
    openOverlay({ mod: "kumi-side", kind: "popup", width: 220, height: 313, props: { menu: "space", space: w.id } });
    // Empty from now until the badge was left and the menu is closed, in either order.
    this.quiet = true;
    this.left = this.hot === null;
    this.endHover();
    cx?.notify();
  }

  // A machine's core document `herdr-app`, where its tabs' splits are (pane-map.js); one read
  // per machine at a time. Not on Windows (no sh). False only when that machine's read is still
  // running (the caller tries again later); true when one started, or on Windows, where none
  // ever can. Only a readable answer replaces the last one; without any, no maps.
  /** @param {string} machine @param {any} cx */
  docOf(machine, cx) {
    const key = machine ?? "";
    if (window()?.platform === "windows") return true;
    if (this.reading.has(key)) return false;
    this.reading.add(key);
    const rpc = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "doc.get", params: { name: "herdr-app", on: machine ?? null } });
    cx.spawn(async (/** @type {any} */ cx) => {
      let doc = null, why;
      try {
        const r = await exec("sh", ["-c", 'printf "%s\\n" "$1" | hc connect', "sh", rpc], { timeout: 3000 });
        if (r.code === 0) doc = docValue(r.stdout);
        why = r.code === 0 ? "no document in the answer" : `exit ${r.code}: ${(r.stderr ?? "").split("\n")[0]}`;
      } catch (e) {
        why = String(/** @type {any} */ (e)?.message ?? e); // kumi: `any`
      } finally {
        this.reading.delete(key);
      }
      if (doc) {
        this.docs[key] = doc;
        this.failed.delete(key);
      } else if (!this.failed.has(key)) {
        // Once per machine until a read works again: without hc on PATH the maps only stay away.
        this.failed.add(key);
        // kumi: Herdr documents console.log only; a once-per-machine note, not an error.
        // pi-lens-ignore: no-console-except-error-js
        console.log(`kumi-spaces: no pane maps (${key || "this computer"}): ${why}`);
      }
      cx.notify();
    });
    return true;
  }

  // The space whose quicklook may read: shown in the sidebar with two or more agents, nothing
  // keeping its card empty. { s, crew } or null.
  /** @param {any} id */
  live(id, sp = spaces()) {
    const s = id && !narrow() ? sp.find((x) => x.id === id) : null;
    const crew = s ? agents().filter((a) => a.space === s.id) : [];
    if (crew.length < 2) return null;
    if (this.pressed !== null || this.quiet || this.jumped || shared(MENU_OPEN)) return null;
    return { s, crew };
  }

  // The pointer entered a badge with two or more agents. A hover of it that has armed and is not
  // forgotten yet (the pointer back from the card, or away for less than GRACE, the native card
  // perhaps closed already) goes on without a new read; otherwise a new hover begins,
  // and only once it has lasted ARM does it read (a pointer crossing the badge reads nothing).
  /** @param {any} id @param {import("gpui-kit").Context} cx */
  enterBadge(id, cx) {
    this.dropping?.cancel();
    if (this.armed === id && this.peek === id) return;
    this.endHover();
    this.peek = id;
    delete this.tried[id];
    const gen = this.gen;
    this.arming = cx.timer.after(ARM, (/** @type {any} */ cx) => {
      if (gen !== this.gen || (this.hot !== id && this.cardHot !== id)) return;
      const on = this.live(id);
      if (!on) return;
      this.armed = id;
      if (this.docOf(on.s.machine ?? null, cx)) this.tried[id] = fingerprint(on.crew);
    });
  }

  // The pointer left the badge or its card: once it is on neither for GRACE, the card is gone.
  /** @param {any} id @param {import("gpui-kit").Context} cx */
  leaveHover(id, cx) {
    this.dropping?.cancel();
    const gen = this.gen;
    this.dropping = cx.timer.after(GRACE, (/** @type {any} */ cx) => {
      if (gen !== this.gen || this.peek !== id || this.hot === id || this.cardHot === id) return;
      this.endHover();
      cx.notify();
    });
  }

  // No hover any more: no card content, no reads, no timer of it left to fire. Also on a menu,
  // a jump or a press on a row: the next entry starts anew.
  endHover() {
    this.arming?.cancel();
    this.dropping?.cancel();
    this.arming = this.dropping = null;
    this.gen++;
    this.peek = this.armed = this.lit = this.cardHot = null;
  }

  // While a card is open (its hover lasted ARM): its agents moved where the tree read doesn't
  // have them (a new split, a new tab), read once more, once per new set of agents, failed or
  // not. A hover whose space is gone or down to one agent ends here.
  /** @param {any[]} sp @param {any} cx */
  rereadDue(sp, cx) {
    if (!this.peek) return;
    const s = sp.find((/** @type {any} */ x) => x.id === this.peek);
    if (!s || narrow() || agents().filter((a) => a.space === s.id).length < 2) { this.endHover(); return; }
    if (this.armed !== this.peek) return;
    const on = this.live(this.peek, sp);
    if (!on) return;
    const fp = fingerprint(on.crew);
    if (this.tried[s.id] === fp) return;
    const doc = this.docs[s.machine ?? ""]?.value ?? null;
    if (!quicklook(on.crew, s.tabs, doc, s.machine ?? null).some((g) => !g.map) || this.docOf(s.machine ?? null, cx)) this.tried[s.id] = fp;
  }

  // To an agent's pane: its space and tab come with it.
  /** @param {any} a @param {import("gpui-kit").Context} cx */
  jump(a, cx) {
    run("pane.focus", { pane: a.pane });
    this.jumped = true;
    this.endHover();
    cx.notify();
  }

  /** @param {number} now */
  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every((/** @type {string} */ name) => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in their own order. A worktree is a space like any other: it is not moved under
  // its repo and gets no card (roundup-spaces does both).
  ordered() {
    const sp = spaces(), ps = panes();
    // Answered: git spoke for its place, or it has no place to ask about.
    const answered = (/** @type {import("herdr").SpaceInfo} */ w) => !parseKey(where(w, ps))[1] || where(w, ps) in this.git;
    const late = (/** @type {number} */ since) => Date.now() - since > WAIT;
    const firstReady = late(this.start) || sp.every((w) => !this.first.has(w.id) || answered(w));
    const ready = (/** @type {import("herdr").SpaceInfo} */ w) => {
      if (this.shown.has(w.id)) return true;
      if (this.first.has(w.id)) return firstReady;
      this.born[w.id] ??= Date.now();
      return answered(w) || late(this.born[w.id]);
    };
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    this.cards = {};
    this.ordering = null;
    return sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null, tree: false, at: place(w, ps) }))
      .filter((r) => this.shown.has(r.w.id));
  }

  // Moves the spaces from `order` into `target` (both: space ids, all of them).
  // Simulates the batch so later indexes include earlier moves. Returns the
  // machines that had a space moved.
  /** @param {string[]} order @param {string | any[]} target */
  arrange(order, target) {
    const on = Object.fromEntries(spaces().map((s) => [s.id, s.machine ?? null]));
    const now = [...order];
    const moved = new Set();
    for (let i = 0; i < target.length; i++) {
      const from = now.indexOf(target[i]);
      if (from === i || from === -1) continue;
      run("space.move", { id: target[i], index: i + 1 });
      moved.add(on[target[i]] ?? null);
      now.splice(i, 0, now.splice(from, 1)[0]);
    }
    return [...moved];
  }

  // A drag from `from` let go on `onto`: above it when it came from below, under
  // it when from above. A card's first row (or its header) carries the whole card,
  // so a card without a space in its main checkout keeps its first worktree on top;
  // any other row moves alone, and back onto its card if it left it.
  /** @param {string} from @param {string} onto */
  drop(from, onto) {
    const order = spaces().map((s) => s.id);
    const card = this.cards?.[from];
    const rows = card && card[0] === from && !card.includes(onto) ? card : [from];
    const down = order.indexOf(from) < order.indexOf(onto);
    const target = order.filter((id) => !rows.includes(id));
    const at = target.indexOf(onto);
    if (at === -1) return;
    target.splice(at + (down ? 1 : 0), 0, ...rows);
    this.arrange(order, target);
  }

  // Press, move over and let go: a row's drag, or a card header's for its first row.
  /** @param {import("gpui-kit").NativeElement} el @param {any} id @param {string} machine @param {any} [click] */
  draggable(el, id, machine, click) {
    return el
      .on_mouse_down("left", () => {
        this.pressed = id;
        this.over = id;
        this.badgePress = null;
        this.endHover();
      })
      .on_mouse_move((/** @type {any} */ _e, /** @type {any} */ cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === machine ? id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (/** @type {any} */ _e, /** @type {any} */ cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === id && from !== id) this.drop(from, id);
        else if (from === id) click?.();
        cx.notify();
      });
  }

  // The rows, under a header per machine once one isn't this computer.
  /** @param {Record<string, `#${string}`>} t @param {boolean} collapsed */
  grouped(t, collapsed) {
    const rows = this.ordered();
    const crew = this.readKin();
    const tint = settings().dark ? "2e" : "24"; // the avatar's tint, read once per draw
    const ps = panes();
    const one = (/** @type {any} */ r) => (collapsed ? this.compact(r, t) : this.row(r, t, crew[r.w.id] ?? [], tint, ps));
    // Where the active space lands among the children this returns: machine headers, login notes
    // and loading rows count too.
    this.activeAt = -1;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map((/** @type {any} */ m) => m.name), ...Object.keys(this.reconnecting)])].sort();
    if (!remote.length) {
      if (this.loadingOn(null) && !rows.length) return [this.loadingRow(null, t, collapsed)];
      const all = this.cardRows(rows, one, t, collapsed);
      this.activeAt = all.active;
      return all.items;
    }
    // kumi: one section per machine (machineSection), split out of here with its parts below.
    let before = 0;
    return [null, ...remote].flatMap((m) => {
      const { items, active } = this.machineSection(m, rows.filter((r) => (r.w.machine ?? null) === m), one, t, collapsed);
      if (active >= 0) this.activeAt = before + active;
      before += items.length;
      return items;
    });
  }

  // kumi: the sub-agents' view, read once per draw (subTree, subStatus, under()), and each space's
  // agents; a sub-agent kept as a pane counts under its parent, not as an agent of its own.
  readKin() {
    const listed = agents();
    const all = [...(terminals() ?? []), ...this.procKids];
    this.kin = { all, listed: new Map(listed.map((a) => [a.address, a.status])), parentOf: new Map(all.map((k) => [k.address, k.parent])) };
    const crew = {}; // space -> its agents
    for (const a of listed) {
      if (this.kin.listed.has(this.kin.parentOf.get(a.address))) continue;
      crew[a.space] ??= [];
      crew[a.space].push(a);
    }
    return crew;
  }

  // A repo and its worktrees: one card, a little apart from the rest. Without a
  // space in the main checkout, the repo's name heads the card.
  // Also says which of the children it returns holds the active space (-1: none): the
  // list scrolls by its direct children, and a card is one child. `one` draws a row.
  /** @param {any} list @param {any} one @param {any} t @param {any} collapsed */
  cardRows(list, one, t, collapsed) {
    const groups = [];
    for (const r of list) {
      const last = groups.at(-1); // kumi: at()
      if (r.tree && last && last[0].g?.repo === r.g.repo) last.push(r);
      else groups.push([r]);
    }
    // Dragging a card's first row carries the card: the card fades, not the row.
    const away = (/** @type {any[]} */ g) => this.pressed === g[0].w.id && !g.some((/** @type {any} */ r) => r.w.id === this.over);
    const items = groups.map((g) => ((g.length < 2 && !g[0].tree) || collapsed ? g.map(one) : [
      v_flex().id(`repo-${g[0].w.id}`).flex_none().my(4).border_1().border_color(t.border)
        .when(away(g), (el) => el.opacity(0.5))
        .when(Boolean(g[0].tree), (el) => el.child(this.draggable(h_flex().id(`repo-head-${g[0].w.id}`)
          .h(24).flex_none().px(9).gap(7).items_center()
          .text_size(11.5).text_color(t.muted)
          .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().font_medium().child(g[0].g.name)), g[0].w.id, g[0].w.machine ?? null)))
        .children(g.map(one)),
    ]));
    let active = -1, at = 0;
    groups.forEach((g, i) => {
      const here = g.findIndex((r) => r.w.active);
      if (here >= 0) active = at + (items[i].length === 1 ? 0 : here);
      at += items[i].length;
    });
    return { items: items.flat(), active };
  }

  // kumi: whether a machine's spaces are still coming (split out of grouped()).
  /** @param {string} m */
  loadingOn(m) {
    const layout = machines().find(k => k.name === m)?.layout;
    return layout === "loading" || (!layout && this.machines.some((/** @type {any} */ k) => k.name === m && k.state === "connected"))
      || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
  }

  /** @param {null} m @param {any} t @param {unknown} collapsed */
  loadingRow(m, t, collapsed) {
    return h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
  }

  // kumi: one machine's part of the list: its header, its login note and its spaces, or a loading
  // row or "New space there"; `active`: the active space's place among these children (-1: none).
  /** @param {any} m @param {string | any[]} mine @param {(r: any) => any} one @param {any} t @param {any} collapsed */
  machineSection(m, mine, one, t, collapsed) {
    const st = this.machineState(m);
    const cell = collapsed ? railCell : (/** @type {any} */ el) => el;
    const head = this.machineHead(m, st, t, collapsed);
    // A rebuilt machine's spaces are the old core's: only its header, wide and on the rail.
    if (st.rebuilt) return { items: [cell(head)], active: -1 };
    const guidance = !collapsed && st.login ? [this.loginNote(m, st.login, t)] : [];
    const drawn = st.folded || !mine.length ? null : this.cardRows(mine, one, t, collapsed);
    // kumi: what goes under the header, as if/else (drawn is null when folded).
    let under = [];
    if (drawn) under = drawn.items;
    else if (!st.folded) under = [this.loadingOn(m) ? this.loadingRow(m, t, collapsed) : cell(this.machineEmpty(m, t, collapsed))];
    const active = drawn && drawn.active >= 0 ? 1 + guidance.length + drawn.active : -1;
    return { items: [cell(head), ...guidance, ...under], active };
  }

  // kumi: what a machine's section needs to know of it.
  /** @param {string | number} m */
  machineState(m) {
    const repair = this.reconnecting[m];
    const machine = this.machines.find((/** @type {any} */ k) => k.name === m) ?? repair?.machine;
    return {
      repair,
      machine,
      connected: !m || machine?.state === "connected",
      rebuilt: this.rebuilt(machine) || !!repair,
      // A machine that needs a login says the command to run (Herdr's spaces 0.1.15).
      login: machine?.state === "needs_login" ? `hc machine login ${m}` : null,
      folded: this.folded.has(m),
    };
  }

  // On the rail there is no room for "rebuilt · Connect": the tooltip says it and a click
  // connects (Herdr's spaces 0.1.14 only folds there; widening the sidebar was the way).
  /** @param {any} m */
  machineTip(m, { login, repair, rebuilt, connected, machine }) {
    if (!m) return "This computer";
    if (login) return `${m} needs a login: run ${login}. Click for Copy.`;
    if (repair?.busy) return `${m} · connecting…`;
    if (repair?.error) return `${m} · ${repair.error} · click to try again`;
    if (rebuilt) return `${m} · rebuilt · click to connect to the new one`;
    return `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}`;
  }

  // A machine header's click: on the rail, connect a rebuilt one or open a login's settings;
  // otherwise fold or unfold its spaces.
  /** @param {any} m @param {any} collapsed @param {import("gpui-kit").Context} cx */
  machineClick(m, { rebuilt, login, folded, machine }, collapsed, cx) {
    if (collapsed && rebuilt) return this.reconnect(machine, cx);
    if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
    if (folded) this.folded.delete(m); else this.folded.add(m); // kumi: if, not a bare ternary
    localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  // "rebuilt · Connect", or the last try's error: a click connects to the new core.
  /** @param {any} m @param {any} t */
  rebuiltNote(m, { repair, machine }, t) {
    return h_flex().flex_none().gap(3).items_center()
      .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
      .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
        .hover(s => s.text_color(t.foreground))
        .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
        .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
        .child(repair?.busy ? "Connecting…" : "Connect"));
  }

  /** @param {any} m @param {any} st @param {any} t @param {unknown} collapsed */
  machineHead(m, st, t, collapsed) {
    const { repair, machine, connected, rebuilt, login, folded } = st;
    const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
    // kumi: the dot's color as if/else, not nested ternaries.
    let dotColor = t.dim;
    if (repair?.error) dotColor = t.blocked;
    else if (connected) dotColor = t.ansi2;
    const dot = div().absolute().right(-3).bottom(-2).size(6).border_1().border_color(t.chrome).bg(dotColor);
    const railTip = this.machineTip(m, st);
    return h_flex().id(`machine-${m ?? "local"}`).h(sizes().row).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
      .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().tooltip(railTip))
      .cursor_pointer().hover(s => s.bg(t.hover))
      .on_click((_e, cx) => this.machineClick(m, st, collapsed, cx))
      .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
        .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
        .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
      .when(!collapsed, el => el.child(icon))
      .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(dot))))
      .when(!collapsed, el => el.child(div().flex_1().truncate().font_medium().child((m ?? "This computer").toUpperCase()))
        .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
        .when(rebuilt, el => el.child(this.rebuiltNote(m, st, t)))
        .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
        .child(div().size(6).flex_none().bg(connected ? t.ansi2 : t.dim))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
  }

  // "New space there": a machine without spaces.
  /** @param {any} m @param {any} t @param {unknown} collapsed */
  machineEmpty(m, t, collapsed) {
    return h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center()
      .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("space.new", { machine: m ?? "" }))
      .when(collapsed, el => el.w(RAIL_CELL).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
        .child(h_flex().size(18).border_1().border_color(t.dim).items_center().justify_center()
          .child(svg("mods/workspace-chrome/plus.svg").size(10))))
      .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
  }

  // A machine that needs a login: the command to run, and a button that copies it.
  /** @param {any} m @param {any} login @param {any} t */
  loginNote(m, login, t) {
    const copyLabel = this.copiedLogin === login ? "Copied" : "Copy";
    return v_flex().id(`machine-login-${m}`).px(8).pb(6).gap(3).flex_none()
      .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
      .child(h_flex().gap(5).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
        .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2)
          .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
          .child(copyLabel)));
  }

  // Under the name: "repo · branch ↑2 ↓1 ±3" (space-text.js's gitWhere says what goes).
  // A worktree row has the branch icon on its left already. Null: nothing to show.
  // kumi: `ink`, the line's color: `muted` on a lit row, whose `selected` background leaves `dim`
  // too faint.
  /** @param {any} g @param {any} tree @param {any} name @param {any} t @param {any} id */
  gitLine(g, tree, name, t, id, ink = t.dim) {
    const where = gitWhere(g, tree, name);
    if (where === null) return null;
    return h_flex()
      .min_w(0)
      .gap(5)
      .items_center()
      .font_family(monoFont())
      .text_size(sizes().mono)
      .text_color(ink)
      // kumi: cut at the start: a branch's end (its topic) says more than its prefix (feature/).
      .when(Boolean(where), (el) => el.child(div().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis_start().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.muted).child(`\u2193${g.behind}`)))
      .when(g.dirty > 0, (el) => el.child(div().id(`dirty-${id}`).flex_none().tooltip(changesTip(g.dirty)).child(`\u00b1${g.dirty}`)));
  }

  // How many agents run in the space. Gray while they all rest; else the color
  // of the most urgent one (blocked > done > working). One agent: its tooltip, and a click goes
  // to it. Two or more: the quicklook on hover.
  // kumi: `resting`, the badge's ink while its agents all rest: `muted` on a lit row, whose
  // `selected` background leaves `dim` too faint.
  /** @param {any} w @param {any} crew @param {any} t */
  crewBadge(w, crew, t, resting = t.dim) {
    const id = w.id;
    // kumi: each agent's helpers fold into its badge status, so a working helper under a
    // done parent turns the badge working; the sub-agents' states still count for the tooltip.
    const subs = crew.flatMap((/** @type {any} */ a) => subTree(this.kin.all, a.address)).map((/** @type {any} */ s) => subStatus(s.t, this.kin.listed));
    const { top, calm, n, tip } = badge(crew.map((/** @type {any} */ a) => badgeStatus(a.status, this.subStates(a.address))), subs);
    const color = calm ? resting : tone(t, top);
    const many = crew.length > 1;
    const pill = h_flex()
      .id(`crew-${id}`)
      .flex_none()
      .h(sizes().row - 10)
      .px(4)
      .gap(3)
      .items_center()
      .border(1)
      .border_color(calm ? t.raised : veil(color, "66"))
      .font_family(monoFont())
      .text_size(sizes().label)
      .font_semibold()
      .bg(calm ? veil(t.raised, "00") : veil(color, "1f"))
      .text_color(color)
      .when(!many, (el) => el.tooltip(tip))
      .on_hover((on, cx) => {
        if (on) {
          this.hot = id;
          this.jumped = false;
          if (many) this.enterBadge(id, cx);
        } else {
          if (this.hot === id) this.hot = null;
          this.badgePress = null;
          this.jumped = false;
          this.left = true;
          if (this.quiet && !shared(MENU_OPEN)) this.quiet = false;
          if (many) this.leaveHover(id, cx);
        }
        cx.notify();
      })
      // A press here starts no space drag; its release still ends one (a drop on this row).
      .on_mouse_down("left", (_e, cx) => {
        this.badgePress = id;
        cx.stop_propagation();
      })
      // Its own press let go here: to the one agent, or with more to the space (the row's click,
      // which the stopped press never reached), the card then empty as after a jump.
      .on_mouse_up("left", (_e, cx) => {
        const mine = this.badgePress === id;
        this.badgePress = null;
        if (!mine) return;
        if (!many) return this.jump(crew[0], cx);
        run("space.select", { id });
        this.jumped = true;
        this.endHover();
        cx.notify();
      })
      .child(svg("mods/kumi-spaces/bot.svg").size(sizes().label))
      .child(String(n));
    if (!many) return pill;
    // Only the badge entered last can have its card open. The card's layer is above popups: empty
    // while the menu is open, after a jump and during a drag.
    const shown = this.peek === id && !this.quiet && !this.jumped && this.pressed === null && !shared(MENU_OPEN);
    return HoverCard.new(`quick-${id}`).anchor("top_left").open_delay(400).close_delay(150).trigger(pill)
      .content(shown ? this.quickCard(w, crew, t) : div());
  }

  // The quicklook: the space's agents by tab, each tab with a map of its panes when the core
  // document has them all (pane-map.js); without, the same rows on a narrower card.
  /** @param {any} w @param {any} crew @param {any} t */
  quickCard(w, crew, t) {
    const machine = w.machine ?? null;
    const groups = quicklook(crew, w.tabs, this.docs[machine ?? ""]?.value ?? null, machine);
    const maps = groups.some((g) => g.map);
    const word = (/** @type {string} */ s) => (s === "idle" ? t.dim : tone(t, s));
    const dot = (/** @type {string} */ s) => (s === "idle"
      ? div().size(7).flex_none().border(1.5).border_color(t.idle ?? t.dim)
      : div().size(7).flex_none().bg(tone(t, s)));
    // kumi: a row's state is the agent's effective state: working while a helper works.
    const eff = (/** @type {any} */ a) => effectiveStatus(a.status, this.subStates(a.address));
    const row = (/** @type {any} */ a) => {
      const st = eff(a);
      return h_flex().id(`quick-row-${a.address}`).h(26).px(6).gap(8).items_center().cursor_pointer()
        .text_size(12).text_color(t.foreground)
        .when(this.lit === a.address, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.lit = a.address;
          else if (this.lit === a.address) this.lit = null;
          cx.notify();
        })
        .on_click((_e, cx) => this.jump(a, cx))
        .child(dot(st))
        .when(Boolean(a.program?.icon), (el) => el.child(programIcon(a.program, 14, t.foreground)))
        .child(div().flex_1().min_w(0).truncate().child(clean(a.title) || a.program?.name || a.address))
        .child(div().flex_none().text_size(11).text_color(word(st)).child(WORD[st] ?? st));
    };
    // Each child as wide (in a row) or high (in a column) as its weight, the frame fixed. Across
    // the axis every child fills its parent: h_flex centers its children, which would leave a
    // row's panes 0px high.
    const tile = (/** @type {any} */ n) => {
      const flex = n.dir === "row" ? h_flex : v_flex;
      const el = (n.children ? flex().items_stretch().gap(2) : div())
        .flex_basis(0).flex_grow(n.weight).flex_shrink(1).min_w(0).min_h(0).self_stretch();
      if (n.children) return el.children(n.children.map(tile));
      if (n.agent) {
        const a = n.agent, lit = this.lit === a.address;
        return el.id(`quick-pane-${a.address}`).cursor_pointer().bg(tone(t, eff(a))).opacity(lit ? 1 : 0.45)
          .when(lit, (el) => el.border(1).border_color(t.foreground))
          .on_click((_e, cx) => this.jump(a, cx));
      }
      return n.mod ? el.border(1).border_color(t.selected) : el.bg(t.selected);
    };
    const map = (/** @type {any[]} */ g) => h_flex().w(60).h(40).flex_none().self_center().items_stretch().p(2).border(1).border_color(t.border)
      .child(tile(g.map));
    const section = (/** @type {any} */ g, /** @type {number} */ i) => v_flex().flex_none()
      .when(i > 0, (el) => el.child(div().h(1).mx(6).my(3).bg(t.border)))
      .child(h_flex().px(8).pt(7).pb(4).gap(8).text_size(11).text_color(t.dim)
        .child(div().flex_none().font_semibold().text_color(t.muted).child(String(g.index)))
        .when(g.name !== String(g.index), (el) => el.child(div().min_w(0).truncate().child(g.name))))
      .child(h_flex().px(4).pb(4).gap(8)
        .child(v_flex().flex_1().min_w(0).gap(1).children(g.rows.map(row)))
        .when(Boolean(g.map), (el) => el.child(map(g))));
    return v_flex().id(`quick-card-${w.id}`).mt(4).w(maps ? QUICK : QUICK_BARE).p(6).border(1).border_color(t.border)
      .bg(t.popover).shadow_lg()
      // The pointer on the card keeps it (and its reads) as on the badge.
      .on_hover((on, cx) => {
        if (on) {
          this.cardHot = w.id;
          this.dropping?.cancel();
        } else {
          if (this.cardHot === w.id) this.cardHot = null;
          this.leaveHover(w.id, cx);
        }
      })
      // Its presses stay here: none starts a drag of the row under it or opens that row's menu.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
      .child(v_flex().id(`quick-list-${w.id}`).max_h(QUICK_HIGH).overflow_y_scrollbar().children(groups.map(section)));
  }

  // What is listed under a space: its terminals' panes (and mod panes), by tab. A space with
  // one plain shell has nothing to tell, so it gets no rows.
  /** @param {any} w @param {any} ps */
  under(w, ps) {
    const mode = props()?.panes ?? "all";
    if (mode === "none") return { list: [], kept: new Map() }; // kumi: under() also gives `kept`
    const out = [];
    (w.tabs ?? []).forEach((/** @type {any} */ tab, /** @type {number} */ n) => {
      for (const p of ps) {
        if (p.tab !== tab.id) continue;
        if (mode === "agents" && !p.program?.agent && !p.status) continue;
        out.push({ p, tab, n: n + 1 });
      }
    });
    // kumi: a sub-agent kept as a pane hangs under its parent's row (subRow), not on its own: `kept`
    // finds its pane row again (terminal -> row).
    const here = new Set(out.map((x) => x.p.terminal).filter(Boolean));
    const nested = (/** @type {any} */ x) => Boolean(x.p.terminal && here.has(this.kin.parentOf.get(x.p.terminal)));
    const kept = new Map(out.filter(nested).map((x) => [x.p.terminal, x]));
    const list = out.filter((x) => !nested(x));
    if (list.length === 1 && list[0].p.terminal && list[0].p.program?.shell && !list[0].p.status) return { list: [], kept };
    return { list, kept };
  }

  /** @param {any} id @param {any} cx */
  unfold(id, cx) {
    if (this.shut.has(id)) this.shut.delete(id); else this.shut.add(id); // kumi: if, not a bare ternary
    const live = new Set(spaces().map((s) => s.id));
    localStorage.setItem("spaces.shut", JSON.stringify([...this.shut].filter((x) => live.has(x))));
    cx.notify();
  }

  // One pane under its space: an agent with its status, a shell with its folder, a program
  // with its name. The tab's number in front when the space has more than one tab.
  // kumi: the row and, under it, its sub-agents' rows (subRow), unless folded. `kept`: under()'s.
  // EVA: a tree mark (└ on the `last` row, else ├), a square glyph box, the state's code at the end.
  /** @param {any} w @param {any} t @param {number} tabs @param {Map<any, any>} kept @param {boolean} last */
  paneRow({ p, tab, n }, w, t, tabs, kept, last) {
    const s = sizes();
    const agent = Boolean(p.status) || Boolean(p.program?.agent);
    // kumi: its sub-agents (subTree) count for its state (effectiveStatus). Folded, the row
    // speaks for them: needs you when one does, as before; and the selection when a kept
    // one's pane is in front.
    const subs = p.terminal ? subTree(this.kin.all, p.terminal) : [];
    const folded = subs.length > 0 && this.subsShut(p.terminal);
    const subSts = subs.map((/** @type {any} */ x) => subStatus(x.t, this.kin.listed));
    const status = folded && subSts.includes("blocked") ? "blocked" : effectiveStatus(p.status ?? null, subSts);
    // kumi: the pane in front (inFront), on the selected background; its quieter inks go to `muted`.
    const hiddenFront = folded && subs.some((/** @type {any} */ x) => kept.has(x.t.address) && inFront(w, kept.get(x.t.address)));
    const here = inFront(w, { p, tab }) || hiddenFront;
    const quiet = here ? t.muted : t.dim;
    const label = paneLabel(p, this.titles, home());
    // kumi: an agent in a repository says where under its name (agent-where.js): a taller row.
    const at = agent && p.terminal ? this.where?.[p.terminal] ?? null : null;
    const name = div().min_w(0).truncate().child(label || "");
    const row = h_flex().id(`pane-${p.pane}`).relative().h(at ? s.row + s.row2 - 6 : s.row).flex_none()
      .pl(s.pad + 4).pr(s.pad - 4).gap(6).items_center().cursor_pointer()
      .text_size(s.text).text_color(paneInk(t, here, agent))
      .when(here, (el) => el.font_medium().bg(t.selected).child(rail(t.accent)))
      .when(!here, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .tooltip(this.paneTip(p, agent, at, label))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("pane.focus", { pane: p.pane }))
      // kumi: a middle click closes the pane (the tab with it when it is its last), on release
      // over the row it was pressed on, as on a tab in kumi-tabs.
      .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.midPress = p.pane; })
      .on_mouse_up("middle", (_e, cx) => { cx.stop_propagation(); if (this.midPress === p.pane) run("pane.close", { pane: p.pane }); this.midPress = null; })
      .when(tabs > 1, (el) => el.child(div().w(9).flex_none().font_family(monoFont()).text_size(s.mono - 1).text_color(quiet).child(String(n))))
      .child(treeCell(last ? "└" : "├", t.input, 10))
      .child(paneGlyph(t, p.program, here ? t.foreground : t.muted, s.glyph))
      .child(at ? v_flex().flex_1().min_w(0).child(name).child(whereLine(at, quiet)) : name.flex_1())
      .child(this.paneEnd(p, agent, status, t, quiet))
      .when(subs.length > 0, (el) => el.child(this.subFold(p.terminal, subs.length, folded, mostUrgent(subSts), t)));
    if (folded) return [row];
    return [row, ...subs.map((/** @type {any} */ x) => this.subRow(x, w, t, tabs, kept, last))];
  }

  // kumi: a session's title leads the tooltip: the row often cuts it.
  /** @param {any} p @param {boolean} agent @param {any} at @param {any} label */
  paneTip(p, agent, at, label) {
    const tip = [agent ? this.titles?.[p.terminal] : null, p.program?.name, p.cwd ? tilde(p.cwd) : null, at ? at.tip : p.branch];
    return tip.filter(Boolean).join(" · ") || label || "";
  }

  // kumi: a pane row's end: an agent's state code (none at rest), a shell's program, another
  // program's folder; nothing for a mod's pane.
  /** @param {any} p @param {boolean} agent @param {string} status @param {Record<string, `#${string}`>} t @param {import("gpui-kit").Color} quiet */
  paneEnd(p, agent, status, t, quiet) {
    if (agent && status && status !== "idle") return code(t, status, true);
    const side = agent ? null : paneSide(p, false, null);
    if (!side) return div().flex_none();
    return div().flex_none().max_w(90).truncate().font_family(monoFont()).text_size(sizes().mono).text_color(quiet).child(side);
  }

  // kumi: whether an agent's sub-agents are folded: the `helpers` option's default, unless a fold
  // click made this one the exception (subsFolded keeps the exceptions).
  /** @param {any} addr */
  subsShut(addr) {
    return (layoutOptions().helpers === "folded") !== this.subsFolded.has(addr);
  }

  // kumi: an agent's helpers' states, depth first (subTree + subStatus), for its effective state.
  /** @param {any} addr */
  subStates(addr) {
    return subTree(this.kin.all, addr).map((/** @type {any} */ s) => subStatus(s.t, this.kin.listed));
  }

  // kumi: the sub-agents' chevron (Orca's); folded, their count in the most urgent one's color.
  /** @param {any} addr @param {number} n @param {unknown} folded @param {any} top @param {any} t */
  subFold(addr, n, folded, top, t) {
    const s = sizes();
    const show = n === 1 ? "Show 1 sub-agent" : `Show ${n} sub-agents`;
    return h_flex().id(`subs-fold-${addr}`).h(s.row - 8).px(3).gap(3).flex_none().items_center()
      .border(1).border_color(veil(t.raised, "00")).font_family(monoFont()).text_size(s.mono)
      .text_color(folded && top ? tone(t, top) : t.dim)
      .tooltip(folded ? show : "Hide sub-agents")
      .hover((h) => h.border_color(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (this.subsFolded.has(addr)) this.subsFolded.delete(addr); else this.subsFolded.add(addr);
        localStorage.setItem("subs.folded", JSON.stringify([...this.subsFolded]));
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(s.mono - 1))
      .when(folded, (el) => el.child(String(n)));
  }

  // kumi: a sub-agent under its parent's pane row (Orca's): tree marks under the parent's glyph, a
  // small glyph box, its name, its state's code. A click focuses its pane when it was kept, else peeks it.
  // `last`: its parent pane is the space's last, else the pane column's │ runs through it.
  /** @param {any} x @param {any} w @param {Record<string, `#${string}`>} t @param {number} tabs @param {any} kept @param {boolean} last */
  subRow(x, w, t, tabs, kept, last) {
    const s = sizes();
    const k = x.t;
    // kumi: a kept child's row takes its own helpers into account, like its parent pane row does.
    const st = effectiveStatus(subStatus(k, this.kin.listed), this.subStates(k.address));
    const pane = kept.get(k.address);
    const here = Boolean(pane && inFront(w, pane));
    const name = this.titles?.[k.address] || subName(k);
    return h_flex().id(`sub-${k.address}`).relative().h(s.row).flex_none().pl(s.pad + 4).pr(s.pad - 4).gap(6).items_center().cursor_pointer()
      .text_size(s.text - 1).text_color(here || st === "blocked" ? t.foreground : t.muted)
      .when(here, (el) => el.font_medium().bg(t.selected).child(rail(t.accent)))
      .when(!here, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .tooltip(subTip(k, name, pane))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => {
        if (pane) return run("pane.focus", { pane: pane.p.pane });
        return k.proc ? openSubagent(k, name, st) : run("terminal.peek", { terminal: k.address });
      })
      .when(tabs > 1, (el) => el.child(div().w(9).flex_none()))
      .child(treeCell(last ? "" : "│", t.input, 10))
      .child(h_flex().flex_none().h_full().children(x.lines.map((/** @type {string} */ l) => treeCell(l, t.input, Math.round(s.mono * 1.25)))))
      .child(paneGlyph(t, k.program, here ? t.foreground : t.muted, s.glyph - 4))
      .child(div().flex_1().min_w(0).truncate().child(name))
      .when(Boolean(st) && st !== "idle", (el) => el.child(code(t, st, true)));
  }

  /** @param {any} r @param {any} t @param {any} crew @param {string} tint @param {import("herdr").PaneInfo[]} ps */
  row(r, t, crew, tint, ps) {
    const w = r.w;
    const { list, kept } = this.under(w, ps);
    const shown = list.length > 0 && !this.shut.has(w.id);
    // kumi: the space's row is lit only when the pane in front isn't listed under it (a kept
    // sub-agent's pane included: its parent's row or its own carries the selection).
    const lit = w.active && !(shown && [...list, ...kept.values()].some((x) => inFront(w, x)));
    const head = this.head(r, t, crew, tint, list.length > 0, lit);
    if (!shown) return head;
    const tabs = new Set(list.map((x) => x.tab.id)).size;
    // kumi: the panes on tree marks under the space's row, full width, so the pane in front's
    // selected background and accent rail reach the sidebar's edge.
    return v_flex().id(`space-box-${w.id}`).flex_none().pb(2)
      .child(head)
      .children(list.flatMap((x, k) => this.paneRow(x, w, t, tabs, kept, k === list.length - 1)));
  }

  // kumi: a square button at a space row's end (or the list's head); its press starts no drag.
  /**
   * @param {any} id
   * @param {Record<string, `#${string}`>} t
   * @param {import("gpui-kit").Color} ink
   * @param {string} tip
   * @param {string} name
   * @param {any} act
   */
  headButton(id, t, ink, tip, name, act) {
    const s = sizes();
    return div().id(id).size(s.row - 6).flex_none().flex().items_center().justify_center()
      .border(1).border_color(veil(t.raised, "00")).text_color(ink)
      .hover((h) => h.border_color(t.raised).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(svg(`mods/workspace-chrome/${name}.svg`).size(s.mono));
  }

  // kumi: a space row's mark: a worktree's branch; else, after the `space_marks` option, a letter
  // tile in the space's color, or its color square and its number.
  // kumi: a space's chosen marker where its fallback mark stood: its emoji as text, its icon
  // tinted with the space's own color. In the normal mode it replaces only the square (a
  // worktree's branch included, centred in the same box): the number follows it in its own
  // column. In the letter mode it replaces the tile, with no number, as before.
  /** @param {any} w @param {any} mark @param {any} t @param {number} size */
  customMark(w, mark, t, size) {
    // kumi: emoji and icon share one centred square box: a bare emoji rides its line box and a
    // bare icon its own size, so neither sits on the title line like the other.
    const glyph = mark.emoji ? div().text_size(size).child(mark.emoji)
      : svg(mark.icon).size(size).flex_none().text_color(spaceFill(t, w.id));
    return h_flex().size(size).flex_none().items_center().justify_center().child(glyph);
  }

  /** @param {any} w @param {number} i @param {any} tree @param {any} t @param {import("gpui-kit").Color} ink @param {any} tint */
  spaceMark(w, i, tree, t, ink, tint) {
    const s = sizes();
    const fill = spaceFill(t, w.id);
    const letters = lettersOn();
    // kumi: a marker chosen in Edit space… stands before the title, in place of every fallback
    // (a worktree's branch included); without one the row is unchanged.
    const chosen = markOf(shared(SPACE_MARKS_KEY), w.id);
    let mark;
    if (!letters) {
      // kumi: one leading box for every glyph, so the number after it keeps one column: a
      // chosen emoji or icon in its box, else the colour square or a worktree's branch
      // centred in that same box. A branch alone leaves the number's place empty.
      const glyphW = s.text + 1;
      const centred = (/** @type {any} */ el) => h_flex().w(glyphW).flex_none().items_center().justify_center().child(el);
      const number = div().w(s.mono * 1.3).flex_none().font_family(monoFont()).text_size(s.mono).text_color(ink).child(two(i + 1));
      const numbered = (/** @type {any} */ leading) => h_flex().flex_none().gap(6).items_center().child(leading).child(number);
      if (chosen) mark = numbered(this.customMark(w, chosen, t, glyphW));
      else if (tree) mark = centred(svg("mods/workspace-chrome/branch.svg").size(s.mono + 1).flex_none().text_color(ink));
      else mark = numbered(centred(div().size(7).flex_none().bg(fill)));
    }
    else if (chosen) mark = this.customMark(w, chosen, t, s.text + 1);
    else if (tree) mark = svg("mods/workspace-chrome/branch.svg").size(s.mono + 1).flex_none().text_color(ink);
    else mark = h_flex().size(s.row - 8).flex_none().items_center().justify_center()
      .bg(alpha(fill, tint) ?? t.selected).border(1).border_color(alpha(fill, "73") ?? t.raised)
      .font_family(monoFont()).text_size(s.label).font_bold().text_color(fill).child(spaceAvatar(w.name));
    // kumi: one slot for every mark (markSlot), so titles line up; the number's place stays
    // empty on a worktree row, and in the letter mode on every row.
    return h_flex().w(markSlot(s, letters)).flex_none().items_center().child(mark);
  }

  // kumi: what follows a space's name. Inline (the default): a repo's branch and changes, else its
  // folder unless the name says it; a repo's folder instead with `inline_place` on folder. Below (the
  // `git_line` option): the folder beside the name, the branch and changes on a line under it.
  /** @param {any} t @param {import("gpui-kit").Color} ink */
  placeLines({ w, g, tree, at }, t, ink) {
    const s = sizes();
    const folderEl = (/** @type {string} */ text) => div().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis_start()
      .font_family(monoFont()).text_size(s.mono).text_color(ink).child(text);
    const gitEl = g ? this.gitLine(g, tree, w.name, t, w.id, ink) : null;
    const opts = layoutOptions();
    const shown = at && tilde(at) !== w.name ? tilde(at) : null;
    if (opts.git_line === "below") return { beside: shown ? folderEl(shown) : null, under: gitEl };
    if (g && opts.inline_place === "folder") return { beside: shown ? folderEl(shown) : null, under: null };
    if (g) return { beside: gitEl, under: null };
    const folder = at && base(at) !== w.name && tilde(at) !== w.name ? tilde(at) : null;
    return { beside: folder ? folderEl(folder) : null, under: null };
  }

  // kumi: `lit`, the row carries the selected background and the accent rail (row() decides: only
  // when the pane in front isn't listed). Its secondary ink is then `muted`: `dim` is too faint on
  // `selected`. EVA: one line, the place inline after the name (placeLines; two with `git_line` below).
  /** @param {any} t @param {any} crew @param {any} tint @param {unknown} foldable */
  head({ w, i, g, tree, at }, t, crew, tint, foldable, lit = w.active) {
    const s = sizes();
    const ink = lit ? t.muted : t.dim;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(sp => sp.id === this.pressed);
    const { beside, under } = this.placeLines({ w, g, tree, at }, t, ink);
    const shut = this.shut.has(w.id);
    // kumi: the name goes before the place: it keeps its width (up to 60%), the place truncates first.
    const title = h_flex().min_w(0).gap(6).items_center()
      .child(div().flex_shrink_0().max_w("60%").min_w(0).truncate().font_semibold().text_color(t.foreground).child(w.name))
      .when(Boolean(beside), (el) => el.child(beside));
    // kumi: on two lines, the mark, the badge and the buttons stay on the name's line, not centred.
    const lineH = s.row - 6;
    const onTitle = (/** @type {any} */ el) => (under ? h_flex().h(lineH).flex_none().items_center().child(el) : el);
    return this.draggable(h_flex()
      .relative().id(`space-${w.id}`).h(under ? s.row + s.row2 - 6 : s.row).flex_none().pl(tree ? s.pad + 10 : s.pad).pr(s.pad - 6).gap(6)
      .when(Boolean(under), (el) => el.items_start())
      .when(!under, (el) => el.items_center())
      .when(lit, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!lit, (el) => el.hover((h) => h.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id && this.cards?.[w.id]?.[0] !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, bar => bar.bottom(0))
          .when(fromIndex > i, bar => bar.top(0)),
      ))
      .on_mouse_down("right", (_e, cx) => this.menu(w, cx))
      .child(onTitle(this.spaceMark(w, i, tree, t, ink, tint)))
      .child(under ? v_flex().flex_1().min_w(0).child(title.h(lineH)).child(under) : title.flex_1())
      .when(crew.length > 0, (el) => el.child(onTitle(this.crewBadge(w, crew, t, ink))))
      // A terminal or an agent in this space (kumi-new).
      .child(onTitle(this.headButton(`add-${w.id}`, t, ink, "New terminal or agent here", "plus", () => {
        this.endHover();
        openOverlay({ mod: "kumi-new", kind: "popup", width: 240, height: 460, props: { space: w.id } });
      })))
      .when(foldable, (el) => el.child(onTitle(this.headButton(`fold-${w.id}`, t, ink, shut ? "Show its panes" : "Hide its panes",
        `chevron-${shut ? "right" : "down"}`, (/** @type {any} */ cx) => this.unfold(w.id, cx))))),
    w.id, w.machine ?? null, () => run("space.select", { id: w.id }));
  }

  // kumi: on the rail, the space's number over its color (or its letter tile), lit like a row; a
  // corner square when one of its agents needs you or is done.
  /** @param {any} t */
  compact({ w, i }, t) {
    const s = sizes();
    const fill = spaceFill(t, w.id);
    const urgent = w.status === "blocked" || w.status === "done";
    let mark = div().font_family(monoFont()).text_size(s.mono).font_medium().text_color(w.active ? t.foreground : t.muted)
      .pb(2).border_b(2).border_color(fill).child(two(i + 1));
    if (lettersOn()) mark = h_flex().size(s.row - 8).items_center().justify_center().bg(alpha(fill, "29") ?? t.selected)
      .border(1).border_color(alpha(fill, "73") ?? t.raised).font_family(monoFont()).text_size(s.label).font_bold()
      .text_color(fill).child(spaceAvatar(w.name));
    // kumi: on the rail the chosen marker stands in place of the number or letter fallback.
    const chosen = markOf(shared(SPACE_MARKS_KEY), w.id);
    if (chosen) mark = this.customMark(w, chosen, t, s.text + 1);
    return h_flex().id(`space-${w.id}`).relative().w_full().h(s.row + 2).flex_none().justify_center().items_center()
      .when(w.active, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!w.active, (el) => el.hover((h) => h.bg(t.hover)))
      .tooltip(w.name)
      .on_mouse_down("right", (_e, cx) => this.menu(w, cx))
      .on_click(() => run("space.select", { id: w.id }))
      .child(mark)
      .when(urgent, (el) => el.child(div().absolute().top(3).right(5).size(5).bg(tone(t, w.status))));
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const s = sizes();
    const collapsed = narrow();
    // The menu closed after the badge was left (or before): the card may show again.
    if (this.quiet && this.left && !shared(MENU_OPEN)) this.quiet = false;
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    // kumi: spaces() can be partial (at startup, a machine away): a space absent from this
    // draw is not deleted, so its stored color stays, and the palette balances only the
    // spaces in front of us (absent entries do not weigh). A marker is the same: no
    // cleanup here, readers normalize per entry (markOf).
    const stored = /** @type {Record<string, string>} */ (shared("space.colors") ?? {});
    const assigned = /** @type {Record<string, string>} */ ({});
    for (const p of sp) {
      if (stored[p.id] || assigned[p.id] || p.name === "~") continue;
      const uses = (/** @type {string} */ c) => sp.filter((q) => (assigned[q.id] ?? stored[q.id]) === c).length;
      assigned[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
    }
    if (Object.keys(assigned).length) setShared("space.colors", { ...stored, ...assigned });
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    // kumi: EVA head: SPACES and its kanji in the accent, the count, a square +.
    const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(s.text)
      // kumi: publish window pixels; Agents adds its own height before removing zoom.
      .id("spaces-root").on_size_change(({ height }) => {
        const px = Math.round(height);
        if (!checking() && shared("kumi.spacesHeight") !== px) setShared("kumi.spacesHeight", px);
      })
      .child(h_flex().h(s.sec).flex_none().pl(s.pad).pr(s.pad - 6).gap(6).items_center()
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child(heading(t, "Spaces", "作業空間")).child(div().flex_1())
          .child(div().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(two(sp.length))))
        .child(this.headButton("space-new", t, t.dim, "New space", "plus", () => run("space.new"))))
      .child(v_flex().flex_1().min_h(0).pb(14).gap(collapsed ? 0 : 2).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.badgePress = null; cx.notify(); })
        .children(list));
    return withSidebarBackdrop(t, root);
  }
}
