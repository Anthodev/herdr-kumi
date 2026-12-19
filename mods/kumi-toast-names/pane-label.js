// kumi: shared by Spaces and Tabs.
export const SESSION_TITLES = "kumi-spaces.sessionTitles";

const PWD_MAX = 32;
function pwd(path, h) {
  if (!path) return "";
  const p = h && (path === h || path.startsWith(`${h}/`)) ? `~${path.slice(h.length)}` : path;
  if (p.length <= PWD_MAX) return p;
  const parts = p.split("/");
  let tail = parts.pop();
  while (parts.length && `\u2026/${parts.at(-1)}/${tail}`.length <= PWD_MAX) tail = `${parts.pop()}/${tail}`;
  return `\u2026/${tail}`;
}

// The context integration appends a Codex thread ID; it isn't part of the title.
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{1,12}(?:\.\.\.)?$/i;
export const clean = (s) => (s ?? "").trim().replace(/^(?:[\u2800-\u28ff\u2733\u273b\u273d\u2736\u2722\u00b7][\uFE0E\uFE0F]?\s+)+/u, "")
  .split(" | ").filter((part) => !THREAD_ID.test(part.trim())).join(" | ");

/** @param {import("herdr").PaneInfo} p */
export function paneLabel(p, titles, home) {
  if (p.name != null) return p.name;
  if (!p.terminal) return p.title || p.mod;
  const title = clean(p.title);
  if (p.status || p.program?.agent) return titles[p.terminal] || title || p.program?.name;
  if (p.program?.shell) return pwd(p.cwd, home) || p.program?.name;
  return p.program?.name || title;
}

/** @param {import("herdr").PaneInfo[]} panes */
export function tabLead(id, panes) {
  const members = panes.filter(p => p.tab === id);
  return members.find(p => p.focused) ?? members.find(p => p.status || p.program?.agent) ?? members[0];
}

/**
 * @param {import("herdr").TabInfo} tab
 * @param {string | undefined} spaceName
 * @param {import("herdr").PaneInfo | undefined} lead
 */
export function tabLabel(tab, spaceName, lead, titles, home) {
  // Herdr can report a numbered caption ("2 · project") as a named tab.
  const numbered = /^\d+ · /.test(tab.name);
  if (tab.named && !numbered && tab.name !== spaceName && tab.name !== lead?.program?.name) return tab.name;
  if (lead) return paneLabel(lead, titles, home) || tab.name;
  return tab.name || "Terminal";
}
