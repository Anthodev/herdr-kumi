// kumi: what kumi-tabs does for the other Kumi mods, being the one block on screen in both layouts,
// sidebar and panel hidden or not. It records the agents' states for their history strips
// (state-history.js), and brings the theme variants in use up to date (theme-variants.js).
import { mkdir } from "fs/promises";
import { agents, appHome, layout, readTextFile, setShared, settings, shared, terminals, writeTextFile } from "herdr";
import { HISTORY_KEY, LOOK_EVERY, StateRecorder, helpedAgents } from "./state-history.js";
import { SIDEBAR, findNode } from "./sidebar.js";
import { refreshVariants } from "./theme-variants.js";

// kumi-spaces' key (proc-kids.js): the sub-agents without a terminal.
const PROC_KIDS = "kumi-spaces.procKids";
const procKids = () => /** @type {any[]} */ (shared(PROC_KIDS) ?? []);
// The time kumi-spaces has for its first looks (one every 5 s) once the sidebar shows.
const SPACES_START = 12_000;

export class Keeper {
  #recorder = new StateRecorder();
  #shape = "";
  #timer;
  /** @type {number | null} */ #sidebarAt = null;

  constructor(cx) {
    this.#timer = cx.timer.every(LOOK_EVERY, () => this.#look());
    // Once per start: an update restarts the mods, a layout switch starts them afresh.
    cx.spawn(async () => {
      const { theme, theme_dark, theme_light } = settings();
      const io = { readTextFile, writeTextFile, mkdir: path => mkdir(path, { recursive: true }) };
      const problems = await refreshVariants(io, appHome(), [theme, theme_dark, theme_light], shared);
      // pi-lens-ignore: no-console-except-error-js
      for (const problem of problems) console.error(`Kumi: theme not refreshed: ${problem}`);
    });
  }

  /**
   * Call it in render(), which runs when an agent or a shared value changes. A sub-agent with a
   * terminal waits for the next timed look: reading terminals() here would redraw the tabs with them.
   */
  watch(cx) {
    const shape = [
      ...agents().map(a => `${a.address} ${a.status} ${a.since}`),
      ...procKids().map(k => `${k.address} ${k.parent} ${k.status}`),
    ].join("\n");
    if (shape === this.#shape) return;
    this.#shape = shape;
    // Shared state is written after the paint, not during it.
    cx.spawn(async () => this.#look());
  }

  /**
   * The sub-agents without a terminal, once kumi-spaces keeps them up to date: the shared value
   * outlives a restart, and a block starts the first time it shows, then runs on while hidden.
   */
  #liveProcKids(now) {
    if (this.#sidebarAt === null) {
      const sidebar = findNode(layout(), SIDEBAR.id);
      if (sidebar && !sidebar.hidden) this.#sidebarAt = now;
    }
    return this.#sidebarAt !== null && now - this.#sidebarAt >= SPACES_START ? procKids() : [];
  }

  #look() {
    const list = agents(), now = Date.now();
    const helped = helpedAgents(list, [...(terminals() ?? []), ...this.#liveProcKids(now)]);
    const next = this.#recorder.observe(shared(HISTORY_KEY), list, now, helped);
    if (next) setShared(HISTORY_KEY, next);
  }

  close() { this.#timer.cancel(); }
}
