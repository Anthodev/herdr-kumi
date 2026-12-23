// kumi: where the panes of each tab stand, for its mini-map (eva.js minimap()).
// Herdr gives mods no split tree: it is in the machine's core document (pane-map.js), one small
// local read. It is read when a tab's panes change and when another split tab is shown; a border
// dragged meanwhile shows at the next of these. Until a tree fits the panes, or without one
// (Windows has no sh, a machine is away), the map only counts them.
import { exec, window } from "herdr";
import { mapCells, rowCells } from "./eva.js";
import { docValue, leafCount, localId, paneMap, tabRoot } from "./pane-map.js";

const READ_AFTER = 250;
const RETRIES = 3;

/**
 * A tab's cells, or null when `value` doesn't hold these very panes (it is older, or unreadable).
 * @param {any} value the machine's document @param {string} tab @param {string | null} machine
 * @param {import("herdr").PaneInfo[]} members the tab's panes
 */
export function tabCells(value, tab, machine, members) {
  const tree = value ? paneMap(tabRoot(value, tab, machine)) : null;
  if (!tree || leafCount(tree) !== members.length) return null;
  const known = new Map(members.filter(p => p.terminal).map(p => [localId(p.terminal, machine), p.status ?? null]));
  let strangers = 0;
  const cells = mapCells(tree, id => {
    if (!known.delete(id)) strangers++;
    return members.find(p => localId(p.terminal, machine) === id)?.status ?? null;
  });
  return strangers || known.size ? null : cells;
}

export class TabMaps {
  /** @type {Map<string, any>} */ #docs = new Map();
  #shape = "";
  #tries = 0;
  #timer = null;

  /**
   * Call it in render() with the shown space: it reads again when that says something moved.
   * @param {import("herdr").SpaceInfo | undefined} space @param {Map<string, import("herdr").PaneInfo[]>} byTab @param {any} cx
   */
  watch(space, byTab, cx) {
    if (!space || window()?.platform === "windows") return;
    const split = space.tabs.filter(tab => byTab.get(tab.id)?.length > 1);
    if (!split.length) return;
    const shape = [space.id, ...split.map(tab => `${tab.active}${byTab.get(tab.id).map(p => p.pane)}`)].join("|");
    if (shape !== this.#shape) {
      this.#shape = shape;
      this.#tries = 0;
      this.#later(space.machine ?? null, cx);
    } else if (!this.#timer && this.#tries < RETRIES && split.some(tab => !tabCells(this.#docs.get(space.machine ?? ""), tab.id, space.machine ?? null, byTab.get(tab.id)))) {
      this.#later(space.machine ?? null, cx);
    }
  }

  /** @param {string} tab @param {string | null} machine @param {import("herdr").PaneInfo[]} members */
  cells(tab, machine, members) {
    const states = members.map(p => p.status ?? null);
    if (members.length < 2) return rowCells(states.length ? states : [null]);
    return tabCells(this.#docs.get(machine ?? ""), tab, machine, members) ?? rowCells(states);
  }

  // The document is written a moment after the panes change.
  #later(/** @type {string | null} */ machine, /** @type {any} */ cx) {
    this.#timer?.cancel();
    this.#timer = cx.timer.after(READ_AFTER * (1 + this.#tries), (/** @type {any} */ cx) => {
      this.#timer = null;
      this.#tries++;
      cx.spawn(async (/** @type {any} */ cx) => {
        const rpc = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "doc.get", params: { name: "herdr-app", on: machine } });
        try {
          const read = await exec("sh", ["-c", 'printf "%s\\n" "$1" | hc connect', "sh", rpc], { timeout: 3000 });
          const doc = read.code === 0 ? docValue(read.stdout) : null;
          if (doc) this.#docs.set(machine ?? "", doc.value);
        } catch { /* no hc: the maps only count */ }
        cx.notify();
      });
    });
  }
}
