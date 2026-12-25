import { mkdir, readdir } from "fs/promises";
import { appHome, notify, readTextFile, shared, themes, watchFolder, writeTextFile } from "herdr";
import { bootstrap, missingModsNotice } from "./install.js";
import { MOD_SWITCHES_KEY } from "./mod-switches.js";
import { INSTALL_DIR, LayoutWriteConflict, modsLeftOut, reconcile } from "./panel-layout.js";
import { PANEL_SETTINGS_KEY } from "./panel-settings.js";

const TICK_MS = 250;
const POLL_MS = 30_000;
// A theme file written now shows in themes() within ~1.5 s: retry from 1 s, doubling up to the poll.
const RETRY_MS = 1000;
const WRITE_CONFLICT = /The file changed (?:outside Herdr|while saving)/;
const REPAIR_COMMAND = "kumi-tabs.repair-layouts";
// A run ends well within a second: a repair not over after this is stuck, or waits behind a stuck run.
const REPAIR_WAIT_MS = 10_000;
// Every shown copy of kumi-tabs gets the command.
const REPAIR_DEDUPE_MS = 1500;

// kumi: the latest catalog reconcile discovered, for the tab bar's external panel buttons
// (titles/icons); empty until the first run settles.
/** @type {import("./panel-settings.js").DiscoveredPanelMod[]} */
let catalog = [];
export function panelCatalog() {
  return catalog;
}

/** @typedef {import("gpui-kit").AsyncContext} AsyncContext */
/** @typedef {{ files: Set<string> | null, pending: import("herdr").FolderWatch | null }} WatchedFolder */

