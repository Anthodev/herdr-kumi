// kumi: the height a person gave the agents list, kept beside Herdr's own copy: Herdr drops a block's
// size when the block leaves the layout (Layout settings › Mods). Pure, so node tests it.

export class ManualHeight {
  /** @type {string | null} */
  #key = null;
  /** The size a restore started from: the layout still shows it for a moment. @type {number | null} */
  #from = null;

  /**
   * What to do with the declared height `now`: resize the block to the kept one, once, when a copy
   * starts, or keep `now` from then on.
   * @param {string} key the layout's @param {{ manual: boolean, now: number, kept: unknown }} state
   * @returns {{ restore: number } | { keep: number } | null}
   */
  look(key, { manual, now, kept }) {
    const first = this.#key !== key;
    this.#key = key;
    if (first) this.#from = null;
    if (!manual || kept === now) {
      this.#from = null;
      return null;
    }
    if (first && typeof kept === "number") {
      this.#from = now;
      return { restore: kept };
    }
    if (this.#from === now) return null;
    this.#from = null;
    return { keep: now };
  }
}
