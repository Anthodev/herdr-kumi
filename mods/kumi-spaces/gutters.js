// kumi: the blocks around the work area (`props: { part: "edge", side }` in the layout), which draw
// the cable and the front pane's brackets (cable.js). Copies of a mod share its module's state: the
// Spaces list publishes there where its front row stands, and each block what it measures.
// `side`: left, top, right or bottom; `frame`, the sidebar's right line, which the cable crosses.
import { View, div } from "gpui-kit";
import { layout, layoutOptions, panes, spaces, terminals, theme, window } from "herdr";
import { CABLE, bracketIn, cableIn, frontInk, frontPane, gutters, hasRow, paneBox, route } from "./cable.js";
import { coreDocument } from "./core-doc.js";
import { sizes, unzoom } from "./eva.js";
import { leafCount, localId, paneMap, tabRoot } from "./pane-map.js";

/** @typedef {Record<string, import("gpui-kit").Color>} Theme */

const now = {
  /** @type {{ y: number, right: number } | null} the front row, in the Spaces block; `right`: a scrollbar's room beside it */
  row: null,
  /** @type {{ width: number, height: number }} the top block's width and the left one's height, window px */
  px: { width: 0, height: 0 },
  /** @type {Map<string, any>} each machine's core document */
  docs: new Map(),
};
/** @type {Set<() => void>} */
const waiting = new Set();

function changed() {
  const all = [...waiting];
  waiting.clear();
  for (const wake of all) wake();
}

/** Draws this view again at each change, without the others: Spaces moves its row at every scroll. */
function listen(/** @type {import("gpui-kit").AsyncContext} */ cx) {
  cx.spawn(async cx => {
    for (;;) {
      await new Promise(resolve => waiting.add(() => resolve(undefined)));
      cx.notify();
    }
  });
}

/** Where the front row's middle stands in the Spaces block; null: no row. @param {number | null} y @param {number} right */
export function placeRow(y, right) {
  if (now.row?.y === y && now.row?.right === right) return;
  if (y === null && now.row === null) return;
  now.row = y === null ? null : { y, right };
  changed();
}

/** @param {any} node @param {string} id */
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const rect = (/** @type {import("./cable.js").Box} */ b, /** @type {import("gpui-kit").Color} */ ink) =>
  div().absolute().left(b.x).top(b.y).w(b.w).h(b.h).bg(ink);

/** The cable's first stretch, over the list: its node on the front row, then across the scrollbar's room. */
export class CableStart extends View {
  init(/** @type {any} */ _props, /** @type {import("gpui-kit").AsyncContext} */ cx) { listen(cx); }

  render() {
    const at = sceneNow(), { row } = now;
    if (!cabled(at)) return div();
    const ink = /** @type {Theme} */ (theme())[frontInk(at.front)], { line, node } = CABLE;
    return div().relative().size_full()
      .child(div().absolute().right(row.right).top(row.y - node / 2).size(node).bg(ink))
      .child(div().absolute().right(0).top(row.y - line / 2).w(row.right + line).h(line).bg(ink));
  }
}

const READ_AFTER = 250;
const RETRIES = 3;
const DRAGGED = 3;

// The shown tab's splits, for the pane in front. Herdr tells a mod of no border moved: the core's
// document is read when the tab's panes, their focus or their terminals' sizes change, and after a
// drag, which can move a border by less than a cell.
class Splits {
  #shape = "";
  #tries = 0;
  /** @type {any} */ #timer = null;
  /** @type {{ x: number, y: number } | null} */ #press = null;

  /** @param {string} tab @param {string | null} machine @param {import("herdr").PaneInfo[]} members */
  tree(tab, machine, members) {
    const value = now.docs.get(machine ?? "");
    const tree = value ? paneMap(tabRoot(value, tab, machine)) : null;
    return tree && leafCount(tree) === members.length ? tree : null;
  }

