// From Herdr Roundup's roundup-spaces 0.12.0 and Orca's better-sidebar (Apache-2.0); see licenses/.
// kumi: Git enriches rows without reordering spaces.
// Prop: panes = all (default), agents, or none.
// kumi: prop part = edge: a gutter around the work area instead (gutters.js), for the cable.
// The `helpers` option folds sub-agents by default; a fold click keeps the exception.

import { Background, View, div, svg } from "gpui-kit";
import { v_flex, h_flex, HoverCard, ScrollHandle } from "gpui-base";
import { place, badge, badgeStatus, effectiveStatus, subStatus, gitWhere, changesTip, spaceAvatar, rebuilt as isRebuilt } from "./space-text.js";
import { spaces, machines, panes, terminals, agents, run, openOverlay, exec, hc, theme, settings, shared, setShared, watchFolder, window, layout, layoutOptions, checking, props, home, readTextFile } from "herdr";
import { parseStatus, parseRevParse, parseJjLog, JJ_REVS, JJ_TEMPLATE } from "./git-parse.js";
import { quicklook, fingerprint } from "./pane-map.js";
import { coreDocument } from "./core-doc.js";
// kumi: the agents' session titles, for the pane rows and kumi-agents (shared SESSION_TITLES).
import { lookSessions } from "./session-titles.js";
import { paneGlyph } from "./pane-glyph.js";
import { clean, paneLabel, SESSION_TITLES } from "./pane-label.js";
// kumi: where each agent works (jj bookmark or git branch, workspace or worktree), under its name.
import { lookWhere, AGENT_WHERE } from "./agent-where.js";
// kumi: a space's chosen marker (shared space.marks), apart from its name (space-mark.js).
import { SPACE_MARKS_KEY, markOf } from "./space-mark.js";
// kumi: sub-agents that are child processes of an agent, without a terminal (proc-kids.js).
import { agentPid, lookProcKids, processLook, PROC_KIDS } from "./proc-kids.js";
// kumi: sub-agents that run inside an agent's process, from their transcripts (session-kids.js).
import { kidsDir, lookPiKids, lookSessionKids, parseListing } from "./session-kids.js";
import { openSubagent, subagentHint } from "./subagent-open.js";
import { agentVariant, button, code, floatingBackground, iconButton, kanjiOn, label, lead, meta, mix, monoFont, paint, plate, secHead, sizes, spaceMark, stateNode, tabGap, unzoom, veil, wash, wire, wireHead, wireSub, withSidebarBackdrop } from "./eva.js";
import { wordFor } from "./words.js";
import { CABLE } from "./cable.js";
// kumi: the cable, from the front pane's row to that pane.
import { CableStart, Gutter } from "./gutters.js";
import { FrontRow } from "./front-row.js";
import { COUNTER, foldedSpace, headFit, headPlace, pageOf, spacing, subLines, titleFit, whereParts, wiring } from "./space-rows.js";
// names: what is drawn is made up while shared `names.hidden` is on; the rest keeps the real names.
import { namesFor } from "./hidden-names.js";

// names: set at each draw.
let names = namesFor(false);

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
// kumi: a program's word at its row's end: a shell's name, any other program's folder; none for a
// mod's pane.
/** @param {any} p */
function paneSide(p) {
  if (!p.terminal) return null;
  if (p.program?.shell) return p.program?.name;
  return p.cwd ? names.folder(base(p.cwd), p.cwd) : null;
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
/** @param {any} k @param {any} name @param {any} pane @param {string | null} whole its title in full, when `name` is a part of it */
function subTip(k, name, pane, whole) {
  const said = whole ? `${name} · ${whole}` : name;
  if (pane) return said;
  return `${said} · ${k.proc ? `sub-agent: ${subagentHint()}` : "sub-agent without a pane: click to peek"}`;
}
// kumi: the line under an agent's name: the branch it works on, after its workspace or worktree when
// that isn't the main one (agent-where.js), in a slightly clearer ink. `end`: its sub-agents' fold.
/** @param {any} t @param {any} at @param {import("gpui-kit").Color} ink @param {any} end */
function whereLine(t, at, ink, end) {
  const s = sizes(), { branch, tree } = whereParts(at.text);
  const clearer = ink === t.dim ? t.muted : mix(t.muted, t.foreground, 0.5);
  return h_flex().absolute().left(s.wire.width + 2 + s.glyph + ROW_GAP).right(ROW_END).top(s.row - 3).h(s.row2).gap(8).items_center()
    .font_family(monoFont()).text_size(s.mono - 0.5).font_normal().text_color(ink)
    .when(Boolean(tree), (el) => el.child(div().min_w(0).truncate().text_color(clearer).child(`\u25c7 ${tree}`)))
    .child(div().min_w(0).truncate().child(branch))
    .child(div().flex_1()).children([end].filter(Boolean));
}
// kumi: a space's color (shared `space.colors`: a theme color's name or a hex), the accent by default.
/** @param {any} t @param {any} id */
function spaceFill(t, id) {
  const color = (shared("space.colors") ?? {})[id] ?? "ansi6";
  return color.startsWith("#") ? color : (t[color] ?? t.accent);
}
const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
// kumi: the `space_marks` option: a letter, else the space's number.
const lettersOn = () => layoutOptions().space_marks === "letter";
// kumi: the measures every row of the block shares: the gap between its parts, the room at its end.
const ROW_GAP = 7;
const ROW_END = CABLE.node + 4; // kumi: the cable's node, on the front row, keeps clear of what ends it
// kumi: a branch's icon, on its own line under a space's name, and the gap after it, as in a pane's header.
const BRANCH = "mods/workspace-chrome/branch.svg";
const BRANCH_GAP = 4;
// kumi: the room of the list's scrollbar, once it has more rows than it shows (as in kumi-agents).
const SCROLLBAR = 11;
// kumi: a small button of a space's row, and the room it takes there.
const TOOL = 18;
const TOOLS = TOOL - 1;
// On Glass the canvas is a hole: the block keeps one plate, and a line where a gap would be.
const isGlass = (/** @type {any} */ t) => t.canvas?.length === 9 && t.canvas.endsWith("00");
// kumi: ahead, behind and changed files, as one text.
const changesText = (/** @type {any} */ g) => [["\u2191", g?.ahead], ["\u2193", g?.behind], ["\u00b1", g?.dirty]]
  .filter(([, n]) => n > 0).map(([sign, n]) => `${sign}${n}`).join(" ");
/** A row's plate. On Glass the block's one plate is behind it; on the rail, a line then marks each cell. @param {any} t @param {any} el @param {boolean} [rail] */
function onPlate(t, el, rail = false) {
  if (!isGlass(t)) return el.bg(t.chrome);
  return rail ? el.relative().child(div().absolute().left(0).right(0).top(1 - sizes().between.other).h(1).bg(t.raised)) : el;
}
// kumi: what the spaces that list nothing share: a surface between the plates' and what is behind them.
/** @param {any} t @param {any} el */
const onCalm = (t, el) => (isGlass(t) ? el : el.bg(mix(t.chrome, t.canvas, 0.35)));
// kumi: the band under a space's first line, and the secondary ink on it. A space that lists its panes
// has a grey one that fades out: it reads as a heading, and a full plate stays the mark of the pane in
// front (`selected` is too close to any grey for a second one). The space shown is tinted with the accent,
// never filled with it (it would outshout that pane and what needs you). One that lists nothing has none,
// unless shown: the tint then covers its branch's line too (`height`). Veils: Glass stays see-through.
/** @param {any} t @param {boolean} on @param {boolean} open @param {number} height @returns {{ ground: any, ink: import("gpui-kit").Color }} */
function band(t, on, open, height) {
  const box = () => div().absolute().left(0).right(0).top(0).h(height);
  if (on) return { ground: box().bg(veil(t.accent, "4d")), ink: mix(mix(t.chrome, t.accent, 0.3), t.foreground, 0.85) };
  if (!open) return { ground: null, ink: t.dim };
  const fade = Background.linear_gradient(90, veil(t.raised, isGlass(t) ? "2b" : "c0"), veil(t.raised, "00"));
  return { ground: box().child(paint(fade)), ink: t.dim };
}
// kumi: a state at a row's end, where NEED and DONE are plates and nothing says idle: at work, a mark
// that breathes. `ink`: another color, for a sub-agent whose node already has the state's.
/** @param {any} t @param {any} status @param {import("gpui-kit").Color} [ink] */
function stateMark(t, status, ink) {
  if (status === "blocked" || (status === "done" && !ink)) return code(t, status);
  if (status === "done") return lead(status, ink);
  if (status !== "working") return null;
  return lead(status, ink ?? t.working).loop("opacity", { from: 0.4, to: 1, period: 2000 });
}
// kumi: a wire passing by, `height` px of it: what draw.js's rows don't cover (a two-line head, a
// sub-agent of a sub-agent).
/** @param {any} t @param {number} x @param {number} top @param {number} height @param {boolean} lit */
const passing = (t, x, top, height, lit) => div().absolute().left(x - (lit ? 1 : 0.5)).top(top).w(lit ? 2 : 1).h(height)
  .bg(lit ? t.accent : veil(t.dim, "8c"));

// kumi: a tab's number, in a cell as high as the tab's rows, at the left of their plate: what tells a
// tab from the next, and tabs from spaces, whatever the theme does with a gap. `on`: the tab shown.
/** @param {any} t @param {ReturnType<typeof sizes>} s @param {number} n @param {boolean} on @param {number} height */
function tabCell(t, s, n, on, height) {
  const rest = isGlass(t) ? t.raised : veil(t.raised, "99");
  return div().flex_none().w(s.wire.cell).h(height).bg(on ? veil(t.accent, "33") : rest)
    .child(h_flex().w_full().h(s.row).items_center().justify_center()
      .font_family(monoFont()).text_size(s.compact ? 9 : 10).font_medium().text_color(on ? t.accent : t.muted).child(String(n)));
}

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
const where = (/** @type {import("herdr").SpaceInfo} */ s, /** @type {string} */ folder) => JSON.stringify([s.machine ?? null, folder]);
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


// A space speaks up only when something in it needs you.
/** @param {string} status */
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

/** @param {any} t @param {string | number} status */
export function tone(t, status) {
  return t[status] ?? t.unknown;
}

/** @param {string} key @returns {Set<any>} empty when nothing readable was kept */
function savedSet(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return new Set(); }
}

