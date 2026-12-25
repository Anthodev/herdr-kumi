// kumi: Herdr's side of the updater: the io updater.js gets, and the start and commands kumi-tabs' main.js
// calls (never while `herdr-app check` loads the mod: checking() runs init for real).
import { mkdir, readdir, unlink, writeFile } from "fs/promises";
import { appHome, exec, knownAgents, notify, readTextFile, run, setShared, shared, updates, writeTextFile } from "herdr";
import { closeApplets } from "../applets.js";
import { openUpdateDialog } from "../eva.js";
import { isUpdateCommand, sharedUpdater } from "./updater.js";

/** Every shown copy ticks; the shared updater runs one look at a time. */
const TICK_MS = 2000;

/** @returns {import("./updater.js").UpdaterIO} */
function herdrIo() {
  return {
    appHome,
    exec,
    async fetchText(url) {
      const response = await fetch(url);
      return { status: response.status, ok: response.ok, text: await response.text() };
    },
    readText: path => readTextFile(path),
    writeText: (path, text, expected) => writeTextFile(path, text, expected),
    writeFile: (path, data) => writeFile(path, data),
    mkdir: path => mkdir(path, { recursive: true }),
    list: path => readdir(path),
    remove: path => unlink(path),
    shared,
    setShared,
    notify,
    run,
    updates() {
      try {
        return updates();
      } catch {
        return null;
      }
    },
    knownAgents: () => knownAgents(),
    openDialog: openUpdateDialog,
    closeApplets,
    async env(name) {
      const result = await exec("printenv", [name], { timeout: 5000 });
      return result.code === 0 ? result.stdout.trim() : null;
    },
    now: () => Date.now(),
    log(text) {
      // pi-lens-ignore: no-console-except-error-js
      console.error(text);
    },
  };
}

/**
 * Starts the updater's looks from this copy of kumi-tabs; returns its stop.
 * @param {import("gpui-kit").AsyncContext} cx
 */
export function startUpdater(cx) {
  const updater = sharedUpdater(herdrIo);
  const detach = updater.attach();
  const timer = cx.timer.every(TICK_MS, task => {
    task.spawn(() => updater.tick());
  });
  cx.spawn(() => updater.tick());
  return () => {
    timer.cancel();
    detach();
  };
}

/** Runs a kumi-tabs `update-*` command; false for another command. @param {import("gpui-kit").AsyncContext} cx */
export function updateCommand(cx, command) {
  if (!isUpdateCommand(command)) return false;
  cx.spawn(() => sharedUpdater(herdrIo).command(command));
  return true;
}
