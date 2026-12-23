// kumi: source for the synced Console shapes. Edit here, then run scripts/sync-eva.sh.
// Import them from "./eva.js", which re-exports this file.
//
// Every shape is a filled path in pixels (they follow the zoom), built once per size; a line is a
// thin filled bar and an outline a ring, never a stroke. A path takes its color when it is drawn:
// unlike an svg it doesn't follow `text_color`, nor a `.hover()` that changes it. Its edges are
// coarser than an svg's too: kanji are files (words.js) for that reason.
// Herdr stops a render whose script takes over 50 ms: a path not yet built costs up to half a
// millisecond, so keep the shapes a first render needs to a few dozen.
import { div, Background, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { mix, veil } from "./color.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").Path} Path */
/** @typedef {import("gpui-kit").NativeElement} El */
/** @typedef {Record<string, Color>} Theme */
/** @typedef {ReadonlyArray<readonly [number, number]>} Polygon */

/** Something built once per key; the few hundred a session can need stay bounded. @template T @param {Map<string, T>} kept @param {string} key @param {() => T} make @returns {T} */
function cached(kept, key, make) {
  let made = kept.get(key);
  if (made === undefined) {
    if (kept.size >= 600) kept.clear();
    made = make();
    kept.set(key, made);
  }
  return made;
}
/** @type {Map<string, Path>} */ const paths = new Map();
/** @type {Map<string, { on: Path, off: Path, width: number }>} */ const numbers = new Map();

/** Polygons, `scale` times larger. Where two overlap, the crossing is a hole. @param {Iterable<Polygon>} list @param {number} [scale] */
function polygons(list, scale = 1) {
  const path = PathBuilder.fill();
  for (const points of list) path.add_polygon(scale === 1 ? points : points.map(([x, y]) => /** @type {const} */ ([x * scale, y * scale])), true);
  return path.build();
}