/** @type {import("./install.js").InstallIO} */
const io = {
  readDir: readdir,
  readText: readTextFile,
  mkdir: path => mkdir(path, { recursive: true }),
  async writeText(path, text, expected) {
    try {
      await writeTextFile(path, text, expected);
    } catch (error) {
      if (WRITE_CONFLICT.test(String(error))) {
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
  return /^[\w][\w.-]*(?:\/(?:main\.js|mod\.json))?$/.test(relative) && path.startsWith(`${folder}/`);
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
  targets.set(mods, null);
  return targets;
}

/** @type {Set<PanelSync>} */
const syncs = new Set();

function notifyNotRepaired() {
  notify({
    title: "Kumi: layouts not repaired",
    body: "Kumi's layout sync doesn't answer. Restart Herdr, then run Kumi: Repair layouts again.",
    level: "error",
  });
}

/** The palette's "Kumi: Repair layouts" (kumi-tabs.repair-layouts): one copy runs it, once. */
export function requestLayoutRepair() {
  const [sync] = syncs;
  if (sync) sync.requestRepair();
  else notifyNotRepaired();
}

/**
 * Writes the layouts for settings changed now, without waiting for the next tick. Only from a tab bar's own task:
 * a run begun by a popup stops when it closes, and no other one could start. @param {AsyncContext} cx
 */
export function syncPanelsNow(cx) {
  const [sync] = syncs;
  sync?.refresh(cx);
}

class PanelSync {
  #home = appHome();
  #dirty = true;
  #busy = false;
  #closed = false;
  #settings = "";
  #pollAt = 0;
  #retryAt = 0;
  #retryDelay = 0;
  #repair = false;
  #repairAskedAt = -Infinity;
  /** @type {import("gpui-kit").Task | null} notifies when no run ends the repair */
  #overdue = null;
  /** @type {AsyncContext | null} this copy's own: another copy may get the command, then close */
  #cx = null;
  #missing = "";
  /** @type {Map<string, WatchedFolder>} */
  #watches = new Map();
  #foreign = new Set();
  /** The mods the layouts do without. */
  #leftOut = "";
  /** @type {Map<string, string>} */
  #errors = new Map();

  /** Runs at once, or at the first tick after the run in progress. */
  requestRepair() {
    const now = Date.now();
    if (now - this.#repairAskedAt < REPAIR_DEDUPE_MS) return;
    this.#repairAskedAt = now;
    this.#repair = true;
    this.#dirty = true;
    if (!this.#cx) return;
    this.#overdue?.cancel();
    this.#overdue = this.#cx.timer.after(REPAIR_WAIT_MS, notifyNotRepaired);
    this.tick(this.#cx);
  }

  /** A pass even with the settings unchanged: a move asked again after one that didn't land. @param {AsyncContext} cx */
  refresh(cx) {
    this.#dirty = true;
    this.tick(cx);
  }

  /** @param {AsyncContext} cx a task's or a timer's: init's belongs to whichever copy runs */
  tick(cx) {
    this.#cx = cx;
    const settingsRaw = shared(PANEL_SETTINGS_KEY), modsRaw = shared(MOD_SWITCHES_KEY);
    const serialized = JSON.stringify([settingsRaw, modsRaw]);
    const now = Date.now();
    if (serialized !== this.#settings) {
      this.#settings = serialized;
      this.#dirty = true;
      this.#followSwitches([...modsLeftOut(modsRaw, settingsRaw)].join());
    }
    if (now >= this.#pollAt) {
      this.#pollAt = now + POLL_MS;
      this.#dirty = true;
    }
    if (this.#retryAt && now >= this.#retryAt) {
      this.#retryAt = 0;
      this.#dirty = true;
    }
    if (!this.#dirty || this.#busy || this.#closed) return;
    this.#dirty = false;
    this.#busy = true;
    const repair = this.#repair;
    this.#repair = false;
    const themeNames = themes().map(({ name }) => name);
    cx.spawn(task => this.#run(task, { settingsRaw, modsRaw, themeNames, repair }));
  }

  /** An edited layout doesn't follow a switch: its notice shows again, once per change. @param {string} leftOut */
  #followSwitches(leftOut) {
    if (leftOut === this.#leftOut) return;
    this.#leftOut = leftOut;
    this.#foreign.clear();
  }

  /** @param {AsyncContext} cx @param {{ settingsRaw: unknown, modsRaw: unknown, themeNames: string[], repair: boolean }} input */
  async #run(cx, { settingsRaw, modsRaw, themeNames, repair }) {
    const appHome = this.#home;
    const askedAt = this.#repairAskedAt;
    try {
      // A failed install must not stop the panels of an already managed layout.
      const install = await this.#attempt("install", () => bootstrap(io, { appHome, themeNames, repair }));
      const results = await this.#attempt("panel layout", () => reconcile(io, {
        appHome, settingsRaw, modsRaw, themeNames, onCatalog: found => this.#keepCatalog(cx, found),
      }));
      if (this.#closed) return;
      if (results) this.#syncWatches(cx, watchTargets(`${appHome}/mods`, results));
      const waiting = results?.some(({ status }) => status === "waiting");
      this.#schedule(Boolean(install?.retry || waiting));
      this.#notifyInstall(install, repair);
      if (results) this.#notifyForeign(results);
      if (install) this.#notifyUnmanaged(install);
    } finally {
      this.#busy = false;
      // Not the timer of a repair asked again during this one.
      if (repair && this.#repairAskedAt === askedAt) this.#overdue?.cancel();
    }
  }

  /** The buttons depend on it, and nothing else redraws them when a mod comes or goes. @param {AsyncContext} cx */
  #keepCatalog(cx, found) {
    const changed = JSON.stringify(found) !== JSON.stringify(catalog);
    catalog = found;
    if (changed && !this.#closed) cx.notify();
  }

  /** Logs a part's error once until it succeeds again. @template T @param {string} part @param {() => Promise<T>} task */
  async #attempt(part, task) {
    try {
      const value = await task();
      this.#errors.delete(part);
      return value;
    } catch (error) {
      const message = String(error);
      if (!this.#closed && this.#errors.get(part) !== message) {
        this.#errors.set(part, message);
        console.error(`Kumi ${part}:`, message);
      }
      return null;
    }
  }

  /** Runs again soon while a theme isn't listed yet or another writer moved first. */
  #schedule(retry) {
    if (!retry) {
      this.#retryAt = 0;
      this.#retryDelay = 0;
      return;
    }
    this.#retryDelay = Math.min(this.#retryDelay ? this.#retryDelay * 2 : RETRY_MS, POLL_MS);
    this.#retryAt = Date.now() + this.#retryDelay;
  }

  /** @param {import("./install.js").InstallReport | null} install null: it failed (logged) */
  #notifyInstall(install, repair) {
    if (!install) {
      if (repair) notify({ title: "Kumi: layouts not repaired", body: this.#errors.get("install"), level: "error" });
      return;
    }
    // Waiting for a theme or another writer: the scheduled run repairs.
    if (repair && install.retry) this.#repair = true;
    const { key, notice } = missingModsNotice(install.missingMods, this.#missing);
    this.#missing = key;
    if (notice) notify(notice);
    if (repair && !install.retry) this.#notifyRepair(install);
  }

  /** @param {import("./install.js").InstallReport} install */
  #notifyRepair(install) {
    const repaired = install.variants.filter(({ status }) => status === "repaired");
    for (const { variant } of repaired) this.#foreign.delete(variant);
    const broken = install.variants.filter(({ status }) => status === "invalid-base").map(({ variant }) => variant);
    if (broken.length) {
      notify({
        title: "Kumi: layouts not repaired",
        body: `No valid base for ${broken.join(", ")} in ${INSTALL_DIR}/layouts: copy mods/kumi-tabs of Kumi again.`,
        level: "error",
      });
      return;
    }
    const backups = repaired.flatMap(({ backup }) => backup ? [backup.slice(this.#home.length + 1)] : []);
    notify({
      title: repaired.length ? "Kumi: layouts repaired" : "Kumi: layouts already up to date",
      body: backups.length ? `The previous files are in ${backups.join(", ")}.` : undefined,
      level: repaired.length ? "success" : "info",
    });
  }

  /** @param {import("./panel-layout.js").LayoutResult[]} results */
  #notifyForeign(results) {
    for (const { variant, status } of results) if (status === "foreign") this.#notifyEdited(variant);
  }

  /** A layout Kumi never took over is the person's own, and quiet, until a switch can't reach it.
   *  @param {import("./install.js").InstallReport} install */
  #notifyUnmanaged(install) {
    if (!this.#leftOut) return;
    for (const { variant, status } of install.variants) {
      if (status === "unmanaged" && variant === shared("layout")) this.#notifyEdited(variant);
    }
  }

  /** Once per layout and change of what is left out. @param {string} variant */
  #notifyEdited(variant) {
    if (this.#foreign.has(variant)) return;
    this.#foreign.add(variant);
    notify({
      title: `Kumi: ${variant} has an unmanaged edit`,
      body: "The installed layout was left untouched. Click to regenerate it from Kumi's base " +
        "(the edited file goes to kumi/backups/), or run Kumi: Repair layouts from the palette.",
      level: "warning",
      action: { name: REPAIR_COMMAND },
    });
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
    this.#overdue?.cancel();
    for (const state of this.#watches.values()) state.pending?.cancel();
    this.#watches.clear();
  }
}

/** @param {AsyncContext} cx @param {(cx: AsyncContext) => void} [onTick] runs at each tick, before the layouts are looked at */
export function startPanelSync(cx, onTick) {
  const sync = new PanelSync();
  syncs.add(sync);
  const timer = cx.timer.every(TICK_MS, task => {
    onTick?.(task);
    sync.tick(task);
  });
  cx.spawn(async task => sync.tick(task));
  return () => {
    timer.cancel();
    syncs.delete(sync);
    sync.close();
  };
}
