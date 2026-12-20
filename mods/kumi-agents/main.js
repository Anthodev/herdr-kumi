// From Herdr Roundup's roundup-agents 0.12.0; see licenses/.
// kumi: fit the block to its rows and use the session title from Spaces.
// Props: block (default agents), max (optional explicit height limit in layout px).

import { View, div, image, svg, Background } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, settings, checking } from "herdr";
// kumi: the EVA look (eva.js): sizes after the `density` option, labels, kanji, state codes.
import { code, hatch, heading, label, monoFont, paint, rail, sizes, stateColor, treeCell, veil, withSidebarBackdrop } from "./eva.js";
import { openSubagent } from "./subagent-open.js";
import { RANK, kidStatus, effectiveStatus, rankStatus } from "./agent-state.js";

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
// kumi: kumi-spaces' key (agent-where.js): `{ terminal address: { text, tip } }`, and the height
// of a row that shows it under the name.
const AGENT_WHERE = "kumi-spaces.agentWhere";
// kumi: sub-agents without a terminal, child processes of an agent (kumi-spaces' proc-kids.js).
const PROC_KIDS = "kumi-spaces.procKids";

// Groups in list order: spaces (grouped) or priority sections. Agents of a
// space are next to each other in agents(), so neighbours make a group.
/** @param {any} list @param {boolean} byPriority @param {any} rankOf */
function groupsOf(list, byPriority, rankOf) {
  const pinned = list.filter((/** @type {any} */ a) => a.pinned);
  const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
  for (const a of list.filter((/** @type {any} */ x) => !x.pinned)) {
    const r = rankOf(a) || RANK.idle;
    const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
    if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
    else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
  }
  return groups;
}
// kumi: the line under an agent's name: a branch mark and where it works, its details on hover.
const whereLine = (/** @type {any} */ id, /** @type {any} */ at, /** @type {import("gpui-kit").Color} */ ink) => h_flex().id(id).min_w(0).gap(4).items_center()
  .font_family(monoFont()).text_size(sizes().mono - 0.5).text_color(ink)
  .tooltip(at.tip)
  .child(svg("mods/workspace-chrome/branch.svg").size(sizes().mono - 1).flex_none())
  .child(div().min_w(0).truncate().child(at.text));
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
const manualKey = () => `kumi.agentsManual.${shared("layout")}`;
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[1]; // kumi: grouped by space unless the person chose otherwise
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

/** @param {number} ms */
function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
/** @param {any} p @param {number} size @param {import("gpui-kit").Color} color */
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// kumi: an agent's square glyph box: its program's icon, else its initial.
/** @param {any} t @param {any} p @param {boolean} lit @param {number} size */
function agentGlyph(t, p, lit, size) {
  const ink = lit ? t.foreground : t.muted;
  const box = div().flex_none().size(size).flex().items_center().justify_center().border(1).border_color(t.raised);
  const pic = icon(p, Math.round(size * 0.62), ink);
  if (pic) return box.child(pic);
  const initial = p?.name ? [...p.name][0].toUpperCase() : "·";
  return box.font_family(monoFont()).text_size(Math.max(8, size * 0.5)).font_semibold().text_color(ink).child(initial);
}

export default class Agents extends View {
  /** @param {any} _props @param {any} cx */
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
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
    cx.timer.every(30000, (/** @type {any} */ cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  /** @param {any} list @param {number} now */
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((/** @type {any} */ a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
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

  // When the agent's state last changed (ms). Herdr 0.1.19 knows it (`AgentInfo.since`), also for
  // changes while no copy of this mod ran; it is null for an older core or a remote agent, and
  // Herdr 0.1.17 and 0.1.18 have no such field: then our own stamp from `track`.
  /** @param {import("herdr").AgentInfo} a */
  since(a) {
    return a.since ?? this.changed[a.address]?.at ?? 0;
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

  /** @param {number} want @param {any} cx */
  fit(want, cx) {
    if (checking()) return;
    const id = props()?.block ?? "agents";
    const key = manualKey();
    const now = find(layout(), id)?.size?.px;
    this.pendingFit = null;
    if (now === undefined || !this.canFit(key, now)) return;

    const spaces = Number(shared("kumi.spacesHeight"));
    const zoom = Number(settings()?.zoom) || 1;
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
    return v_flex().w_full().p(4).bg(t.popover).text_size(s.text)
      .child(h_flex().id("ag-auto").h(s.row + 2).px(8).items_center().text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared(manualKey(), false);
          closeOverlay(props().overlay);
        })
        .child("Automatic height").child(div().flex_1())
        .when(!shared(manualKey()), (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).text_color(t.accent))))
      .child(h_flex().px(8).pt(4).pb(6).child(heading(t, "Sort agents", "並替", t.muted)))
      .children(SORTS.map((x) => h_flex()
        .id(`sort-${x.id}`).h(s.row + 2).px(8).gap(9).items_center().text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", x.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${x.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(x.label))
        .when(x.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.accent)))));
  }

