// Hide names in a notification: the title and body the toast draws while shared `names.hidden` is
// on (alias.js). Pure: the live names come in as `world` ({ spaces, machines, panes, terminals,
// agents, home, titles }), so it runs under `node` (names.test.mjs). Only what is drawn changes: the
// notification's action, and what a Copy copies, stay real.
//
// Attached card: when the notification's structured target resolves to a tab, `present` also
// returns `card` (space, two-digit number, tab title as the tab strip draws it, message) and
// `clicks` (what a click runs). A destination is read only from `action.args` (a terminal, a
// pane, a tab id), never from free text; the one fallback is Herdr's own agent alert, whose
// "<space> / <tab>" body must match exactly one tab. Unresolved: no card, no invented number.
//
// Source: a notification with no card (a terminal.peek, a pane.focus by terminal, an agent seen
// nowhere) still carries `source` — its program, or `{ terminal: true }` for a plain terminal —
// resolved from the same structured action, so the toast glyphs who sent it. Only an action that
// shows its target can make that target the sender; a target that is gone names nobody.

import * as alias from "./alias.js";
// The tab strip's own title and lead pane (synced from lib/pane-label.js, as in kumi-tabs).
import { tabLabel, tabLead } from "./pane-label.js";

// Herdr's own agent toast (`alert` in its window.rs): "<name> needs you" or "<name> finished", the
// name being the terminal's, else its program's, else "An agent"; "<space> / <tab>" below it; and a
// click that runs agent.focus on the agent.
const AGENT = /^(.+) (needs you|finished)$/s;
const ANYONE = "An agent";

// Letters, digits and `_` join a word: a name is replaced only as a whole word.
const WORD = "\\p{L}\\p{N}_";
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// The tab bar's program for a tab: its agent's, else its first pane's (as `tabs-names` finds it).
const lead = (tab, panes) => (panes.find((p) => p.tab === tab.id && p.program?.agent) ?? panes.find((p) => p.tab === tab.id))?.program?.name;
const tabName = (tab, panes) => alias.label(tab.name, lead(tab, panes));

// Every real name the window draws, by its lower case, with its made-up one. The first kind to
// claim a name keeps it: spaces, then machines, branches, tabs, panes and terminals. Names that
// stay as they are (`~`, a number, `main`, a program's) and one-letter ones are left out.
export function known(world) {
  const map = new Map();
  const add = (real, fake) => {
    const r = String(real ?? "").trim();
    if (r.length < 2 || String(fake ?? "").trim() === r || map.has(r.toLowerCase())) return;
    map.set(r.toLowerCase(), fake);
  };
  const spaces = world.spaces ?? [], panes = world.panes ?? [];
  for (const s of spaces) add(s.name, alias.project(s.name));
  for (const m of world.machines ?? []) if (m.name) add(m.name, alias.machine(m.name));
  for (const s of spaces) if (s.machine) add(s.machine, alias.machine(s.machine));
  for (const b of [...spaces, ...panes].map((x) => x.branch)) if (b) add(b, alias.branch(b));
  for (const s of spaces) for (const c of s.tabs ?? []) add(c.name, tabName(c, panes));
  for (const p of panes) if (p.name) add(p.name, alias.label(p.name, p.program?.name));
  for (const t of world.terminals ?? []) if (t.name) add(t.name, alias.label(t.name, t.program?.name));
  return map;
}

// A function from any text to the same text with every known name made up, and this computer's
// home folder as `~`.
export function hider(world) {
  const map = known(world);
  const reals = [...map.keys()].sort((a, b) => b.length - a.length);
  // kumi: both patterns are names escaped by escape(), as plain alternatives: no nested quantifier.
  // pi-lens-ignore: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  const names = reals.length ? new RegExp(`(^|[^${WORD}])(${reals.map(escape).join("|")})(?![${WORD}])`, "giu") : null;
  const home = String(world.home ?? "").replace(/\/+$/, "");
  // pi-lens-ignore: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
  const homes = home.length > 1 ? new RegExp(`${escape(home)}(?![${WORD}.-])`, "gu") : null;
  return (text) => {
    let out = String(text ?? "");
    if (homes) out = out.replace(homes, "~");
    if (names) out = out.replace(names, (_m, before, name) => before + (map.get(name.toLowerCase()) ?? name));
    return out;
  };
}

