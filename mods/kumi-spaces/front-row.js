// kumi: where the front pane's row stands in the Spaces block, for the cable (gutters.js). Herdr tells
// no element's place: it is counted from the rows' heights, then follows the list's scroll.
import { checking } from "herdr";
import { rowY } from "./cable.js";
import { sizes } from "./eva.js";
import { placeRow } from "./gutters.js";

// How long the row is followed after what may move it, and how often.
const FOLLOW = 120;
const FRAME = 16;

export class FrontRow {
  /** @type {Map<any, number>} what the rows being drawn take, by element */ #heights = new Map();
  /** @type {number | null} its middle in the whole list */ middle = null;
  /** @type {{ el: any, mid: number } | null} the front pane's row, else its space's; how far down its middle is */ source = null;
  #until = 0;
  /** @type {any} */ #timer = null;
  #scroll; #room;

  /** @param {any} scroll the list's handle @param {() => number | null} room its scrollbar's; null: no row to show */
  constructor(scroll, room) {
    this.#scroll = scroll;
    this.#room = room;
  }

  /** Before each drawing of the list. */
  clear() {
    this.#heights.clear();
    this.middle = this.source = null;
  }

  /** `el`, `h` px high. @template T @param {T} el @param {number} h @returns {T} */
  tall(el, h) {
    this.#heights.set(el, h);
    return el;
  }

  /** @param {any[]} rows @param {number} [gap] between two */
  total(rows, gap = 0) {
    return rows.reduce((sum, row) => sum + (this.#heights.get(row) ?? 0) + gap, 0);
  }

  /** The source is one of `rows`: its place, counted from the first. @param {any[]} rows */
  within(rows) {
    if (this.source) this.source.mid += this.total(rows.slice(0, rows.indexOf(this.source.el)));
  }

  /** The list is drawn: its child `at` holds the source (-1: none does). @param {any[]} list @param {number} at @param {number} gap */
  inList(list, at, gap) {
    this.middle = at < 0 || !this.source ? null : this.total(list.slice(0, at), gap) + this.source.mid;
  }

  /** Tells the cable where the row stands now. */
  place() {
    const right = this.#room();
    const y = this.middle === null || right === null ? null
      : rowY(sizes().sec, this.middle, this.#scroll.offset().y, this.#scroll.viewport_size().height);
    placeRow(y, right ?? 0);
  }

  /** A scroll or a new drawing shows in the handle once laid out: looked at for a few frames. @param {any} cx */
  follow(cx) {
    this.#until = Date.now() + FOLLOW;
    if (this.#timer || checking()) return;
    const look = (/** @type {any} */ cx) => {
      this.place();
      this.#timer = Date.now() < this.#until ? cx.timer.after(FRAME, look) : null;
    };
    this.#timer = cx.timer.after(FRAME, look);
  }
}
