import { readdir } from "fs/promises";
import { appHome, notify, readTextFile, shared, watchFolder, writeTextFile } from "herdr";
import { LayoutWriteConflict, reconcile } from "./panel-layout.js";
import { PANEL_SETTINGS_KEY } from "./panel-settings.js";

const TICK_MS = 250;
const POLL_MS = 30_000;

// kumi: the latest catalog reconcile discovered, for the tab bar's external panel buttons
// (titles/icons); empty until the first run settles, and when no layout is managed.
/** @type {import("./panel-settings.js").DiscoveredPanelMod[]} */
let catalog = [];
export function panelCatalog() {
  return catalog;
}

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {{ files: Set<string> | null, pending: import("herdr").FolderWatch | null }} WatchedFolder */

/** @type {import("./panel-layout.js").LayoutIO} */
const io = {
  readDir: readdir,
  readText: readTextFile,
  async writeText(path, text, expected) {
    try {
      await writeTextFile(path, text, expected);
    } catch (error) {
      if (String(error).includes("The file changed outside Herdr")) {
        throw new LayoutWriteConflict(String(error), { cause: error });
      }
      throw error;
    }
  },
};

function relevantChange(folder, files, path) {
  if (path === folder) return true; // An overflow is reported as the folder itself.
  if (files !== null) return files.has(path);
  const relative = path.slice(folder.length + 1);
  return /^[\w][\w.-]*(?:\/(?:main\.js|mod\.json))?$/.test(relative) && path.startsWith(folder + "/");
}

function watchTargets(mods, results) {
  /** @type {Map<string, Set<string> | null>} */
  const targets = new Map();
  for (const { basePath } of results) {
    if (!basePath) continue;
    const folder = basePath.slice(0, basePath.lastIndexOf("/")) || "/";
    if (!targets.has(folder)) targets.set(folder, new Set());
    targets.get(folder).add(basePath);
  }
  if (targets.size) targets.set(mods, null);
  return targets;
}

class PanelSync {
  #home = appHome();
  #dirty = true;
  #busy = false;
  #closed = false;
  #settings = "";
  #pollAt = 0;
  /** @type {Map<string, WatchedFolder>} */
  #watches = new Map();
  #foreign = new Set();
  #lastError = "";

  /** @param {AsyncContext} cx */
  tick(cx) {
    const settingsRaw = shared(PANEL_SETTINGS_KEY);
    const serialized = JSON.stringify(settingsRaw);
    const now = Date.now();
    if (serialized !== this.#settings) {
      this.#settings = serialized;
      this.#dirty = true;
    }
    if (now >= this.#pollAt) {
      this.#pollAt = now + POLL_MS;
      this.#dirty = true;
    }
    if (!this.#dirty || this.#busy || this.#closed) return;
    this.#dirty = false;
    this.#busy = true;
    cx.spawn(task => this.#run(task, settingsRaw));
  }

  /** @param {AsyncContext} cx @param {unknown} settingsRaw */
  async #run(cx, settingsRaw) {
    try {
      const results = await reconcile(io, {
        appHome: this.#home,
        settingsRaw,
        onCatalog: found => { catalog = found; },
      });
      if (this.#closed) return;
      this.#lastError = "";
      this.#syncWatches(cx, watchTargets(`${this.#home}/mods`, results));
      for (const { variant, status } of results) {
        if (status !== "foreign" || this.#foreign.has(variant)) continue;
        this.#foreign.add(variant);
        notify({
          title: `Kumi: ${variant} has an unmanaged edit`,
          body: "The installed layout was left untouched. Run ./link.sh --repair-layouts to regenerate it.",
          level: "warning",
        });
      }
    } catch (error) {
      const message = String(error);
      if (!this.#closed && message !== this.#lastError) {
        this.#lastError = message;
        console.error("Kumi panel layout:", message);
      }
    } finally {
      this.#busy = false;
    }
  }

  /** @param {AsyncContext} cx @param {Map<string, Set<string> | null>} targets */
  #syncWatches(cx, targets) {
    for (const [folder, state] of this.#watches) {
      if (targets.has(folder)) continue;
      this.#watches.delete(folder);
      state.pending?.cancel();
    }
    for (const [folder, files] of targets) {
      const current = this.#watches.get(folder);
      if (current) {
        current.files = files;
        continue;
      }
      const state = { files, pending: null };
      this.#watches.set(folder, state);
      cx.spawn(() => this.#watch(folder, state));
    }
  }

  /** @param {string} folder @param {WatchedFolder} state */
  async #watch(folder, state) {
    try {
      while (this.#watches.get(folder) === state) {
        state.pending = watchFolder(folder);
        const paths = await state.pending;
        if (!paths.length) return;
        if (paths.some(path => relevantChange(folder, state.files, path))) this.#dirty = true;
      }
    } catch {
      // The slow poll also retries watches the host could not set up.
    } finally {
      if (this.#watches.get(folder) === state) this.#watches.delete(folder);
    }
  }

  close() {
    this.#closed = true;
    for (const state of this.#watches.values()) state.pending?.cancel();
    this.#watches.clear();
  }
}

/** @param {AsyncContext} cx */
export function startPanelSync(cx) {
  const sync = new PanelSync();
  const timer = cx.timer.every(TICK_MS, task => sync.tick(task));
  sync.tick(cx);
  return () => {
    timer.cancel();
    sync.close();
  };
}