// The agent.focus target: `args.terminal` is a terminal address (agents carry it as `address`),
// resolved on the agent itself, then its pane (`terminal`), then its terminal (`address`).
// Its program names and whether it is a shell, or null when nothing resolves.
function agentTarget(world, id) {
  if (typeof id !== "string" || !id.trim()) return null;
  const agent = (world.agents ?? []).find((a) => a?.address === id);
  if (agent) return { names: [agent.program?.name, agent.app].filter(Boolean), shell: agent.program?.shell === true };
  const pane = (world.panes ?? []).find((pn) => pn?.terminal === id);
  if (pane) return { names: [pane.program?.name, pane.app].filter(Boolean), shell: pane.program?.shell === true };
  const term = (world.terminals ?? []).find((t) => t?.address === id);
  if (term) return { names: [term.program?.name, term.name].filter(Boolean), shell: term.program?.shell === true };
  return null;
}

// The title and body to draw for notification `p`.
export function shown(p, world) {
  const hide = hider(world);
  const title = String(p.title ?? ""), body = String(p.body ?? "");
  const agent = p.action?.name === "agent.focus" ? AGENT.exec(title) : null;
  if (!agent) return { title: hide(title), body: hide(body) };
  // The name is this agent's only when the carried terminal resolves to it: another agent's
  // program, or a plain word like bash, proves nothing. Unresolved or a shell: "An agent";
  // resolved, label() keeps its program and masks a custom terminal name.
  let who = ANYONE;
  const target = agent[1] === ANYONE ? null : agentTarget(world, p.action?.args?.terminal);
  if (target && !target.shell) who = alias.label(agent[1], ...target.names);
  return { title: `${who} ${agent[2]}`, body: maskedPlace(body, world, hide) };
}

// The machine of a login body ("<machine> needs login; run hc machine login <machine>"), or null.
// A machine is named as ssh reaches it, a host or a config alias: letters, digits and `.`, `_`, `-`
// after an alphanumeric first character (a leading `-` would read as a flag), up to a DNS name's
// length. The two names must be equal and end the body, so nothing else can ride along.
const LOGIN = /^([A-Za-z0-9][A-Za-z0-9._-]{0,252}) needs login; run hc machine login \1$/;

export function loginName(body) {
  const m = LOGIN.exec(String(body ?? ""));
  return m ? m[1] : null;
}

const joinLines = (...parts) => parts.filter(Boolean).join("\n") || null;

// The login machine's made-up name in a title, even when the world does not list that machine:
// whole tokens only (at any case) so a name inside another identifier is left alone, and a
// sentence period after the name is kept (a name's own dots stay inside the replaced token).
function maskMachine(text, name, fake) {
  const mine = String(name).toLowerCase();
  return String(text).split(/([^A-Za-z0-9._-]+)/).map((part) => {
    if (part.toLowerCase() === mine) return fake;
    const core = part.replace(/\.+$/, "");
    return core.toLowerCase() === mine ? fake + part.slice(core.length) : part;
  }).join("");
}

const twoDigits = (n) => String(n).padStart(2, "0");

// The space and tab with this id, or null when no space, or more than one, holds it: a tab id
// in two spaces would make the destination ambiguous.
function withTab(world, tabId, extra) {
  if (typeof tabId !== "string" || !tabId) return null;
  let found = null;
  for (const space of world?.spaces ?? []) {
    const tabs = space.tabs ?? [];
    for (let i = 0; i < tabs.length; i++) {
      if (tabs[i]?.id !== tabId) continue;
      if (found) return null;
      found = { space, tab: tabs[i], at: i, pane: null, agent: null, via: "tab", ...extra };
    }
  }
  return found;
}

function paneContext(world, pane, via) {
  if (!pane?.tab) return null;
  return withTab(world, pane.tab, { pane, via });
}

// The tab context of a terminal address: its agent, then its pane, then the terminal's own
// tab or pane as `terminals()` reports it. Null when none of them names a tab that exists.
function terminalContext(world, id) {
  const agents = world?.agents ?? [], panes = world?.panes ?? [];
  const agent = agents.find((a) => a?.address === id) ?? null;
  if (agent?.tab) {
    const byAgent = withTab(world, agent.tab, { agent, pane: panes.find((pn) => pn?.pane === agent.pane) ?? null, via: "agent" });
    if (byAgent) return byAgent;
  }
  const byPane = paneContext(world, panes.find((pn) => pn?.terminal === id) ?? null, "pane");
  if (byPane) return byPane;
  const term = (world?.terminals ?? []).find((t) => t?.address === id) ?? null;
  if (term?.tab) {
    const byTerm = withTab(world, term.tab, { agent, via: "pane" });
    if (byTerm) return byTerm;
  }
  return paneContext(world, panes.find((pn) => pn?.pane === term?.pane) ?? null, "pane");
}

