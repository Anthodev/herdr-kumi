// kumi: which side panels the menu lists, and what the Panels dialog says of one its mod keeps from
// showing (Layout settings › Mods). Pure, so tests/mods-list.test.mjs runs it in node.
import { featureOf, modSwitches } from "./mod-switches.js";
import { arrangePanelSections } from "./panel-order.js";
import { panelEntries } from "./panel-settings.js";

/** @typedef {import("./panel-settings.js").PanelEntry} PanelEntry */

/**
 * The panels with a button in the tab bar, in its order, and how many there are to choose from: those
 * the Panels dialog lists first, without the ones whose mod isn't there.
 * @param {unknown} panelsRaw @param {unknown} modsRaw @param {unknown} catalog
 * @returns {{ lines: PanelEntry[], total: number }}
 */
export function panelLines(panelsRaw, modsRaw, catalog) {
  const entries = panelEntries(panelsRaw, catalog), { live } = modSwitches(modsRaw, panelsRaw);
  return {
    lines: entries.filter(entry => entry.enabled && entry.installed && entry.eligible && live(entry.id)),
    total: arrangePanelSections(entries).primary.filter(entry => entry.installed).length,
  };
}

/**
 * Why a checkbox can't bring a panel back, "" when it can: its mod is off in Mods, or what it needs is.
 * @param {string} id @param {ReturnType<typeof modSwitches>} switches
 */
export function panelBlocked(id, switches) {
  if (switches.live(id)) return "";
  const missing = switches.missing(id);
  if (missing.length > 0) return `Needs ${missing.map(({ name }) => name).join(" or ")}`;
  return featureOf(id)?.panel ? "" : "Off in Mods";
}
