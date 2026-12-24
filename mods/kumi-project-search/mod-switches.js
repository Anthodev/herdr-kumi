// kumi: source for the synced mod switches (Layout settings › Mods). Edit here, then run
// scripts/sync-eva.sh. Pure and I/O-free: callers pass the two shared() values, so it runs under
// Herdr and under Node tests alike.
//
// Herdr has no switch for a mod. kumi-tabs leaves the blocks of a mod that is off out of the
// layout it writes (panel-layout.js); a mod opened by another one is refused by its callers, which
// ask `modLive()` here.

/** The shared key of the choices: `{ v: 1, off: [feature ids] }`. One key for both layouts. */
export const MOD_SWITCHES_KEY = "kumi.mods";
/** panel-settings.js's PANEL_SETTINGS_KEY, repeated: a mod that only asks for a state needs no copy of that helper. */
const PANELS_KEY = "kumi.panelSettings";

/**
 * What a person can switch off. `needs`: one of them on is enough. `panel`: its choice is the
 * checkbox of its side panel, in the Panels dialog, not `kumi.mods`: these mods open by their
 * button only, so a second state would let the two disagree. Search has a shortcut, hence both.
 * The mods the layout stands on (kumi-side, kumi-tabs, kumi-spaces, kumi-pane, kumi-hide-names,
 * kumi-new) aren't here: they are always on.
 * @typedef {{ id: string, name: string, mods: string[], needs?: string[], panel?: boolean }} Feature
 * @type {readonly Feature[]}
 */
export const FEATURES = Object.freeze([
  { id: "files", name: "Files", mods: ["kumi-files"], needs: ["editor", "preview"], panel: true },
  { id: "search", name: "Search", mods: ["kumi-project-search"], needs: ["editor"] },
  { id: "sessions", name: "Sessions", mods: ["kumi-sessions"], panel: true },
  { id: "notes", name: "Notes", mods: ["kumi-notes"], panel: true },
  { id: "agents", name: "Agents", mods: ["kumi-agents"] },
  { id: "quota", name: "Quota", mods: ["kumi-quota"] },
  { id: "stats", name: "Machine stats", mods: ["kumi-machine-stats", "kumi-stats"] },
  { id: "editor", name: "Editor", mods: ["kumi-file-editor"] },
  { id: "preview", name: "Preview", mods: ["kumi-preview"] },
  { id: "links", name: "Editor links", mods: ["kumi-editor-links"], needs: ["editor"] },
  { id: "goto", name: "Go to", mods: ["kumi-go-to"] },
  { id: "gotofile", name: "Go to file", mods: ["kumi-go-to-file"], needs: ["editor"] },
  { id: "quick", name: "Quick terminal", mods: ["kumi-quick-terminal"] },
  { id: "subagent", name: "Sub-agent transcripts", mods: ["kumi-subagent"] },
  { id: "panemenu", name: "Pane menu", mods: ["kumi-pane-menu"] },
  { id: "toast", name: "Notifications", mods: ["kumi-toast-names"] },
]);

/** @type {Map<string, Feature>} */
const BY_ID = new Map(FEATURES.map((feature) => [feature.id, feature]));

/** @param {string} id */
export const featureOf = (id) => BY_ID.get(id) ?? null;

/** The ids a person switched off, unknown ones and any other value ignored. @param {unknown} raw @returns {Set<string>} */
function chosenOff(raw) {
  const value = /** @type {any} */ (raw);
  const off = value?.v === 1 && Array.isArray(value.off) ? value.off : [];
  return new Set(off.filter((/** @type {unknown} */ id) => typeof id === "string" && BY_ID.has(id) && !BY_ID.get(id)?.panel));
}

/** Whether a side panel is unchecked in the Panels dialog; the first item of an id wins, as in panel-settings.js. */
function unchecked(/** @type {unknown} */ raw, /** @type {string} */ id) {
  const value = /** @type {any} */ (raw);
  if (value?.v !== 1 || !Array.isArray(value.items)) return false;
  return value.items.find((/** @type {any} */ item) => item?.id === id && (item.enabled === undefined || typeof item.enabled === "boolean"))?.enabled === false;
}