/** @returns {Polygon} */
const box = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) =>
  [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** The same outline wound the other way: a hole under either fill rule. @param {Polygon} points @returns {Polygon} */
const hole = points => points.map((_, i) => points[points.length - 1 - i]);

/** A path (or a background over the whole box) as an element of `w` by `h`. */
const shape = (/** @type {Path} */ path, /** @type {Color} */ color, /** @type {number} */ w, /** @type {number} */ h) =>
  globalThis.window.paint_path(path, color).flex_none().w(w).h(h);
const over = (/** @type {El} */ el) => el.absolute().left(0).top(0);

const full = () => cached(paths, "full", () =>
  PathBuilder.fill().add_polygon([["0%", "0%"], ["100%", "0%"], ["100%", "100%"], ["0%", "100%"]], true).build());

/**
 * A background (a gradient, a pattern) painted over the parent's box (put the parent `relative()`).
 * @param {import("gpui-kit").Background} background
 */
export function paint(background) {
  return div().absolute().top(0).left(0).size_full()
    .child(globalThis.window.paint_path(full(), background).absolute().top(0).left(0).size_full());
}

/* ---------- seven-segment digits ---------- */

const LIT = Object.freeze({ 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc",
  8: "abcdefg", 9: "abfgcd", "-": "g", " ": "" });
const DIGIT_W = 54, DIGIT_H = 100, SLANT = 0.1;

/** @returns {Record<string, Polygon>} */
function segments(/** @type {boolean} */ small) {
  const W = DIGIT_W, H = DIGIT_H, T = small ? 17 : 15, G = small ? 1.5 : 2.5, m = H / 2;
  return {
    a: [[G, 0], [W - G, 0], [W - G - T, T], [G + T, T]],
    b: [[W, G], [W - T, T + G], [W - T, m - T / 2 - G / 2], [W, m - G / 2]],
    c: [[W, m + G / 2], [W - T, m + T / 2 + G / 2], [W - T, H - T - G], [W, H - G]],
    d: [[G + T, H - T], [W - G - T, H - T], [W - G, H], [G, H]],
    e: [[0, m + G / 2], [T, m + T / 2 + G / 2], [T, H - T - G], [0, H - G]],
    f: [[0, G], [T, T + G], [T, m - T / 2 - G / 2], [0, m - G / 2]],
    g: [[G, m], [T * 0.9, m - T / 2], [W - T * 0.9, m - T / 2], [W - G, m], [W - T * 0.9, m + T / 2], [T * 0.9, m + T / 2]],
  };
}

/** The lit and unlit paths of a number, and its width, for a height. @returns {{ on: Path, off: Path, width: number }} */
function digits(/** @type {string} */ text, /** @type {number} */ height) {
  const parts = segments(height < 16), scale = height / DIGIT_H;
  /** @type {Polygon[]} */ const on = [];
  /** @type {Polygon[]} */ const off = [];
  let x = 0;
  const at = (/** @type {Polygon} */ points, /** @type {number} */ dx) =>
    /** @type {Polygon} */ (points.map(([px, py]) => [dx + px + (DIGIT_H - py) * SLANT, py]));
  for (const ch of text) {
    if (ch === ":") {
      for (const y of [28, 62]) on.push(at(box(4, y, 13, 13), x));
      x += 26;
    } else if (ch === ".") {
      on.push(at(box(-4, 87, 13, 13), x));
      x += 14;
    } else {
      for (const [name, points] of Object.entries(parts)) ((LIT[ch] ?? "").includes(name) ? on : off).push(at(points, x));
      x += DIGIT_W + 13;
    }
  }
  return { on: polygons(on, scale), off: polygons(off, scale), width: Math.round((x - 13 + DIGIT_H * SLANT) * scale * 10) / 10 };
}

/**
 * A number in seven segments, `height` px high, its unlit segments showing faintly behind.
 * Digits, space (an unlit digit: pad with it), "-", ":" and "." only.
 * @param {string | number} value @param {number} height @param {Color} color
 */
export function seg7(value, height, color) {
  const { on, off, width: w } = cached(numbers, `${height}|${value}`, () => digits(String(value), height));
  return div().relative().flex_none().w(w).h(height)
    .child(over(shape(off, veil(color, "24"), w, height))).child(over(shape(on, color, w, height)));
}

/* ---------- hazard, wash ---------- */

/**
 * Hazard stripes over the parent's box (put the parent `relative()`, with the size of the band):
 * something needs you, and nothing else.
 * @param {Color} color
 */
export function hazard(color) {
  return paint(Background.pattern_slash(color, 4, 4));
}

/**
 * Fine diagonal hatching over the parent's box (put the parent `relative()`).
 * @param {Color} color @param {number} [interval]
 */
export function hatch(color, interval) {
  return paint(Background.pattern_slash(color, 1, interval ?? 4));
}

/** @type {Record<string, string>} */
const WASH = Object.freeze({ blocked: "4d", done: "2e", working: "1c" });

/**
 * The wash of a Spaces row whose agent needs you, is done or works: from its right edge to
 * nothing, over the row's own background (`selected` included). First child of a `relative()` row
 * (both its lines); null for another state.
 * @param {Theme} t @param {string} status
 */
export function wash(t, status) {
  const alpha = WASH[status];
  if (!alpha) return null;
  return paint(Background.linear_gradient(270, veil(t[status], alpha), veil(t[status], "00")));
}

/* ---------- marks ---------- */

/** @type {Record<string, Polygon>} in an 8 by 7 box */
const LEADS = Object.freeze({
  blocked: [[4, 0], [8, 7], [0, 7]], done: box(0, 1, 6, 6), working: [[0, 0], [7, 3.5], [0, 7]], idle: box(0, 3, 6, 1.5),
});

/** A state's small mark: triangle, square, arrow head, dash. @param {string} status @param {Color} color */
export function lead(status, color) {
  const name = status in LEADS ? status : "idle";
  return shape(cached(paths, `lead|${name}`, () => polygons([LEADS[name]])), color, 8, 7);
}

/** The right-pointing triangle of a shown tab or a chosen row. @param {Color} color @param {number} [height] */
export function triangle(color, height = 8) {
  const w = Math.round(height * 0.875);
  return shape(cached(paths, `tri|${height}`, () => polygons([[[0, 0], [w, height / 2], [0, height]]])), color, w, height);
}

/** A bus and its nodes, the brand's mark when kanji are off. @param {Color} color @param {number} height */
export function busMark(color, height) {
  const path = cached(paths, `bus|${height}`, () => polygons([box(3, 1, 2, 22),
    ...[1, 9.5, 18].flatMap(y => [box(5, y + 1.75, 4, 1.5), box(9, y, 9, 5)])], height / 24));
  return shape(path, color, Math.round(height * 19 / 24), height);
}

/* ---------- nodes and wires ---------- */

/** @type {Record<string, string>} */
const STATE = Object.freeze({ blocked: "blocked", done: "done", working: "working" });
const HALF = "8c";
/** @typedef {{ row: number, sub: number, wire: { width: number, bus: number, split: number, branch: number, node: number, gap: number, badge: { x: number, w: number, h: number } } }} WireSizes */

const square = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size) =>
  div().absolute().left(x - size / 2).top(y - size / 2).size(size);

