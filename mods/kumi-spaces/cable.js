// kumi: the cable, from the front pane's row to that pane through the gutters around the work area,
// and the brackets at the front pane's corners. Pure geometry, in the mod's own pixels: gutters.js
// draws it, tests/cable.test.mjs runs it.
//
// A mod's block clips what it draws, so the gutters are blocks of the layout: `left` and `right` as
// high as the work area with its corners, `top` and `bottom` between them. The panes stand inside.

/** The line's width and its square node's side; a bracket's leg, and how far it stands off the pane. */
export const CABLE = Object.freeze({ line: 2, node: 6, leg: 18, off: 3 });
/** The row stays this far inside the list's edges once scrolled out of view. */
const EDGE = 4;

/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
/** @typedef {{ left: number, top: number, right: number, bottom: number }} Gutters their widths */
/** @typedef {{ by: "left" | "top" | "bottom", at: number, stop: boolean }} Route */
/** @typedef {{ w: number, h: number }} Size */

/**
 * The gutters for the `pane_gaps` option, as in layouts/herdr-kumi.json: the 2 px between the blocks,
 * plus the gap. The right one has the brackets' room only: the rest is the sheet's gap, where the
 * side panel is dragged.
 * @param {number} gap @returns {Gutters}
 */
export const gutters = gap => ({ left: 2 + gap, top: 2 + gap, right: gap ? CABLE.off : 2, bottom: 2 + gap });

/**
 * The focused pane of the shown tab.
 * @template {{ tab: string, focused: boolean }} P
 * @param {{ active: boolean, tabs?: { id: string, active: boolean }[] }[]} spaces @param {P[]} panes
 * @returns {P | null}
 */
export function frontPane(spaces, panes) {
  const tab = spaces.find(s => s.active)?.tabs?.find(x => x.active);
  return (tab && panes.find(p => p.tab === tab.id && p.focused)) ?? null;
}

/** The theme key of the front pane's lines. @param {{ status?: string | null }} front */
export const frontInk = front => (front.status === "blocked" ? "blocked" : "accent");

/** Whether there is a row to start from: not with the sidebar hidden or folded. @param {any} sidebar its layout node */
export const hasRow = sidebar => Boolean(sidebar) && !sidebar.hidden && (sidebar.size?.px ?? Infinity) >= 160;

/**
 * The front row's middle in the Spaces block, held inside the list when it is scrolled away; null
 * before the first layout.
 * @param {number} head the block's title, above the list @param {number} middle the row's, in the list
 * @param {number} scrolled @param {number} view the list's height
 */
export function rowY(head, middle, scrolled, view) {
  if (!(view > 0)) return null;
  return Math.round(head + Math.max(EDGE, Math.min(view - EDGE, middle - scrolled)));
}

/**
 * A pane's box among its tab's, from the splits (pane-map.js); null when it isn't there.
 * @param {any} tree @param {string} pane @param {Size} size the panes' room @param {number} gap between two
 * @returns {Box | null}
 */
export function paneBox(tree, pane, size, gap) {
  /** @returns {Box | null} */
  const look = (/** @type {any} */ node, /** @type {Box} */ box) => {
    if (!node.children) return node.pane === pane ? box : null;
    const row = node.dir === "row", { children } = node;
    const total = children.reduce((/** @type {number} */ sum, /** @type {any} */ c) => sum + c.weight, 0);
    const room = (row ? box.w : box.h) - gap * (children.length - 1);
    let at = row ? box.x : box.y;
    for (const child of children) {
      const long = room * child.weight / total;
      const found = look(child, row ? { ...box, x: at, w: long } : { ...box, y: at, h: long });
      if (found) return found;
      at += long + gap;
    }
    return null;
  };
  return tree ? look(tree, { x: 0, y: 0, ...size }) : null;
}

/** The sides of a pane that touch a gutter. @param {Box} box @param {Size} size */
export function touching(box, size) {
  const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) < 1;
  return { left: near(box.x, 0), top: near(box.y, 0), right: near(box.x + box.w, size.w), bottom: near(box.y + box.h, size.h) };
}

/**
 * The way to a pane: into its header from the left gutter, else down from the top one or up from the
 * bottom one, along its left edge. A pane touching none of them: the cable stops (`stop`) at the
 * nearest gutter. `at`: where it leaves the gutter, among the panes.
 * @param {Box} box @param {Size} size @param {number} head a pane header's height @returns {Route}
 */