// Herdr's own agent alert is the one text that may name a place: its body's first line must be
// exactly "<space> / <tab>" and match one tab only.
function placeContext(p, world) {
  if (p.action?.name !== "agent.focus") return null;
  if (!AGENT.exec(String(p.title ?? ""))) return null;
  const first = String(p.body ?? "").split("\n", 1)[0];
  let found = null;
  for (const space of world?.spaces ?? []) {
    const tabs = space.tabs ?? [];
    for (let i = 0; i < tabs.length; i++) {
      if (`${space.name} / ${tabs[i]?.name}` !== first) continue;
      if (found) return null;
      found = { space, tab: tabs[i], at: i, pane: null, agent: null, via: "place" };
    }
  }
  return found;
}

// The tab a notification points at, from its structured action args only (plus the agent
// alert's exact place above), or null when it points at no verifiable tab.
function contextOf(p, world) {
  const args = p.action?.args ?? {};
  if (p.action?.name === "agent.focus" && typeof args.terminal === "string") {
    return terminalContext(world, args.terminal) ?? placeContext(p, world);
  }
  // By terminal alone there is no card: pane.focus {terminal} prefers a visible layout
  // block over the model pane, so the tab it would show is indeterminate. The action
  // itself is still kept when it resolves (clicksOf); an explicit pane resolves surely.
  if (p.action?.name === "pane.focus") {
    if (typeof args.pane !== "string") return null;
    const pane = (world?.panes ?? []).find((pn) => pn?.pane === args.pane) ?? null;
    return paneContext(world, pane, "pane");
  }
  if (p.action?.name === "tab.select") {
    if (typeof args.id === "string") return withTab(world, args.id, {});
    // Natively, an index counts only the space's unsettled tabs (as tab.next/prev do); `at`
    // stays the tab's place in the full strip, which is the number the card displays.
    const active = (world?.spaces ?? []).find((s) => s?.active) ?? null;
    const shown = (active?.tabs ?? []).filter((t) => !t?.settled);
    const tab = Number.isInteger(args.index) && args.index >= 1 ? shown[args.index - 1] : null;
    if (!tab) return null;
    return { space: active, tab, at: (active.tabs ?? []).indexOf(tab), pane: null, agent: null, via: "tabIndex" };
  }
  return null;
}

// Showing a tab in another space goes through its space first.
function tabClicks(ctx) {
  const clicks = [];
  if (ctx.space && !ctx.space.active) clicks.push({ name: "space.select", args: { id: ctx.space.id } });
  clicks.push({ name: "tab.select", args: { id: ctx.tab.id } });
  return clicks;
}

function paneResolves(world, args) {
  const panes = world?.panes ?? [];
  if (typeof args?.pane === "string" && panes.some((pn) => pn?.pane === args.pane)) return true;
  return agentTarget(world, args?.terminal) !== null;
}

// What a click runs. A carrier that verifiably reaches its target is kept (agent.focus on its
// agent, pane.focus on its pane); a navigation action whose target resolves to nothing is
// dropped, so a click never lands somewhere else; any other explicit action is kept as posted.
function clicksOf(p, world, ctx) {
  const a = p.action ?? null;
  if (!a?.name) return ctx ? tabClicks(ctx) : [];
  if (a.name === "agent.focus") {
    if (ctx?.via === "agent") return [a];
    if (ctx?.pane?.pane) return [{ name: "pane.focus", args: { pane: ctx.pane.pane } }];
    if (ctx) return tabClicks(ctx);
    return agentTarget(world, a.args?.terminal) ? [a] : [];
  }
  if (a.name === "pane.focus") {
    if (ctx) return [a];
    return paneResolves(world, a.args) ? [a] : [];
  }
  // By index, the posted action stays the carrier: converting it to an id would pin a
  // destination the native settled-skipping count no longer describes.
  if (a.name === "tab.select") {
    if (!ctx) return [];
    return ctx.via === "tabIndex" ? [a] : tabClicks(ctx);
  }
  if (a.name === "space.select") {
    const spaces = world?.spaces ?? [], args = a.args ?? {};
    if (typeof args.id === "string") return spaces.some((s) => s?.id === args.id) ? [a] : [];
    if (Number.isInteger(args.index)) return args.index >= 1 && args.index <= spaces.length ? [a] : [];
    return [a];
  }
  return [a];
}

