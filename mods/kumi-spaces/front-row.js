// kumi: where the front pane's row stands in the Spaces block, for the cable (gutters.js), and the spaces
// the list doesn't show, for its title. Herdr tells no element's place: it is counted from the rows'
// heights, then follows the list's scroll.
import { checking } from "herdr";
import { rowY } from "./cable.js";
import { outOfView } from "./space-rows.js";
import { sizes } from "./eva.js";
import { placeRow } from "./gutters.js";

// How long the row is followed after what may move it, and how often.
const FOLLOW = 120;
const FRAME = 16;

export class FrontRow {
  /** @type {Map<any, number>} what the rows being drawn take, by element */ #heights = new Map();
  /** @type {number | null} its middle in the whole list */ middle = null;
  /** @type {{ el: any, mid: number } | null} the front pane's row, else its space's; how far down its middle is */ source = null;
  /** @type {import("./space-rows.js").Span[]} where each space stands in the list */ spans = [];
  /** how many spaces are above and below what the list shows, at the last look */ hidden = { up: 0, down: 0 };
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
    this.spans = [];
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

  /** `el` holds `rows` one under the other, `above` px down: as high as them, and the source with them when it is one. @template T @param {T} el @param {any[]} rows @param {number} [above] @returns {T} */
  stack(el, rows, above = 0) {
    const at = this.source ? rows.indexOf(this.source.el) : -1;
    if (at >= 0) this.source = { el, mid: above + this.total(rows.slice(0, at)) + this.source.mid };
    return this.tall(el, above + this.total(rows));
  }

  /**
   * The list is drawn: its child `at` holds the source (-1: none does).
   * @param {any[]} list @param {number} at @param {number} gap
   * @param {(i: number) => number | null} [spaceAt] how far down child `i` its space starts; null: it isn't one
   */
  inList(list, at, gap, spaceAt = () => null) {
    this.middle = at < 0 || !this.source ? null : this.total(list.slice(0, at), gap) + this.source.mid;
    let top = 0;
    list.forEach((el, i) => {
      const inner = spaceAt(i), height = this.#heights.get(el) ?? 0;
      if (inner !== null) this.spans.push({ at: i, top: top + inner, bottom: top + height });
      top += height + gap;
    });
  }

  /** Tells the cable where the row stands now, and whether other spaces than before are out of view. */
  place() {
    const right = this.#room();
    const y = this.middle === null || right === null ? null
      : rowY(sizes().sec, this.middle, this.#scroll.offset().y, this.#scroll.viewport_size().height);
    placeRow(y, right ?? 0);
    const last = this.hidden;
    this.hidden = outOfView(this.spans, this.#scroll.offset().y, this.#scroll.viewport_size().height);
    return this.hidden.up !== last.up || this.hidden.down !== last.down;
  }

  /** A scroll or a new drawing shows in the handle once laid out: looked at for a few frames. @param {any} cx */
  follow(cx) {
    this.#until = Date.now() + FOLLOW;
    if (this.#timer || checking()) return;
    const look = (/** @type {any} */ cx) => {
      if (this.place()) cx.notify();
      this.#timer = Date.now() < this.#until ? cx.timer.after(FRAME, look) : null;
    };
    this.#timer = cx.timer.after(FRAME, look);
  }
}
