// kumi: which panel each half of the side panel shows, as values (tests/panel-halves.test.mjs runs this in node):
// read from the layout, kept per space, and turned into Herdr's layout commands. The layout's stacks say where a
// panel lives; the settings' `half` only says where kumi-tabs' composition puts it (panel-layout.js).
import { HALF_ROOMS, HALF_STACKS, extName } from "./panel-settings.js";

/**
 * @typedef {import("./panel-settings.js").PanelHalf} PanelHalf
 * @typedef {{ upper: string | null, lower: string | null }} PanelPair the panel shown in each half, null: closed
 * @typedef {Map<string, PanelHalf>} PanelHomes
 */

/** @type {PanelHalf[]} */
export const HALVES = ["upper", "lower"];
/** The shares both halves start with, as in the layout. */
export const HALF_WEIGHTS = Object.freeze({ upper: 55, lower: 45 });

export const sameHomes = (/** @type {PanelHomes} */ a, /** @type {PanelHomes} */ b) => a.size === b.size && [...b].every(([id, half]) => a.get(id) === half);
export const otherHalf = (/** @type {PanelHalf} */ half) => (half === "lower" ? "upper" : "lower");
export const samePair = (a, b) => a.upper === b.upper && a.lower === b.lower;
export const isClosed = (/** @type {PanelPair} */ pair) => pair.upper === null && pair.lower === null;
/** @returns {PanelPair} */
export const closedPair = () => ({ upper: null, lower: null });

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** The side panel of a layout: its column, its stacks (`lower` null in a layout from before the split), what is
 *  hidden for each half (`rooms`), and the stacks as one node, to look a block up in both. */
export function panelNodes(root) {
  const panel = find(root, "panel");
  const upper = find(panel, HALF_STACKS.upper), lower = find(panel, HALF_STACKS.lower);
  const rooms = { upper: find(panel, HALF_ROOMS.upper) ?? upper, lower };
  return { panel, upper, lower, rooms, body: upper && { children: lower ? [upper, lower] : [upper] } };
}

/** The half each panel's block is in. @returns {PanelHomes} */
export function panelHomes({ upper, lower }) {
  const homes = new Map();
  for (const child of upper?.children ?? []) homes.set(child.id, "upper");
  for (const child of lower?.children ?? []) homes.set(child.id, "lower");
  return homes;
}

// The panels a stack can show: panel-layout.js hides a builtin whose mod is missing, and an external until it opens.
const usable = stack => (stack?.children ?? []).filter(child => !child.hidden || extName(child.id) !== null);

// An `active` that names no child: Herdr shows the first one.
function shownIn(stack, room) {
  if (!stack || stack.hidden || room.hidden) return null;
  const children = usable(stack);
  if (children.some(child => child.id === stack.active)) return stack.active;
  return children[0]?.id ?? null;
}

/** @returns {PanelPair} */
export function shownPair({ panel, upper, lower, rooms }) {
  if (!panel || panel.hidden) return closedPair();
  return { upper: shownIn(upper, rooms.upper), lower: shownIn(lower, rooms.lower) };
}

/**
 * Each panel in the half it lives in now; of two for the same half, the upper one's keeps it.
 * @param {PanelPair} pair @param {PanelHomes} homes
 * @param {boolean} [keepAbsent] keep a panel the layout doesn't hold where it was, else it is left out
 * @returns {PanelPair}
 */
export function placePair(pair, homes, keepAbsent = false) {
  const placed = closedPair();
  for (const half of HALVES) {
    if (pair[half] === null) continue;
    const home = homes.get(pair[half]) ?? (keepAbsent ? half : null);
    if (home) placed[home] ??= pair[half];
  }
  return placed;
}

/** The pair with a panel shown in its own half, or that half closed when it already was. */
export function togglePair(pair, homes, id) {
  const home = homes.get(id);
  if (!home) return pair;
  return { ...pair, [home]: pair[home] === id ? null : id };
}