/**
 * An agent's node around a point of a `relative()` box: a square in its state's ink, hollow when
 * idle, breathing while it works. The plate's color around it cuts the bus it sits on.
 * @param {Theme} t @param {string | null} status @param {number} size @returns {El[]}
 */
function nodeAt(t, status, size, /** @type {number} */ x, /** @type {number} */ y) {
  const color = STATE[status];
  // Glass: the plate's color without its alpha, or the bus would show through.
  const plate = mix(t.chrome, t.chrome, 0);
  if (!color) return [square(x, y, size).bg(plate).border(1).border_color(t.dim)];
  const lit = square(x, y, size).bg(t[color]);
  return [square(x, y, size + 2).bg(plate),
    status === "working" ? lit.loop("opacity", { from: 0.38, to: 1, period: 2400 }) : lit];
}

/**
 * An agent's node on its own: a folded space's row shows its agents this way.
 * @param {Theme} t @param {string} status @param {number} size `s.wire.node - 2`
 */
export function stateNode(t, status, size) {
  const side = size + 2;
  return div().relative().flex_none().size(side).children(nodeAt(t, status, size, side / 2, side / 2));
}

const vertical = (/** @type {Theme} */ t, /** @type {number} */ x, /** @type {number} */ y1, /** @type {number} */ y2, /** @type {boolean} */ lit) =>
  div().absolute().left(x - (lit ? 1 : 0.5)).top(y1).w(lit ? 2 : 1).h(y2 - y1).bg(lit ? t.accent : veil(t.dim, HALF));
const horizontal = (/** @type {Theme} */ t, /** @type {number} */ x1, /** @type {number} */ x2, /** @type {number} */ y, /** @type {boolean} */ lit) =>
  div().absolute().left(x1).top(y - (lit ? 1 : 0.5)).w(x2 - x1).h(lit ? 2 : 1).bg(lit ? t.accent : veil(t.dim, HALF));

/** A stretch of a line: 0 none, 1 plain, 2 on the front pane's circuit, in the accent. @typedef {0 | 1 | 2} Line */

/**
 * The wiring at the left of a pane's row, inside the Spaces block. The main bus carries one node
 * per tab, on the row of the tab's first pane; the tab's other panes hang from a second line, a
 * little to the right, which starts at that first pane. A node is the agent's state, or a grey dot
 * for a plain terminal (`status` null). Put the row `relative()`; its content starts at
 * `s.wire.width + 2`, on every row alike. The caller says what passes where: nothing is guessed
 * from the order of the panes.
 * @param {Theme} t @param {WireSizes} s sizes()
 * @param {object} o
 * @param {number} o.height the row's, second line included
 * @param {boolean} o.first the tab's first pane: its node is on the main bus
 * @param {Line} o.up the main bus above the node; on another pane, the main bus passing by
 * @param {Line} [o.down] the main bus below the node (`first` only): another tab follows
 * @param {Line} [o.into] the second line reaching this pane (not on `first`)
 * @param {Line} [o.next] the second line going on: the tab has another pane below
 * @param {boolean} [o.front] this is the front pane
 * @param {string | null} [o.status] @param {boolean} [o.subs] its sub-agents' rows follow
 */
