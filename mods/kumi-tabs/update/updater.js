// Kumi's self-updater, hosted by kumi-tabs (host.js gives it Herdr; tests give it node). One Updater per
// kumi-tabs module (sharedUpdater), driven by tick() from every shown copy's timer and by the palette's
// commands. A lock file keeps one owner across module versions; a swap reloads kumi-tabs, stranding the
// old module's tasks, so every step is written to the journal first and redone safely by whichever copy
// reads it next. The pure rules are in release.js, blob.js, plan.js and journal.js; the programs in
// shell.js; the swap in apply.sh, copied from the installed kumi-tabs and run detached.
//
// Status for the UI: shared `kumi.update` (kumi-side's update-state.js reads it). The test-only release
// source is the KUMI_UPDATE_SOURCE environment variable of Herdr's process (io.env), loopback only.
import { editedLayouts } from "../panel-layout.js";
import { MANIFEST_PATH, isModPath, parseManifest, parseTarListing, validateTarListing } from "./blob.js";
import { SCRIPT_STATES, advance, canReach, createJournal, parseJournal, resumeAction, serializeJournal, transition } from "./journal.js";
import { foldMerges, mergeOutcome, planUpdate } from "./plan.js";
import {
  archiveName, archiveUrl, blobApiUrl, compareVersions, defaultMode, gitFetchUrl, latestReleaseUrl, nextCheckAt,
  notesSince, parseRelease, parseVersion, resolveSource, tagOf, tagRefspec,
} from "./release.js";
import {
  JOURNAL_ID, agentTask, archivedBackupName, backupName, conflictReport, decodeBase64, journalId, kumiErrors,
  manualCommands, newKeys, resumeCommand,
} from "./report.js";
import * as shell from "./shell.js";

export const STATUS_KEY = "kumi.update";
export const MODE_KEY = "kumi.updates";
export const SOURCE_ENV = "KUMI_UPDATE_SOURCE";
export const NOTES_COMMAND = "kumi-tabs.update-notes";
export const HEARTBEAT_MS = 30_000;
export const LOCK_STALE_MS = 2 * 60_000;
// A task older than this was stranded (a reload); no step takes that long (exec stops at 10 min).
const TASK_STALE_MS = 15 * 60_000;
// No tick for this long: every copy that ticked was reloaded away, so no task of theirs will end.
const STRANDED_MS = 10_000;
const IDLE_SCAN_MS = 30_000;
const DEDUPE_MS = 1500;
const LAUNCH_GRACE_MS = 20_000;
// apply.sh resume/rollback runs before the update is reported stuck (journal.js rolls back after 3 resumes).
const MAX_LAUNCHES = 6;
const MAX_BLOBS = 20;
const VERSION_PATH = "mods/kumi-tabs/install/VERSION";
const KEYS_PATH = "mods/kumi-tabs/install/keys.json";
const APPLY_PATH = "mods/kumi-tabs/update/apply.sh";
const PRE_SWAP = new Set(["idle", "downloading", "verified", "planned", "staged"]);
const STATUS_STATES = new Set(["idle", "checking", "available", "downloading", "staged", "applying", "updated", "conflict", "error", "manual"]);
// Heavy work folders of a journal; conflicts/ and the swap's own files stay.
const WORK = ["download", "extract", "base", "base-archive", "merged", "work"];
// Herdr writes its typings into every mod it loads (.gitignore): never the person's edit.
const TYPINGS = "/gpui-kit.d.ts";

export class UpdateError extends Error { }

/**
 * @typedef {import("./shell.js").Exec} Exec
 * @typedef {import("./release.js").Release} Release
 * @typedef {import("./release.js").ReleaseSource} ReleaseSource
 * @typedef {import("./journal.js").Journal} Journal
 * @typedef {import("./plan.js").Plan} Plan
 * @typedef {import("./plan.js").PlanEntry} PlanEntry
 * @typedef {import("./blob.js").ManifestEntry} ManifestEntry
 * @typedef {{ title: string, body?: string, level?: "info" | "success" | "warning" | "error",
 *   action?: { name: string, args?: Record<string, unknown> } }} Notice
 * The host: Herdr in host.js, node in tests/update-flow.test.mjs.
 * `writeText`: CAS (writeTextFile: null creates only); `writeFile`: plain, under appHome; `env`: a variable of
 * Herdr's environment.
 * @typedef {{
 *   appHome: () => string, exec: Exec,
 *   fetchText: (url: string) => Promise<{ status: number, ok: boolean, text: string }>,
 *   readText: (path: string) => Promise<string | null>,
 *   writeText: (path: string, text: string, expected: string | null) => Promise<unknown>,
 *   writeFile: (path: string, data: string | Uint8Array) => Promise<unknown>,
 *   mkdir: (path: string) => Promise<unknown>, list: (path: string) => Promise<string[]>,
 *   remove: (path: string) => Promise<unknown>,
 *   shared: (key: string) => unknown, setShared: (key: string, value: unknown) => unknown,
 *   notify: (notice: Notice) => unknown, run: (name: string, args?: Record<string, unknown>) => unknown,
 *   updates: () => import("./release.js").HerdrUpdates | null,
 *   knownAgents: () => Promise<{ name?: string, run?: string[], installed?: boolean }[]>,
 *   openDialog: () => unknown, closeApplets: () => unknown, env: (name: string) => Promise<string | null>,
 *   now: () => number, log: (message: string) => void,
 * }} UpdaterIO
 * Timings (ms) and test hooks. `ackTimeout`: seconds apply.sh waits for the ack (its default: 60).
 * @typedef {{ settleMs?: number, statusGapMs?: number, ackGiveUpMs?: number, ackTimeout?: number | null,
 *   herdrApp?: string | null, owner?: string }} UpdaterOptions
 * `mode`: how Kumi is installed; `canApply`: whether the updater may move it.
 * @typedef {{ mode: "copy" | "checkout" | "unknown", checkout: string | null, canApply: boolean }} Install
 * A journal folder as read: `script` is apply.sh's `state` file.
 * @typedef {{ dir: string, text: string, journal: Journal, script: string | null }} Found
 * @typedef {{ local: Map<string, string>, base: Map<string, ManifestEntry>, next: Map<string, ManifestEntry> }} Sides
 */

const DEFAULTS = Object.freeze({ settleMs: 4000, statusGapMs: 2000, ackGiveUpMs: 25_000, ackTimeout: null, herdrApp: null });

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

function textOf(value) {
  return typeof value === "string" && value !== "" ? value : null;
}

function listOf(value) {
  return Array.isArray(value) ? value : [];
}

