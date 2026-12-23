// kumi: what kumi-tabs does for the other Kumi mods, being the one block on screen in both layouts,
// sidebar and panel hidden or not. It records the agents' states for their history strips
// (state-history.js), and brings the theme variants in use up to date (theme-variants.js).
import { mkdir } from "fs/promises";
import { agents, appHome, readTextFile, setShared, settings, shared, writeTextFile } from "herdr";
import { HISTORY_KEY, LOOK_EVERY, StateRecorder } from "./state-history.js";
import { refreshVariants } from "./theme-variants.js";

export class Keeper {
  #recorder = new StateRecorder();
  #shape = "";
  #timer;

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

  /** Call it in render(), which runs when an agent changes. */
  watch(cx) {
    const shape = agents().map(a => `${a.address} ${a.status} ${a.since}`).join("\n");
    if (shape === this.#shape) return;
    this.#shape = shape;
    // Shared state is written after the paint, not during it.
    cx.spawn(async () => this.#look());
  }

  #look() {
    const next = this.#recorder.observe(shared(HISTORY_KEY), agents(), Date.now());
    if (next) setShared(HISTORY_KEY, next);
  }

  close() { this.#timer.cancel(); }
}
