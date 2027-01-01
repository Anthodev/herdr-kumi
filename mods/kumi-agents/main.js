// From Herdr Roundup's roundup-agents 0.12.0; see licenses/.
// kumi: fit the block to its rows and use the session title from Spaces.
// Props: block (default agents), max (optional explicit height limit in layout px).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, settings, checking } from "herdr";
// kumi: the Console look (eva.js): sizes after the `density` option, plates, digits, history strips.
import { agentVariant, code, duration, hazard, heading, historyAxis, historyStrip, iconButton, kanji, label, meta, mix, monoFont, plate, popHead, rail, sizes, stateColor, veil, withSidebarBackdrop } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";
import { HISTORY_KEY, everyMinute, hourOf, shownAge } from "./state-history.js";
import { openSubagent, subagentHint } from "./subagent-open.js";
import { RANK, kidStatus, effectiveStatus, rankStatus } from "./agent-state.js";
// names: what is drawn is made up while shared `names.hidden` is on; the rest keeps the real names.
import { namesFor } from "./hidden-names.js";
import { ManualHeight } from "./manual-height.js";

// names: set at each draw.
let names = namesFor(false);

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

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  // kumi: the width as if/else, not nested ternaries.
  let px = window()?.platform === "macos" ? 76 : 44;
  if (narrow()) px = Number(shared("sidebar.width") ?? 268);
  run("layout.resize", { id: "sidebar", px });
}

// Roundup: a title item that is only a Codex thread id, whole or as Codex cuts it
// (`01a1d750-0653-7190-914d-7c804...`), goes; an id with anything else in its item (`/<id>`,
// `#<id>`, words) stays. The spinner or mark a program puts at the title's start (Braille
// spinners, Claude Code's stars) is set aside for the test and kept; nothing left: "".
// (The rule of roundup-spaces' clean(): mods can't import from each other.)
// kumi: kumi-spaces' key (session-titles.js): `{ terminal address: session title }`.
const SESSION_TITLES = "kumi-spaces.sessionTitles";
// kumi: kumi-spaces' key (agent-where.js): `{ terminal address: { text, tip } }`, where an agent
// works: on its block when it needs you, else in the hover of its name.
const AGENT_WHERE = "kumi-spaces.agentWhere";
// kumi: sub-agents without a terminal, child processes of an agent (kumi-spaces' proc-kids.js).
const PROC_KIDS = "kumi-spaces.procKids";

// Groups in list order: spaces (grouped) or priority sections. Agents of a
// space are next to each other in agents(), so neighbours make a group.
/** @param {any} list @param {boolean} byPriority @param {any} rankOf */
function groupsOf(list, byPriority, rankOf) {
  const pinned = list.filter((/** @type {any} */ a) => a.pinned);
  const groups = pinned.length ? [{ id: "pinned", label: "Pinned", members: pinned }] : [];
  for (const a of list.filter((/** @type {any} */ x) => !x.pinned)) {
    const r = rankOf(a) || RANK.idle;
    const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
    if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
    else groups.push({ id, label: byPriority ? SECTION[r] : names.project(a.space_name) || "", members: [a] });
  }
  return groups;
}
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{1,12}(?:\.\.\.)?$/i;
const MARK = /^(?:[\u2800-\u28ff\u2733\u273b\u273d\u2736\u2722\u00b7][\uFE0E\uFE0F]?\s+)+/u;
/** @param {string} s */
export function noThreadId(s) {
  const title = s ?? "", mark = MARK.exec(title)?.[0] ?? "";
  const kept = title.slice(mark.length).split(" | ").filter((/** @type {string} */ part) => !THREAD_ID.test(part.trim())).join(" | ");
  return kept ? mark + kept : "";
}
// Herdr's cleanup (0.1.17), after the thread id went. Drops what an agent puts before its title:
// a status glyph or spinner and the separator after it ("✦  Working", "⠋ - Thinking"), and Codex's
// blinking "[ ! ] " / "[ . ] " mark. Stops at an opening bracket or quote, so a title that starts
// with one ("[web] login") keeps it, and at an emoji ("🔴 login", "❤️ deploy"), except for known
// status marks.
export const clean = (/** @type {any} */ s) => noThreadId(s).replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

/** @param {import("herdr").PaneInfo[]} all */
function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

/** @param {import("herdr").TabInfo} tab @param {any} l */
function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const zoomOf = () => Number(settings()?.zoom) || 1;
const manualKey = () => `kumi.agentsManual.${shared("layout")}`;
const heightKey = () => `kumi.agentsHeight.${shared("layout")}`;
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[1]; // kumi: grouped by space unless the person chose otherwise
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
// kumi: the states a block's title counts, the ones to notice first.
const TALLY = { blocked: "need you", done: "done", working: "working", idle: "idle" };