export function route(box, size, head) {
  const touch = touching(box, size);
  const header = Math.round(box.y + 1 + head / 2), edge = Math.round(box.x);
  if (touch.left) return { by: "left", at: header, stop: false };
  if (touch.top) return { by: "top", at: edge, stop: false };
  if (touch.bottom) return { by: "bottom", at: edge, stop: false };
  const below = size.h - box.y - box.h, near = Math.min(box.x, box.y, below);
  if (near === box.x) return { by: "left", at: header, stop: true };
  return { by: near === box.y ? "top" : "bottom", at: edge, stop: true };
}

// Where a line runs across a gutter, from its outer edge: the brackets close to the pane, the cable
// in the middle, or on the brackets' own line where two wouldn't fit side by side.
const bracketAt = (/** @type {number} */ wide) => Math.max(0, wide - CABLE.off);
const laneAt = (/** @type {number} */ wide) => (wide < 10 ? bracketAt(wide) : Math.round(wide / 2) - 1);
// The same from the pane's side, for the right and bottom gutters.
const mirrored = (/** @type {number} */ wide, /** @type {number} */ at) => wide - CABLE.line - at;

/** @returns {Box} */
const node = (/** @type {number} */ x, /** @type {number} */ y) => ({ x: x - CABLE.node / 2, y: y - CABLE.node / 2, w: CABLE.node, h: CABLE.node });

/**
 * The cable's part in one gutter.
 * @param {"left" | "top" | "right" | "bottom"} side @param {Gutters} wide @param {Size} size
 * @param {number} from the front row's middle, from the top of the left gutter @param {Route} way
 * @returns {Box[]}
 */
export function cableIn(side, wide, size, from, way) {
  const { line } = CABLE, half = line / 2;
  if (side === "left") {
    const x = laneAt(wide.left);
    const ends = {
      left: wide.top + way.at,
      top: laneAt(wide.top) + half,
      bottom: wide.top + size.h + mirrored(wide.bottom, laneAt(wide.bottom)) + half,
    };
    const to = ends[way.by], turns = way.by !== "left" || way.stop;
    return [
      { x: 0, y: from - half, w: x + line, h: line },
      { x, y: Math.min(from, to) - half, w: line, h: Math.abs(to - from) + line },
      ...(way.by === "left" && way.stop ? [] : [{ x, y: to - half, w: wide.left - x, h: line }]),
      ...(turns ? [node(x + half, to)] : []),
    ];
  }
  if (side !== way.by) return [];
  const y = side === "top" ? laneAt(wide.top) : mirrored(wide.bottom, laneAt(wide.bottom));
  const out = side === "top" ? { y, h: wide.top - y } : { y: 0, h: y + line };
  return [
    { x: 0, y, w: way.at + line, h: line },
    ...(way.stop ? [] : [{ x: way.at, w: line, ...out }]),
    node(way.at + half, y + half),
  ];
}

/**
 * The brackets' part in one gutter, around a pane that has the whole room: a leg at each corner, and
 * the line over its top.
 * @param {"left" | "top" | "right" | "bottom"} side @param {Gutters} wide @param {Size} size
 * @returns {Box[]}
 */
export function bracketIn(side, wide, size) {
  const { line, leg } = CABLE;
  const left = bracketAt(wide.left), top = bracketAt(wide.top);
  const right = mirrored(wide.right, bracketAt(wide.right)), bottom = mirrored(wide.bottom, bracketAt(wide.bottom));
  if (side === "top") return [{ x: 0, y: top, w: size.w, h: line }];
  if (side === "bottom") {
    // What a leg has left once past the corner, drawn by the gutter beside it.
    const first = leg - (wide.left - left), last = leg - (right + line);
    return [{ x: 0, y: bottom, w: first, h: line }, { x: size.w - last, y: bottom, w: last, h: line }];
  }
  const foot = wide.top + size.h + bottom;
  const x = side === "left" ? left : right;
  const over = side === "left" ? { x: left, w: wide.left - left } : { x: 0, w: right + line };
  return [
    { x, y: top, w: line, h: leg }, { ...over, y: top, h: line },
    { x, y: foot + line - leg, w: line, h: leg }, { ...over, y: foot, h: line },
  ];
}