/** A pane's state with its sub-agents'; folded, one that needs you speaks through its row.
 * @param {any} p @param {any[]} subs @param {boolean} folded */
const rowStatus = (p, subs, folded) =>
  (folded && subs.includes("blocked") ? "blocked" : effectiveStatus(p.status ?? null, subs));

export default class Spaces extends View {
  /** @param {any} _props @param {any} cx */
  init(_props, cx) {
    if (props()?.part === "edge") { this.edge = new Gutter(props().side, cx); return; }
    this.cable = cx.new(CableStart);
    this.kinds = new Map(); // the list's children that are spaces, as last drawn -> "open" (its panes listed) or "line"
    this.noteHeights = {}; // machine -> its login note's, as measured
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
    this.frontRow = new FrontRow(this.scroll, () => { if (narrow()) return null; return this.scrolls ? SCROLLBAR : 0; });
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
    this.folded = savedSet("machines.folded");
    // Spaces whose panes are folded away.
    this.shut = savedSet("spaces.shut");
    // kumi: agents whose sub-agents are folded away, and the sub-agents' view of the last draw.
    this.subsFolded = savedSet("subs.folded");
    this.kin = { all: [], listed: new Map(), parentOf: new Map() };
    this.hotHead = null; // the space whose row is under the pointer: it shows its buttons
    this.foldable = new Set(); // the spaces drawn last that can fold
    this.width = 0; // the block's own, in window pixels
    this.scrolls = false; // the list is longer than what it shows, at the last look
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
    this.where = /** @type {Record<string, import("./agent-where.js").Place>} */ (shared(AGENT_WHERE) ?? {});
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
    const pi = Array.from(this.piKids.values()).flatMap((last) => last.rows);
    // A native Pi runner can also appear in the independent process scan.
    // Replace only an unambiguous (terminal, PID) match, preserving its subtree.
    const runners = new Map();
    for (const k of pi) {
      if (!k.runnerPid) continue;
      const key = `${k.root}:proc:${k.runnerPid}`;
      runners.set(key, runners.has(key) ? null : k.address);
    }
    const rows = [];
    for (const k of this.otherKids) {
      if (runners.get(`${k.root}:${k.address}`)) continue;
      const parent = runners.get(`${k.root}:${k.parent}`);
      rows.push(parent ? { ...k, parent } : k);
    }
    rows.push(...pi);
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
    // kumi: the scrollbar's room follows the list's length, known only once drawn.
    const scrolls = this.scroll.content_size().height > this.scroll.viewport_size().height + 1;
    const placed = this.frontRow.place(), moved = scrolls !== this.scrolls || placed;
    this.scrolls = scrolls;
    if (moved || sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  /** @param {number} now @param {import("herdr").SpaceInfo[]} sp @param {import("herdr").PaneInfo[]} ps */
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, place(s, ps));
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
      let next = null;
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) next = (JSON.parse(r.stdout).machines ?? []).filter((/** @type {any} */ m) => !m.temporary); } catch {}
      // kumi: an answer that changes nothing (or no answer) redraws for nothing: only a different list notifies.
      if (next && JSON.stringify(next) !== JSON.stringify(this.machines)) { this.machines = next; cx.notify(); }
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
    openOverlay({ mod: "kumi-side", kind: "popup", frame: "none", width: 220, height: 313, props: { menu: "space", space: w.id } });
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
    cx.spawn(async (/** @type {any} */ cx) => {
      const { doc, why } = await coreDocument(machine ?? null);
      this.reading.delete(key);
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

  // kumi: one read of the three lists a draw is built from, shared by the whole draw. It is passed
  // along, never kept: event handlers and timers call snapshot() again when they run, so nothing
  // here can act on a drawn-then-changed world (a drag, a fold, a poll).
  snapshot() { return { sp: spaces(), ps: panes(), ms: machines() }; }

  // Spaces in their own order. A worktree is a space like any other: it is not moved under
  // its repo and gets no card (roundup-spaces does both).
  ordered(snap = this.snapshot()) {
    const { sp, ps } = snap;
    // Each space's place key and place, once for this draw: the questions below and the row
    // itself asked where()/place() of the same panes again and again.
    const places = sp.map((w) => place(w, ps));
    const keys = sp.map((w, i) => where(w, places[i]));
    // Answered: git spoke for its place, or it has no place to ask about.
    const answered = (/** @type {number} */ i) => !parseKey(keys[i])[1] || keys[i] in this.git;
    const late = (/** @type {number} */ since) => Date.now() - since > WAIT;
    const firstReady = late(this.start) || sp.every((w, i) => !this.first.has(w.id) || answered(i));
    const ready = (/** @type {number} */ i) => {
      const w = sp[i];
      if (this.shown.has(w.id)) return true;
      if (this.first.has(w.id)) return firstReady;
      this.born[w.id] ??= Date.now();
      return answered(i) || late(this.born[w.id]);
    };
    for (let i = 0; i < sp.length; i++) if (!this.shown.has(sp[i].id) && ready(i)) this.shown.add(sp[i].id);
    this.cards = {};
    this.ordering = null;
    return sp.map((w, i) => ({ w, i, g: this.git[keys[i]] ?? null, tree: false, at: places[i] }))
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
  grouped(t, collapsed, snap = this.snapshot()) {
    const rows = this.ordered(snap);
    const crew = this.readKin();
    const { ps } = snap;
    const one = (/** @type {any} */ r) => (collapsed ? this.compact(r, t) : this.row(r, t, crew[r.w.id] ?? [], ps, snap));
    // Where the active space lands among the children this returns: machine headers, login notes
    // and loading rows count too.
    this.activeAt = -1;
    this.frontRow.clear();
    this.kinds = new Map();
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map((/** @type {any} */ m) => m.name), ...Object.keys(this.reconnecting)])].sort();
    if (!remote.length) {
      if (this.loadingOn(null, snap) && !rows.length) return [this.loadingRow(null, t, collapsed)];
      const all = this.cardRows(rows, one, t, collapsed);
      this.activeAt = all.active;
      return this.spaced(all.items, all.active, t, collapsed);
    }
    // kumi: one section per machine (machineSection), split out of here with its parts below.
    let before = 0;
    let front = -1;
    const list = [null, ...remote].flatMap((m) => {
      const { items, active } = this.machineSection(m, rows.filter((r) => (r.w.machine ?? null) === m), one, t, collapsed, snap);
      if (active >= 0) this.activeAt = front = before + active;
      else if (rows.some((r) => r.w.active && (r.w.machine ?? null) === m)) {
        // Folded with its machine: the cable starts from the machine's own row.
        front = before;
        this.frontRow.source = { el: items[0], mid: sizes().sec / 2 };
      }
      before += items.length;
      return items;
    });
    return this.spaced(list, front, t, collapsed);
  }

  // kumi: the list's children with what stands between them (space-rows.js's spacing()), which is a
  // part of the one that follows: the list scrolls by its children, and spaces that list nothing share a surface.
  // `front`: the child the cable starts from (-1: none).
  /** @param {any[]} list @param {number} front @param {any} t @param {boolean} collapsed */
  spaced(list, front, t, collapsed) {
    const { between } = sizes(), kinds = list.map((el) => this.kinds.get(el) ?? null);
    if (collapsed) {
      this.frontRow.inList(list, front, between.other);
      return list;
    }
    const gaps = spacing(kinds, between);
    const items = list.map((el, i) => {
      const gap = gaps[i];
      if (gap === 0) return el;
      const box = v_flex().flex_none().w_full().pt(gap);
      return this.frontRow.stack((kinds[i] === "line" && kinds[i - 1] === "line" ? onCalm(t, box) : box).child(el), [el], gap);
    });
    this.frontRow.inList(items, front, 0, (i) => (kinds[i] ? gaps[i] : null));
    return items;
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
      v_flex().id(`repo-${g[0].w.id}`).flex_none().gap(sizes().between.other)
        .when(away(g), (el) => el.opacity(0.5))
        .when(Boolean(g[0].tree), (el) => el.child(this.draggable(onPlate(t, h_flex().id(`repo-head-${g[0].w.id}`))
          .h(sizes().row).flex_none().px(sizes().pad).gap(ROW_GAP).items_center()
          .text_size(sizes().mono).text_color(meta(t))
          .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none().text_color(t.dim))
          .child(div().min_w(0).truncate().font_medium().child(names.project(g[0].g.name))), g[0].w.id, g[0].w.machine ?? null)))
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
  loadingOn(m, snap = this.snapshot()) {
    const { sp, ms } = snap;
    const layout = ms.find(k => k.name === m)?.layout;
    return layout === "loading" || (!layout && this.machines.some((/** @type {any} */ k) => k.name === m && k.state === "connected"))
      || sp.some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
  }

  /** @param {null} m @param {any} t @param {unknown} collapsed */
  loadingRow(m, t, collapsed) {
    const s = sizes();
    return this.frontRow.tall(onPlate(t, h_flex(), Boolean(collapsed)).id(`machine-loading-${m ?? "local"}`).h(s.row).flex_none().px(collapsed ? 0 : s.pad).items_center()
      .when(collapsed, el => el.justify_center()).font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(collapsed ? "…" : "Loading…"), s.row);
  }

  // kumi: one machine's part of the list: its header, its login note and its spaces, or a loading
  // row or "New space there"; `active`: the active space's place among these children (-1: none).
  /** @param {any} m @param {string | any[]} mine @param {(r: any) => any} one @param {any} t @param {any} collapsed */
  machineSection(m, mine, one, t, collapsed, snap = this.snapshot()) {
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
    else if (!st.folded) under = [this.loadingOn(m, snap) ? this.loadingRow(m, t, collapsed) : cell(this.machineEmpty(m, t, collapsed))];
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
    const name = names.machine(m);
    if (login) return `${name} needs a login: run hc machine login ${name}. Click for Copy.`;
    if (repair?.busy) return `${name} · connecting…`;
    if (repair?.error) return `${name} · ${names.error(repair.error)} · click to try again`;
    if (rebuilt) return `${name} · rebuilt · click to connect to the new one`;
    return `${name} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}`;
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
    return h_flex().min_w(0).gap(3).items_center().font_family(monoFont()).text_size(sizes().mono - 0.5)
      .child(div().min_w(0).max_w(96).truncate().child(names.error(repair?.error) || "rebuilt ·"))
      .child(div().id(`machine-connect-${m}`).flex_none().text_color(repair?.error ? t.blocked : t.muted)
        .hover(s => s.text_color(t.foreground))
        .tooltip(names.error(repair?.error) || "This machine was rebuilt or replaced. Click to connect to the new one.")
        .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
        .child(repair?.busy ? "Connecting…" : "Connect"));
  }

  /** @param {any} m @param {any} st @param {any} t @param {unknown} collapsed */
  machineHead(m, st, t, collapsed) {
    const { repair, machine, connected, rebuilt, login, folded } = st;
    const s = sizes();
    const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(s.mono + 1).flex_none();
    // kumi: the dot's color as if/else, not nested ternaries.
    let dotColor = t.dim;
    if (repair?.error) dotColor = t.blocked;
    else if (connected) dotColor = t.ansi2;
    const dot = div().absolute().right(-3).bottom(-2).size(6).border_1().border_color(t.chrome).bg(dotColor);
    const railTip = this.machineTip(m, st);
    // kumi: a machine's name heads its spaces on the canvas, like a group of the Agents list.
    return this.frontRow.tall(h_flex().id(`machine-${m ?? "local"}`).h(s.sec).flex_none().pl(collapsed ? 0 : s.pad).pr(collapsed ? 0 : s.pad - 4).gap(s.gap).items_center().text_color(t.dim)
      .when(collapsed, el => el.w(RAIL_CELL).justify_center().tooltip(railTip))
      .cursor_pointer().hover(h => h.bg(t.hover))
      .on_click((_e, cx) => this.machineClick(m, st, collapsed, cx))
      .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
        .flex_none().text_size(s.label).text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
        .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
      .when(!collapsed, el => el.child(icon))
      .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(dot))))
      .when(!collapsed, el => el.child(label(names.machine(m) ?? "This computer", meta(t), s.label).flex_shrink(1).flex_grow(1).min_w(0).truncate())
        .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 0.5).child((machine?.state ?? "asleep").replace(/_/g, " "))))
        .when(rebuilt, el => el.child(this.rebuiltNote(m, st, t)))
        .when(connected, el => el.child(this.headButton(`machine-add-${m ?? "local"}`, t, t.dim, `New space on ${names.machine(m) ?? "this computer"}`, "plus", () => run("space.new", { machine: m ?? "" }))))
        .child(div().size(6).flex_none().bg(dotColor))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(s.mono).flex_none())), s.sec);
  }

  // "New space there": a machine without spaces.
  /** @param {any} m @param {any} t @param {unknown} collapsed */
  machineEmpty(m, t, collapsed) {
    const s = sizes(), plus = svg("mods/workspace-chrome/plus.svg").size(s.mono).flex_none();
    return this.frontRow.tall(onPlate(t, h_flex(), Boolean(collapsed)).id(`machine-new-${m ?? "local"}`).h(s.row).flex_none().px(collapsed ? 0 : s.pad).gap(ROW_GAP).items_center().cursor_pointer()
      .text_size(s.text - 1).text_color(t.muted).hover(h => h.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("space.new", { machine: m ?? "" }))
      .when(collapsed, el => el.w(RAIL_CELL).justify_center().tooltip(`New space on ${names.machine(m) ?? "this computer"}`))
      .child(plus).when(!collapsed, el => el.child("New space there")), s.row);
  }

  // A machine that needs a login: the command to run, and a button that copies it.
  /** @param {any} m @param {any} login @param {any} t */
  loginNote(m, login, t) {
    const copyLabel = this.copiedLogin === login ? "Copied" : "Copy";
    const drawn = `hc machine login ${names.machine(m)}`; // names: Copy copies the real one
    const s = sizes();
    return this.frontRow.tall(onPlate(t, v_flex()).id(`machine-login-${m}`).px(s.pad).py(s.compact ? 3 : 5).gap(3).flex_none()
      .child(div().text_size(s.label).font_semibold().text_color(t.blocked).child("needs a login: run"))
      .child(h_flex().gap(ROW_GAP).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(drawn).font_family(monoFont()).text_size(s.mono).text_color(t.muted).child(drawn))
        .child(button(t, copyLabel).id(`machine-login-copy-${m}`)
          .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })))
      .on_size_change((size, cx) => { this.noteHeights[m] = unzoom(size.height); cx.notify(); }), this.noteHeights[m] ?? 0);
  }

  // kumi: a branch or a folder beside a space's name, or under it, cut at its start: a branch's end
  // (its topic) says more than its prefix (feature/), a path's its folder.
  /** @param {string} text @param {import("gpui-kit").Color} ink @param {number} [size] */
  placeText(text, ink, size = sizes().mono) {
    return div().min_w(0).flex_shrink(9999).overflow_hidden().whitespace_nowrap().text_ellipsis_start()
      .font_family(monoFont()).text_size(size).font_normal().text_color(ink).child(text);
  }

  // kumi: how a repository differs: "↑2 ↓1 ±3"; null when it doesn't.
  /** @param {any} g @param {any} id @param {import("gpui-kit").Color} ink */
  changes(g, id, ink) {
    const text = changesText(g);
    if (!text) return null;
    return h_flex().id(`dirty-${id}`).flex_none().font_family(monoFont()).text_size(sizes().mono).font_medium().text_color(ink)
      .when(g.dirty > 0, (el) => el.tooltip(changesTip(g.dirty))).child(text);
  }

  // The space's agents while its panes aren't listed: a node each for the most urgent three, how many
  // other panes there are, and the worst state. One agent: its tooltip, and a click goes to it. Two or
  // more: the quicklook on hover, and a click goes to the space.
  // kumi: `panes`, how many it hides; `quiet`, the ink of their count; `height`, the row's.
  /** @param {any} w @param {any} crew @param {any} t @param {number} panes @param {import("gpui-kit").Color} quiet @param {number} height */
  crewBadge(w, crew, t, panes, quiet, height) {
    const id = w.id, s = sizes();
    const { nodes, rest, worst } = this.summary(crew, panes);
    const row = h_flex().id(`crew-${id}`).flex_none().h(height).gap(3).items_center()
      .children(nodes.map((/** @type {string} */ st) => stateNode(t, st, s.wire.node - 2)))
      .when(rest > 0, (el) => el.child(div().ml(1).size(5).flex_none().border(1).border_color(t.dim))
        .child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_normal().text_color(quiet).child(String(rest))))
      .when(worst !== null, (el) => el.child(stateMark(t, worst).ml(3)));
    const n = panes === 1 ? "1 pane" : `${panes} panes`;
    if (!crew.length) return row.tooltip(n);
    const many = crew.length > 1;
    // kumi: each agent's helpers fold into its status (summary()); their own states still count for the tooltip.
    const subs = crew.flatMap((/** @type {any} */ a) => this.subStates(a.address));
    const tip = badge(crew.map((/** @type {any} */ a) => badgeStatus(a.status, this.subStates(a.address))), subs).tip;
    const pill = this.hoverCrew(row, id, many)
      .when(!many, (el) => el.tooltip(`${tip} \u00b7 ${n}`))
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
      });
    return many ? this.quickOn(w, crew, t, pill) : pill;
  }

  // kumi: a folded space's nodes, count and worst state (space-rows.js), each agent speaking for its helpers.
  /** @param {any[]} crew @param {number} panes */
  summary(crew, panes) {
    return foldedSpace(crew.map((a) => badgeStatus(a.status, this.subStates(a.address))), panes);
  }

  // kumi: the pointer on what opens a space's quicklook: its agents' nodes, or its number while its
  // panes are listed.
  /** @param {import("gpui-kit").NativeElement} el @param {any} id @param {boolean} many */
  hoverCrew(el, id, many) {
    return el.on_hover((on, cx) => {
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
    });
  }

  /** @param {any} w @param {any} crew @param {any} t @param {any} trigger */
  quickOn(w, crew, t, trigger) {
    // Only the badge entered last can have its card open. The card's layer is above popups: empty
    // while the menu is open, after a jump and during a drag.
    const shown = this.peek === w.id && !this.quiet && !this.jumped && this.pressed === null && !shared(MENU_OPEN);
    return HoverCard.new(`quick-${w.id}`).anchor("top_left").open_delay(400).close_delay(150).trigger(trigger)
      .content(shown ? this.quickCard(w, crew, t) : div());
  }

  // The quicklook: the space's agents by tab, each tab with a map of its panes when the core
  // document has them all (pane-map.js); without, the same rows on a narrower card.
  /** @param {any} w @param {any} crew @param {any} t */
  quickCard(w, crew, t) {
    const machine = w.machine ?? null;
    const groups = quicklook(crew, w.tabs, this.docs[machine ?? ""]?.value ?? null, machine);
    const maps = groups.some((g) => g.map);
    const s = sizes();
    // kumi: a row's state is the agent's effective state: working while a helper works.
    const eff = (/** @type {any} */ a) => effectiveStatus(a.status, this.subStates(a.address));
    const row = (/** @type {any} */ a) => {
      const st = eff(a);
      return h_flex().id(`quick-row-${a.address}`).h(s.row).px(6).gap(ROW_GAP).items_center().cursor_pointer()
        .text_size(s.text - 1).text_color(t.foreground)
        .when(this.lit === a.address, (el) => el.bg(t.hover))
        .hover((h) => h.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.lit = a.address;
          else if (this.lit === a.address) this.lit = null;
          cx.notify();
        })
        .on_click((_e, cx) => this.jump(a, cx))
        .child(paneGlyph(t, a.program, agentVariant(st, { focused: a.focused })))
        .child(div().flex_1().min_w(0).truncate().child(names.title(clean(a.title) || a.program?.name || a.address, a.program?.name)))
        .child(plate(t, st));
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
      .child(h_flex().px(6).pt(6).pb(3).gap(8).text_size(s.label).text_color(meta(t))
        .child(div().flex_none().font_family(monoFont()).font_semibold().text_color(t.muted).child(String(g.index)))
        .when(g.name !== String(g.index), (el) => el.child(div().min_w(0).truncate().child(names.title(g.name, ...g.rows.map((a) => a.program?.name))))))
      .child(h_flex().px(4).pb(4).gap(8)
        .child(v_flex().flex_1().min_w(0).gap(1).children(g.rows.map(row)))
        .when(Boolean(g.map), (el) => el.child(map(g))));
    return v_flex().id(`quick-card-${w.id}`).mt(4).w(maps ? QUICK : QUICK_BARE).p(6)
      .border(1).border_color(t.raised).bg(floatingBackground(t, t.popover)).shadow_lg()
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
    this.keepShut(cx);
  }

  /** @param {any} cx */
  keepShut(cx) {
    const live = new Set(spaces().map((s) => s.id));
    localStorage.setItem("spaces.shut", JSON.stringify([...this.shut].filter((x) => live.has(x))));
    cx.notify();
  }

  // One pane under its space: an agent with its status, a shell with its folder, a program
  // with its name.
  // kumi: the row, its place in the wiring (`wires`, space-rows.js's) and, under it, its sub-agents'
  // rows (subRow), unless folded. `kept`: under()'s.
  /** @param {any} x @param {any} w @param {any} t @param {import("./space-rows.js").Wires} wires @param {Map<any, any>} kept */
  paneRow({ p, tab }, w, t, wires, kept) {
    const s = sizes();
    const agent = Boolean(p.status) || Boolean(p.program?.agent);
    // kumi: its sub-agents (subTree) count for its state (effectiveStatus). Folded, the row
    // speaks for them: needs you when one does, as before; and the selection when a kept
    // one's pane is in front.
    const subs = this.subsOf(p);
    const folded = subs.length > 0 && this.subsShut(p.terminal);
    const subSts = subs.map((/** @type {any} */ x) => subStatus(x.t, this.kin.listed));
    const status = rowStatus(p, subSts, folded);
    // kumi: the pane in front (inFront), on the selected background; its quieter inks go to `muted`.
    const here = inFront(w, { p, tab }) || (folded && this.holdsFront(w, subs, kept));
    const urgent = agent && (status === "blocked" || status === "done");
    const quiet = here || urgent ? t.muted : t.dim;
    const label = names.pane(paneLabel(p, this.titles, home()), p, w.name);
    // kumi: an agent in a repository says where under its name (agent-where.js): a taller row.
    const at = agent && p.terminal ? names.where(this.where?.[p.terminal] ?? null) : null;
    const height = at ? s.row + s.row2 : s.row;
    const fold = subs.length > 0 ? this.subFold(p.terminal, subs.length, folded, mostUrgent(subSts), t) : null;
    const main = h_flex().w_full().h(s.row).gap(ROW_GAP).items_center()
      .child(paneGlyph(t, p.program, "bare", { status: agent ? "idle" : null }))
      .child(div().flex_1().min_w(0).truncate().when(here || (agent && status === "blocked"), (el) => el.font_semibold()).child(label || ""))
      .children([at ? null : fold, this.paneEnd(p, agent, status, t, quiet)].filter(Boolean));
    const row = this.closable(v_flex().id(`pane-${p.pane}`), p.pane).relative().h(height).flex_none()
      .pl(s.wire.width + 2).pr(ROW_END).cursor_pointer()
      .text_size(s.text).text_color(agent || here ? t.foreground : t.muted)
      .when(here, (el) => el.bg(t.selected))
      .when(!here, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .tooltip(this.paneTip(p, agent, at, label, w.name))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .children([agent ? wash(t, status) : null].filter(Boolean))
      .child(wire(t, s, { ...wires, height, status: agent ? status ?? "idle" : null, subs: subs.length > 0 && !folded }))
      .child(main)
      .when(Boolean(at), (el) => el.child(whereLine(t, at, quiet, fold)));
    this.frontRow.tall(row, height);
    if (here) this.frontRow.source = { el: row, mid: s.row / 2 };
    if (folded) return [row];
    return [row, ...subs.map((/** @type {any} */ x, /** @type {number} */ i) =>
      this.subRow(x, w, t, wires.subs, kept, subs[i + 1]?.lines.length > x.lines.length))];
  }

  // kumi: a middle click closes the pane (the tab with it when it is its last), on release over what it
  // was pressed on, as on a tab in kumi-tabs.
  /** @param {any} el @param {string} pane */
  closable(el, pane) {
    return el.on_mouse_down("middle", (/** @type {any} */ _e, /** @type {any} */ cx) => { cx.stop_propagation(); this.midPress = pane; })
      .on_mouse_up("middle", (/** @type {any} */ _e, /** @type {any} */ cx) => {
        cx.stop_propagation();
        if (this.midPress === pane) run("pane.close", { pane });
        this.midPress = null;
      });
  }

  // kumi: a pane's sub-agents (subTree), and whether one of them, kept as a pane, is in front.
  /** @param {any} p @returns {any[]} */
  subsOf(p) { return p.terminal ? subTree(this.kin.all, p.terminal) : []; }

  /** @param {any} w @param {any[]} subs @param {Map<any, any>} kept */
  holdsFront(w, subs, kept) {
    return subs.some((x) => kept.has(x.t.address) && inFront(w, kept.get(x.t.address)));
  }

  // kumi: a session's title in full, when the one shown is only what tells it from another's
  // (session-titles.js); null otherwise.
  /** @param {string} terminal @param {any} program */
  wholeTitle(terminal, program) {
    const whole = this.sessionMemo?.[terminal]?.title, shown = this.titles?.[terminal];
    return shown && whole && whole !== shown ? names.title(whole, program?.name) : null;
  }

  // kumi: a session's title leads the tooltip: the row often cuts it, or shows only what tells it from
  // another's (session-titles.js), whose whole title then follows.
  /** @param {any} p @param {boolean} agent @param {any} at @param {any} label @param {string} space */
  paneTip(p, agent, at, label, space) {
    const tip = [...(agent ? [names.title(this.titles?.[p.terminal], p.program?.name), this.wholeTitle(p.terminal, p.program)] : []), p.program?.name, p.cwd ? names.path(tilde(p.cwd), p.cwd, space) : null, at ? at.tip : names.branch(p.branch)];
    return tip.filter(Boolean).join(" · ") || label || "";
  }

  // kumi: a pane row's end: an agent's state (none at rest), a shell's program, another program's
  // folder; nothing for a mod's pane.
  /** @param {any} p @param {boolean} agent @param {string} status @param {Record<string, `#${string}`>} t @param {import("gpui-kit").Color} quiet */
  paneEnd(p, agent, status, t, quiet) {
    if (agent) return stateMark(t, status);
    const side = paneSide(p);
    if (!side) return null;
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
    return h_flex().id(`subs-fold-${addr}`).h(s.row2 - 1).px(3).mr(-3).gap(3).flex_none().items_center()
      .font_family(monoFont()).text_size(s.mono - 0.5).font_medium()
      .text_color(folded && top ? tone(t, top) : t.dim)
      .tooltip(folded ? show : "Hide sub-agents")
      .hover((h) => h.bg(t.raised).text_color(t.foreground))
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

  // kumi: a sub-agent under its parent's row, hung from its logo: its node, its logo, its name, and
  // its state, a plate only when it needs you. A click focuses its pane when it was kept, else peeks it.
  // `lines`: its agent's wires passing by; `more`: its own sub-agents follow.
  /** @param {any} x @param {any} w @param {Record<string, `#${string}`>} t @param {{ bus: any, split: any }} lines @param {any} kept @param {boolean} more */
  subRow(x, w, t, lines, kept, more) {
    const s = sizes();
    const k = x.t;
    // kumi: a kept child's row takes its own helpers into account, like its parent pane row does.
    const st = effectiveStatus(subStatus(k, this.kin.listed), this.subStates(k.address));
    const pane = kept.get(k.address);
    const here = Boolean(pane && inFront(w, pane));
    const name = this.titles?.[k.address] || subName(k);
    // A sub-agent's own hang from its logo in turn, a step further right (three levels at most:
    // the names need the room).
    const { depth, last, passing: elders } = subLines(x.lines);
    const step = 17 + s.glyph / 2, level = (/** @type {number} */ d) => s.wire.branch + Math.min(d, 2) * step;
    const branch = level(depth - 1);
    const row = h_flex().id(`sub-${k.address}`).relative().h(s.sub).flex_none().pl(branch + 17).pr(ROW_END).gap(ROW_GAP).items_center().cursor_pointer()
      .text_size(s.text - 1).text_color(here || st === "blocked" ? t.foreground : t.muted)
      .when(here, (el) => el.font_semibold().bg(t.selected))
      .when(!here, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .tooltip(subTip(k, names.title(name, k.program?.name), pane, this.wholeTitle(k.address, k.program)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => {
        if (pane) return run("pane.focus", { pane: pane.p.pane });
        return k.proc ? openSubagent(k, name, st) : run("terminal.peek", { terminal: k.address });
      })
      .children(elders.flatMap((on, d) => (on && level(d) < branch ? [passing(t, level(d), 0, s.sub, false)] : [])))
      .child(wireSub(t, { ...s, wire: { ...s.wire, branch } }, { status: st ?? "idle", last, ...lines }))
      .when(more && level(depth) > branch, (el) => el.child(passing(t, level(depth), s.sub / 2 + s.logo / 2 + 1, s.sub / 2 - s.logo / 2 - 1, false)))
      .child(paneGlyph(t, k.program, "bare", { status: "idle" }))
      .child(div().flex_1().min_w(0).truncate().child(names.title(name, k.program?.name)))
      .children([stateMark(t, st, here ? t.muted : t.dim)].filter(Boolean));
    if (here) this.frontRow.source = { el: row, mid: s.sub / 2 };
    return this.frontRow.tall(row, s.sub);
  }

  // kumi: a space's block: its row, then a plate per tab on the wires, unless folded.
  /** @param {any} r @param {any} t @param {any} crew @param {import("herdr").PaneInfo[]} ps */
  row(r, t, crew, ps, snap) {
    const w = r.w;
    const { list, kept } = this.under(w, ps);
    if (list.length > 0) this.foldable.add(w.id);
    const shown = list.length > 0 && !this.shut.has(w.id);
    // kumi: the space's row is lit only when the pane in front isn't listed under it (a kept
    // sub-agent's pane included: its parent's row or its own carries the selection).
    const front = shown ? list.findIndex((x) => inFront(w, x) || this.holdsFront(w, this.subsOf(x.p), kept)) : -1;
    const said = shown && r.g && list.some((x) => this.saysBranch(x.p, r.g));
    const head = this.head(r, t, crew, { panes: list.length, shown, lit: w.active && front < 0, front: front >= 0, said }, snap);
    if (w.active) this.frontRow.source = { el: head, mid: this.headHeight(w, shown) / 2 };
    const rows = [head, ...(shown ? this.tabPlates(list, wiring(list, front), w, t, kept) : [])];
    const box = v_flex().id(`space-box-${w.id}`).flex_none().children(rows);
    this.frontRow.stack(box, rows);
    this.kinds.set(box, shown ? "open" : "line");
    return box;
  }

  // kumi: whether the line under a listed pane says the space's branch: the same name in the same
  // repository, worktrees included.
  /** @param {any} p @param {any} g the space's */
  saysBranch(p, g) {
    const at = (p.status || p.program?.agent) && p.terminal ? this.where?.[p.terminal] : null;
    return Boolean(at) && at.repo === g.repo && whereParts(at.text).branch === g.branch;
  }

  // kumi: a space's tabs: a plate each, its number's cell beside its panes' rows, under a gap only
  // the main bus crosses. A click on the number goes to the tab, a middle click closes its only pane.
  /** @param {any[]} list under()'s @param {import("./space-rows.js").Wires[]} wires @param {any} w @param {any} t @param {Map<any, any>} kept */
  tabPlates(list, wires, w, t, kept) {
    const s = sizes(), starts = wires.flatMap((x, i) => (x.first ? [i] : []));
    return starts.flatMap((from, k) => {
      const mine = list.slice(from, starts[k + 1]), { tab, n } = mine[0];
      const rows = mine.flatMap((x, i) => this.paneRow(x, w, t, wires[from + i], kept));
      const cell = tabCell(t, s, n, Boolean(w.active && tab.active), this.frontRow.total(rows));
      cell.id(`tab-${tab.id}`).cursor_pointer().tooltip(`Tab ${n}`).on_click(() => run("tab.select", { id: tab.id }));
      const alone = mine.length === 1 && ![...kept.values()].some((x) => x.tab.id === tab.id);
      const plate = onPlate(t, h_flex()).w_full().flex_none().items_start()
        .child(alone ? this.closable(cell, mine[0].p.pane) : cell)
        .child(v_flex().flex_1().min_w(0).children(rows));
      return [this.frontRow.tall(tabGap(t, s, wires[from].up), s.wire.gap), this.frontRow.stack(plate, rows)];
    });
  }

  // kumi: a square button at a space row's end; its press starts no drag.
  /**
   * @param {any} id
   * @param {Record<string, `#${string}`>} t
   * @param {import("gpui-kit").Color} ink
   * @param {string} tip
   * @param {string} name
   * @param {any} act
   * @param {number} [size]
   */
  headButton(id, t, ink, tip, name, act, size = TOOL) {
    return iconButton(t, id, `mods/workspace-chrome/${name}.svg`, tip, { size, icon: 12 }).text_color(ink)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); });
  }

  // kumi: what opens a space's row, over the bus: its color, as a tick, then its number; with the
  // `space_marks` option on letters, its chosen marker or its initial. A worktree keeps its branch mark.
  // The tick runs down to the branch's line when there is one (`more` px): two lines, one space.
  /** @param {any} w @param {number} i @param {any} tree @param {any} t @param {import("gpui-kit").Color} ink @param {number} more */
  badgeOf(w, i, tree, t, ink, more) {
    const s = sizes(), { h } = s.wire.badge, chosen = lettersOn() ? markOf(shared(SPACE_MARKS_KEY), w.id) : null;
    const box = h_flex().relative().flex_none().w(s.wire.head).h(h).pl(3).items_center().justify_center()
      .font_family(monoFont()).text_size(s.mono).font_semibold().text_color(ink)
      .child(div().absolute().left(0).top(0).w(3).h(h + more).bg(spaceFill(t, w.id)));
    if (chosen) return box.child(spaceMark(h - 2, { color: ink, ...chosen }));
    if (tree) return box.child(spaceMark(h - 2, { color: ink, icon: BRANCH }));
    return box.child(lettersOn() ? spaceAvatar(names.project(w.name)) : two(i + 1));
  }

  // kumi: a marker chosen in Edit space… beside the number, in the column of the logos below. Once
  // one space has a marker every row keeps that column, so the names line up; null without any. An
  // icon is as quiet as the row's text: the color a person gives a space is its tick's.
  /** @param {any} w @param {import("gpui-kit").Color} ink */
  markBeside(w, ink) {
    if (!this.marked || lettersOn()) return null;
    const s = sizes(), chosen = markOf(shared(SPACE_MARKS_KEY), w.id);
    return div().flex_none().w(s.glyph).flex().justify_center().child(spaceMark(s.logo, { color: ink, ...chosen }));
  }

  // kumi: what follows a space's name (space-rows.js's headPlace()): a repo's name, unless the space's
  // says it, and its branch; a plain folder's path, unless the name says it; a repo's folder instead with
  // `inline_place` on folder. With `git_line` on below, any space's folder goes beside the name, only in
  // the room the whole name leaves (`whole`), and a repo's branch on a line under them, with the repo's
  // name if it has to be said, after a branch's mark. `folder`, `branch` and `repo`: for the tooltip.
  /** @param {any} r @param {boolean} said a listed agent's line says the branch already
   *  @returns {{ beside: string | null, under: string | null, branch: string | null, folder: string | null, repo: string | null, whole: boolean, git: boolean }} `git`: its changes show */
  placeOf({ w, g, tree, at }, said) {
    const opts = layoutOptions(), below = opts.git_line === "below", byFolder = !below && opts.inline_place === "folder";
    const git = (g && gitWhere(g, tree, w.name, names, said)) || null, branch = (g && gitWhere(g, true, w.name, names)) || null;
    const folder = at && tilde(at) !== w.name ? names.path(tilde(at), at, w.name) : null;
    const own = g || below || base(at) !== w.name ? folder : null;
    const place = headPlace({ repo: Boolean(g), git, folder: own, branch: branch !== null && !said }, { below, byFolder });
    const repo = (below && g?.name && names.project(g.name)) || null;
    return { ...place, branch, folder, repo, whole: below, git: Boolean(g) && !byFolder };
  }

  // kumi: a space's first line: lower for one that lists nothing, unless it is the one shown.
  /** @param {any} w @param {boolean} shown */
  headHeight(w, shown) { return shown || w.active ? sizes().row : sizes().sub; }

  // Where a dragged space would land: a line on the side it comes from.
  /** @param {any} t @param {string} id @param {number} i */
  dropLine(t, id, i, snap) {
    if (this.pressed === null || this.over !== id || this.pressed === id) return [];
    const from = (snap ? snap.sp : spaces()).findIndex((sp) => sp.id === this.pressed);
    return [div().absolute().left(0).right(0).h(2).bg(t.accent)
      .when(from < i, (bar) => bar.bottom(0))
      .when(from > i, (bar) => bar.top(0))];
  }

  // kumi: `lit`, the row carries the selected background (row() decides: only when the pane in front
  // isn't listed). Its secondary ink is then `muted`: `dim` is too faint on `selected`. One line,
  // the place inline after the name (placeOf; with `git_line` below, the folder, and the branch under it). `panes`: how
  // many the space lists; `shown`: they are drawn under this row; `front`: the pane in front is one of
  // them; `said`: one of them says the space's branch. A band (band()) runs under its first line, or both.
  /** @param {any} r @param {any} t @param {any} crew @param {{ panes: number, shown: boolean, lit: boolean, front: boolean, said?: boolean }} o */
  head(r, t, crew, { panes, shown, lit, front, said = false }, snap) {
    const { w, i, tree } = r, s = sizes(), top = this.headHeight(w, shown), calm = !shown && !w.active;
    const place = this.placeOf(r, said), { beside, under } = place, { wire } = s;
    const height = under === null ? top : top + s.row2;
    const { ground, ink } = band(t, w.active, shown, shown ? top : height);
    const changes = place.git && this.changes(r.g, w.id, w.active ? ink : t.muted);
    const offBand = lit ? t.muted : t.dim, underInk = shown ? offBand : ink;
    const mark = this.markBeside(w, w.active ? ink : t.muted);
    const from = wire.cell + wire.width + 2, text = from + (mark ? s.glyph + ROW_GAP : 0);
    const tools = this.tools(w, t, ink, panes > 0, shown, top);
    const crewed = !shown && (panes > 0 || crew.length > 0);
    // The name goes first: its place and its changes show when they fit beside it.
    const toolsWidth = tools ? TOOLS * Math.min(panes + 1, 2) : 0;
    const room = this.inner(s) - text - ROW_END - toolsWidth - (crewed ? this.crewWidth(crew, panes, s) + ROW_GAP : 0);
    const counts = changes ? changesText(r.g) : null;
    const fits = headFit(s, room, { name: names.project(w.name), place: beside, changes: counts, whole: place.whole }, ROW_GAP);
    const line = h_flex().w_full().h(top).gap(ROW_GAP).items_center()
      .children([mark].filter(Boolean))
      .child(div().min_w(0).truncate().when(!calm, (el) => el.font_semibold().text_color(t.foreground)).when(fits.place, (el) => el.flex_shrink_0().max_w(Math.max(24, place.whole ? room : room * 0.6))).child(names.project(w.name)))
      .when(fits.place, (el) => el.child(this.placeText(beside, ink)))
      .child(div().flex_1())
      .when(fits.changes, (el) => el.child(changes))
      .when(crewed, (el) => el.child(this.crewBadge(w, crew, t, panes, ink, top)))
      .children([tools].filter(Boolean));
    const row = v_flex().relative().id(`space-${w.id}`).h(height).flex_none().pl(from).pr(ROW_END).text_size(s.text).text_color(t.muted);
    const tip = this.headTip(w, place, { place: fits.place, counts: fits.changes ? null : counts });
    return this.frontRow.tall(this.draggable((calm ? onCalm(t, row) : onPlate(t, row))
      .when(lit, (el) => el.bg(t.selected))
      .when(!lit, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .when(this.pressed === w.id && this.over !== w.id && this.cards?.[w.id]?.[0] !== w.id, (el) => el.opacity(0.5))
      .when(tip !== null, (el) => el.tooltip(tip))
      .on_hover((on, cx) => {
        if (on) this.hotHead = w.id;
        else if (this.hotHead === w.id) this.hotHead = null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => this.menu(w, cx))
      .children([ground].filter(Boolean))
      .when(shown, (el) => el.child(wireHead(t, s, front)))
      .when(shown && height > top, (el) => el.child(passing(t, wire.cell + wire.bus, top, height - top, front)))
      .child(div().absolute().left(0).top((top - wire.badge.h) / 2).child(this.badgeFor(this.badgeOf(w, i, tree, t, this.numberInk(t, w, shown), height - top), w, t, crew, shown)))
      .child(line)
      .when(under !== null, (el) => el.child(h_flex().absolute().left(text).right(ROW_END).top(top - (calm ? 2 : 3)).h(s.row2).gap(BRANCH_GAP).items_center()
        .child(svg(BRANCH).size(s.mono).flex_none().text_color(underInk))
        .child(this.placeText(under ?? "", underInk, s.mono - 0.5))))
      .children(this.dropLine(t, w.id, i, snap)),
    w.id, w.machine ?? null, () => run("space.select", { id: w.id })), height);
  }

  // kumi: the ink of a space's number: it tells the space shown, then the ones that list their panes.
  /** @param {any} t @param {any} w @param {boolean} shown @returns {import("gpui-kit").Color} */
  numberInk(t, w, shown) {
    if (w.active) return t.foreground;
    return shown ? t.muted : t.dim;
  }

  // kumi: a space's row in full when it leaves something out: its path (always a repo's, which may be cut
  // at its start), the branch an agent's line says or that didn't fit, the changes that didn't, and a
  // repo's name when neither the space's, its path nor the line under says it.
  /** @param {any} w @param {ReturnType<Spaces["placeOf"]>} at @param {{ place: boolean, counts: string | null }} o `place`: the one beside the name shows */
  headTip(w, { beside, under, branch, folder, repo, whole }, { place, counts }) {
    const name = names.project(w.name), seen = [place && !whole && beside, under].flatMap((x) => (x ? x.split(" \u00b7 ") : []));
    const known = [...seen, ...(folder ?? "").split("/"), name].map((x) => x.toLowerCase());
    const out = [folder, branch].filter((x) => x && !seen.includes(x));
    const rest = [...out, repo && !known.includes(repo.toLowerCase()) && repo, counts].filter(Boolean);
    return rest.length > 0 ? [name, ...rest].join(" \u00b7 ") : null;
  }

  // kumi: while its panes are listed, a space's agents have no nodes on its row: the quicklook of two
  // or more opens on its number instead.
  /** @param {any} box badgeOf()'s @param {any} w @param {any} t @param {any[]} crew @param {boolean} shown */
  badgeFor(box, w, t, crew, shown) {
    if (!shown || crew.length < 2) return box;
    return this.quickOn(w, crew, t, this.hoverCrew(div().id(`crew-${w.id}`).child(box), w.id, true));
  }

  // kumi: a space row's buttons: + (a terminal or an agent in it, kumi-new) and its fold. At rest only
  // the space in front and a folded one show them; the others under the pointer.
  /** @param {any} w @param {any} t @param {import("gpui-kit").Color} ink @param {boolean} foldable @param {boolean} shown @param {number} height the row's */
  tools(w, t, ink, foldable, shown, height) {
    const size = Math.min(TOOL, height);
    if (!w.active && (shown || !foldable) && this.hotHead !== w.id) return null;
    const add = this.headButton(`add-${w.id}`, t, ink, "New terminal or agent here", "plus", () => {
      this.endHover();
      openOverlay({ mod: "kumi-new", kind: "popup", width: 240, height: 460, props: { space: w.id } });
    }, size);
    const row = h_flex().flex_none().ml(-3).mr(-5).child(add);
    if (!foldable) return row;
    return row.child(this.headButton(`fold-${w.id}`, t, ink, shown ? "Hide its panes" : "Show its panes",
      `chevron-${shown ? "down" : "right"}`, (/** @type {any} */ cx) => this.unfold(w.id, cx), size));
  }

  // kumi: the list's width without zoom, and about what a folded space's nodes and state take of it.
  /** @param {ReturnType<typeof sizes>} s */
  inner(s) { return (this.width > 0 ? this.width / (Number(settings().zoom) || 1) : s.side) - (this.scrolls ? SCROLLBAR : 0); }

  /** @param {any[]} crew @param {number} panes @param {ReturnType<typeof sizes>} s */
  crewWidth(crew, panes, s) {
    const { nodes, rest, worst } = this.summary(crew, panes);
    const state = worst === "working" ? 8 : s.label * 4.2;
    return nodes.length * (s.wire.node + 3) + (rest > 0 ? 9 + String(rest).length * s.mono * 0.62 : 0) + (worst ? state + 6 : 0);
  }

  // kumi: folds every space that lists panes, or shows them all again when all are folded.
  /** @param {any} cx */
  foldAll(cx) {
    const all = [...this.foldable], shut = all.every((id) => this.shut.has(id));
    for (const id of all) if (shut) this.shut.delete(id); else this.shut.add(id);
    this.keepShut(cx);
  }

  // kumi: on the rail, a space's number (or its marker) beside its color, the one in front filled
  // with the accent; a node in the corner when one of its agents needs you or is done.
  /** @param {any} r @param {any} t */
  compact({ w, i }, t) {
    const s = sizes(), color = spaceFill(t, w.id);
    const urgent = w.status === "blocked" || w.status === "done";
    const chosen = markOf(shared(SPACE_MARKS_KEY), w.id);
    let ink = w.active ? t.accent_foreground : t.muted;
    if (lettersOn() && !w.active) ink = color;
    const text = lettersOn() ? spaceAvatar(names.project(w.name)) : two(i + 1), markInk = w.active ? ink : color;
    const mark = chosen ? spaceMark(s.logo + 2, { color: markInk, ...chosen })
      : div().font_family(monoFont()).text_size(s.mono).font_semibold().child(text);
    return onPlate(t, h_flex(), true).id(`space-${w.id}`).relative().w_full().h(s.row).flex_none().justify_center().items_center().cursor_pointer().text_color(ink)
      .when(w.active, (el) => el.bg(t.accent))
      .when(!w.active, (el) => el.hover((h) => h.bg(t.hover).text_color(lettersOn() ? ink : t.foreground)))
      .tooltip(names.project(w.name))
      .on_mouse_down("right", (_e, cx) => this.menu(w, cx))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().absolute().left(0).top(0).bottom(0).w(3).bg(color))
      .child(mark)
      .when(urgent, (el) => el.child(div().absolute().top(2).right(3).child(stateNode(t, w.status, s.wire.node - 2))));
  }

  // kumi: how many spaces stand entirely above or below what the list shows (FrontRow counts them): with
  // gaps between blocks, a cut list can look finished. A click brings them into view.
  /** @param {any} t @param {"up" | "down" | "both"} side `both`: one for the two, in a narrow sidebar */
  outOfView(t, side) {
    const s = sizes(), { up, down } = this.frontRow.hidden, count = { up, down, both: up + down }[side];
    if (count === 0) return null;
    const below = side === "down" || (side === "both" && down > 0);
    const said = (/** @type {number} */ n, /** @type {string} */ where) => `${n} more ${n === 1 ? "space" : "spaces"} ${where}`;
    const seen = [side !== "up" && down > 0 && said(down, "below"), side !== "down" && up > 0 && said(up, "above")].filter(Boolean);
    let arrow = below ? "\u2193" : "\u2191";
    if (seen.length > 1) arrow = "\u2195";
    return h_flex().id(`spaces-${side}`).flex_none().h(s.compact ? 16 : 20).px(COUNTER).items_center().cursor_pointer()
      .font_family(monoFont()).text_size(s.mono).font_medium().text_color(t.muted)
      .hover((h) => h.bg(t.raised).text_color(t.foreground))
      .tooltip(seen.join(" \u00b7 "))
      .on_click((_e, cx) => {
        const at = pageOf(this.frontRow.spans, this.scroll.offset().y, this.scroll.viewport_size().height, below);
        if (at < 0) return;
        this.scroll.scroll_to_item(at);
        cx.notify();
      })
      .child(`${arrow} ${count}`);
  }

  // kumi: the block's title: how many spaces, those out of view, a new one, fold or show them all. On
  // the rail, the button alone. Its buttons stay whatever the width (titleFit()).
  /** @param {any} t @param {number} count @param {boolean} collapsed */
  title(t, count, collapsed) {
    const s = sizes(), size = s.compact ? 18 : 22;
    const add = iconButton(t, "space-new", "mods/workspace-chrome/plus.svg", "New space", { size, icon: 14 }).on_click(() => run("space.new"));
    if (collapsed) return h_flex().h(s.sec).flex_none().items_center().justify_center().child(add);
    const all = [...this.foldable], shut = all.length > 0 && all.every((id) => this.shut.has(id));
    const fold = iconButton(t, "space-fold-all", `mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`, shut ? "Show all panes" : "Fold all spaces", { size, icon: 14 })
      .on_click((_e, cx) => this.foldAll(cx));
    const fits = titleFit(s, this.inner(s) + (this.scrolls ? SCROLLBAR : 0), { title: "Spaces", kanji: kanjiOn() ? [...wordFor("Spaces")].length : 0, count: two(count), ...this.frontRow.hidden, buttons: all.length > 0 ? 2 : 1 });
    const counters = { each: ["up", "down"], one: ["both"], none: [] }[fits.counters];
    return secHead(t, "Spaces", [
      ...(fits.count ? [div().flex_none().font_family(monoFont()).text_size(s.mono).font_medium().text_color(t.muted).child(two(count))] : []),
      ...counters.map((side) => this.outOfView(t, /** @type {"up" | "down" | "both"} */ (side))).filter(Boolean),
      h_flex().flex_none().child(add).when(all.length > 0, (el) => el.child(fold)),
    ]);
  }

  /** @param {any} cx */
  render(cx) {
    if (this.edge) return this.edge.render(cx);
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const s = sizes();
    const collapsed = narrow();
    names = namesFor(shared("names.hidden") === true, home);
    // The menu closed after the badge was left (or before): the card may show again.
    if (this.quiet && this.left && !shared(MENU_OPEN)) this.quiet = false;
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    // kumi: this draw's one read of spaces/panes/machines(); grouped() and its sections take it.
    const snap = this.snapshot(), sp = snap.sp;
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
    this.marked = sp.some((p) => markOf(shared(SPACE_MARKS_KEY), p.id) !== null);
    this.foldable = new Set();
    const list = this.grouped(t, collapsed, snap);
    this.frontRow.follow(cx);
    const title = this.title(t, sp.length, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    // kumi: the title on the canvas, a plate per space under it; on Glass one plate for all.
    const root = v_flex().relative().size_full().min_h(0).when(isGlass(t), (el) => el.bg(t.chrome)).text_size(s.text)
      // kumi: publish window pixels; Agents adds its own height before removing zoom.
      .id("spaces-root").on_size_change(({ height, width }, cx) => {
        const px = Math.round(height), wide = Math.round(width) || 0;
        if (!checking() && shared("kumi.spacesHeight") !== px) setShared("kumi.spacesHeight", px);
        if (wide !== this.width) { this.width = wide; cx.notify(); }
      })
      .child(title)
      .child(v_flex().flex_1().min_h(0).gap(collapsed ? s.between.other : 0).when(this.scrolls, (el) => el.pr(SCROLLBAR)).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.badgePress = null; cx.notify(); })
        .on_scroll_wheel((_e, cx) => this.frontRow.follow(cx))
        .children(list))
      // kumi: the scrollbar's thumb held, wherever the pointer goes.
      .on_window_mouse_move((e, cx) => { if (this.scrolls && e.pressed_button === "left") this.frontRow.follow(cx); })
      .child(div().absolute().left(0).top(0).size_full().child(this.cable));
    return withSidebarBackdrop(t, root);
  }
}