// kumi: the block's own heights: a group's head, an agent that needs you, the minutes under the list.
/** @typedef {ReturnType<typeof sizes>} Sizes */
const headHeight = (/** @type {Sizes} */ s) => (s.compact ? 14 : 18);
const needHeight = (/** @type {Sizes} */ s) => s.row + s.row2 + 1;
const AXIS = 15;
const GAP = 2;
const RAIL_GAP = 3;
const SCROLLBAR = 11;
const HAZARD = 12;
const MENU_PAD = 4;
const LUCIDE = "mods/kumi-side/icons/lucide";
/** An agent on another machine (`vps/t7`) says which. @param {any} a */
const machineOf = (a) => (a.address.includes("/") ? a.address.split("/")[0] : null);
/** On Glass the canvas is a hole: the block keeps one plate under its title and between its groups. @param {any} t */
const isGlass = (t) => t.canvas?.length === 9 && t.canvas.endsWith("00");

// Live children by parent, in `all` order: one scan per draw, then tree() walks only a subtree.
/** @param {any[]} all */
function kidsByParent(all) {
  /** @type {Map<string, any[]>} */
  const byParent = new Map();
  for (const k of all) {
    if (k.state !== "live") continue;
    const parent = k.parent;
    const kids = byParent.get(parent);
    if (kids) kids.push(k);
    else byParent.set(parent, [k]);
  }
  return byParent;
}

export default class Agents extends View {
  manualHeight = new ManualHeight();