/**
 * A space's saved choice: a panel's id or null (all that was saved before the split, and still what a space with
 * nothing in its lower half saves), or a pair. Undefined when nothing valid was saved.
 * @param {unknown} saved @returns {PanelPair | undefined}
 */
export function savedPair(saved) {
  if (saved === null) return closedPair();
  if (typeof saved === "string") return { upper: saved, lower: null };
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return undefined;
  const { upper, lower } = /** @type {Record<string, unknown>} */ (saved);
  const id = value => (typeof value === "string" ? value : null);
  return { upper: id(upper), lower: id(lower) };
}

/** What savedPair() reads. @param {PanelPair} pair */
export function pairToSave({ upper, lower }) {
  return lower === null ? upper : { upper, lower };
}

/**
 * What to save of the halves shown now. One that shows a panel without a button (Search by its key), or is closed
 * while its saved panel has none, keeps its saved choice: it comes back with the button.
 * @param {PanelPair} now @param {PanelPair | undefined} saved @param {string[]} available the panels with a button
 * @returns {PanelPair | null} null: nothing to save
 */
export function pairToKeep(now, saved, available) {
  if (saved === undefined) return HALVES.some(half => now[half] !== null && !available.includes(now[half])) ? null : now;
  const keep = closedPair();
  for (const half of HALVES) {
    const shown = now[half], before = saved[half];
    if (shown !== null) keep[half] = available.includes(shown) ? shown : before;
    else if (before !== null && !available.includes(before)) keep[half] = before;
  }
  return keep;
}

/** A panel button's tooltip: its half once one panel lives in the lower one, and how to move it.
 *  @param {{ label: string, half: PanelHalf, movable: boolean }} panel @param {boolean} spread */
export function panelTip({ label, half, movable }, spread) {
  const name = spread ? `${label} · ${half} half` : label;
  return movable ? `${name}\nRight-click or Shift-click to move` : name;
}

const command = (name, args) => ({ name, args });

// An outside mod opens the side panel by its name, `panel`, and picks in `panel-body` (back-and-forward): closed,
// the column is left with the upper half alone, the lower one when there is no panel above.
export function atRest({ upper, lower, rooms }) {
  if (!lower) return [];
  const [shown, other] = usable(upper).length ? [rooms.upper, rooms.lower] : [rooms.lower, rooms.upper];
  return [
    ...(shown.hidden ? [command("layout.show", { id: shown.id })] : []),
    ...(other.hidden ? [] : [command("layout.hide", { id: other.id })]),
  ];
}

/** Whether the open side panel keeps room for a half that shows nothing. */
export function hasEmptyRoom(nodes) {
  if (!nodes.panel || nodes.panel.hidden) return false;
  const pair = shownPair(nodes);
  return isClosed(pair) || HALVES.some(half => nodes[half] && !nodes.rooms[half].hidden && pair[half] === null);
}

/**
 * The layout commands that show exactly `want`: a half that isn't wanted is hidden before the column shows.
 * @param {ReturnType<typeof panelNodes>} nodes @param {PanelPair} want
 */
export function pairCommands(nodes, want) {
  const show = id => command("layout.show", { id });
  const wanted = HALVES.filter(half => nodes[half] && want[half] !== null);
  if (!wanted.length) return [command("layout.hide", { id: "panel" }), ...atRest(nodes)];

  const commands = [];
  for (const half of wanted) {
    const child = want[half];
    // A generated external block starts hidden in the layout file: shown too, before it is selected.
    if (extName(child)) commands.push(show(child));
    commands.push(command("layout.select", { stack: nodes[half].id, child }));
    for (const node of new Set([nodes[half], nodes.rooms[half]])) if (node.hidden) commands.push(show(node.id));
  }
  for (const half of HALVES) {
    const room = nodes.rooms[half];
    if (room && !room.hidden && !wanted.includes(half)) commands.push(command("layout.hide", { id: room.id }));
  }
  return [...commands, show("panel")];
}