  /** @param {any} addr */
  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  /** @param {any[]} all @param {string} addr @param {string[]} [lead] */
  tree(all, addr, lead = []) {
    const kids = all.filter((/** @type {any} */ k) => k.parent === addr && k.state === "live");
    return kids.flatMap((/** @type {any} */ k, /** @type {number} */ i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // kumi: EVA: drawn tree marks, a small glyph box, the name, the state's code (none at rest).
  /** @param {any} v @param {any} x @param {any} shown */
  subRow(v, x, shown) {
    const t = v.t;
    const s = sizes();
    const k = x.t;
    // kumi: a kept child's row takes its own helpers into account, like a top row does.
    const st = effectiveStatus(kidStatus(k, this.listed), this.tree(v.all, k.address).map((/** @type {any} */ s) => kidStatus(s.t, this.listed)));
    const on = k.address === shown;
    const name = k.name || k.template || k.program?.name || k.address;
    return h_flex().id(`sub-${k.address}`).relative().h(s.row - 2).flex_none().pl(s.pad + 14).pr(s.pad - 4).gap(5).items_center()
      .text_size(s.text - 1).cursor_pointer()
      .tooltip(k.proc ? `${name} · click to view conversation` : name)
      .when(on, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!on, (el) => el.hover((h) => h.bg(t.hover)))
      .on_click(() => {
        if (this.listed.has(k.address)) return run("pane.focus", { terminal: k.address });
        return k.proc ? openSubagent(k, name, st) : this.peek(k.address);
      })
      .children(x.lines.map((/** @type {string} */ l) => treeCell(l, t.input, Math.round(s.mono * 1.25))))
      .child(agentGlyph(t, k.program, on, s.glyph - 4))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(name))
      .when(Boolean(st) && st !== "idle", (el) => el.child(code(t, st, true)));
  }


  /** @param {any} cx */
  render(cx) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    const byPriority = sort.id === "priority";
    const all = [...terminals(), .../** @type {any[]} */ (shared(PROC_KIDS) ?? [])];
    this.migratePins(all);
    const now = Date.now();
    const { list, rankOf, effective } = this.orderedAgents(all, collapsed, byPriority, now);
    const v = {
      t, collapsed, byPriority, all, now, rankOf, effective,
      shown: focused()?.agent,
      agentWhere: /** @type {Record<string, { text: string, tip: string }>} */ (shared(AGENT_WHERE) ?? {}),
      ...this.labelsOf(list),
    };
    const groups = groupsOf(list, byPriority, rankOf);
    const rows = collapsed ? list.flatMap((a) => this.withKids(v, a)) : groups.flatMap((g) => this.groupRows(v, g));
    this.fit(this.listHeight(v, list, groups) + 9, cx);
    return this.frame(v, list, rows, sort);
  }

  // The agents in list order: kept sub-agents under their parent (unless pinned), by priority or by
  // space then state, pinned first. `rankOf`: an agent's urgency (agent-state.js rankStatus).
  // Also sets the order agent.next and agent.prev follow.
  /** @param {any[]} all @param {boolean} collapsed @param {boolean} byPriority @param {number} now */
  orderedAgents(all, collapsed, byPriority, now) {
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((/** @type {any} */ s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    // kumi: a helper's done is its own row's news: it doesn't pull a working parent out of Working.
    // `effective` is what a row shows; `rankOf` keeps the old urgency (a blocked helper ranks
    // blocked), with only the working helper under a done parent new.
    const subsOf = new Map(list.map((a) => [a.address, this.tree(all, a.address).map((/** @type {any} */ s) => kidStatus(s.t, this.listed))]));
    const effective = new Map(list.map((a) => [a.address, effectiveStatus(a.status, subsOf.get(a.address))]));
    const rankOf = (/** @type {import("herdr").AgentInfo} */ a) => RANK[rankStatus(a.status, subsOf.get(a.address) ?? [])] ?? RANK[a.status] ?? 0;
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    // kumi: grouped by space, a space's agents go by state (Needs you, Done, Working, Idle).
    if (!byPriority) {
      const at = new Map();
      for (const a of list) if (!at.has(a.space)) at.set(a.space, at.size);
      list = [...list].sort((x, y) => at.get(x.space) - at.get(y.space) || rankOf(y) - rankOf(x));
    }
    const pinned = list.filter((a) => a.pinned);
    list = [...pinned, ...list.filter((a) => !a.pinned)];
    setAgentOrder(list.map((a) => a.address));
    return { list, rankOf, effective };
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
    const subs = v.collapsed ? [] : this.tree(v.all, a.address);
    const r = this.row(v, a, subs);
    if (this.folded.has(a.address)) return [r];
    return [r, ...subs.map((/** @type {any} */ s) => this.subRow(v, s, v.shown))];
  }

  // The fold chevron; folded, the count too, colored by the most urgent one.
  /** @param {any} v @param {any} a @param {any[]} subs */
  foldButton(v, a, subs) {
    const t = v.t;
    const sts = subs.map((/** @type {any} */ s) => kidStatus(s.t, this.listed));
    const top = sts.reduce((/** @type {string | number} */ m, /** @type {string | number} */ s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
    const open = !this.folded.has(a.address);
    return div()
      .id(`fold-${a.address}`)
      .h(18)
      .px(3)
      .gap(3)
      .flex()
      .items_center()
      
      .text_size(11)
      .text_color(open ? t.dim : (t[top] ?? t.dim))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (open) this.folded.add(a.address); else this.folded.delete(a.address); // kumi: if, not a bare ternary
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
      .when(!open, (el) => el.child(String(subs.length)));
  }

  // The pin a hovered row shows in place of its time.
  /** @param {any} v @param {any} a */
  pinButton(v, a) {
    const t = v.t;
    const isPinned = a.pinned;
    return div()
      .id(`pin-${a.address}`)
      .flex_none()
      .p(2)
      
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(isPinned ? "Unpin" : "Pin to the top")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: a.address, pinned: !isPinned });
        // The row moves away from under the pointer, and no hover-out comes.
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
  }

  // kumi: an agent on the rail: its glyph box, framed in its state's color, breathing while it
  // works; a plate when it needs you.
  /** @param {any} v @param {any} a */
  railRow(v, a) {
    const { t } = v;
    const s = sizes();
    const st = this.effStatus(v, a);
    const need = st === "blocked";
    const box = agentGlyph(t, a.program, a.focused, s.glyph)
      .when(need, (el) => el.bg(t.blocked).border_color(t.blocked).text_color(t.solid_foreground))
      .when(!need && st !== "idle", (el) => el.border_color(stateColor(t, st)))
      .when(st === "working", (el) => el.loop("opacity", { from: 0.45, to: 1, period: 2000 }));
    return h_flex().id(`ag-${a.address}`).relative().h(s.row + 2).flex_none().items_center().justify_center()
      .when(a.focused, (el) => el.bg(t.selected).child(rail(t.accent)))
      .hover((h) => h.bg(t.hover)).tooltip(a.title || a.program?.name || a.address)
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(box);
  }

  // kumi: a row's state rail: 2 px in the state's color, hatched and at the edge when it needs you.
  /** @param {Record<string, `#${string}`>} t @param {string} status @param {any} s */
  stateRail(t, status, s) {
    if (status === "blocked") return div().absolute().left(0).top(0).bottom(0).w(5).child(hatch(t.blocked, 3));
    const color = status === "idle" ? t.raised : stateColor(t, status);
    return div().absolute().left(s.pad - 2).top(4).bottom(4).w(2).bg(color);
  }

  // The name: under a space header the space goes without saying; an automatic tab number says
  // nothing. Without a space header above (priority, pinned) the row names its space.
  /** @param {any} v @param {any} a @param {any} more */
  rowTitle(v, a, more) {
    const t = v.t;
    const idle = this.effStatus(v, a) === "idle" && !a.focused;
    const full = v.byPriority || a.pinned;
    // kumi: in two steps, not nested ternaries.
    const numbered = /^\d+$/.test(v.label(a)) ? a.program?.name || v.label(a) : v.label(a);
    const name = full ? a.space_name || v.label(a) : more ?? numbered;
    return h_flex().min_w(0).gap(5).items_center()
      .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(name))
      .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${more}`)));
  }

  // kumi: EVA: a rail in the state's color (hatched over a red wash when it needs you), the glyph
  // box (a click folds its helpers), the name and where it works, the time in its state, the
  // state's code. The focused row takes `selected` and the accent rail at the edge.
  /** @param {any} v @param {any} a @param {any[]} [subs] */
  row(v, a, subs = []) {
    const t = v.t;
    if (v.collapsed) return this.railRow(v, a);
    const st = this.effStatus(v, a);
    const s = sizes();
    const more = v.detail.get(a.address);
    // An agent on another machine (`vps/t7`) says which.
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const when = this.since(a);
    const at = v.agentWhere[a.address] ?? null;
    // kumi: on the focused row's `selected`, the quiet ink is `muted` (dim is too faint there).
    const quiet = a.focused ? t.muted : t.dim;
    const title = this.rowTitle(v, a, more);
    return h_flex()
      .id(`ag-${a.address}`).relative().pl(s.pad + 8).pr(s.pad - 4)
      .h(at ? s.row + s.row2 - 6 : s.row).flex_none().items_center().gap(6)
      .when(st === "blocked", (el) => el.child(paint(Background.linear_gradient(90, veil(t.blocked, "1f"), veil(t.blocked, "00")))))
      .when(a.focused, (el) => el.bg(t.selected).child(rail(t.accent)))
      .child(this.stateRail(t, st, s))
      .cursor_pointer()
      .hover((h) => h.bg(t.hover))
      .on_hover((on, cx) => {
        if (on) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(div().id(`agent-fold-${a.address}`).flex_none()
        .when(subs.length > 0, el => el.on_click((_e, cx) => {
          cx.stop_propagation();
          if (this.folded.has(a.address)) this.folded.delete(a.address); else this.folded.add(a.address); // kumi: if, not a bare ternary
          cx.notify();
        })).child(agentGlyph(t, a.program, a.focused, s.glyph)))
      .child(at ? v_flex().flex_1().min_w(0).child(title).child(whereLine(`ag-where-${a.address}`, at, quiet)) : title.flex_1())
      .when(Boolean(machine), el => el.child(div().font_family(monoFont()).text_size(s.mono - 1).text_color(t.dim).child(machine)))
      .when(subs.length > 0, el => el.child(this.foldButton(v, a, subs)))
      .when(this.hovered === a.address, el => el.child(this.pinButton(v, a)))
      .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(quiet).child(duration(v.now - when))))
      .child(code(t, st, true));
  }

  // A group's header; it folds the group. Folded, it says how many and the most urgent state.
  // kumi: EVA: the space's name in upper case (a priority section's in its state's color).
  /** @param {any} v @param {any} g */
  header(v, g) {
    const t = v.t;
    const s = sizes();
    const open = !this.folded.has(g.id);
    const top = g.members.reduce((/** @type {string | number} */ m, /** @type {any} */ a) => { const st = this.effStatus(v, a); return ((RANK[st] ?? 0) > (RANK[m] ?? 0) ? st : m); }, null);
    return h_flex().id(g.id).px(s.pad).pt(4).h(s.row).flex_none().gap(6).items_center().cursor_pointer()
      .on_click((_e, cx) => {
        if (open) this.folded.add(g.id); else this.folded.delete(g.id); // kumi: if, not a bare ternary
        cx.notify();
      })
      .child(label(g.label, t[g.status] ?? t.muted, s.label))
      .when(v.byPriority || !open, (el) => el.child(div().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(String(g.members.length))))
      .child(div().flex_1())
      .when(!open, (el) => el
        .when(!v.byPriority && top && top !== "idle", (el) => el.child(code(t, top)))
        .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
  }



  // kumi: a group's rows: its header, then its agents (by state) and their helpers. Each row's
  // state code says what a state line over the run used to.
  /** @param {any} v @param {any} g */
  groupRows(v, g) {
    if (this.folded.has(g.id)) return [this.header(v, g)];
    return [this.header(v, g), ...g.members.flatMap((/** @type {any} */ a) => this.withKids(v, a))];
  }

  // kumi: the rows' heights, as drawn (eva.js sizes): the title, group headers, agents (taller with
  // where they work), helpers; on the rail, its rows and the widen button.
  /** @param {any} v @param {any} list @param {any[]} groups */
  listHeight(v, list, groups) {
    const s = sizes();
    if (v.collapsed) return list.length * (s.row + 2) + s.row;
    const kids = (/** @type {any} */ a) => (this.folded.has(a.address) ? 0 : this.tree(v.all, a.address).length * (s.row - 2));
    const agentHigh = (/** @type {any} */ a) => (v.agentWhere[a.address] ? s.row + s.row2 - 6 : s.row);
    // kumi: a group's height as a function, not nested ternaries.
    const groupHigh = (/** @type {any} */ g) => s.row + (this.folded.has(g.id) ? 0 : g.members.reduce((/** @type {number} */ m, /** @type {any} */ a) => m + agentHigh(a) + kids(a), 0));
    return s.sec + 4 + (list.length === 0 ? s.row : groups.reduce((/** @type {any} */ h, /** @type {any} */ g) => h + groupHigh(g), 0));
  }

  // kumi: how many agents are in each state, in the codes' colors; a plate for those that need you.
  /** @param {any} v @param {any} list */
  tally(v, list) {
    const t = v.t;
    const s = sizes();
    const counts = { blocked: 0, done: 0, working: 0, idle: 0 };
    for (const a of list) {
      const st = this.effStatus(v, a);
      counts[st in counts ? st : "idle"]++;
    }
    const cell = (/** @type {string} */ st) => {
      const el = div().flex_none().font_family(monoFont()).text_size(s.label).font_semibold();
      if (st === "blocked") return el.px(3).bg(t.blocked).text_color(t.solid_foreground).child(String(counts[st]));
      return el.text_color(stateColor(t, st)).child(String(counts[st]));
    };
    return h_flex().flex_none().gap(5).items_center().children(Object.keys(counts).filter((st) => counts[st] > 0).map(cell));
  }

  // The block: its title and sort button, the rows, and on the rail the button that widens it.
  // kumi: EVA: AGENTS and its kanji in the accent, the tally of states, a square sort button.
  /**
   * @param {any} v
   * @param {any} list
   * @param {any[] | Iterable<string | number | boolean | import("gpui-kit").NativeElement | import("gpui-kit").Entity>} rows
   * @param {any} sort
   */
  frame(v, list, rows, sort) {
    const { t, collapsed } = v;
    const s = sizes();
    const root = v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(s.text)
      .id("ag-root").on_size_change(({ height }, cx) => {
        const px = Math.round(height);
        if (px === this.height) return;
        this.height = px;
        cx.notify();
      })
      .when(!collapsed, (el) => el.child(h_flex().pl(s.pad).pr(s.pad - 6).h(s.sec).flex_none().gap(6).items_center()
        .child(heading(t, "Agents", "代理"))
        .child(div().flex_1())
        .child(this.tally(v, list))
        .child(div().id("ag-sort").size(s.row - 6).flex_none().flex().items_center().justify_center()
          .border(1).border_color(veil(t.raised, "00")).text_color(t.dim)
          .hover((h) => h.border_color(t.raised).text_color(t.foreground))
          .on_click(() => openOverlay({ mod: "kumi-agents", kind: "popup", width: 210, height: 3 * (s.row + 2) + s.sec + 14, props: { sortMenu: true } }))
          .tooltip(`Sort agents: ${sort.label}`)
          .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(s.mono)))))
      .when(list.length === 0 && !collapsed, (el) => el.child(div().h(s.row).px(s.pad).flex().items_center()
        .text_size(s.mono).text_color(t.dim).child("No agent running.")))
      .child(v_flex().id("ag-list").flex_1().min_h(0).pb(4).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) => el.child(h_flex().h(s.row).items_center().justify_center()
        .child(div().id("collapse").text_size(13).text_color(t.dim).hover((h) => h.text_color(t.foreground))
          .on_click(toggleSidebar).child("»"))));
    return withSidebarBackdrop(t, root);
  }
}