export function wire(t, s, o) {
  const { width, bus, split, branch, node } = s.wire;
  const mid = s.row / 2, h = o.height, front = Boolean(o.front), x = o.first ? bus : split;
  const { up, down = 0, into = 0, next = 0 } = o;
  const dot = square(x, mid, front ? 6 : 4).bg(front ? t.accent : t.dim);
  return div().absolute().left(0).top(0).w(o.subs ? branch + 2 : width).h(h)
    .when(up > 0, el => el.child(vertical(t, bus, 0, o.first ? mid : h, up === 2)))
    .when(o.first && down > 0, el => el.child(vertical(t, bus, mid, h, down === 2)))
    .when(!o.first && into > 0, el => el.child(vertical(t, split, 0, mid, into === 2)))
    .when(next > 0, el => el.child(vertical(t, split, mid, h, next === 2)))
    .child(horizontal(t, x, width - 1, mid, front))
    .when(o.first && next === 2, el => el.child(horizontal(t, bus, split + 1, mid, true)))
    .when(Boolean(o.subs), el => el.child(vertical(t, branch, mid + node + 2, h, false)))
    .children(o.status ? nodeAt(t, o.status, node, x, mid) : [dot]);
}

/**
 * The wiring of a sub-agent's row, `s.sub` high, hung under its agent's logo. `last`: no other
 * sub-agent follows. `bus` and `split`: the main bus and the second line passing by, as `down`
 * and `next` of its agent's row (`up` and `next` when that one isn't its tab's first).
 * Its content starts at `s.wire.branch + 17`.
 * @param {Theme} t @param {WireSizes} s @param {{ status: string, last: boolean, bus: Line, split: Line }} o
 */
export function wireSub(t, s, o) {
  const { bus, split, branch, node } = s.wire;
  const h = s.sub, mid = h / 2, at = branch + 11;
  return div().absolute().left(0).top(0).w(branch + 18).h(h)
    .when(o.bus > 0, el => el.child(vertical(t, bus, 0, h, o.bus === 2)))
    .when(o.split > 0, el => el.child(vertical(t, split, 0, h, o.split === 2)))
    .child(vertical(t, branch, 0, o.last ? mid : h, false))
    .child(horizontal(t, branch, at, mid, false))
    .children(nodeAt(t, o.status, node - 2, at, mid));
}

/**
 * What stands between two tabs of a space, `s.wire.gap` high: a hairline only the main bus
 * crosses. A row of its own, before the next tab's first pane.
 * @param {Theme} t @param {WireSizes} s @param {Line} bus as `up` of the row that follows
 */
export function tabGap(t, s, bus) {
  const { bus: x, split, gap } = s.wire;
  // Glass has no canvas to show between two plates.
  const line = String(t.canvas).endsWith("00") && t.canvas.length === 9 ? t.border : t.canvas;
  return div().relative().flex_none().w_full().h(gap)
    .child(div().absolute().left(split).right(0).top(0).h(gap - 1).bg(line))
    .when(bus > 0, el => el.child(vertical(t, x, 0, gap, bus === 2)));
}

/** The main bus leaving a space's badge toward its first pane's row. @param {Theme} t @param {WireSizes} s @param {boolean} front */
export function wireHead(t, s, front) {
  const { width, bus: x, badge } = s.wire;
  return div().absolute().left(0).top(0).w(width).h(s.row).child(vertical(t, x, s.row / 2 + badge.h / 2, s.row, front));
}

/* ---------- gauges ---------- */

