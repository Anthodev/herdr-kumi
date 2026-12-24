// kumi: the mods folder as panel-settings.js's discovery reads it, kept between two openings: the
// menu then opens with the right lines at once, and reads the folder again behind them.
import { readdir } from "fs/promises";
import { appHome, readTextFile } from "herdr";
import { discoverPanelMods } from "./panel-settings.js";

/** @typedef {import("./panel-settings.js").DiscoveredPanelMod} DiscoveredPanelMod */

/** @type {DiscoveredPanelMod[] | null} */
let known = null;

/** What the last read found, null before the first one. */
export const knownPanelMods = () => known;

/** Reads the folder; rejects when it can't be listed. @returns {Promise<DiscoveredPanelMod[]>} */
export async function readPanelMods() {
  known = await discoverPanelMods({ modsDir: `${appHome()}/mods`, readDir: readdir, readText: readTextFile });
  return known;
}