/** The program a showing action points at, for the toast's glyph when no card stands: its pane's,
 *  then its agent's, then its terminal's. A shell, no program, or a program Hide Names would mask
 *  is a plain terminal (`{ terminal: true }`), never the raw sensitive word. Null when the action
 *  shows nothing, or its target is gone. `terminal.show`'s pane is a destination, not the sender. */
function sourceOf(p, world, hide) {
  const found = sourceTarget(p.action ?? null, world);
  if (!found) return null;
  const { program } = found;
  const name = typeof program?.name === "string" ? program.name.trim() : "";
  if (!name || program?.shell || (hide && hide(name) !== name)) return { terminal: true };
  return { program };
}

/** The showing action's target and its program (`{ program }`, its program maybe null), or null
 *  when the action shows nothing or the target is gone. By pane, only a terminal pane counts. */
function sourceTarget(a, world) {
  const args = a?.args ?? {};
  if (a?.name === "pane.focus" && typeof args.pane === "string") {
    const pane = (world.panes ?? []).find((pn) => pn?.pane === args.pane) ?? null;
    return pane && !pane.mod && pane.terminal ? { program: pane.program ?? null } : null;
  }
  if (!a || !["agent.focus", "pane.focus", "terminal.peek", "terminal.show"].includes(a.name)
    || typeof args.terminal !== "string" || !args.terminal) return null;
  const address = args.terminal;
  const pane = (world.panes ?? []).find((pn) => pn?.terminal === address) ?? null;
  const agent = (world.agents ?? []).find((x) => x?.address === address) ?? null;
  const term = (world.terminals ?? []).find((t) => t?.address === address) ?? null;
  if (!pane && !agent && !term) return null;
  return { program: pane?.program ?? agent?.program ?? term?.program ?? null };
}

// Herdr's agent alert: the one notification whose body opens with a "<space> / <tab>" place.
const isAgentAlert = (p) => p.action?.name === "agent.focus" && AGENT.test(String(p.title ?? ""));

// The state an agent alert announces, null for any other notification.
export function alertStatus(p) {
  if (!isAgentAlert(p)) return null;
  return String(p.title).endsWith("needs you") ? "blocked" : "done";
}

// Pi can go idle while its sub-agents share this terminal. Completed records persist.
function piBusy(term) {
  if (!term || !(term.report?.app === "pi" || term.app === "pi" || term.program?.key === "pi")) return false;
  const records = term.records ?? term.report?.records;
  return Boolean(records) && typeof records === "object"
    && Object.values(records).some((record) => record?.app === "pi-subagents" && (record.state === "working" || record.state === "blocked"));
}

// `hc run` marks a separate child terminal with `parent`. Never guess from the title.
export function subagentDone(p, world) {
  if (p.level === "error" || alertStatus(p) !== "done") return false;
  const id = p.action?.args?.terminal;
  if (typeof id !== "string" || !id) return false;
  const term = (world?.terminals ?? []).find((t) => t?.address === id);
  return (typeof term?.parent === "string" && term.parent.length > 0) || piBusy(term);
}

// An agent alert's one line, its state being said beside it: the agent's drawn name before its
// tab's title, unless the logo already says it (the program's own name, or nobody's).
function alertLine(drawnTitle, title, program, complement) {
  const who = AGENT.exec(drawnTitle)?.[1] ?? ANYONE;
  const known = [ANYONE, title, program?.name, program?.key].map((x) => String(x ?? "").toLowerCase());
  const line = known.includes(who.toLowerCase()) ? title : `${who}: ${title}`;
  return complement ? `${line}\n${complement}` : line;
}

// Whether this line names a space/tab pair the world holds, exactly.
function knownPlace(world, line) {
  for (const space of world?.spaces ?? []) {
    for (const tab of space.tabs ?? []) if (`${space.name} / ${tab?.name}` === line) return true;
  }
  return false;
}