/**
 * A graduated rail with a pointer and a limit. It fills toward the danger (`limit`: context), or
 * empties toward it (`low`: what is left of a quota). Past the limit the bar takes `limitColor`.
 * @param {Theme} t @param {number} value 0 to 100
 * @param {{ width: number, height: number, limit: number, low?: boolean, color?: Color, ink?: Color, limitColor?: Color, pointer?: Color }} o
 *   `color`: the bar (default `accent`); `ink`: the rail and its marks (default `muted`).
 */
export function gauge(t, value, o) {
  const { width: w, height: h, limit, low = false } = o;
  const v = Math.max(0, Math.min(100, value));
  const ink = o.ink ?? t.muted, danger = o.limitColor ?? t.blocked;
  const tick = h < 13 ? 3 : 5.5, base = h - tick, bar = Math.max(3, base - 3), step = w > 100 ? 5 : 10;
  const x = (/** @type {number} */ p) => p / 100 * (w - 1) + 0.5;
  const rail = cached(paths, `rail|${w}|${h}`, () => {
    /** @type {Polygon[]} */ const list = [box(0.5, base - 0.5, w - 1, 1)];
    for (let p = 0; p <= 100; p += step) {
      let part = 0.5;
      if (p % 50 === 0) part = 1;
      else if (p % 25 === 0) part = 0.75;
      list.push(box(x(p) - 0.5, base + 0.5, 1, tick * part - 0.5));
    }
    return polygons(list);
  });
  const at = (/** @type {number} */ from, /** @type {number} */ to) =>
    div().absolute().left(x(from)).top(1).w(Math.max(0, x(to) - x(from))).h(bar);
  const past = low ? v <= limit : v >= limit;
  return div().relative().flex_none().w(w).h(h)
    .child(at(0, 100).bg(veil(ink, "1f")))
    .child(at(low ? 0 : limit, low ? limit : 100).child(hatch(veil(danger, "cc"), 3)))
    .when(v > 0, el => el.child(at(0, v).bg(past ? danger : o.color ?? t.accent)))
    .child(over(shape(rail, veil(ink, HALF), w, h)))
    .child(div().absolute().left(x(limit) - 0.75).top(0).w(1.5).h(h).bg(danger))
    .child(div().absolute().left(x(v) - 0.75).top(0).w(1.5).h(base + 2).bg(o.pointer ?? t.foreground));
}

/** A level's color: its limit near (from four fifths of it), then reached. @param {Theme} t @param {number} value @param {number} limit */
export function levelColor(t, value, limit) {
  if (value >= limit) return t.blocked;
  return value >= limit * 0.8 ? t.working : t.accent;
}

/**
 * Stacked cells filling upward, a dashed line at the limit: CPU, RAM, disk, temperature.
 * @param {Theme} t @param {number} value 0 to 100
 * @param {{ count: number, width: number, cell: number, limit: number, color?: Color, ink?: Color }} o
 *   `cell`: a cell's height; `color`: instead of the level's own.
 */
export function levels(t, value, o) {
  const { count: n, width: w, cell, limit } = o;
  const v = Math.max(0, Math.min(100, value));
  const pitch = cell + 1, h = n * pitch - 1, lit = Math.max(v > 0 ? 1 : 0, Math.round(v / 100 * n));
  const color = o.color ?? levelColor(t, v, limit), W = w + 4;
  const cells = (/** @type {string} */ name, /** @type {(i: number) => boolean} */ keep) => cached(paths, `lv|${name}|${n}|${w}|${cell}|${lit}`, () =>
    polygons(Array.from({ length: n }, (_, i) => i).filter(keep).map(i => box(2, h - cell - i * pitch, w, cell))));
  // Tall cells alternate, so a high stack can be counted; short ones would only look blurred.
  const alternate = cell > 3;
  const line = cached(paths, `lim|${w}|${h}|${limit}`, () => {
    const y = h - limit / 100 * h;
    /** @type {Polygon[]} */ const dashes = [];
    for (let x = 0; x < W; x += 3.5) dashes.push(box(x, y - 0.5, Math.min(2, W - x), 1));
    return polygons(dashes);
  });
  return div().relative().flex_none().w(W).h(h)
    .child(over(shape(cells("off", i => i >= lit), veil(o.ink ?? t.muted, "2e"), W, h)))
    .child(over(shape(cells("on", i => i < lit && !(alternate && i % 2)), color, W, h)))
    .when(alternate, el => el.child(over(shape(cells("odd", i => i < lit && i % 2 === 1), veil(color, "9e"), W, h))))
    .when(limit < 100, el => el.child(over(shape(line, veil(t.foreground, "cc"), W, h))));
}

