// kumi: what the Layout panel's Updates section and the update dialog read from kumi-tabs'
// updater: its status (shared `kumi.update`, written by kumi-tabs only) and the person's mode
// (shared `kumi.updates`, written here). Pure (no Herdr imports), so tests/update-ui.test.mjs
// runs it in node.

export const UPDATE_STATUS_KEY = "kumi.update";
export const UPDATE_MODE_KEY = "kumi.updates";
export const UPDATE_MODES = Object.freeze(["notify", "auto", "off"]);

const STATES = new Set(["idle", "checking", "available", "downloading", "staged", "applying", "updated", "conflict", "error", "manual"]);
const BUSY = new Set(["checking", "downloading", "applying"]);
const INSTALLS = new Set(["checkout", "copy", "unknown"]);
// kumi-tabs' planner's names for a conflict (update/plan.js ConflictKind); another name shows as it is.
const KINDS = new Map([
  ["merge", "edited on both sides"],
  ["merge-failed", "edited on both sides, could not be merged"],
  ["binary", "binary, edited on both sides"],
  ["added-both", "added on both sides"],
  ["deleted-upstream", "edited here, removed by the update"],
  ["deleted-locally", "removed here, changed by the update"],
]);

/** @param {unknown} value @returns {string | null} */
const text = value => (typeof value === "string" && value.trim() !== "" ? value : null);
/** @param {unknown} value @returns {any[]} */
const list = value => (Array.isArray(value) ? value : []);
/** @param {unknown} value @returns {Record<string, any> | null} */
const record = value => (value && typeof value === "object" && !Array.isArray(value) ? /** @type {Record<string, any>} */ (value) : null);

function notesOf(raw) {
  return list(raw).map(record).filter(n => n && text(n.version) && typeof n.markdown === "string")
    .map(n => ({ version: n.version, markdown: n.markdown }));
}

function conflictsOf(raw) {
  return list(raw).map(record).filter(c => c && text(c.path))
    .map(c => ({ path: c.path, kind: text(c.kind) ?? "" }));
}

function newKeysOf(raw) {
  return list(raw).map(record).filter(k => k && text(k.key) && text(k.action))
    .map(k => ({ section: text(k.section) ?? "", key: k.key, action: k.action }));
}

/**
 * `kumi.update` in a shape the UI can draw, whatever shared.json holds; absent until kumi-tabs'
 * updater first writes it (idle, never checked). `install` is its `mode`: how Kumi was installed.
 */
export function readUpdate(raw) {
  const o = record(raw) ?? {};
  return {
    state: STATES.has(o.state) ? o.state : "idle",
    installed: text(o.installed),
    latest: text(o.latest),
    checkedAt: text(o.checkedAt),
    install: INSTALLS.has(o.mode) ? o.mode : "unknown",
    notes: notesOf(o.notes),
    conflicts: conflictsOf(o.conflicts),
    newKeys: newKeysOf(o.newKeys),
    manual: text(o.manual),
    error: text(o.error),
    canUndo: o.canUndo === true,
  };
}

/**
 * The mode in effect: the person's choice (`kumi.updates.mode`), else notify, or off while
 * Herdr's own updates are off (its setting, or HERDR_APP_NO_UPDATE); a choice wins over Herdr's.
 * `herdr` is herdr's updates().
 */
export function effectiveMode(choice, herdr) {
  const herdrOff = herdr?.mode === "off" || Boolean(herdr?.off_because);
  const chosen = record(choice)?.mode;
  if (UPDATE_MODES.includes(chosen)) return { mode: chosen, chosen: true, herdrOff };
  return { mode: herdrOff ? "off" : "notify", chosen: false, herdrOff };
}

/** The line under the mode while none is chosen: the default, and why. */
export function modeNote(effective) {
  if (effective.chosen) return "";
  if (effective.herdrOff) return "Default: off, as Herdr's updates are off";
  return "Default: notify, off while Herdr's updates are off";
}

/** @typedef {{ text: string } | { mono: string }} StatusPart */

/** A status line from its parts: strings, `{ mono }` (versions, counts) and nulls, left out. */
function line(tone, ...parts) {
  /** @type {StatusPart[]} */
  const kept = [];
  for (const p of parts) {
    if (typeof p === "string") kept.push({ text: p });
    else if (p && text(p.mono)) kept.push({ mono: p.mono });
  }
  return { tone, parts: kept, text: kept.map(p => ("mono" in p ? p.mono : p.text)).join(" ") };
}

const mono = value => (value ? { mono: value } : null);

/**
 * The status line: its parts drawn side by side (`{ mono }` in the terminal font), its tone
 * (quiet, busy, news, done, alert) and its whole text, for a tooltip.
 */
export function statusLine(u) {
  const next = mono(u.latest);
  switch (u.state) {
    case "checking": return line("busy", "Checking…");
    case "available": return line("news", "Kumi", next, "available");
    case "downloading": return line("busy", "Downloading Kumi", next);
    case "staged": return line("news", "Kumi", next, "ready at next start");
    case "applying": return line("busy", "Updating to Kumi", next);
    case "updated": return line("done", "Updated to Kumi", mono(u.latest ?? u.installed));
    case "conflict": return conflictLine(u.conflicts.length);
    case "error": return line("alert", u.error ? `Error: ${u.error}` : "Error");
    case "manual": return line("news", u.latest ? "Manual update to" : "Manual update needed", next, u.latest ? "needed" : null);
    default: return line("quiet", u.checkedAt ? "Up to date" : "Not checked yet");
  }
}

function conflictLine(count) {
  if (count === 0) return line("alert", "Conflicts with your edits");
  return line("alert", { mono: String(count) }, count === 1 ? "conflict with your edits" : "conflicts with your edits");
}

/** Whether the update dialog has more than release notes to show. */
export function hasDetails(u) {
  return u.conflicts.length > 0 || u.newKeys.length > 0 || u.manual !== null || u.error !== null;
}

/**
 * The Updates section's buttons, in order: `command` is kumi-tabs' (`null`: the update dialog).
 * Check now hides while kumi-tabs is busy, whose status line says so.
 */
export function updateActions(u) {
  const busy = BUSY.has(u.state);
  const details = hasDetails(u);
  const actions = [];
  if (u.state === "available") actions.push({ id: "apply", label: "Update", command: "kumi-tabs.update-apply" });
  if (details || u.notes.length > 0) actions.push({ id: "notes", label: details ? "Details" : "Notes", command: null });
  if (u.canUndo && !busy) actions.push({ id: "undo", label: "Undo", command: "kumi-tabs.update-undo" });
  if (!busy) actions.push({ id: "check", label: "Check now", command: "kumi-tabs.update-check" });
  return actions;
}

/** A conflict's kind, in words. */
export function conflictKind(kind) {
  return KINDS.get(kind) ?? kind;
}

/** The new keys by keys.json section, in their order: [{ section, keys: [{ key, action }] }]. */
export function keyGroups(newKeys) {
  /** @type {{ section: string, keys: { key: string, action: string }[] }[]} */
  const groups = [];
  for (const k of newKeys) {
    let group = groups.find(g => g.section === k.section);
    if (!group) {
      group = { section: k.section, keys: [] };
      groups.push(group);
    }
    group.keys.push({ key: k.key, action: k.action });
  }
  return groups;
}

const pad = n => String(n).padStart(2, "0");

/** When the last check ran, in local time: its time today, else its date; "" when unknown. */
export function checkedLabel(iso, now = new Date()) {
  if (typeof iso !== "string") return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const today = at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate();
  if (today) return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}