/**
 * The state of every feature, from the raw `kumi.mods` and `kumi.panelSettings`.
 * @param {unknown} modsRaw @param {unknown} panelsRaw
 */
export function modSwitches(modsRaw, panelsRaw) {
  const off = chosenOff(modsRaw);
  for (const { id, panel } of FEATURES) if (panel && unchecked(panelsRaw, id)) off.add(id);
  return switchesOf(off);
}

/** @param {Set<string>} off the features a person switched off, side panels included */
function switchesOf(off) {
  /** On: not switched off, and one of what it needs is on. An id that isn't a feature is always on. @returns {boolean} */
  const live = (/** @type {string} */ id) => {
    const feature = BY_ID.get(id);
    return !feature || (!off.has(id) && (!feature.needs || feature.needs.some(live)));
  };
  const others = (/** @type {string} */ id) => FEATURES.filter((feature) => feature.id !== id);
  return {
    live,
    /** Its own choice: a feature that is on by choice can still wait for what it needs. */
    isOff: (/** @type {string} */ id) => off.has(id),
    /** What it needs, all of it off; empty when nothing is missing. @returns {Feature[]} */
    missing(/** @type {string} */ id) {
      const needs = BY_ID.get(id)?.needs ?? [];
      return needs.length && !needs.some(live) ? FEATURES.filter((feature) => needs.includes(feature.id)) : [];
    },
    /** What stops working with it: on now, and off once it is. @returns {Feature[]} */
    falls(/** @type {string} */ id) {
      if (!live(id)) return [];
      const after = switchesOf(new Set([...off, id]));
      return others(id).filter((feature) => live(feature.id) && !after.live(feature.id));
    },
    /** What can't do without it now, those switched off by choice aside: back with it when it is off. @returns {Feature[]} */
    neededBy(/** @type {string} */ id) {
      return others(id).filter((feature) => !off.has(feature.id) && feature.needs?.includes(id) &&
        !feature.needs.some((need) => need !== id && live(need)));
    },
  };
}

/** Whether a feature is on, asked from a mod: `modLive(shared, "editor")`. @param {(key: string) => unknown} shared @param {string} id */
export function modLive(shared, id) {
  return modSwitches(shared(MOD_SWITCHES_KEY), shared(PANELS_KEY)).live(id);
}

/**
 * What to say when a feature that is off is asked for: `notify(offNotice(shared, "goto"))`.
 * @param {(key: string) => unknown} shared @param {string} id
 * @returns {{ title: string, body: string, level: "info" }}
 */
export function offNotice(shared, id) {
  const switches = modSwitches(shared(MOD_SWITCHES_KEY), shared(PANELS_KEY));
  const needs = switches.isOff(id) ? [] : switches.missing(id);
  const body = needs.length
    ? `It needs ${needs.map((feature) => feature.name).join(" or ")}, off in Mods.`
    : "Turn it on in Layout settings › Mods.";
  return { title: `${featureOf(id)?.name ?? id} is off`, body, level: "info" };
}

/**
 * The `kumi.mods` value with one feature switched. Not for a `panel` feature: its choice is the
 * item's `enabled` in `kumi.panelSettings`. Ids unknown here stay: a newer Kumi, undone, wrote them.
 * @param {unknown} raw @param {string} id @param {boolean} on
 */
export function withModSwitch(raw, id, on) {
  const off = chosenOff(raw);
  const feature = BY_ID.get(id);
  if (feature && !feature.panel) {
    if (on) off.delete(id);
    else off.add(id);
  }
  const value = /** @type {any} */ (raw);
  const list = value?.v === 1 && Array.isArray(value.off) ? value.off : [];
  const unknown = list.filter((/** @type {unknown} */ entry) => typeof entry === "string" && !BY_ID.has(entry));
  return { v: 1, off: [...FEATURES.filter((entry) => off.has(entry.id)).map((entry) => entry.id), ...new Set(unknown)] };
}