// The attached card's drawn lines: the space, the tab as the tab strip titles it (masked as
// the strip masks it), and the message — the drawn title plus any body complement beyond the
// "<space> / <tab>" place line, masked like the title. That first line is dropped whenever
// the body opens with a place: the card's own, or an agent alert's canonical one, kept or
// not by the world — an agent that moved tabs must not reintroduce its old place, raw or
// masked, into the message or the tooltip. Its program feeds the glyph box.
function cardOf(p, world, hidden, ctx, shownText) {
  if (!ctx) return null;
  const lead = tabLead(ctx.tab.id, world?.panes ?? []);
  const title = tabLabel(ctx.tab, ctx.space?.name, lead, world?.titles ?? {}, world?.home);
  const body = String(p.body ?? "");
  const place = `${ctx.space?.name} / ${ctx.tab?.name}`;
  const first = body.split("\n", 1)[0];
  const parts = first.split(" / ");
  const placeForm = parts.length === 2 && Boolean(parts[0].trim()) && Boolean(parts[1].trim());
  let complement = body;
  if (first === place || (isAgentAlert(p) && (knownPlace(world, first) || placeForm))) {
    complement = body.split("\n").slice(1).join("\n");
  }
  if (complement && hidden) complement = hider(world)(complement);
  const message = complement ? `${shownText.title}\n${complement}` : shownText.title;
  const at = Number.isInteger(ctx.tab?.index) && ctx.tab.index >= 1 ? ctx.tab.index : ctx.at + 1;
  const drawn = hidden ? alias.label(title, lead?.program?.name) : title;
  const program = ctx.pane?.program ?? ctx.agent?.program ?? lead?.program ?? null;
  return {
    spaceId: ctx.space?.id,
    space: hidden ? alias.project(ctx.space?.name) : String(ctx.space?.name ?? ""),
    number: twoDigits(at),
    title: drawn,
    message,
    line: isAgentAlert(p) ? alertLine(shownText.title, drawn, program, complement) : message,
    program,
  };
}

// What the toast draws and what its hover holds, for notification `p` while names are hidden or not:
// the drawn title and body (a login's body is null: its command row stands in), the login command
// drawn and real (Copy copies the real one), complete `details` for fixed toasts and for attached
// cards of either height (their space is a marker and their tab title can truncate),
// `card` (the attached space/number/tab/message, or null) and `clicks` (what a click runs).
// `details` is built from the drawn text only, never the raw one. `source` is the glyph's sender
// when there is no card (see the header), null beside a card and for a login.
export function present(p, world, hidden) {
  const fitHeight = Boolean(p.fitHeight);
  const real = { title: String(p.title ?? ""), body: String(p.body ?? "") };
  const shownText = hidden ? shown(p, world) : real;
  const ctx = contextOf(p, world);
  const clicks = clicksOf(p, world, ctx);
  const name = loginName(real.body);
  const hideText = hidden ? hider(world) : null;
  if (!name) {
    const card = cardOf(p, world, hidden, ctx, shownText);
    const source = card ? null : sourceOf(p, world, hideText);
    let details = fitHeight ? null : joinLines(shownText.title, shownText.body);
    if (card) details = joinLines(card.space, `${card.number} ${card.title}`, card.message);
    return {
      title: shownText.title,
      body: shownText.body,
      login: null,
      details,
      fitHeight,
      action: p.action ?? null,
      card,
      source,
      clicks,
    };
  }
  const fake = alias.machine(name);
  const drawnName = hidden ? fake : name;
  const drawn = `hc machine login ${drawnName}`;
  const masked = hidden ? maskMachine(shownText.title, name, fake) : shownText.title;
  const title = masked.trim() ? masked : drawnName;
  return {
    title,
    body: null,
    login: { name, drawn, command: `hc machine login ${name}` },
    details: fitHeight ? null : joinLines(title, drawn),
    fitHeight,
    action: p.action ?? null,
    card: null,
    source: null,
    clicks,
  };
}

// The agent body as "<space> / <tab>" drawn, or hide(body) for anything else. A canonical body
// that no longer resolves masks each segment on its own, so no raw segment shows either.
function maskedPlace(body, world, hide) {
  const found = place(body, world);
  if (found) return found;
  const parts = body.split(" / ");
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return `${alias.project(parts[0])} / ${alias.label(parts[1])}`;
  }
  if (parts.length > 1) return "… / …";
  return hide(body);
}

// "<space> / <tab>" as the sidebar and the tab bar draw them, or null when it names no tab now.
function place(body, world) {
  const panes = world.panes ?? [];
  for (const s of world.spaces ?? []) {
    for (const c of s.tabs ?? []) if (body === `${s.name} / ${c.name}`) return `${alias.project(s.name)} / ${tabName(c, panes)}`;
  }
  return null;
}