  /** @param {any} at scene() @param {any} cx */
  watch(at, cx) {
    if (!at || at.alone || window()?.platform === "windows") return;
    const cells = new Map((terminals() ?? []).map((/** @type {any} */ x) => [x.address, `${x.cols}x${x.rows}`]));
    const shape = at.members.map((/** @type {any} */ p) => [p.pane, p.focused, cells.get(p.terminal)].join(" ")).join();
    if (shape !== this.#shape) {
      this.#shape = shape;
      this.#tries = 0;
      this.#later(at.machine, cx);
    } else if (!at.box && !this.#timer && this.#tries < RETRIES) this.#later(at.machine, cx);
  }

  /** @param {{ x: number, y: number }} at */
  press(at) { this.#press = at; }

  /** @param {{ x: number, y: number }} at @param {any} cx */
  release(at, cx) {
    const from = this.#press, scene = sceneNow();
    this.#press = null;
    if (!from || !scene || scene.alone || Math.abs(at.x - from.x) + Math.abs(at.y - from.y) < DRAGGED) return;
    this.#tries = 0;
    this.#later(scene.machine, cx);
  }

  // The document is written a moment after the panes change.
  #later(/** @type {string | null} */ machine, /** @type {any} */ cx) {
    this.#timer?.cancel();
    this.#timer = cx.timer.after(READ_AFTER * (1 + this.#tries), async () => {
      this.#timer = null;
      this.#tries++;
      const { doc } = await coreDocument(machine);
      if (doc) now.docs.set(machine ?? "", doc.value);
      changed();
    });
  }
}
const splits = new Splits();

/** What the front pane's lines depend on; null: no pane in front. */
function sceneNow() {
  const sp = spaces(), all = panes(), front = frontPane(sp, all);
  if (!front) return null;
  const gap = Number(layoutOptions().pane_gaps) || 0, wide = gutters(gap);
  const size = { w: unzoom(now.px.width), h: unzoom(now.px.height) - wide.top - wide.bottom };
  const members = all.filter(p => p.tab === front.tab);
  const machine = sp.find(s => s.active)?.machine ?? null;
  const alone = members.length === 1 || front.zoomed;
  const tree = alone ? null : splits.tree(front.tab, machine, members);
  const box = alone ? { x: 0, y: 0, ...size } : paneBox(tree, localId(front.pane, machine), size, gap || 2);
  return { front, gap, wide, size, members, machine, alone, box };
}

/** Whether the cable has both its ends: a row on show, and a pane whose place is known. @param {ReturnType<typeof sceneNow>} at */
const cabled = at => Boolean(at?.box && now.row && hasRow(find(layout(), "sidebar")));

/** The front row in the left block: Spaces starts under the 2 px of the sidebar's own gap, its inset and its line. @param {number} gap */
const rowTop = gap => 2 + gap + (gap ? 1 : 0);

export class Gutter {
  /** @param {string} side @param {import("gpui-kit").AsyncContext} cx */
  constructor(side, cx) {
    this.side = side;
    listen(cx);
  }

  /** @param {any} cx */
  render(cx) {
    const at = sceneNow(), t = /** @type {Theme} */ (theme());
    if (this.side === "frame") {
      return div().relative().size_full().bg(t.border)
        .when(cabled(at), el => el.child(rect({ x: 0, y: now.row.y - CABLE.line / 2, w: 1, h: CABLE.line }, t[frontInk(at.front)])));
    }
    if (this.side === "left") splits.watch(at, cx);
    const lines = at && at.size.w > 0 && at.size.h > 0 ? this.lines(at) : [];
    return this.measured(div().id(`gutter-${this.side}`).relative().size_full())
      .children(lines.map(b => rect(b, t[frontInk(at.front)])));
  }

  /** @param {any} at */
  lines(at) {
    const side = /** @type {"left" | "top" | "right" | "bottom"} */ (this.side);
    const { wide, size, box, alone, gap } = at;
    const cable = cabled(at) ? cableIn(side, wide, size, rowTop(gap) + now.row.y, route(box, size, sizes().head)) : [];
    return alone ? [...bracketIn(side, wide, size), ...cable] : cable;
  }

  // The top block is as wide as the panes' room, the left one as high, with the corners.
  /** @param {import("gpui-kit").NativeElement} el */
  measured(el) {
    if (this.side !== "top" && this.side !== "left") return el;
    const key = this.side === "top" ? "width" : "height";
    const sized = el.on_size_change(size => {
      if (now.px[key] === size[key]) return;
      now.px[key] = size[key];
      changed();
    });
    if (this.side === "top") return sized;
    return sized.on_mouse_down_out(e => splits.press(e.position))
      .on_window_mouse_up("left", (e, cx) => splits.release(e.position, cx));
  }
}