/* ---------- pane mini-map ---------- */

/** @typedef {{ x: number, y: number, w: number, h: number, status: string | null }} MapCell */
/**
 * A tab's panes as shares of its area (0 to 1), from the tree pane-map.js's `paneMap()` reads.
 * `statusOf(terminal)` gives an agent's state, null for a shell; a mod pane has none.
 * @param {any} tree @param {(terminal: string) => string | null} statusOf @returns {MapCell[]}
 */
export function mapCells(tree, statusOf) {
  /** @type {MapCell[]} */ const out = [];
  const place = (/** @type {any} */ n, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) => {
    if (!n?.children) {
      out.push({ x, y, w, h, status: n?.terminal ? statusOf(n.terminal) : null });
      return;
    }
    const total = n.children.reduce((/** @type {number} */ sum, /** @type {any} */ c) => sum + c.weight, 0);
    let at = 0;
    for (const c of n.children) {
      const share = c.weight / total;
      if (n.dir === "row") place(c, x + at * w, y, share * w, h);
      else place(c, x, y + at * h, w, share * h);
      at += share;
    }
  };
  if (tree) place(tree, 0, 0, 1, 1);
  return out;
}

/** Panes side by side in order, when their arrangement isn't known: a count, not a plan. @param {(string | null)[]} statuses @returns {MapCell[]} */
export function rowCells(statuses) {
  const list = statuses.slice(0, 5);
  return list.map((status, i) => ({ x: i / list.length, y: 0, w: 1 / list.length, h: 1, status }));
}

/**
 * A tab's panes in small: an agent that isn't idle fills its cell with its state, the others are
 * outlines (a shell's fainter).
 * @param {Theme} t @param {MapCell[]} cells @param {{ ink?: Color, width?: number, height?: number }} [o] `ink`: the outlines
 */
export function minimap(t, cells, o = {}) {
  const { width: W = 18, height: H = 12, ink = t.muted } = o;
  return div().relative().flex_none().w(W).h(H).children(cells.map(c => {
    // One pixel of air between cells, none at the edges.
    const left = Math.round(c.x * (W + 1)), top = Math.round(c.y * (H + 1));
    const cell = div().absolute().left(left).top(top)
      .w(Math.max(2, Math.round((c.x + c.w) * (W + 1)) - 1 - left)).h(Math.max(2, Math.round((c.y + c.h) * (H + 1)) - 1 - top));
    if (STATE[c.status]) return cell.bg(t[c.status]);
    return cell.border(1).border_color(veil(ink, c.status === null ? "73" : "e6"));
  }));
}

/* ---------- state history ---------- */

/** @returns {`${number}%`} */
const share = (/** @type {number} */ part) => `${Math.round(part * 1e4) / 100}%`;

/**
 * An agent's last hour as one 2-px strip, from state-history.js's `segments()`. Time nobody
 * watched stays empty. `ink`: on a filled plate, every state in shades of that ink.
 * @param {Theme} t @param {{ status: string, from: number, to: number }[]} segments shares of the hour, 0 to 1
 * @param {{ height?: number, ink?: Color }} [o]
 */
export function historyStrip(t, segments, o = {}) {
  const shade = (/** @type {string} */ status) => {
    if (!o.ink) return STATE[status] ? t[status] : t.raised;
    if (status === "blocked") return o.ink;
    return veil(o.ink, status === "idle" ? "33" : "7a");
  };
  return div().relative().w_full().h(o.height ?? 2).children(segments.map(s =>
    div().absolute().top(0).h_full().left(share(s.from)).w(share(s.to - s.from)).min_w(1).bg(shade(s.status))));
}