  /** @param {any} _props @param {any} cx */
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { /**
     * @type {any[]}
     */
 /**
         * @type {any[]}
         */
 this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) /**
     * @type {any[]}
     */
 /**
         * @type {any[]}
         */
 this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    localStorage.removeItem("changed"); // kumi: our own stamps, before Herdr gave `since`
    everyMinute(cx, () => window()?.visible !== false);
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  /** @param {any[]} all */
  migratePins(all) {
    const listed = new Map(all.filter((/** @type {any} */ t) => t.state === "live").map((/** @type {any} */ t) => [t.address, t]));
    const pending = this.pendingPins.filter((/** @type {any} */ address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  // kumi: the state a row shows: the agent's effective state (agent-state.js), its own
  // when it has no active helper.
  /** @param {any} v @param {any} a */
  effStatus(v, a) {
    return v.effective?.get(a.address) ?? a.status;
  }

  // kumi: native drags commit to the layout on release. Only compare declared
  // sizes: zoom and a squeezed window can change the painted height independently.
  /** @param {string} key @param {number} now */
  canFit(key, now) {
    const sameLayout = this.heightKey === key;
    const sent = sameLayout && this.sentFit;
    if (sent && now === sent.from && !shared(key)) return Date.now() >= sent.retryAt;

    const dragged = sameLayout && now !== this.confirmedPx && now !== sent?.px;
    this.heightKey = key;
    this.confirmedPx = now;
    this.sentFit = null;
    if (shared(key)) return false;
    if (dragged) setShared(key, true);
    return !dragged;
  }

  /** @param {string} id @param {string} key @param {number} now @param {any} cx */
  holdHeight(id, key, now, cx) {
    const step = this.manualHeight.look(key, { manual: Boolean(shared(key)), now, kept: shared(heightKey()) });
    if (!step) return;
    if ("keep" in step) setShared(heightKey(), step.keep);
    else cx.spawn(async (/** @type {any} */ cx) => {
      await cx.sleep(0);
      if (manualKey() === key && shared(key)) run("layout.resize", { id, px: step.restore });
    });
  }

  /** @param {number} want @param {any} cx */
  fit(want, cx) {
    if (checking()) return;
    const id = props()?.block ?? "agents";
    const key = manualKey();
    const now = find(layout(), id)?.size?.px;
    this.pendingFit = null;
    if (now === undefined) return;
    const fits = this.canFit(key, now);
    this.holdHeight(id, key, now, cx);
    if (!fits) return;

    const spaces = Number(shared("kumi.spacesHeight"));
    const zoom = zoomOf();
    const measured = spaces > 0 && this.height > 0;
    const cap = measured ? Math.floor((spaces + this.height) * 0.4 / zoom) : 420;
    const px = Math.max(36, Math.min(Math.round(want), cap, props()?.max ?? Infinity));
    if (now === px) return;
    const request = { id, px };
    this.pendingFit = request;
    cx.spawn(async (/** @type {any} */ cx) => {
      await cx.sleep(0);
      if (this.pendingFit !== request || manualKey() !== key || shared(key)) return;
      if (find(layout(), id)?.size?.px !== now) return;
      // run() queues the command; layout() can still expose the previous size.
      // Wake once on timeout, then let later renders retry without a redraw loop.
      const retry = this.sentFit?.px === px;
      const wait = 500;
      const sent = { from: now, px, retryAt: Date.now() + wait };
      this.sentFit = sent;
      run("layout.resize", request);
      if (retry) return;
      await cx.sleep(wait);
      if (this.sentFit === sent) cx.notify();
    });
  }

  /** @param {Record<string, `#${string}`>} t */
  sortMenu(t) {
    const s = sizes();
    const on = sortOf().id;
    const choice = (/** @type {string} */ id, /** @type {string} */ icon, /** @type {string} */ text, /** @type {boolean} */ chosen, /** @type {() => void} */ pick) => h_flex()
      .id(id).h(s.row).flex_none().px(s.pad + 2).gap(9).items_center().text_color(chosen ? t.foreground : t.muted)
      .hover((el) => el.bg(t.hover).text_color(t.foreground))
      .on_click(() => {
        pick();
        closeOverlay(props().overlay);
      })
      .child(svg(icon).size(14).flex_none().text_color(chosen ? t.accent : t.dim))
      .child(text).child(div().flex_1())
      .when(chosen, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.accent)));
    return v_flex().w_full().bg(t.popover).text_size(s.text)
      .child(popHead(t, "Sort agents"))
      .child(v_flex().py(MENU_PAD)
        .children(SORTS.map((x) => choice(`sort-${x.id}`, `mods/workspace-chrome/${x.icon}.svg`, x.label, x.id === on, () => setShared("agents.sort", x.id)))))
      .child(v_flex().py(MENU_PAD).border_t(1).border_color(t.border)
        .child(choice("ag-auto", `${LUCIDE}/move-vertical.svg`, "Automatic height", !shared(manualKey()), () => setShared(manualKey(), false))));
  }

  /** @param {any} addr */
  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  // `byParent` is the draw's children index; a plain list is indexed once here.
  /** @param {any[] | Map<string, any[]>} byParent @param {string} addr @param {string[]} [lead] */
  tree(byParent, addr, lead = []) {
    const kidsOf = byParent instanceof Map ? byParent : kidsByParent(byParent);
    const kids = kidsOf.get(addr) ?? [];
    return kids.flatMap((/** @type {any} */ k, /** @type {number} */ i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(kidsOf, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // kumi: a helper hangs from its parent's logo by a drawn line: its own logo on a quiet plate, its
  // name in the parent's title column, its state's code (none at rest).
  /** @param {any} v @param {any} x @param {any} shown @param {boolean} inset its parent's logo stands behind the stripes
   * @param {string[]} below `kidStatus` of this helper's descendants, depth first, when the caller has the parent's tree */
  subRow(v, x, shown, inset, below) {
    const t = v.t;
    const s = sizes();
    const k = x.t;
    // kumi: a kept child's row takes its own helpers into account, like a top row does.
    const st = effectiveStatus(kidStatus(k, this.listed), below);
    const on = k.address === shown;
    const name = k.name || k.template || k.program?.name || k.address;
    const drawn = names.title(name, k.program?.name);
    const size = s.glyph - 4;
    // The first line runs under the agent's logo, each deeper one under the helper's above.
    const depth = x.lines.length, gap = s.gap, wire = veil(t.dim, "8c"), mid = Math.floor(s.sub / 2);
    const under = (inset ? HAZARD - 2 : 0) + s.pad + s.glyph / 2;
    const at = (/** @type {number} */ i) => (i === 0 ? under : under + (s.glyph - size) / 2 + i * (size + gap));
    const start = at(depth) - size / 2;
    const line = () => div().absolute().bg(wire);
    const wires = x.lines.flatMap((/** @type {string} */ mark, /** @type {number} */ i) => {
      if (!mark) return [];
      const down = line().left(at(i)).top(0).w(1).h(mark === "└" ? mid : s.sub);
      return mark === "│" ? [down] : [down, line().left(at(i)).top(mid).w(start - 2 - at(i)).h(1)];
    });
    return h_flex().id(`sub-${k.address}`).relative().h(s.sub).flex_none().pl(start).pr(s.pad - 2).items_center()
      .text_size(s.text - 1).cursor_pointer()
      .tooltip(k.proc ? `${drawn} · ${subagentHint()}` : drawn)
      .when(on, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!on, (el) => el.hover((h) => h.bg(t.hover)))
      .on_click(() => {
        if (this.listed.has(k.address)) return run("pane.focus", { terminal: k.address });
        return k.proc ? openSubagent(k, name, st) : this.peek(k.address);
      })
      .children(wires)
      .child(paneGlyph(t, k.program, "rest", { status: st || "idle", size }))
      .child(div().flex_1().min_w(0).mx(s.gap).truncate().text_color(on ? t.foreground : t.muted).child(drawn))
      .when(Boolean(st) && st !== "idle", (el) => el.child(code(t, st, true)));
  }

  /** @param {any} cx */
  render(cx) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    names = namesFor(shared("names.hidden") === true);
    const sort = sortOf();
    const byPriority = sort.id === "priority";
    const all = [...terminals(), .../** @type {any[]} */ (shared(PROC_KIDS) ?? [])];
    this.migratePins(all);
    const now = Date.now();
    const { list, rankOf, effective, trees } = this.orderedAgents(all, collapsed, byPriority);
    const v = {
      t, collapsed, byPriority, now, rankOf, effective, trees,
      plate: isGlass(t) ? null : t.chrome,
      history: shared(HISTORY_KEY),
      shown: focused()?.agent,
      agentWhere: /** @type {Record<string, { text: string, tip: string }>} */ (shared(AGENT_WHERE) ?? {}),
      ...this.labelsOf(list),
    };
    const groups = groupsOf(list, byPriority, rankOf);
    const rows = collapsed ? list.flatMap((a) => this.withKids(v, a)) : groups.map((g) => this.groupPlate(v, g));
    const want = this.listHeight(v, list, groups);
    this.fit(want, cx);
    return this.frame({ ...v, scrolls: this.height > 0 && want > Math.ceil(this.height / zoomOf()) }, list, rows, sort);
  }

  // The agents in list order: kept sub-agents under their parent (unless pinned), by priority or by
  // space then state, pinned first. `rankOf`: an agent's urgency (agent-state.js rankStatus).
  // Also sets the order agent.next and agent.prev follow.
  /** @param {any[]} all @param {boolean} collapsed @param {boolean} byPriority */
  orderedAgents(all, collapsed, byPriority) {
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    // One index and one tree per agent for this draw: the nested set, the helpers'
    // states and the rows below reuse them instead of rescanning `all`.
    const byParent = kidsByParent(all);
    /** @type {Map<string, { t: any, lines: string[] }[]>} */
    const trees = new Map();
    const treeOf = (/** @type {string} */ addr) => {
      let tree = trees.get(addr);
      if (!tree) { tree = this.tree(byParent, addr); trees.set(addr, tree); }
      return tree;
    };
    const nested = new Set(collapsed ? [] : list.flatMap((a) => treeOf(a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    // kumi: a helper's done is its own row's news: it doesn't pull a working parent out of Working.
    // `effective` is what a row shows; `rankOf` keeps the old urgency (a blocked helper ranks
    // blocked), with only the working helper under a done parent new.
    const subsOf = new Map(list.map((a) => [a.address, treeOf(a.address).map((s) => kidStatus(s.t, this.listed))]));
    const effective = new Map(list.map((a) => [a.address, effectiveStatus(a.status, subsOf.get(a.address))]));
    const rankOf = (/** @type {import("herdr").AgentInfo} */ a) => RANK[rankStatus(a.status, subsOf.get(a.address) ?? [])] ?? RANK[a.status] ?? 0;
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || (y.since ?? 0) - (x.since ?? 0) || y.seq - x.seq);
    // kumi: grouped by space, a space's agents go by state (Needs you, Done, Working, Idle).
    if (!byPriority) {
      const at = new Map();
      for (const a of list) if (!at.has(a.space)) at.set(a.space, at.size);
      list = [...list].sort((x, y) => at.get(x.space) - at.get(y.space) || rankOf(y) - rankOf(x));
    }
    const pinned = list.filter((a) => a.pinned);
    list = [...pinned, ...list.filter((a) => !a.pinned)];
    setAgentOrder(list.map((a) => a.address));
    return { list, rankOf, effective, trees };
  }

  // A row reads "space \u00b7 detail": the detail is a tab someone named or the
  // agent's own title, never an automatic tab number unless two rows would
  // otherwise read the same. `label`: a row's name; `detail`: what follows the space.
  /** @param {any} list */
  labelsOf(list) {
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    // kumi: the session's title first (SESSION_TITLES), then the tab's name as before.
    const sessionTitles = /** @type {Record<string, string>} */ (shared(SESSION_TITLES) ?? {});
    const labels = new Map(list.map(/** @type {any} */ (/** @type {{ address: string | number; tab: string; title: string; program: { name: any; }; }} */ a) => {
      if (sessionTitles[a.address]) return [a.address, sessionTitles[a.address]];
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      // kumi: if, not nested ternaries.
      if (!tab) return [a.address, noThreadId(a.title).trim() || a.program?.name || ""];
      return [a.address, many ? title({ ...tab, named: false }, a) : title(tab, leads.get(a.tab))];
    }));
    const label = (/** @type {any} */ a) => labels.get(a.address);
    const detail = new Map(list.map(/** @type {any} */ (/** @type {{ address: any; }} */ a) => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }
    return { label, detail };
  }

  // An agent's row and, unless folded, its helpers' rows.
  /** @param {any} v @param {import("herdr").AgentInfo} a */
  withKids(v, a) {
    const subs = v.collapsed ? [] : v.trees.get(a.address);
    const r = this.row(v, a, subs);
    if (this.folded.has(a.address)) return [r];
    const inset = this.effStatus(v, a) === "blocked";
    return [r, ...subs.map((/** @type {any} */ s, /** @type {number} */ i) => {
      // A helper's descendants are the deeper entries right after it in this tree.
      const depth = s.lines.length;
      let end = i + 1;
      while (end < subs.length && subs[end].lines.length > depth) end++;
      return this.subRow(v, s, v.shown, inset, subs.slice(i + 1, end).map((/** @type {any} */ e) => kidStatus(e.t, this.listed)));
    })];
  }

  // The fold chevron; folded, the count too, colored by the most urgent one. `ink`: on a filled plate.
  // kumi: elsewhere the open chevron stands in the row's left margin: the room is the title's.
  /** @param {any} v @param {any} a @param {any[]} subs @param {import("gpui-kit").Color} [ink] */
  foldButton(v, a, subs, ink) {
    const t = v.t;
    const s = sizes();
    const sts = subs.map((/** @type {any} */ s) => kidStatus(s.t, this.listed));
    const top = sts.reduce((/** @type {string | number} */ m, /** @type {string | number} */ s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
    const open = !this.folded.has(a.address);
    const quiet = a.focused ? t.muted : t.dim;
    const margin = open && !ink;
    return h_flex()
      .id(`fold-${a.address}`)
      .flex_none()
      .h(s.plate)
      .when(margin, (el) => el.absolute().left(0).top(Math.floor((s.row - 4 - s.plate) / 2)).w(s.pad).justify_center())
      .when(!margin, (el) => el.px(2).gap(2))
      .items_center()
      .font_family(monoFont()).text_size(s.mono - 1)
      .text_color(ink ?? (open ? quiet : (t[top] ?? quiet)))
      .cursor_pointer()
      .when(!ink, (el) => el.hover((s) => s.bg(t.raised).text_color(t.foreground)))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (open) this.folded.add(a.address); else this.folded.delete(a.address); // kumi: if, not a bare ternary
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(margin ? s.pad - 1 : 11).flex_none())
      .when(!open, (el) => el.child(String(subs.length)));
  }

  // The pin a hovered row shows in place of its time.
  /** @param {any} v @param {any} a @param {import("gpui-kit").Color} [ink] */
  pinButton(v, a, ink) {
    const t = v.t;
    const isPinned = a.pinned;
    return div()
      .id(`pin-${a.address}`)
      .flex_none()
      .p(2)
      .text_color(ink ?? t.muted)
      .cursor_pointer()
      .when(!ink, (el) => el.hover((s) => s.bg(t.raised).text_color(t.foreground)))
      .tooltip(isPinned ? "Unpin" : "Pin to the top")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: a.address, pinned: !isPinned });
        // The row moves away from under the pointer, and no hover-out comes.
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(sizes().compact ? 11 : 13));
  }

  // kumi: how long an agent has been in the state its row shows, `height` px digits; the pin while the pointer is
  // over the row, in a column of the same width: what stands before it can't slip from the pointer.
  /** @param {any} v @param {any} a @param {number} height @param {import("gpui-kit").Color} [ink] */
  timeCell(v, a, height, ink) {
    const hovered = this.hovered === a.address;
    const age = shownAge(a, this.effStatus(v, a), v.history, v.now);
    const time = hovered ? this.pinButton(v, a, ink) : duration(age, height, ink ?? v.t.muted);
    const under = age !== null && age < 60_000 ? 8 : 0; // the "<"
    return h_flex().flex_none().h(height).w(Math.round(height * 1.31) + 8 + under).justify_end().items_center().children([time].filter(Boolean));
  }

  // kumi: the last hour of an agent's states, along the foot of its row; `ink` on a filled plate.
  /** @param {any} v @param {any} a @param {number} left @param {import("gpui-kit").Color} [ink] */
  strip(v, a, left, ink) {
    return div().absolute().left(left).right(sizes().pad - 2).bottom(2).h(2)
      .child(historyStrip(v.t, hourOf(v.history, a.address, v.now), { ink }));
  }

  // kumi: an agent on the rail: its logo, its state's color at the edge; a filled plate when it
  // needs you. The one in front takes `selected` and the accent at the other edge.
  /** @param {any} v @param {any} a */
  railRow(v, a) {
    const { t } = v;
    const s = sizes();
    const st = this.effStatus(v, a);
    const need = st === "blocked";
    const mark = div().absolute().left(0).top(0).bottom(0).w(3).bg(st === "idle" ? t.raised : stateColor(t, st))
      .when(st === "working", (el) => el.loop("opacity", { from: 0.38, to: 1, period: 2400 }));
    const row = h_flex().id(`ag-${a.address}`).relative().h(s.row).flex_none().items_center().justify_center().cursor_pointer()
      .tooltip(names.title(a.title || a.program?.name || a.address, a.program?.name))
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(paneGlyph(t, a.program, agentVariant(st, { focused: a.focused, onNeed: need }), { status: st }));
    if (need) return row.bg(t.blocked).when(a.focused, (el) => el.child(this.ring(t)));
    return row.child(mark)
      .when(a.focused, (el) => el.bg(t.selected).child(div().absolute().right(0).top(0).bottom(0).w(2).bg(t.accent)))
      .when(!a.focused, (el) => el.when(Boolean(v.plate), (el) => el.bg(v.plate)).hover((h) => h.bg(t.hover)));
  }

  // kumi: the frame of the agent in front when its row is already filled.
  /** @param {any} t */
  ring(t) {
    return div().absolute().left(0).top(0).right(0).bottom(0).border(2).border_color(t.accent);
  }

  // The name: under a space header the space goes without saying; an automatic tab number says
  // nothing. Without a space header above (priority, pinned) the row names its space.
  // kumi: where it works is in the hover, with the whole name.
  /** @param {any} v @param {any} a @param {import("gpui-kit").Color} ink @param {import("gpui-kit").Color} quiet */
  rowTitle(v, a, ink, quiet) {
    const more = names.title(v.detail.get(a.address), a.program?.name);
    const own = names.title(v.label(a), a.program?.name);
    const full = v.byPriority || a.pinned;
    const at = names.where(v.agentWhere[a.address] ?? null);
    // kumi: in two steps, not nested ternaries.
    const numbered = /^\d+$/.test(own) ? a.program?.name || own : own;
    const name = full ? names.project(a.space_name) || own : more ?? numbered;
    const second = full && Boolean(more);
    return h_flex().id(`ag-title-${a.address}`).flex_1().min_w(0).gap(5).items_center().text_color(ink)
      .when(Boolean(at), (el) => el.tooltip(`${second ? `${name} · ${more}` : name}\n${at.tip}`))
      .child(div().min_w(0).truncate().when(second, (el) => el.max_w(sizes().compact ? 76 : 92)).child(name))
      .when(second, el => el.child(div().flex_1().min_w(0).truncate().text_color(quiet).child(`· ${more}`)));
  }

  // kumi: an agent's logo; a click on it folds its helpers.
  /** @param {any} v @param {any} a @param {any[]} subs @param {string} st */
  logo(v, a, subs, st) {
    return div().id(`agent-fold-${a.address}`).flex_none()
      .when(subs.length > 0, el => el.on_click((_e, cx) => {
        cx.stop_propagation();
        if (this.folded.has(a.address)) this.folded.delete(a.address); else this.folded.add(a.address); // kumi: if, not a bare ternary
        cx.notify();
      }))
      .child(paneGlyph(v.t, a.program, agentVariant(st, { focused: a.focused, onNeed: st === "blocked" }), { status: st }));
  }

  // kumi: an agent's row, on one line: its logo, its name, the time in its state, its state's
  // plate, its last hour under them. One that needs you is a block of its own (needBlock).
  /** @param {any} v @param {any} a @param {any[]} [subs] */
  row(v, a, subs = []) {
    if (v.collapsed) return this.railRow(v, a);
    const t = v.t;
    const s = sizes();
    const st = this.effStatus(v, a);
    const row = h_flex().id(`ag-${a.address}`).relative().flex_none().overflow_hidden().cursor_pointer()
      .on_hover((on, cx) => {
        if (on) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }));
    if (st === "blocked") return this.needBlock(v, a, subs, row);
    // kumi: on the focused row's `selected`, the quiet ink is `muted` (dim is too faint there).
    const quiet = a.focused ? t.muted : t.dim;
    const machine = names.machine(machineOf(a));
    return row.h(s.row).pl(s.pad).pr(s.pad - 2).pb(4).gap(s.gap).items_center()
      .when(a.focused, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!a.focused, (el) => el.hover((h) => h.bg(t.hover)))
      .child(this.logo(v, a, subs, st))
      .child(this.rowTitle(v, a, st === "idle" && !a.focused ? t.muted : t.foreground, quiet))
      .when(Boolean(machine), el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1).text_color(quiet).child(machine)))
      .when(subs.length > 0, el => el.child(this.foldButton(v, a, subs)))
      .child(this.timeCell(v, a, s.compact ? 9 : 11))
      .child(plate(t, st).px(3)) // tighter than elsewhere: the room is the title's
      .child(this.strip(v, a, s.pad));
  }

  // kumi: an agent that needs you: the one filled block of the list, hazard stripes at its edge,
  // two lines (its name, where it works) and how long it has been waiting.
  /** @param {any} v @param {any} a @param {any[]} subs @param {any} row */
  needBlock(v, a, subs, row) {
    const t = v.t;
    const s = sizes();
    const ink = t.solid_foreground;
    const at = names.where(v.agentWhere[a.address] ?? null);
    const where = [names.machine(machineOf(a)), at?.text].filter(Boolean).join(" · ");
    const word = kanji("Needs you", ink, s.compact ? 12 : 14);
    const line = s.compact ? 10 : 12;
    return row.h(needHeight(s)).bg(t.blocked).hover((/** @type {any} */ h) => h.bg(mix(t.blocked, ink, 0.12)))
      .child(div().relative().flex_none().w(HAZARD).h_full().child(hazard(ink)))
      .child(v_flex().flex_1().min_w(0).h_full().justify_center().gap(s.compact ? 2 : 4).pl(s.pad - 2).pr(s.gap).pb(s.compact ? 4 : 3)
        .child(h_flex().w_full().min_w(0).gap(s.gap).items_center()
          .child(this.logo(v, a, subs, "blocked"))
          .child(this.rowTitle(v, a, ink, ink).font_semibold())
          .when(subs.length > 0, el => el.child(this.foldButton(v, a, subs, ink))))
        .child(h_flex().w_full().h(line).min_w(0).gap(s.gap).items_center().line_height(`${line}px`)
          .child(label("Needs you", ink, s.label))
          .when(Boolean(where), el => el.child(div().id(`ag-where-${a.address}`).flex_1().min_w(0).truncate()
            .font_family(monoFont()).text_size(s.mono - 0.5).text_color(ink)
            .when(Boolean(at), el => el.tooltip(at.tip)).child(where)))))
      .child(v_flex().flex_none().h_full().items_end().justify_center().gap(s.compact ? 3 : 5).pr(s.pad - 2).pb(s.compact ? 5 : 3)
        .child(this.timeCell(v, a, s.compact ? 11 : 15, ink))
        .children([word].filter(Boolean)))
      .child(this.strip(v, a, HAZARD + s.pad - 2, ink))
      .when(a.focused, (/** @type {any} */ el) => el.child(this.ring(t)));
  }

  // A group's header; it folds the group. Folded, it says how many and the most urgent state.
  // kumi: the space's or the state's name in upper case, a line to the edge.
  /** @param {any} v @param {any} g */
  header(v, g) {
    const t = v.t;
    const s = sizes();
    const open = !this.folded.has(g.id);
    const top = g.members.reduce((/** @type {string | number} */ m, /** @type {any} */ a) => { const st = this.effStatus(v, a); return ((RANK[st] ?? 0) > (RANK[m] ?? 0) ? st : m); }, null);
    return h_flex().id(g.id).pl(s.pad).pr(s.pad - 2).h(headHeight(s)).flex_none().gap(s.gap + 1).items_center().cursor_pointer()
      .hover((h) => h.bg(t.hover))
      .on_click((_e, cx) => {
        if (open) this.folded.add(g.id); else this.folded.delete(g.id); // kumi: if, not a bare ternary
        cx.notify();
      })
      .child(label(g.label, meta(t), s.label - 0.5).flex_shrink(1).min_w(0).truncate())
      .when(v.byPriority || !open, (el) => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1).text_color(t.dim).child(String(g.members.length))))
      .child(div().flex_1().h(1).bg(t.border))
      .when(!open, (el) => el
        .when(!v.byPriority && top && top !== "idle", (el) => el.child(code(t, top)))
        .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
  }

  // kumi: a group is one plate: its header, then its agents (by state) and their helpers.
  /** @param {any} v @param {any} g */
  groupPlate(v, g) {
    return v_flex().flex_none().w_full().when(Boolean(v.plate), (el) => el.bg(v.plate)).child(this.header(v, g))
      .when(!this.folded.has(g.id), (el) => el.children(g.members.flatMap((/** @type {any} */ a) => this.withKids(v, a))));
  }

  // kumi: the block's height with every row shown, as drawn: its title, the group plates and the
  // gaps between them, the minutes; on the rail, its rows and the widen button.
  /** @param {any} v @param {any} list @param {any[]} groups */
  listHeight(v, list, groups) {
    const s = sizes();
    if (v.collapsed) return list.length * (s.row + RAIL_GAP) + s.row;
    if (list.length === 0) return s.sec + s.row;
    const agentHigh = (/** @type {any} */ a) => {
      const kids = this.folded.has(a.address) ? 0 : v.trees.get(a.address).length;
      return (this.effStatus(v, a) === "blocked" ? needHeight(s) : s.row) + kids * s.sub;
    };
    const groupHigh = (/** @type {any} */ g) => headHeight(s)
      + (this.folded.has(g.id) ? 0 : g.members.reduce((/** @type {number} */ sum, /** @type {any} */ a) => sum + agentHigh(a), 0));
    return s.sec + groups.reduce((/** @type {number} */ sum, /** @type {any} */ g) => sum + groupHigh(g) + GAP, 0) + AXIS;
  }

  // kumi: how many agents are in each state, on their plates. In a narrow sidebar the plates
  // tighten, then the quietest states leave first.
  /** @param {any} v @param {any} list @param {number} room */
  tally(v, list, room) {
    const t = v.t;
    const s = sizes();
    const counts = { blocked: 0, done: 0, working: 0, idle: 0 };
    for (const a of list) {
      const st = this.effStatus(v, a);
      counts[st in counts ? st : "idle"]++;
    }
    const wide = (/** @type {string[]} */ sts, /** @type {number} */ pad) => sts.reduce((w, st) =>
      w + 2 * pad + (s.compact ? 13 : 14) + String(counts[st]).length * (s.compact ? 5.6 : 6.2) + 2, 0);
    let shown = Object.keys(counts).filter((st) => counts[st] > 0);
    const pad = !s.compact && wide(shown, 4) <= room ? 4 : 2;
    while (shown.length > 1 && wide(shown, pad) > room) shown = shown.slice(0, -1);
    return h_flex().flex_none().gap(pad === 4 ? 3 : 2).items_center().children(shown.map((st) =>
      plate(t, st, { text: String(counts[st]) }).px(pad).id(`ag-tally-${st}`).tooltip(`${counts[st]} ${TALLY[st]}`)));
  }

  // kumi: the block's title, the count of each state and the sort button.
  /** @param {any} v @param {any} list @param {any} sort */
  title(v, list, sort) {
    const { t } = v;
    const s = sizes();
    const wide = this.width > 0 ? this.width / zoomOf() : s.side;
    // The title's kanji goes first when the sidebar is too narrow for it and the counts.
    const slim = wide < s.side - 50;
    const size = s.compact ? 18 : 22;
    const title = slim ? label("Agents", t.foreground, s.label) : heading(t, "Agents");
    const taken = s.label * 4.3 + (slim ? 0 : s.kanji * 1.98 + 8);
    return h_flex().flex_none().w_full().h(s.sec).pl(s.pad).pr(s.pad - 4).gap(s.gap + 2).items_center()
      .child(title)
      .child(h_flex().flex_1().min_w(0).justify_end().child(this.tally(v, list, wide - 2 * s.pad + 4 - taken - size - 2 * (s.gap + 2))))
      .child(iconButton(t, "ag-sort", `mods/workspace-chrome/${sort.icon}.svg`, `Sort agents: ${sort.label}`, { size, icon: s.mono + 1, on: sort.id === "priority" })
        .on_click(() => openOverlay({ mod: "kumi-agents", kind: "popup", width: 210, height: s.popup + 3 * s.row + 4 * MENU_PAD + 1, props: { sortMenu: true } })));
  }

  // The block: its title and sort button, the rows, and on the rail the button that widens it.
  // kumi: the title on the canvas, a plate per group, the hour's marks at the foot.
  /**
   * @param {any} v
   * @param {any} list
   * @param {any[] | Iterable<string | number | boolean | import("gpui-kit").NativeElement | import("gpui-kit").Entity>} rows
   * @param {any} sort
   */
  frame(v, list, rows, sort) {
    const { t, collapsed } = v;
    const s = sizes();
    const onPlate = (/** @type {any} */ el) => (v.plate ? el.bg(v.plate) : el);
    const inner = (this.width > 0 ? this.width / zoomOf() : s.side) - (v.scrolls ? SCROLLBAR : 0);
    // A block dragged down to a few rows keeps them, not the marks; one with room for all shows both.
    const short = v.scrolls && this.height / zoomOf() < s.sec + AXIS + 2 * s.row;
    const axis = !collapsed && list.length > 0 && !short;
    const root = v_flex().size_full().min_h(0).when(isGlass(t), (el) => el.bg(t.chrome)).text_size(s.text)
      .id("ag-root").on_size_change(({ height, width }, cx) => {
        const px = Math.round(height), wide = Math.round(width) || 0;
        if (px === this.height && wide === this.width) return;
        this.height = px;
        this.width = wide;
        cx.notify();
      })
      .when(!collapsed, (el) => el.child(this.title(v, list, sort)))
      .when(list.length === 0 && !collapsed, (el) => el.child(onPlate(h_flex().h(s.row).flex_none().px(s.pad).items_center())
        .child(heading(t, "No agents", { small: true, color: t.dim, height: s.compact ? 11 : 13 }))))
      .child(v_flex().id("ag-list").flex_1().min_h(0).gap(collapsed ? RAIL_GAP : GAP).when(Boolean(v.scrolls), (el) => el.pr(SCROLLBAR))
        .overflow_y_scrollbar().mode("always").children(rows))
      .when(axis, (el) => el.child(onPlate(div().id("ag-axis").flex_none().w_full().mt(GAP))
        .tooltip("The last hour of each agent's states")
        .child(historyAxis(t, inner - 2 * s.pad + 2, s.pad, monoFont()))))
      .when(collapsed, (el) => el.child(onPlate(h_flex().id("collapse").h(s.row).flex_none().items_center().justify_center().cursor_pointer())
        .text_color(t.dim).hover((/** @type {any} */ h) => h.bg(t.hover).text_color(t.foreground)).tooltip("Expand sidebar")
        .on_click(toggleSidebar).child(svg(`${LUCIDE}/chevrons-right.svg`).size(s.logo - 2))));
    return withSidebarBackdrop(t, root);
  }
}