function recordOf(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function parseObject(text) {
  try {
    return recordOf(JSON.parse(text));
  } catch {
    return {};
  }
}

function countOf(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

/** `kumi.update` as last written (kept across restarts: latest, checks, backoff, what was announced). */
function freshStatus(raw) {
  const o = recordOf(raw);
  return {
    state: STATUS_STATES.has(o.state) ? o.state : "idle",
    installed: textOf(o.installed), latest: textOf(o.latest), checkedAt: textOf(o.checkedAt),
    mode: textOf(o.mode) ?? "unknown", notes: listOf(o.notes), conflicts: listOf(o.conflicts), newKeys: listOf(o.newKeys),
    manual: textOf(o.manual), error: textOf(o.error), canUndo: o.canUndo === true,
    failures: countOf(o.failures), failedAt: textOf(o.failedAt), notified: textOf(o.notified), undone: textOf(o.undone),
  };
}

function newer(a, b) {
  return Boolean(parseVersion(a) && parseVersion(b)) && compareVersions(a, b) > 0;
}

function parentOf(path) {
  return path.slice(0, path.lastIndexOf("/"));
}

function unixMode(mode) {
  return typeof mode === "string" ? mode.slice(-3) : "";
}

function sameSet(a, b) {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every(item => set.has(item));
}

function listText(items) {
  return items.map(item => `${item}\n`).join("");
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What the updated notice says of the layouts left alone. @param {string[]} variants */
function editedNote(variants) {
  if (!variants.length) return "";
  const names = variants.join(" and ");
  if (variants.length === 1) return ` ${names} has your edits, so it kept its old layout: run Kumi: Repair layouts to update it.`;
  return ` ${names} have your edits, so they kept their old layouts: run Kumi: Repair layouts to update them.`;
}

function linesOf(text) {
  return (text ?? "").split("\n").map(line => line.trim()).filter(Boolean);
}

/** `<id> <path>` lines (local.txt, staged.txt), path order kept. @param {Map<string, string>} ids */
function idLines(ids) {
  return [...ids].map(([path, id]) => `${id} ${path}\n`).join("");
}

/** @returns {Map<string, string>} path → id */
function parseIdLines(text) {
  return new Map(text.split("\n").filter(Boolean).map(line => [line.slice(line.indexOf(" ") + 1), line.slice(0, line.indexOf(" "))]));
}

/**
 * The newest journal stopped by conflicts: its conflicts/REPORT.md (which "Ask an agent" hands over) stays
 * until a later update is done.
 * @param {Found[]} all oldest first
 */
function newestConflict(all) {
  return all.filter(({ journal }) => journal.state === "aborted" && listOf(journal.conflicts).length).at(-1) ?? null;
}

/**
 * Where a staged file comes from: the local file, the release's, a merge result; null when it goes.
 * `id`: the blob id it must have once staged (null: a merge result, checked by herdr-app check only).
 * @param {PlanEntry} entry
 * @param {{ home: string, extract: string, merged: string, next: Map<string, ManifestEntry> }} at
 */
function stageItem(entry, at) {
  const local = `${at.home}/${entry.path}`;
  const fresh = `${at.extract}/${entry.path}`;
  switch (entry.action) {
    case "keep": return { from: local, mode: unixMode(entry.mode), id: entry.localId };
    case "carry": return { from: local, mode: "", id: entry.localId };
    case "take": return { from: fresh, mode: unixMode(entry.mode), id: entry.newId };
    case "merge": return { from: `${at.merged}/${entry.path}`, mode: unixMode(entry.mode), id: null };
    case "conflict":
    case "conflict-deleted":
      // Replace my edits: the release's file, or nothing when the release dropped it.
      return entry.newId ? { from: fresh, mode: unixMode(at.next.get(entry.path)?.mode), id: entry.newId } : null;
    default: return null;
  }
}

function randomOwner(now) {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The commands kumi-tabs' nextCommand() hands over (mod.json's palette, the UI's buttons, notifications). */
const COMMANDS = Object.freeze({
  "update-check": updater => updater.check(true),
  "update-apply": updater => updater.apply(),
  "update-undo": updater => updater.undo(),
  "update-notes": updater => updater.notes(),
  "update-replace-edits": updater => updater.apply({ resolve: "take" }),
  "update-ask-agent": updater => updater.askAgent(),
});

/** Whether `name` is one of the updater's kumi-tabs commands (without the `kumi-tabs.` prefix). */
export function isUpdateCommand(name) {
  return Object.hasOwn(COMMANDS, name);
}

export class Updater {
  /** @type {UpdaterIO} */
  #io;
  /** @type {Required<Omit<UpdaterOptions, "owner">>} */
  #opts;
  #owner;
  /** @type {string | null} the lock file's text while this updater owns it */
  #lock = null;
  /** @type {string | null} */
  #lockJournal = null;
  #beatAt = 0;
  #beating = false;
  /** @type {{ version: string | null, source: ReleaseSource } | null} */
  #base = null;
  #startedAt;
  /** @type {{ name: string, since: number, promise: Promise<unknown> } | null} */
  #task = null;
  /** @type {{ id: string, clean: number, errorsAt: number | null, lastAt: number, errors: string[] } | null} */
  #ack = null;
  /** @type {Release | null} */
  #release = null;
  #status;
  #published = "";
  #copies = 0;
  #lastTick = 0;
  #scanAt = 0;
  /** @type {Map<string, number>} */
  #recent = new Map();
  /** @type {Set<string>} */
  #logged = new Set();
  /** @type {string | null} */
  #herdrApp = null;
  /** @type {number | null} Herdr's PID, in the lock: a lock whose Herdr is gone is free. */
  #pid = null;

  /** @param {UpdaterIO} io @param {UpdaterOptions} [options] */
  constructor(io, options = {}) {
    this.#io = io;
    const { owner, ...timings } = options;
    this.#opts = { ...DEFAULTS, ...timings };
    this.#owner = owner ?? randomOwner(io.now());
    this.#startedAt = io.now();
    this.#status = freshStatus(io.shared(STATUS_KEY));
  }

  /** What `kumi.update` holds (as this updater last wrote it). */
  get status() {
    return this.#status;
  }

  /** A shown kumi-tabs copy starts ticking; the returned function stops it (the last one frees the lock). */
  attach() {
    if (this.#task && this.#io.now() - this.#lastTick > STRANDED_MS) this.#task = null;
    this.#copies += 1;
    let attached = true;
    return () => {
      if (!attached) return;
      attached = false;
      this.#copies -= 1;
      if (this.#copies === 0) this.close().catch(() => null);
    };
  }

  /** One look: keep the lock, drive an update in flight, or check for a release when it's time. */
  async tick() {
    this.#lastTick = this.#io.now();
    try {
      await this.#heartbeat();
    } catch (error) {
      this.#log(`Kumi update lock: ${message(error)}`);
    }
    await this.#whenIdle("tick", () => this.#tickOnce());
  }

  /** A kumi-tabs command (`update-check`…); the same one twice within 1.5 s runs once (two shown copies). */
  async command(name) {
    const now = this.#io.now();
    if (!isUpdateCommand(name) || now - (this.#recent.get(name) ?? -Infinity) < DEDUPE_MS) return;
    this.#recent.set(name, now);
    this.#scanAt = 0;
    await COMMANDS[name](this);
  }

  /** Check now (`force`: even in mode off, and say what came out). */
  check(force = true) {
    return this.#exclusive("check", async () => {
      if (!(await this.#acquire())) return this.#tellBusy();
      await this.#begin();
      await this.#check(force);
    });
  }

  /** Update now; `resolve: "take"` is "Replace my edits" (backed up) after conflicts. */
  apply({ resolve = null } = {}) {
    return this.#exclusive("apply", async () => {
      if (!(await this.#acquire())) return this.#tellBusy();
      await this.#begin();
      await this.#applyNow(resolve);
    });
  }

  /** Undo the last update (apply.sh rollback from the kept backup, or back to the previous tag). */
  undo() {
    return this.#exclusive("undo", async () => {
      if (!(await this.#acquire())) return this.#tellBusy();
      await this.#begin();
      await this.#undo();
    });
  }

  /** Opens kumi-side's update dialog. */
  notes() {
    this.#io.openDialog();
  }

  /** Starts an agent in a new tab with the conflict report. */
  askAgent() {
    return this.#exclusive("ask-agent", async () => {
      await this.#begin();
      await this.#askAgent();
    });
  }

  /** Frees the lock when nothing runs (the last copy closed). */
  async close() {
    if (this.#lock === null || this.#task) return;
    const path = this.#lockPath();
    const current = await this.#io.readText(path).catch(() => null);
    if (current === this.#lock) await this.#io.remove(path).catch(() => null);
    this.#lock = null;
  }

  // --- tasks ------------------------------------------------------------------------------------

  /** The task running now, unless it went stale (a reload stranded it). */
  #runningTask() {
    const busy = this.#task;
    return busy && this.#io.now() - busy.since < TASK_STALE_MS ? busy : null;
  }

  /** A tick: skipped while a task runs. */
  async #whenIdle(name, work) {
    return this.#runningTask() ? null : this.#run(name, work);
  }

  /** A command: waits for the running task, then runs alone. */
  async #exclusive(name, work) {
    for (let busy = this.#runningTask(); busy; busy = this.#runningTask()) await busy.promise.catch(() => null);
    return this.#run(name, work);
  }

  async #run(name, work) {
    const task = { name, since: this.#io.now(), promise: Promise.resolve().then(work) };
    this.#task = task;
    try {
      return await task.promise;
    } catch (error) {
      this.#log(`Kumi update (${name}): ${message(error)}`);
      return null;
    } finally {
      if (this.#task === task) this.#task = null;
    }
  }

  async #tickOnce() {
    if (!(await this.#acquire())) return;
    await this.#begin();
    if (await this.#drive()) return;
    await this.#scheduledCheck();
  }

  #log(text) {
    if (this.#logged.has(text)) return;
    if (this.#logged.size > 50) this.#logged.clear();
    this.#logged.add(text);
    this.#io.log(text);
  }

  #tellBusy() {
    this.#io.notify({ title: "Kumi: another Herdr copy is updating Kumi", body: "Try again in a few minutes.", level: "info" });
  }

  #iso() {
    return new Date(this.#io.now()).toISOString();
  }

  get #home() {
    return this.#io.appHome();
  }

  #updateDir() {
    return `${this.#home}/kumi/update`;
  }

  #writer() {
    return async (path, text) => {
      await this.#io.mkdir(parentOf(path));
      await this.#io.writeFile(path, text);
    };
  }

  async #readRequired(path) {
    const text = await this.#io.readText(path).catch(() => null);
    if (text === null) throw new UpdateError(`Missing ${path}`);
    return text;
  }

  #mode() {
    return defaultMode({ userMode: recordOf(this.#io.shared(MODE_KEY)).mode, herdrUpdates: this.#io.updates() });
  }

  #publish(patch) {
    this.#status = { ...this.#status, ...patch };
    const text = JSON.stringify(this.#status);
    if (text === this.#published) return;
    this.#published = text;
    this.#io.setShared(STATUS_KEY, this.#status);
  }

  // --- lock -------------------------------------------------------------------------------------

  #lockPath() {
    return `${this.#updateDir()}/lock`;
  }

  #lockBody(journal) {
    return `${JSON.stringify({ owner: this.#owner, pid: this.#pid, at: this.#iso(), journal })}\n`;
  }

  async #tryWrite(path, text, expected) {
    try {
      await this.#io.writeText(path, text, expected);
      return true;
    } catch {
      return false;
    }
  }

  #held(text, journal) {
    this.#lock = text;
    this.#lockJournal = journal;
    this.#beatAt = this.#io.now();
    return true;
  }

  async #acquire() {
    if (this.#lock !== null) return true;
    this.#pid ??= await shell.hostPid(this.#io.exec).catch(() => 0);
    const path = this.#lockPath();
    const mine = this.#lockBody(null);
    if (await this.#tryWrite(path, mine, null)) return this.#held(mine, null);
    const current = await this.#io.readText(path).catch(() => null);
    if (current === null || !(await this.#mayTake(current))) return false;
    return (await this.#tryWrite(path, mine, current)) && this.#held(mine, null);
  }

  /**
   * A lock is free when it's ours, its Herdr is gone (a restart, a crash), it's stale, or it was handed to
   * a journal apply.sh has started (the swap's reload strands its owner).
   */
  async #mayTake(text) {
    const lock = parseObject(text);
    if (lock.owner === this.#owner || typeof lock.owner !== "string") return true;
    if (Number.isSafeInteger(lock.pid) && lock.pid > 1 && lock.pid !== this.#pid && !(await shell.pidAlive(this.#io.exec, lock.pid))) {
      return true;
    }
    const at = Date.parse(lock.at);
    if (!Number.isFinite(at) || this.#io.now() - at > LOCK_STALE_MS) return true;
    if (typeof lock.journal !== "string" || !JOURNAL_ID.test(lock.journal)) return false;
    return (await this.#io.readText(`${this.#updateDir()}/${lock.journal}/state`).catch(() => null)) !== null;
  }

  async #heartbeat() {
    if (this.#lock === null || this.#beating || this.#io.now() - this.#beatAt < HEARTBEAT_MS) return;
    this.#beating = true;
    try {
      await this.#rewriteLock(this.#lockJournal);
    } finally {
      this.#beating = false;
    }
  }

  async #rewriteLock(journal) {
    const next = this.#lockBody(journal);
    if (await this.#tryWrite(this.#lockPath(), next, this.#lock)) return this.#held(next, journal);
    this.#lock = null;
    return false;
  }

  /**
   * Before apply.sh runs: whoever runs next (the swapped-in kumi-tabs) may take the lock; null takes that back.
   * False when the lock was lost (another copy took it): then nothing is launched.
   */
  async #handOff(id) {
    return this.#lock !== null && (await this.#rewriteLock(id));
  }

  // --- start and install --------------------------------------------------------------------------

  async #begin() {
    if (this.#base) return this.#base;
    const text = await this.#io.readText(`${this.#home}/${VERSION_PATH}`).catch(() => null);
    const version = text?.trim() ?? null;
    const override = await this.#io.env(SOURCE_ENV).catch(() => null);
    const source = resolveSource(override);
    if (source.warning) this.#log(source.warning);
    this.#base = { version: parseVersion(version) ? version : null, source };
    const install = await this.#detect();
    const done = await this.#latestDone();
    this.#publish({ installed: this.#base.version, mode: install.mode, canUndo: Boolean(done), ...(await this.#restingPatch(install)) });
    return this.#base;
  }

  /** @returns {Promise<Install>} */
  async #detect() {
    const tabs = `${this.#home}/mods/kumi-tabs`;
    if (await shell.isLink(this.#io.exec, tabs)) return this.#detectCheckout(tabs);
    const manifest = await this.#io.readText(`${this.#home}/${MANIFEST_PATH}`).catch(() => null);
    const links = await shell.linkedMods(this.#io.exec, `${this.#home}/mods`).catch(() => ["?"]);
    if (manifest === null || links.length) return { mode: "unknown", checkout: null, canApply: false };
    return { mode: "copy", checkout: null, canApply: true };
  }

  /** mods/kumi-tabs links into a git work tree K, which the layout marker's source names too. @returns {Promise<Install>} */
  async #detectCheckout(tabs) {
    const exec = this.#io.exec;
    const real = await shell.physical(exec, tabs);
    const suffix = "/mods/kumi-tabs";
    if (!real?.endsWith(suffix)) return { mode: "unknown", checkout: null, canApply: false };
    const checkout = real.slice(0, -suffix.length);
    const version = this.#base.version;
    const git = await shell.checkoutState(exec, checkout, version ?? "0.0.0").catch(() => null);
    if (git?.top !== checkout || !(await this.#markerIn(checkout))) return { mode: "unknown", checkout: null, canApply: false };
    const atTag = git.head !== "" && git.head === git.tag;
    return { mode: "checkout", checkout, canApply: Boolean(version) && !git.branch && !git.dirty && atTag };
  }

  async #markerIn(checkout) {
    for (const variant of ["herdr-kumi", "herdr-kumi-glass"]) {
      const marker = parseObject(await this.#io.readText(`${this.#home}/kumi/managed/${variant}.json`).catch(() => null));
      if (typeof marker.source !== "string") continue;
      const folder = await shell.physical(this.#io.exec, parentOf(marker.source));
      return folder !== null && folder.startsWith(`${checkout}/`);
    }
    return true;
  }

  /** The state with no update in flight: up to date, a release to take or to install by hand, or its conflicts. */
  async #restingPatch(install) {
    const version = this.#base.version;
    const { latest, state, installed } = this.#status;
    if (!newer(latest, version)) {
      return { state: state === "updated" && installed === version ? "updated" : "idle", manual: null, conflicts: [], error: null };
    }
    if (!install.canApply) {
      return { state: "manual", manual: this.#manual(install, latest), conflicts: [], error: null };
    }
    const conflict = await this.#conflictJournal();
    if (conflict?.journal.to === latest && conflict.journal.resolved !== true) {
      return { state: "conflict", manual: null, conflicts: listOf(conflict.journal.conflicts), error: null };
    }
    return { state: "available", manual: null, conflicts: [], error: null };
  }

  // --- journals -----------------------------------------------------------------------------------

  /** Every readable journal, oldest first. @returns {Promise<Found[]>} */
  async #journals() {
    const root = this.#updateDir();
    const entries = await this.#io.list(root).catch(() => []);
    const names = entries.filter(name => JOURNAL_ID.test(name)).sort();
    const found = [];
    for (const name of names) {
      const item = await this.#readJournal(`${root}/${name}`);
      if (item) found.push(item);
    }
    return found;
  }

  /** @returns {Promise<Found | null>} */
  async #readJournal(dir) {
    const text = await this.#io.readText(`${dir}/journal.json`).catch(() => null);
    if (text === null) return null;
    try {
      const journal = parseJournal(text);
      const script = (await this.#io.readText(`${dir}/state`).catch(() => null))?.trim() ?? null;
      return { dir, text, journal, script };
    } catch {
      return null;
    }
  }

  /** @param {Found} found @param {Journal} journal @returns {Promise<Found>} */
  async #save(found, journal) {
    const text = serializeJournal(journal);
    await this.#io.writeText(`${found.dir}/journal.json`, text, found.text);
    return { ...found, text, journal };
  }

  /** journal.json moved to apply.sh's state, which runs ahead of it. @param {Found} found */
  async #synced(found) {
    const { journal, script } = found;
    if (!SCRIPT_STATES.includes(script) || script === journal.state || !canReach(journal.state, script)) return found;
    return this.#save(found, advance(journal, /** @type {any} */ (script), {}, this.#iso()));
  }

  /** The update in flight (the newest journal not settled yet). @returns {Promise<Found | null>} */
  async #active() {
    const all = await this.#journals();
    const last = all.filter(found => found.journal.settled !== true).at(-1);
    return last ? this.#synced(last) : null;
  }

  /** The last update done here, still undoable. @returns {Promise<Found | null>} */
  async #latestDone() {
    const version = this.#base?.version;
    const all = await this.#journals();
    const done = all.filter(({ journal }) =>
      journal.state === "done" && journal.settled === true && !journal.undo && journal.to === version);
    return done.at(-1) ?? null;
  }

  /** @returns {Promise<Found | null>} */
  async #conflictJournal() {
    return newestConflict(await this.#journals());
  }

  /** @param {Install} install */
  #manual(install, version) {
    return manualCommands(install, version, this.#home, gitFetchUrl(this.#base.source));
  }

  async #journalRelease(dir) {
    return parseRelease(await this.#readRequired(`${dir}/release.json`));
  }

  // --- driving an update in flight ----------------------------------------------------------------

  async #drive() {
    if (this.#io.now() < this.#scanAt) return false;
    const found = await this.#active();
    if (!found) {
      this.#scanAt = this.#io.now() + IDLE_SCAN_MS;
      return false;
    }
    const alive = await shell.applyRunning(this.#io.exec, `${found.dir}/pid`);
    // apply.sh takes the PID lock before its preflight checks write the first state.
    if (alive && found.journal.state === "staged" && found.journal.launched) return true;
    const step = resumeAction(found.journal, { pidAlive: alive, installed: this.#base.version });
    switch (step.action) {
      case "continue": return this.#continue(found, step.step);
      case "wait": return this.#showRunning(found);
      case "ack": await this.#ackStep(found); return true;
      case "resume": await this.#relaunch(found, "resume"); return true;
      case "rollback": await this.#relaunch(found, found.journal.mode === "copy" ? "rollback" : "checkout-rollback"); return true;
      case "cleanup": await this.#cleanup(found); return true;
      default: return false;
    }
  }

  /** @param {Found} found */
  #showRunning(found) {
    const state = PRE_SWAP.has(found.journal.state) ? "downloading" : "applying";
    this.#publish({ state, latest: found.journal.to, error: null });
    return true;
  }

  /** A step before the swap was cut short (kumi-tabs reloaded mid-update), or a prepared update waits. @param {Found} found */
  async #continue(found, step) {
    const journal = found.journal;
    if (step === "swap" && journal.launched) return this.#launchOutcome(found);
    if (step === "swap") return this.#maybeSwap(found);
    if (journal.requested || this.#mode() === "auto") {
      await this.#runApply(found);
      return true;
    }
    await this.#abort(found, "The update stopped: Kumi's update mode changed", false);
    return true;
  }

  /** A staged update swaps when asked, or at the next start in mode auto. @param {Found} found */
  async #maybeSwap(found) {
    const journal = found.journal;
    const auto = this.#mode() === "auto";
    const stagedBefore = Date.parse(String(journal.stagedAt)) < this.#startedAt;
    if (journal.requested || (auto && stagedBefore)) {
      await this.#swap(found);
      return true;
    }
    this.#publish({ state: auto ? "staged" : "available", latest: journal.to });
    return false;
  }

  /** A detached launcher may not have reached apply.sh's PID lock yet. @param {Journal} journal */
  #launchPending(journal) {
    const age = this.#io.now() - Date.parse(String(journal.launched));
    // Allow a small backward clock adjustment without waiting indefinitely on a future date.
    return Math.abs(age) < LAUNCH_GRACE_MS;
  }

  /** Reclaim the handoff only to act, not while waiting for the swapped-in copy. @param {Found} found */
  async #claimLaunch(found) {
    // apply.sh may have finished between reading its state and probing its PID. Let the next tick
    // decide from a fresh snapshot if either the script or another updater made progress.
    const current = await this.#readJournal(found.dir);
    if (!current || current.text !== found.text || current.script !== found.script) return false;
    return this.#handOff(null);
  }

  /** apply.sh was started but never wrote a state: it refused (nothing changed) or didn't run. @param {Found} found */
  async #launchOutcome(found) {
    const exit = (await this.#io.readText(`${found.dir}/exit`).catch(() => null))?.trim() ?? null;
    if (exit === null && this.#launchPending(found.journal)) return true;
    const error = (await this.#io.readText(`${found.dir}/error`).catch(() => null))?.trim();
    if (!(await this.#claimLaunch(found))) return true;
    await this.#abort(found, error || (exit ? `apply.sh ended with "${exit}"` : "apply.sh did not start"), true);
    return true;
  }

  /** The swapped-in kumi-tabs reports: no error about Kumi's mods in `herdr-app status`, twice. @param {Found} found */
  async #ackStep(found) {
    const now = this.#io.now();
    const journal = found.journal;
    this.#publish({ state: "applying", latest: journal.to, error: null });
    if (this.#ack?.id !== journal.id) this.#ack = { id: journal.id, clean: 0, errorsAt: null, lastAt: 0, errors: [] };
    const ack = this.#ack;
    if (now - this.#startedAt < this.#opts.settleMs || now - ack.lastAt < this.#opts.statusGapMs) return;
    ack.lastAt = now;
    const errors = await this.#statusErrors(found);
    if (!errors.length) {
      ack.clean += 1;
      if (ack.clean >= 2) await this.#writeAck(found, true, []);
      return;
    }
    ack.clean = 0;
    ack.errors = errors;
    ack.errorsAt ??= now;
    if (now - ack.errorsAt >= this.#opts.ackGiveUpMs) await this.#writeAck(found, false, errors);
  }

  /** A not-ok ack rolls back, which reloads kumi-tabs again: hand the lock on first. */
  async #writeAck(found, ok, errors) {
    await this.#handOff(found.journal.id);
    await this.#tryWrite(`${found.dir}/ack`, JSON.stringify({ ok, errors }), null);
  }

  /**
   * Errors naming a Kumi mod, minus the mods the update removes and those already there before the swap.
   * An unreadable status reads as none: this code runs, which is what the ack is first about.
   */
  async #statusErrors(found) {
    const known = new Set(listOf(found.journal.knownErrors));
    const errors = await this.#kumiStatusErrors(await this.#removedMods(found));
    return errors.filter(error => !known.has(error));
  }

  async #kumiStatusErrors(skip = []) {
    const app = await this.#herdrAppPath();
    if (!app) return [];
    const result = await this.#io.exec(app, ["status"], { timeout: 15_000 }).catch(() => null);
    if (result?.code !== 0) return [];
    return kumiErrors(result.stdout, skip) ?? [];
  }

  async #removedMods(found) {
    if (found.journal.mode === "copy") return linesOf(await this.#io.readText(`${found.dir}/mods.remove`).catch(() => null));
    const result = await shell.sh(this.#io.exec,
      'for m in "$1"/kumi-*; do if [ -L "$m" ] && [ ! -f "$m/mod.json" ]; then printf "%s\\n" "${m##*/}"; fi; done',
      [`${this.#home}/mods`]);
    return linesOf(result.stdout);
  }

  async #herdrAppPath() {
    if (this.#opts.herdrApp) return this.#opts.herdrApp;
    this.#herdrApp ??= await shell.locateHerdrApp(this.#io.exec).catch(() => null);
    return this.#herdrApp;
  }

  /** apply.sh resume / rollback after it died mid-swap; reported stuck after MAX_LAUNCHES. @param {Found} found */
  async #relaunch(found, command) {
    const exit = `${found.dir}/exit`;
    const result = await this.#io.readText(exit);
    const journal = found.journal;
    // The swap's launcher can still write its exit after Undo has cleared it.
    const ended = result !== null && (!journal.undo || result.startsWith(`${command} `));
    if (!ended && this.#launchPending(journal)) return this.#showRunning(found);
    if (!(await this.#claimLaunch(found))) return;
    if (journal.attempts >= MAX_LAUNCHES) return this.#stuck(found);
    // Consume the previous exit before recording a new launch: launch.sh clears it too late.
    if (result !== null) await this.#io.remove(exit);
    const saved = await this.#save(found, transition(journal, journal.state, { attempts: journal.attempts + 1, launched: this.#iso() }));
    if (!(await this.#handOff(journal.id))) return;
    await shell.launch(this.#io.exec, found.dir, command);
    this.#showRunning(saved);
  }

  /** apply.sh's last error says what blocks it (a checkout's own edits, say). @param {Found} found */
  async #stuck(found) {
    const { journal, dir } = found;
    const why = linesOf(await this.#io.readText(`${dir}/error`).catch(() => null)).at(-1);
    const error = `The update to ${journal.to} is stuck${why ? ` (${why})` : ""}: run ${resumeCommand(dir)} in a terminal, then restart Herdr.`;
    this.#publish({ state: "error", error });
    if (journal.stuck) return;
    await this.#save(found, transition(journal, journal.state, { stuck: true }));
    this.#io.notify({ title: "Kumi: the update is stuck", body: error, level: "error" });
  }

  /** The update ended (or went stale): tell what came out and remove what's no longer needed. @param {Found} found */
  async #cleanup(found) {
    const state = found.journal.state;
    if (state === "done") return this.#settleDone(found);
    if (state === "rolled-back") return this.#settleRolledBack(found);
    if (state === "aborted") return this.#abort(found, found.journal.error ?? "The update stopped", false);
    return this.#abort(found, `Kumi is ${this.#base.version ?? "unknown"} now, not ${found.journal.from}`, false);
  }

  /** Before the swap: nothing changed. Marks the journal ended and frees its work files. @param {Found} found */
  async #abort(found, error, tell, fields = {}) {
    const journal = found.journal;
    const ended = journal.state === "aborted" ? journal : transition(journal, "aborted", { error, ...fields });
    await this.#save(found, transition(ended, "aborted", { settled: true }));
    await shell.removeAll(this.#io.exec, [...WORK, "stage"].map(name => `${found.dir}/${name}`)).catch(() => null);
    if (!tell) {
      const install = await this.#detect();
      this.#publish(await this.#restingPatch(install));
      return;
    }
    this.#publish({ state: "error", latest: journal.to, error });
    this.#io.notify({ title: `Kumi: the update to ${journal.to} stopped`, body: `Nothing was changed. ${error}`, level: "error" });
  }

  /** The new code runs: the notes, the new keys, Undo; older backups move out (decision 6). @param {Found} found */
  async #settleDone(found) {
    const journal = found.journal;
    if (this.#base.version !== journal.to) return;
    const release = await this.#journalRelease(found.dir).catch(() => null);
    const keys = await this.#newKeys(found);
    const edited = await editedLayouts(this.#io, this.#home);
    await this.#archiveOlder(found);
    await shell.removeAll(this.#io.exec, WORK.map(name => `${found.dir}/${name}`));
    this.#publish({
      state: "updated", installed: journal.to, latest: newer(this.#status.latest, journal.to) ? this.#status.latest : journal.to,
      notes: release ? notesSince(release, journal.from) : [], newKeys: keys, conflicts: [], manual: null, error: null,
      canUndo: true,
    });
    const added = keys.length ? ` ${plural(keys.length, "new key")} to add to keys.json.` : "";
    this.#io.notify({
      title: `Kumi updated to ${journal.to}`, body: `Click for the notes and Undo.${added}${editedNote(edited)}`, level: "success",
      action: { name: NOTES_COMMAND },
    });
    await this.#save(found, transition(journal, "done", { settled: true, newKeys: keys }));
    await this.#handOff(null);
  }

  /** @param {Found} found */
  async #newKeys(found) {
    const journal = found.journal;
    const now = await this.#io.readText(`${this.#home}/${KEYS_PATH}`).catch(() => null);
    const mine = await this.#io.readText(`${this.#home}/keys.json`).catch(() => null);
    let before = null;
    if (journal.mode === "copy") {
      const backup = (await this.#io.readText(`${found.dir}/backup`).catch(() => null))?.trim();
      if (backup) before = await this.#io.readText(`${backup}/mods/kumi-tabs/install/keys.json`).catch(() => null);
    } else {
      const shown = await shell.git(this.#io.exec, ["-C", String(journal.checkout), "show", `${tagOf(journal.from)}:${KEYS_PATH}`]);
      before = shown.code === 0 ? shown.stdout : null;
    }
    return newKeys(before, now, mine);
  }

  /** Older update backups go to herdr-app-backups/ beside the Herdr home; older journals go (a conflict report too). @param {Found} found */
  async #archiveOlder(found) {
    const exec = this.#io.exec;
    const backups = `${this.#home}/kumi/backups`;
    const keep = (await this.#io.readText(`${found.dir}/backup`).catch(() => null))?.trim().split("/").pop() ?? null;
    const names = await this.#io.list(backups).catch(() => []);
    const old = names.filter(name => name !== keep && archivedBackupName(name));
    const parent = old.length ? await shell.physical(exec, `${this.#home}/..`) : null;
    for (const name of parent ? old : []) {
      await shell.moveAside(exec, `${backups}/${name}`, `${parent}/herdr-app-backups/${archivedBackupName(name)}`);
    }
    const all = await this.#journals();
    const journals = all.filter(item => item.dir < found.dir);
    await shell.removeAll(exec, journals.map(item => item.dir));
  }

  /**
   * Back to the old version (a failed swap or an Undo), now running again. The update's folders came back to
   * stage/: files changed there since the update are kept with the backup before the journal goes.
   * @param {Found} found
   */
  async #settleRolledBack(found) {
    const journal = found.journal;
    if (this.#base.version !== journal.from) return;
    const error = (await this.#io.readText(`${found.dir}/error`).catch(() => null))?.trim() || null;
    const backup = (await this.#io.readText(`${found.dir}/backup`).catch(() => null))?.trim();
    const kept = await this.#keepUndone(found, backup);
    const keptNote = kept ? `Your changes to Kumi ${journal.to}'s files since the update are in ${kept}.` : "";
    if (journal.undo) {
      this.#publish({ installed: journal.from, undone: journal.to, canUndo: false, newKeys: [], ...(await this.#restingPatch(await this.#detect())) });
      const body = [`The update to ${journal.to} was undone.`, keptNote].filter(Boolean).join(" ");
      this.#io.notify({ title: `Kumi is back to ${journal.from}`, body, level: "info" });
    } else {
      // `undone` also keeps mode auto from installing this release again at every start.
      const text = `The update to ${journal.to} was rolled back${error ? `: ${error}` : ""}`;
      this.#publish({ state: "error", installed: journal.from, latest: journal.to, error: text, canUndo: false, undone: journal.to });
      const body = [error, keptNote].filter(Boolean).join(" ") || undefined;
      this.#io.notify({ title: `Kumi: the update to ${journal.to} was rolled back`, body, level: "error" });
    }
    await shell.removeAll(this.#io.exec, [found.dir]);
    if (backup) await shell.pruneEmpty(this.#io.exec, backup);
    await this.#handOff(null);
  }

  /**
   * Copy mode: when a file under stage/ was edited or added since the update, stage/ moves whole to
   * <backup>/undone/<to> (archived with the backup later). The folder it went to, or null.
   * @param {Found} found
   */
  async #keepUndone(found, backup) {
    const stage = `${found.dir}/stage`;
    if (found.journal.mode !== "copy" || !backup || (await shell.physical(this.#io.exec, stage)) === null) return null;
    if (!(await this.#changedSinceStaged(found))) return null;
    return shell.moveAside(this.#io.exec, stage, `${backup}/undone/${found.journal.to}`);
  }

  /** A stage/ file differs from staged.txt or isn't in it (Herdr's typings aside); any doubt counts. @param {Found} found */
  async #changedSinceStaged(found) {
    try {
      const staged = parseIdLines(await this.#readRequired(`${found.dir}/staged.txt`));
      const now = await this.#stageIds(found.dir, "undone");
      return [...now].some(([path, id]) => !path.endsWith(TYPINGS) && staged.get(path) !== id);
    } catch (error) {
      this.#log(`Kumi update: keeping the undone files: ${message(error)}`);
      return true;
    }
  }

  /** Every file under <dir>/stage → its blob id, stage-relative (`kumi-tabs/main.js`). @returns {Promise<Map<string, string>>} */
  async #stageIds(dir, name) {
    const files = await shell.listFiles(this.#io.exec, dir, "stage");
    const odd = files.find(path => !isModPath(`mods/${path.slice("stage/".length)}`));
    if (odd !== undefined) throw new UpdateError(`Unsupported file name in the update's mods: ${JSON.stringify(odd)}`);
    const ids = await shell.hashFiles(this.#io.exec, this.#writer(), dir, files, `${dir}/work`, name);
    return new Map([...ids].map(([path, id]) => [path.slice("stage/".length), id]));
  }

  // --- checking -----------------------------------------------------------------------------------

  async #scheduledCheck() {
    const status = this.#status;
    const at = nextCheckAt({
      now: this.#io.now(), startedAt: this.#startedAt, checkedAt: status.checkedAt, failedAt: status.failedAt,
      failures: status.failures, mode: this.#mode(),
    });
    if (at !== null && at <= this.#io.now()) await this.#check(false);
  }

  /** @returns {Promise<{ release: Release } | { error: string }>} */
  async #fetchLatest() {
    const url = latestReleaseUrl(this.#base.source);
    try {
      const response = await this.#io.fetchText(url);
      if (!response.ok) return { error: `${url} answered ${response.status}` };
      return { release: parseRelease(response.text) };
    } catch (error) {
      return { error: message(error) };
    }
  }

  async #check(force) {
    if (this.#mode() === "off" && !force) return;
    const before = { state: this.#status.state, error: this.#status.error };
    this.#publish({ state: "checking" });
    const result = await this.#fetchLatest();
    if ("error" in result) {
      this.#checkFailed(result.error, force, before);
      return;
    }
    this.#release = result.release;
    await this.#checked(result.release, force, before.state);
  }

  /** Offline, 403, 429, bad JSON: keep what was known, look again later (1 h, doubling up to 6 h). */
  #checkFailed(error, force, before) {
    this.#publish({
      failures: this.#status.failures + 1, failedAt: this.#iso(),
      state: force ? "error" : before.state, error: force ? `Could not check for updates: ${error}` : before.error,
    });
    if (force) this.#io.notify({ title: "Kumi: could not check for updates", body: error, level: "error" });
    else this.#log(`Kumi update check: ${error}`);
  }

  /** @param {Release} release */
  async #checked(release, force, before) {
    const installed = this.#base.version;
    this.#publish({ checkedAt: this.#iso(), failures: 0, failedAt: null, latest: release.version, error: null, state: before });
    if (!newer(release.version, installed)) {
      this.#publish({ ...(await this.#restingPatch(await this.#detect())), notes: [] });
      if (force) this.#io.notify({ title: `Kumi ${installed ?? ""} is up to date`, level: "success" });
      return;
    }
    const install = await this.#detect();
    const patch = await this.#restingPatch(install);
    this.#publish({ ...patch, mode: install.mode, notes: notesSince(release, installed) });
    if (patch.state === "available" && this.#mode() === "auto" && this.#status.undone !== release.version) {
      await this.#autoStage(release);
      return;
    }
    this.#announce(release, patch.state);
  }

  /** One notification per release. @param {Release} release */
  #announce(release, state) {
    if (this.#status.notified === release.version || state === "conflict") return;
    this.#publish({ notified: release.version });
    const body = state === "manual" ? "Click for the commands that update your checkout." : "Click for the release notes and Update.";
    this.#io.notify({ title: `Kumi ${release.version} is available`, body, level: "info", action: { name: NOTES_COMMAND } });
  }

  /** Mode auto: download, verify and stage now; the swap waits for the next start. @param {Release} release */
  async #autoStage(release) {
    const active = await this.#active();
    if (active?.journal.to === release.version) return;
    if (active && PRE_SWAP.has(active.journal.state)) await this.#abort(active, `Kumi ${release.version} came out`, false);
    else if (active) return;
    await this.#startApply(release, { requested: false, resolve: null });
  }

  // --- applying -----------------------------------------------------------------------------------

  async #applyNow(resolve) {
    const active = await this.#active();
    if (active && (await this.#applyActive(active, resolve))) return;
    const release = this.#release ?? (await this.#refetch());
    if (!release) return;
    if (!newer(release.version, this.#base.version)) {
      this.#io.notify({ title: `Kumi ${this.#base.version ?? ""} is up to date`, level: "info" });
      return;
    }
    await this.#startApply(release, { requested: true, resolve: await this.#pinned(resolve, release) });
  }

  /**
   * "Replace my edits" holds for the conflicts shown: those of the newest conflict report, for this release.
   * Another release (or none shown) is planned again, its conflicts shown, nothing replaced.
   * @param {Release} release
   */
  async #pinned(resolve, release) {
    if (resolve !== "take") return null;
    const conflict = await this.#conflictJournal();
    if (conflict?.journal.to === release.version) return "take";
    this.#log(`Kumi update: no conflicts were shown for ${release.version}; planning it again`);
    return null;
  }

  /**
   * An update already in flight takes the click (true), or makes room for a new one (false). Quiet while
   * it swaps: the reloaded kumi-tabs may get the same command again, and the status line already says it.
   * @param {Found} active
   */
  async #applyActive(active, resolve) {
    const journal = active.journal;
    if (!PRE_SWAP.has(journal.state) || journal.launched) {
      this.#log(`Kumi update: ${journal.to} is already being installed`);
      return true;
    }
    if (resolve || (this.#release && journal.to !== this.#release.version)) {
      await this.#abort(active, "Replaced by a new update", false);
      return false;
    }
    await this.#runApply(await this.#save(active, transition(journal, journal.state, { requested: true })));
    return true;
  }

  async #refetch() {
    const result = await this.#fetchLatest();
    if ("error" in result) {
      this.#io.notify({ title: "Kumi: could not reach the release", body: result.error, level: "error" });
      return null;
    }
    this.#release = result.release;
    return result.release;
  }

  /** @param {Release} release */
  async #startApply(release, { requested, resolve }) {
    const install = await this.#detect();
    if (!install.canApply) {
      this.#publish({ state: "manual", mode: install.mode, latest: release.version, manual: this.#manual(install, release.version) });
      if (requested) this.#io.openDialog();
      return;
    }
    await this.#runApply(await this.#newJournal(release, install, { requested, resolve }));
  }

  /** @param {Release} release @param {Install} install @returns {Promise<Found>} */
  async #newJournal(release, install, { requested, resolve }) {
    const at = new Date(this.#io.now());
    const from = this.#base.version;
    const id = journalId(from, release.version, at);
    const dir = `${this.#updateDir()}/${id}`;
    const all = await this.#journals();
    const report = newestConflict(all);
    const old = all.filter(item => item !== report && ["aborted", "rolled-back"].includes(item.journal.state));
    await shell.removeAll(this.#io.exec, old.map(item => item.dir));
    await this.#io.mkdir(dir);
    await this.#io.writeFile(`${dir}/release.json`, `${JSON.stringify(release)}\n`);
    const created = createJournal({ id, mode: install.mode === "checkout" ? "checkout" : "copy", from, to: release.version, at: at.toISOString() });
    const journal = transition(created, "idle", { requested, resolve, checkout: install.checkout, settled: false }, at.toISOString());
    const text = serializeJournal(journal);
    await this.#io.writeText(`${dir}/journal.json`, text, null);
    this.#scanAt = 0;
    return { dir, text, journal, script: null };
  }

  /** Download → verify → plan → stage, each step redone after a reload; then the swap when asked. @param {Found} found */
  async #runApply(found) {
    let current = found;
    try {
      this.#publish({ state: "downloading", latest: current.journal.to, error: null, conflicts: [] });
      if (["idle", "downloading"].includes(current.journal.state)) current = await this.#download(current);
      if (["verified", "planned"].includes(current.journal.state)) current = await this.#prepare(current);
      if (current.journal.state !== "staged") return;
      if (current.journal.requested) await this.#swap(current);
      else this.#publish({ state: "staged", latest: current.journal.to });
    } catch (error) {
      const latest = (await this.#readJournal(current.dir)) ?? current;
      if (PRE_SWAP.has(latest.journal.state) && !latest.journal.launched) {
        await this.#abort(latest, message(error), latest.journal.requested === true);
      } else {
        this.#log(`Kumi update: ${message(error)}`);
      }
    }
  }

  /** @param {Found} found */
  async #download(found) {
    const marked = await this.#save(found, transition(found.journal, "downloading"));
    return marked.journal.mode === "checkout" ? this.#fetchTag(marked) : this.#fetchArchive(marked);
  }

  /** The release archive: its size and sha256, a safe listing, mods/ only, every file's blob id. @param {Found} found */
  async #fetchArchive(found) {
    const exec = this.#io.exec;
    const release = await this.#journalRelease(found.dir);
    const archive = `${found.dir}/download/${release.archive.name}`;
    await shell.download(exec, archiveUrl(release, this.#base.source), archive, this.#base.source.kind);
    const digest = await shell.fileDigest(exec, archive);
    if (digest.sha256 !== release.archive.sha256 || digest.size !== release.archive.size) {
      throw new UpdateError(`The archive of Kumi ${release.version} doesn't match kumi-release.json`);
    }
    const listing = validateTarListing(parseTarListing(await shell.tarListing(exec, archive)));
    if (!listing.files.includes(MANIFEST_PATH) || !listing.files.includes(VERSION_PATH)) {
      throw new UpdateError("The archive holds no mods/kumi-tabs/install/manifest.txt or VERSION");
    }
    await shell.extract(exec, archive, `${found.dir}/extract`, ["herdr-kumi/mods"]);
    await this.#verifyExtract(found.dir, release, listing.files.filter(path => path.startsWith("mods/")));
    return this.#save(found, transition(found.journal, "verified"));
  }

  /** @param {Release} release @param {string[]} listed */
  async #verifyExtract(dir, release, listed) {
    const root = `${dir}/extract/herdr-kumi`;
    const manifest = parseManifest(await this.#readRequired(`${root}/${MANIFEST_PATH}`));
    const versionText = await this.#readRequired(`${root}/${VERSION_PATH}`);
    const version = versionText.trim();
    if (version !== release.version) throw new UpdateError(`The archive holds Kumi ${version}, not ${release.version}`);
    const expected = [...manifest.keys(), MANIFEST_PATH];
    const files = await shell.listFiles(this.#io.exec, root, "mods");
    if (!sameSet(files, expected) || !sameSet(listed, expected)) {
      throw new UpdateError("The archive's mods differ from its manifest.txt");
    }
    const ids = await shell.hashFiles(this.#io.exec, this.#writer(), root, [...manifest.keys()], `${dir}/work`, "extract");
    const bad = [...manifest].find(([path, entry]) => ids.get(path) !== entry.id);
    if (bad) throw new UpdateError(`${bad[0]} doesn't match the release's manifest.txt`);
  }

  /** Checkout mode: the tag from the fixed URL (never origin), checked against the release's commit. @param {Found} found */
  async #fetchTag(found) {
    const exec = this.#io.exec;
    const journal = found.journal;
    const release = await this.#journalRelease(found.dir);
    const checkout = String(journal.checkout);
    const fetched = await shell.git(exec, ["-C", checkout, "fetch", "--no-tags", gitFetchUrl(this.#base.source), tagRefspec(journal.to)],
      shell.LONG_MS);
    if (fetched.code !== 0) throw new UpdateError(`git fetch of ${tagOf(journal.to)} failed: ${fetched.stderr.trim().slice(-300)}`);
    const resolved = await shell.git(exec, ["-C", checkout, "rev-parse", "--verify", "-q", `refs/tags/${tagOf(journal.to)}^{commit}`]);
    const commit = resolved.stdout.trim();
    if (commit !== release.commit) throw new UpdateError(`${tagOf(journal.to)} is ${commit || "missing"}, not the release's ${release.commit}`);
    return this.#save(found, transition(journal, "verified", { commit }));
  }

  /** @param {Found} found */
  async #prepare(found) {
    if (found.journal.mode === "checkout") return this.#prepareCheckout(found);
    const sides = await this.#sides(found.dir);
    let plan = await this.#plan(sides);
    /** @type {Map<string, string>} */
    let bases = new Map();
    if (plan.pending.length) {
      bases = await this.#mergeBases(found, plan.pending, sides.base);
      plan = foldMerges(plan, await this.#merge(found, plan.pending, bases));
    }
    if (plan.conflicts.length && found.journal.resolve !== "take") return this.#conflicts(found, plan, bases);
    await this.#resolved(found.journal.to);
    const backup = typeof found.journal.backup === "string" ? found.journal.backup : await this.#backupPath(found.journal);
    const planned = await this.#save(found, transition(found.journal, "planned", { mods: plan.mods, conflicts: plan.conflicts, backup }));
    await this.#stage(planned, plan, sides, backup);
    return this.#save(planned, transition(planned.journal, "staged", { stagedAt: this.#iso() }));
  }

  /** Local files (hashed), the installed release's manifest and the new one. @returns {Promise<Sides>} */
  async #sides(dir) {
    const home = this.#home;
    const next = parseManifest(await this.#readRequired(`${dir}/extract/herdr-kumi/${MANIFEST_PATH}`));
    const base = parseManifest(await this.#readRequired(`${home}/${MANIFEST_PATH}`));
    const paths = await shell.listFiles(this.#io.exec, home, "mods", "mods/kumi-*/*");
    const odd = paths.find(path => !isModPath(path));
    if (odd !== undefined) throw new UpdateError(`Unsupported file name in Kumi's mods: ${JSON.stringify(odd)}`);
    const local = await shell.hashFiles(this.#io.exec, this.#writer(), home, paths, `${dir}/work`, "local");
    return { local, base, next };
  }

  /** @param {Sides} sides */
  async #plan(sides) {
    const input = { local: sides.local, base: sides.base, new: sides.next };
    const draft = planUpdate({ ...input, text: () => true });
    const text = await shell.textFiles(this.#io.exec, this.#home, draft.pending);
    return planUpdate({ ...input, text });
  }

  /**
   * The merge bases, verified against the installed manifest: from the installed release's archive, else
   * the blob API (MAX_BLOBS at most). path → file.
   * @param {Found} found @param {string[]} paths @param {Map<string, ManifestEntry>} base
   */
  async #mergeBases(found, paths, base) {
    const want = new Map(paths.map(path => [path, base.get(path).id]));
    const got = await this.#basesFromArchive(found, want);
    const missing = [...want].filter(([path]) => !got.has(path)).slice(0, MAX_BLOBS);
    for (const [path, id] of missing) {
      if (await this.#baseFromApi(found.dir, path, id)) got.set(path, `${found.dir}/base/${path}`);
    }
    return got;
  }

  /** @param {Found} found @param {Map<string, string>} want */
  async #basesFromArchive(found, want) {
    const exec = this.#io.exec;
    const from = found.journal.from;
    const archive = `${found.dir}/download/${archiveName(from)}`;
    const root = `${found.dir}/base-archive/herdr-kumi`;
    try {
      const old = { version: from, tag: tagOf(from), archive: { name: archiveName(from), size: 1, sha256: "" } };
      await shell.download(exec, archiveUrl(old, this.#base.source), archive, this.#base.source.kind);
      validateTarListing(parseTarListing(await shell.tarListing(exec, archive)));
      await shell.extract(exec, archive, `${found.dir}/base-archive`, [...want.keys()].map(path => `herdr-kumi/${path}`));
      const present = new Set(await shell.listFiles(exec, root, "mods"));
      const paths = [...want.keys()].filter(path => present.has(path));
      const ids = await shell.hashFiles(exec, this.#writer(), root, paths, `${found.dir}/work`, "base");
      return new Map(paths.filter(path => ids.get(path) === want.get(path)).map(path => [path, `${root}/${path}`]));
    } catch (error) {
      this.#log(`Kumi update: no merge base from the ${from} archive: ${message(error)}`);
      return new Map();
    }
  }

  async #baseFromApi(dir, path, id) {
    try {
      const response = await this.#io.fetchText(blobApiUrl(id, this.#base.source));
      if (!response.ok) return false;
      const file = `${dir}/base/${path}`;
      await this.#io.mkdir(parentOf(file));
      await this.#io.writeFile(file, decodeBase64(JSON.parse(response.text).content));
      const ids = await shell.hashFiles(this.#io.exec, this.#writer(), `${dir}/base`, [path], `${dir}/work`, "blob");
      return ids.get(path) === id;
    } catch {
      return false;
    }
  }

  /** git merge-file for each pending merge; one without a base fails (a conflict). @param {Found} found */
  async #merge(found, paths, bases) {
    /** @type {Map<string, import("./plan.js").MergeOutcome>} */
    const outcomes = new Map();
    for (const path of paths) {
      const base = bases.get(path);
      const code = base
        ? await shell.mergeFile(this.#io.exec, `${this.#home}/${path}`, base, `${found.dir}/extract/herdr-kumi/${path}`,
          `${found.dir}/merged/${path}`)
        : 255;
      outcomes.set(path, mergeOutcome(code));
    }
    return outcomes;
  }

  /** Conflicts stop the whole update, nothing touched: copies and a report in conflicts/. @param {Found} found @param {Plan} plan */
  async #conflicts(found, plan, bases) {
    const { dir, journal } = found;
    const candidates = plan.conflicts.flatMap(({ path }) => [
      { path, side: "local", from: `${this.#home}/${path}` },
      { path, side: "base", from: bases.get(path) ?? `${dir}/base/${path}` },
      { path, side: "new", from: `${dir}/extract/herdr-kumi/${path}` },
      { path, side: "merged", from: `${dir}/merged/${path}` },
    ]);
    const present = await shell.existingFiles(this.#io.exec, candidates.map(item => item.from));
    const kept = candidates.filter(item => present.has(item.from));
    const copies = kept.map(({ path, side, from }) => ({ from, to: `${dir}/conflicts/${path}.${side}` }));
    await shell.copyFiles(this.#io.exec, this.#writer(), copies, `${dir}/work/conflicts.list`);
    const sidesOf = new Map(plan.conflicts.map(({ path }) => [path, kept.filter(item => item.path === path).map(item => item.side)]));
    await this.#writer()(`${dir}/conflicts/REPORT.md`, conflictReport({
      from: journal.from, to: journal.to, dir: `${dir}/conflicts`, home: this.#home, conflicts: plan.conflicts, sides: sidesOf,
    }));
    const error = `${plural(plan.conflicts.length, "file")} conflict with your edits`;
    const ended = await this.#save(found, transition(journal, "aborted", { error, conflicts: plan.conflicts, settled: true }));
    await shell.removeAll(this.#io.exec, WORK.map(name => `${dir}/${name}`));
    this.#publish({ state: "conflict", conflicts: plan.conflicts, latest: journal.to, error: null });
    this.#io.notify({
      title: `Kumi ${journal.to}: ${error}`, level: "warning", action: { name: NOTES_COMMAND },
      body: "Nothing was changed. Click to replace your edits (backed up), ask an agent, or decide later.",
    });
    return ended;
  }

  /** A later plan for `version` went through: its conflict report (kept for an agent) no longer is the status. */
  async #resolved(version) {
    const conflict = await this.#conflictJournal();
    if (conflict?.journal.to !== version || conflict.journal.resolved === true) return;
    await this.#save(conflict, transition(conflict.journal, "aborted", { resolved: true })).catch(() => null);
  }

  async #backupPath(journal) {
    const backups = `${this.#home}/kumi/backups`;
    const name = backupName(journal.from, journal.to, new Date(this.#io.now()));
    const taken = new Set(await this.#io.list(backups).catch(() => []));
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name}-${n}`;
    return `${backups}/${unique}`;
  }

  /** stage/<mod> for each added or replaced mod, checked file by file, then by herdr-app check. @param {Found} found @param {Plan} plan @param {Sides} sides */
  async #stage(found, plan, sides, backup) {
    const exec = this.#io.exec;
    const stage = `${found.dir}/stage`;
    const mods = [...plan.mods.added, ...plan.mods.replaced];
    await shell.removeAll(exec, [stage]);
    await shell.makeDirs(exec, [stage, ...mods.map(mod => `${stage}/${mod}`)]);
    const at = { home: this.#home, extract: `${found.dir}/extract/herdr-kumi`, merged: `${found.dir}/merged`, next: sides.next };
    const staged = new Set(mods);
    const copies = [];
    /** @type {Map<string, string>} stage-relative path → id */
    const expected = new Map();
    for (const entry of plan.entries.filter(item => staged.has(item.mod))) {
      const item = stageItem(entry, at);
      if (!item) continue;
      const relative = entry.path.slice("mods/".length);
      copies.push({ from: item.from, to: `${stage}/${relative}`, mode: item.mode });
      if (item.id) expected.set(relative, item.id);
    }
    await shell.copyFiles(exec, this.#writer(), copies, `${found.dir}/work/stage.list`);
    const ids = await this.#stageIds(found.dir, "staged");
    const bad = [...expected].find(([path, id]) => ids.get(path) !== id);
    if (bad) throw new UpdateError(`mods/${bad[0]} changed while the update was prepared`);
    if (found.journal.resolve === "take") await this.#keepEdits(plan, sides, backup, found.dir);
    await this.#checkStage(stage, mods);
    await this.#writeInputs(found, plan, backup);
    await this.#writer()(`${found.dir}/local.txt`, this.#localText(sides.local, [...plan.mods.replaced, ...plan.mods.removed]));
    // What the update puts in mods/: an Undo keeps what changed since (#keepUndone).
    await this.#writer()(`${found.dir}/staged.txt`, idLines(ids));
  }

  /** Replace my edits: the conflicting local files are copied to <backup>/edits/ (whole old mods go to <backup>/mods). */
  async #keepEdits(plan, sides, backup, dir) {
    const copies = plan.conflicts.filter(({ path }) => sides.local.has(path))
      .map(({ path }) => ({ from: `${this.#home}/${path}`, to: `${backup}/edits/${path}` }));
    await shell.copyFiles(this.#io.exec, this.#writer(), copies, `${dir}/work/edits.list`);
  }

  async #checkStage(stage, mods) {
    const app = await this.#herdrAppPath();
    if (!app) throw new UpdateError("herdr-app wasn't found to check the new mods");
    for (const mod of mods) {
      const result = await this.#io.exec(app, ["check", `${stage}/${mod}`], { timeout: 60_000 });
      if (result.code !== 0) {
        throw new UpdateError(`herdr-app check refused the new ${mod}: ${(result.stderr || result.stdout).trim().slice(-300)}`);
      }
    }
  }

  /** apply.sh's inputs (its header), its copy from the installed kumi-tabs and the launcher. @param {Found} found */
  async #writeInputs(found, plan, backup) {
    const write = this.#writer();
    await write(`${found.dir}/home`, `${this.#home}\n`);
    await write(`${found.dir}/mods.add`, listText(plan.mods.added));
    await write(`${found.dir}/mods.replace`, listText(plan.mods.replaced));
    await write(`${found.dir}/mods.remove`, listText(plan.mods.removed));
    await write(`${found.dir}/backup`, `${backup}\n`);
    await this.#installScripts(found.dir);
  }

  async #installScripts(dir) {
    if (this.#opts.ackTimeout) await this.#writer()(`${dir}/ack-timeout`, `${this.#opts.ackTimeout}\n`);
    await shell.shOk(this.#io.exec, "Copying apply.sh", 'cp -- "$1" "$2"', [`${this.#home}/${APPLY_PATH}`, `${dir}/apply.sh`]);
    await this.#writer()(`${dir}/launch.sh`, shell.LAUNCHER);
  }

  /** @param {Map<string, string>} local */
  #localText(local, mods) {
    const kept = new Set(mods);
    return idLines(new Map([...local].filter(([path]) => kept.has(path.split("/")[1]))));
  }

  /** Checkout mode: apply.sh's inputs; it checks the tag, HEAD and the tree again itself. @param {Found} found */
  async #prepareCheckout(found) {
    const journal = found.journal;
    const planned = await this.#save(found, transition(journal, "planned"));
    const write = this.#writer();
    await write(`${found.dir}/home`, `${this.#home}\n`);
    await write(`${found.dir}/checkout`, `${journal.checkout}\n`);
    await write(`${found.dir}/from`, `${journal.from}\n`);
    await write(`${found.dir}/to`, `${journal.to}\n`);
    await write(`${found.dir}/commit`, `${journal.commit}\n`);
    await this.#installScripts(found.dir);
    return this.#save(planned, transition(planned.journal, "staged", { stagedAt: this.#iso() }));
  }

  /**
   * A stage is used only if the replaced and removed mods' files are still those it was planned from
   * (local.txt), checked before every swap: an edit made since, even a minute ago, is planned again.
   * @param {Found} found
   */
  async #stillLocal(found) {
    const journal = found.journal;
    if (journal.mode !== "copy") return true;
    const recorded = await this.#io.readText(`${found.dir}/local.txt`).catch(() => null);
    const mods = recordOf(journal.mods);
    const leaving = [...listOf(mods.replaced), ...listOf(mods.removed)];
    const owned = new Set(leaving);
    const all = await shell.listFiles(this.#io.exec, this.#home, "mods", "mods/kumi-*/*");
    const paths = all.filter(path => owned.has(path.split("/")[1]));
    if (recorded === null || !paths.every(isModPath)) return false;
    const local = await shell.hashFiles(this.#io.exec, this.#writer(), this.#home, paths, `${found.dir}/work`, "drift");
    return recorded === this.#localText(local, leaving);
  }

  /** Starts apply.sh (swap or checkout-swap) detached; the swapped-in kumi-tabs takes it from there. @param {Found} found */
  async #swap(found) {
    const journal = found.journal;
    if (!(await this.#stillLocal(found))) {
      await this.#abort(found, "Kumi's files changed since the update was prepared", false);
      const release = await this.#journalRelease(found.dir);
      // Planned from the files as they are now: a new conflict is shown, never replaced.
      await this.#startApply(release, { requested: journal.requested === true, resolve: null });
      return;
    }
    // The ack ignores errors about Kumi's mods that were already there.
    const knownErrors = await this.#kumiStatusErrors();
    await this.#save(found, transition(journal, "staged", { launched: this.#iso(), requested: true, knownErrors }));
    if (!(await this.#handOff(journal.id))) throw new UpdateError("Another Herdr copy took the update lock");
    this.#scanAt = 0;
    this.#publish({ state: "applying", latest: journal.to, error: null });
    await shell.launch(this.#io.exec, found.dir, journal.mode === "copy" ? "swap" : "checkout-swap");
  }

  // --- undo and conflicts -----------------------------------------------------------------------------

  async #undo() {
    const done = await this.#latestDone();
    // Quiet: the kumi-tabs an Undo brings back may get the same command again.
    if (!done) {
      this.#log("Kumi update: nothing to undo");
      return;
    }
    const journal = done.journal;
    if (!(await this.#claimLaunch(done))) return this.#tellBusy();
    const exit = `${done.dir}/exit`;
    if ((await this.#io.readText(exit)) !== null) await this.#io.remove(exit);
    await this.#save(done, transition(journal, "done", { undo: true, settled: false, launched: this.#iso() }));
    if (!(await this.#handOff(journal.id))) return this.#tellBusy();
    this.#scanAt = 0;
    this.#publish({ state: "applying", canUndo: false, error: null });
    this.#closeApplets();
    await shell.launch(this.#io.exec, done.dir, journal.mode === "copy" ? "rollback" : "checkout-rollback");
  }

  /** The version an Undo brings back may not know them (applets.js). */
  #closeApplets() {
    try {
      this.#io.closeApplets();
    } catch (error) {
      this.#log(`Kumi update: closing the applets: ${message(error)}`);
    }
  }

  async #askAgent() {
    const conflict = await this.#conflictJournal();
    if (!conflict) {
      this.#io.notify({ title: "Kumi: no conflict to resolve", level: "info" });
      return;
    }
    const { journal, dir } = conflict;
    const report = `${dir}/conflicts/REPORT.md`;
    const agents = await this.#io.knownAgents().catch(() => []);
    const agent = agents.find(item => item.installed && Array.isArray(item.run) && item.run.length > 0);
    if (!agent) {
      this.#io.notify({ title: "Kumi: no agent is installed", body: `The conflict report is ${report}.`, level: "warning" });
      return;
    }
    this.#io.run("tab.new", {
      name: `Kumi ${journal.to} update`, folder: this.#home, argv: agent.run,
      task: agentTask({ from: journal.from, to: journal.to, report, home: this.#home }),
    });
  }
}

/** @type {Updater | null} */
let instance = null;

/**
 * The module's one Updater: every kumi-tabs copy shares it (module code runs once per source version).
 * @param {() => UpdaterIO} makeIo
 * @param {UpdaterOptions} [options]
 */
export function sharedUpdater(makeIo, options = {}) {
  instance ??= new Updater(makeIo(), options);
  return instance;
}