/** @type {[string, number][]} */
const HOUR = [["−60", 0], ["−45", 0.25], ["−30", 0.5], ["−15", 0.75], ["NOW", 1]];

/**
 * The minutes under a list's history strips, 15 px high. `width`: the strips' own; `left`: where they start.
 * @param {Theme} t @param {number} width @param {number} left @param {string} font a monospace family
 */
export function historyAxis(t, width, left, font) {
  const label = 28;
  return div().relative().flex_none().w_full().h(15).font_family(font).text_size(9).text_color(t.dim)
    .children(HOUR.flatMap(([text, part]) => {
      const x = left + part * (width - 1);
      const start = Math.max(left - 4, Math.min(left + width + 4 - label, x - label / 2));
      return [
        div().absolute().left(x).top(0).w(1).h(4).bg(t.dim),
        div().absolute().left(start).top(4).w(label).h(11).flex().items_center().justify_center().child(text),
      ];
    }));
}

/* ---------- hexagons, focus ---------- */

/** @returns {Polygon} */
const hexagon = (/** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ r) =>
  Array.from({ length: 6 }, (_, i) => /** @type {[number, number]} */ ([cx + r * Math.sin(i * Math.PI / 3), cy - r * Math.cos(i * Math.PI / 3)]));
const hexRing = (/** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ r, /** @type {number} */ line) =>
  /** @type {Polygon[]} */ ([hexagon(cx, cy, r), hole(hexagon(cx, cy, r - line))]);

/**
 * The field of hexagons of an empty state (nowhere else), faint, one cell centered. `size`: a cell's radius; its neighbors sit `hexPitch(size)` away.
 * @param {Color} color @param {number} width @param {number} height @param {number} [size]
 */
export function hexField(color, width, height, size = 58) {
  // Sizes by steps: a resized window would build a field at every pixel.
  const w = Math.ceil(width / 64) * 64, h = Math.ceil(height / 64) * 64;
  const path = cached(paths, `hex|${w}|${h}|${size}`, () => {
    const across = hexPitch(size), down = size * 1.5;
    const cols = Math.ceil(w / 2 / across) + 1, rows = Math.ceil(h / 2 / down) + 1;
    /** @type {Polygon[]} */ const list = [];
    for (let y = -rows; y <= rows; y++) {
      for (let x = -cols; x <= cols; x++) list.push(...hexRing(w / 2 + x * across + (y % 2 ? across / 2 : 0), h / 2 + y * down, size - 1.5, 1.1));
    }
    return polygons(list);
  });
  return div().relative().flex_none().w(width).h(height).overflow_hidden()
    .child(shape(path, veil(color, "29"), w, h).absolute().left((width - w) / 2).top((height - h) / 2));
}

/** The distance between two neighbors of a hexagon field. @param {number} size */
export const hexPitch = size => size * Math.sqrt(3);

/**
 * The focused pane's edge, over the top of its header (put it `relative()`): a bar and two short
 * legs. A mod draws inside its own block only, so the frame's border is the layout's `focus`.
 * @param {Color} color @param {number} [leg]
 */
export function focusEdge(color, leg = 14) {
  const side = () => div().absolute().top(0).w(2).h(leg).bg(color);
  return div().absolute().left(0).top(0).right(0).h(leg)
    .child(div().absolute().left(0).right(0).top(0).h(2).bg(color)).child(side().left(0)).child(side().right(0));
}

/** The named steps of a level, one lit: "IDLE SLOW NORMAL…". @param {Theme} t @param {string[]} steps @param {number} at @param {Color} color */
export function scale(t, steps, at, color) {
  return h_flex().w_full().gap(3).children(steps.map((text, i) => div().flex_1().flex().justify_center().pb(3).border_b(2)
    .border_color(i === at ? color : t.raised).text_size(9).font_semibold().text_color(i === at ? color : t.dim).child(text)));
}
