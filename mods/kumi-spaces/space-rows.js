// kumi: what a space's block shows, apart from how it is drawn: the wires of each pane's row, a
// folded space's summary, what fits beside its name. Pure, so tests/space-rows.test.mjs runs it.
import { rank } from "./space-text.js";

/** A stretch of a wire, as draw.js's `wire()` takes it. @typedef {import("./draw.js").Line} Line */
/**
 * @typedef {object} Wires
 * @property {boolean} gap another tab's panes stand above: `tabGap()` before this row
 * @property {boolean} first @property {Line} up @property {Line} down @property {Line} into
 * @property {Line} next @property {boolean} front
 * @property {{ bus: Line, split: Line }} subs what passes by this pane's sub-agents
 */

/** @param {boolean} there @param {boolean} lit @returns {Line} */
const line = (there, lit) => {
  if (!there) return 0;
  return lit ? 2 : 1;
};

/**
 * The wires of a space's panes: one node per tab on the main bus, the tab's other panes on a
 * second line. The circuit in the accent goes from the space's badge to the front pane.
 * @param {{ tab: { id: string } }[]} rows the panes listed, a tab's together, in Herdr's order
 * @param {number} front the front pane's place among them, -1 when it isn't there
 * @returns {Wires[]}
 */
export function wiring(rows, front) {
  const tabs = [...new Set(rows.map(r => r.tab.id))];
  const tabAt = rows.map(r => tabs.indexOf(r.tab.id));
  const frontTab = front < 0 ? -1 : tabAt[front];
  return rows.map((_, i) => {
    const tab = tabAt[i], first = tab !== tabAt[i - 1], more = tab === tabAt[i + 1];
    // Below this tab's node, the main bus serves the tabs that follow; beside its other panes too.
    const bus = line(tab < tabs.length - 1, tab < frontTab);
    const next = line(more, tab === frontTab && i < front);
    return {
      gap: first && i > 0,
      first,
      up: first ? line(true, tab <= frontTab) : bus,
      down: first ? bus : 0,
      into: line(!first, tab === frontTab && i <= front),
      next,
      front: i === front,
      subs: { bus, split: next },
    };
  });
}

const NODES = 3;

/**
 * A folded space: its most urgent agents (three at most), how many other panes it has, and its
 * worst state, null when its agents all rest.
 * @param {(string | null)[]} statuses its agents' @param {number} panes how many panes it lists
 */
export function foldedSpace(statuses, panes) {
  const order = statuses.map(st => st ?? "idle").sort((a, b) => rank(b) - rank(a));
  const nodes = order.slice(0, NODES);
  return { nodes, rest: Math.max(0, panes - nodes.length), worst: rank(order[0]) > 0 ? order[0] : null };
}

/**
 * Where an agent works (agent-where.js's `text`, "tree · branch"), in two parts.
 * @param {string} text
 */
export function whereParts(text) {
  const at = text.lastIndexOf(" · ");
  return at < 0 ? { branch: text, tree: null } : { branch: text.slice(at + 3), tree: text.slice(0, at) };
}

/** What stands in front of a sub-agent's row, from subTree()'s lines: how deep it is, whether it is its parent's last, and at which depths a line of its elders passes by. @param {string[]} lines */
export function subLines(lines) {
  return { depth: lines.length, last: lines.at(-1) === "└", passing: lines.slice(0, -1).map(l => l === "│") };
}

// Wider than most fonts' letters: what is estimated to fit does.
const LETTER = 0.62;
const wide = (/** @type {string} */ text, /** @type {number} */ size) => [...text].length * size * LETTER;

/**
 * What fits beside a space's name, which goes first (up to 60% of the room): its changes whole or
 * not at all, then its place, cut down to a few letters but no further.
 * @param {{ text: number, mono: number }} s sizes()
 * @param {number} room the pixels the three share, `gap` between them
 * @param {{ name: string, place?: string | null, changes?: string | null }} o @param {number} gap
 */
export function headFit(s, room, { name, place, changes }, gap) {
  let left = room - Math.min(wide(name, s.text), 0.6 * room);
  const taken = changes ? wide(changes, s.mono) + gap : 0;
  const shown = taken > 0 && left >= taken;
  if (shown) left -= taken;
  return { changes: shown, place: Boolean(place) && left - gap >= Math.min(wide(place, s.mono), wide("12345", s.mono)) };
}
