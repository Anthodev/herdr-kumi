import * as alias from "./alias.js";
import { agentAction, byAttention } from "./attention.js";

// kumi: the sections, in order, and the states each holds: a row's plate tells an agent's state, so
// those that need you, are done or work share one, in the same order as before. Spaces are places
// of their own. Idle agents stay last, folded until asked for or typed for.
const groups = [
  { id: "agents", title: "Agents", states: ["blocked", "done", "working"] },
  { id: "spaces", title: "Spaces", states: ["space"] },
  { id: "other", title: "Terminals", states: ["other"] },
  { id: "idle", title: "Idle", states: ["idle"] },
];

const reasons = { permission: "Approval", auth: "Sign in", question: "Question" };

// Strip status marks but keep punctuation belonging to the actual subject.
function subject(a) {
  const title = (a.report?.title || a.title || "").replace(/^(?:\[ [!.] \] |[✳✻✶✢✦⏳✋⠁-⣿️\s]+(?:- )?)+/u, "").trim();
  if (/^(?:[~/]|[a-z]:\\|\d+$)/i.test(title) || title.includes("@") ||
      [a.address, a.program?.name, a.program?.key].some(x => x && x.toLowerCase() === title.toLowerCase())) return "";
  return title;
}

// kumi: a row's id, tag and action as functions rather than nested ternaries.
function rowId(agent, item, pane, tab) {
  if (agent) return "agent-" + item.address;
  return pane ? "pane-" + pane : "tab-" + tab.id;
}

function rowTag(item, status) {
  if (item.unread) return "Unread";
  return status === "blocked" ? reasons[item.report?.kind] : "";
}

function rowAction(agent, item, pane, tab) {
  if (agent) return agentAction(item);
  return pane ? ["pane.focus", { pane }] : ["tab.select", { id: tab.id }];
}

function destination(space, tab, item, agent, hidden) {
  const program = item.program;
  const app = program?.name || item.mod || (agent ? "Agent" : "Terminal");
  const named = tab.named ? tab.name : "";
  const live = agent ? subject(item) : "";
  const name = agent ? item.pane_name : item.name;
  const title = name || live || named;
  const project = hidden ? alias.project(space.name) : space.name;
  const show = text => hidden ? alias.label(text, app) : text;
  // An unnamed shell or a title like "Codex" needs the space up front.
  const primary = !title || title === app ? project : show(title);
  const details = primary === project ? [] : [project];
  if (named && named.toLowerCase() !== title.toLowerCase() && named !== app) details.push(show(named));
  const after = [];
  if (item.helper) after.push("Helper");
  if (space.machine) after.push(hidden ? alias.machine(space.machine) : space.machine);
  // kumi: on its line an agent's program is its logo; `detail` says it all, beside the preview.
  const place = [...details, ...(agent ? [] : [app]), ...after];
  details.push(app, ...after);

  const status = agent ? item.status : "other";
  const pane = !agent && item.pane;
  return {
    id: rowId(agent, item, pane, tab),
    status, title: primary, detail: details.join(" · "), place: place.join(" · "), program,
    tag: rowTag(item, status), helper: Boolean(item.helper),
    since: item.since, agent: agent ? item : null, terminal: (agent ? item.address : item.terminal) ?? null,
    action: rowAction(agent, item, pane, tab),
    search: [space.name, space.machine, named, name, live, app, item.mod, item.title, item.app, item.branch].join(" "),
  };
}

// kumi: a space itself, to go to what it last showed.
function spaceRow(space, hidden) {
  const machine = hidden ? alias.machine(space.machine) : space.machine;
  const branch = hidden ? alias.branch(space.branch) : space.branch;
  const count = `${space.tabs.length} ${space.tabs.length === 1 ? "tab" : "tabs"}`;
  return {
    id: "space-" + space.id, status: "space", space, title: hidden ? alias.project(space.name) : space.name,
    detail: [count, branch, space.machine && machine].filter(Boolean).join(" · "),
    place: [branch || count, space.machine && machine].filter(Boolean).join(" · "),
    tag: "", helper: false, since: null, agent: null, terminal: null,
    action: ["space.select", { id: space.id }],
    search: [space.name, space.machine, space.branch].join(" "), where: "Space " + space.index,
  };
}

export function rows({ spaces, panes, agents, terminals, marks, hidden, query, expanded }) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const tabs = new Map();
  for (const space of spaces) {
    for (const tab of space.tabs) tabs.set(tab.id, { space, tab, occupied: false });
  }
  const buckets = new Map(groups.flatMap(g => g.states).map(k => [k, []]));
  const targets = spaces.map(space => spaceRow(space, hidden));
  const positions = new Map(), sizes = new Map();
  for (const p of panes) {
    const n = (sizes.get(p.tab) || 0) + 1;
    sizes.set(p.tab, n);
    positions.set(p.pane, n);
  }
  function add(item, agent) {
    const target = tabs.get(item.tab);
    if (!target) return;
    target.occupied = true;
    const row = destination(target.space, target.tab, item, agent, hidden);
    const position = positions.get(item.pane);
    const where = ["Tab " + target.tab.index];
    if (item.helper) where.push("Helper " + item.address.split("/").pop());
    else if (position && sizes.get(item.tab) > 1) where.push("Pane " + position);
    row.where = where.join(" · ");
    targets.push(row);
  }
  const addresses = new Set(agents.map(a => a.address));
  for (const a of byAttention(agents, terminals, marks)) add(a, true);
  for (const p of panes) if (!addresses.has(p.terminal)) add(p, false);
  for (const { tab, occupied } of tabs.values()) if (!occupied) add({ tab: tab.id }, false);

  // Only add a number to break an actual tie, even while filtering.
  const key = row => JSON.stringify([row.status === "space", row.title, row.detail]);
  const counts = new Map();
  for (const row of targets) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
  for (const row of targets) {
    const k = key(row);
    if (counts.get(k) > 1) {
      row.detail += " · " + row.where;
      row.place += " · " + row.where;
    }
    const search = [row.search, row.title, row.detail].join(" ").toLowerCase();
    if (terms.every(term => search.includes(term))) buckets.get(row.status).push(row);
  }

  const out = [];
  for (const group of groups) {
    const members = group.states.flatMap(status => buckets.get(status));
    if (!members.length) continue;
    const fold = group.id === "idle" && !terms.length;
    out.push({ id: "group-" + group.id, header: true, fold, title: group.title, count: members.length });
    if (!fold || expanded) out.push(...members);
  }
  return out;
}

// Keep selection by identity through live status changes. If a target goes
// away, choose a real destination, never a header above search results.
export function selectedIndex(rows, id, step = 0) {
  const selectable = rows.map((r, i) => r.header && !r.fold ? -1 : i).filter(i => i >= 0);
  if (!selectable.length) return -1;
  const at = selectable.findIndex(i => rows[i].id === id);
  return selectable[(Math.max(0, at) + step + selectable.length) % selectable.length];
}
