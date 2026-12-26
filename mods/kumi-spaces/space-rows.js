// kumi: what the Spaces list shows, apart from how it is drawn: what stands between two spaces and which
// are out of view, the wires of each pane's row, a folded space's summary, what goes beside its name. Pure, so tests/space-rows.test.mjs runs it.
import { rank } from "./space-text.js";

/** A stretch of a wire, as draw.js's `wire()` takes it. @typedef {import("./draw.js").Line} Line */
/**
 * @typedef {object} Wires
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

/** What a child of the list is: a space that lists its panes, one that is its row alone, or null (a machine's row). @typedef {"open" | "line" | null} Kind */

/**
 * What stands above each child of the list: more around a space that lists its panes, so that it
 * reads as a block; the others stay close.
 * @param {Kind[]} kinds @param {{ open: number, line: number, other: number }} between sizes()'s
 */
export function spacing(kinds, between) {
  return kinds.map((kind, i) => {
    const above = kinds[i - 1];
    if (i === 0) return 0;
    if (!kind || !above) return between.other;
    return kind === "open" || above === "open" ? between.open : between.line;
  });
}

/** A space's place in the list: the child it is, and from where to where it goes. @typedef {{ at: number, top: number, bottom: number }} Span */

/** How many spaces are wholly above and below the part of the list on show. @param {Span[]} spans @param {number} scrolled @param {number} view its height */
export function outOfView(spans, scrolled, view) {
  if (!(view > 0)) return { up: 0, down: 0 };
  return { up: spans.filter(x => x.bottom <= scrolled).length, down: spans.filter(x => x.top >= scrolled + view).length };
}

/**
 * The child to scroll to for the spaces out of view on one side: the farthest that still leaves the
 * nearest of them whole; -1 without any. A space higher than the list isn't wholly shown: Herdr brings
 * its nearest edge, and the next click counts from there.
 * @param {Span[]} spans @param {number} scrolled @param {number} view @param {boolean} below
 */
export function pageOf(spans, scrolled, view, below) {
  const out = spans.filter(x => (below ? x.top >= scrolled + view : x.bottom <= scrolled));
  if (out.length === 0) return -1;
  const near = below ? out[0] : out[out.length - 1];
  const fit = out.filter(x => (below ? x.bottom - near.top : near.bottom - x.top) <= view);
  return ((below ? fit[fit.length - 1] : fit[0]) ?? near).at;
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

/**
 * What a space's header says of its place, `beside` its name or on a line `under` it. A repo: its name
 * and branch (`git`, space-text.js's gitWhere(), which leaves out what is said elsewhere); a plain
 * folder: its path. With `below`, a repo has its folder beside the name and its branch under it; only a
 * branch is worth a line, not a repo's name alone.
 * @param {{ repo: boolean, git: string | null, folder: string | null, branch: boolean }} at `branch`: `git` says one
 * @param {{ below?: boolean, byFolder?: boolean }} [o] `below`: a branch goes under the name; `byFolder`: a repo says its folder instead
 * @returns {{ beside: string | null, under: string | null }}
 */
export function headPlace({ repo, git, folder, branch }, { below = false, byFolder = false } = {}) {
  if (!repo || byFolder) return { beside: folder, under: null };
  if (!below) return { beside: git, under: null };
  return { beside: folder, under: branch ? git : null };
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
 * not at all, then its place, cut down to a few letters but no further. `whole`: the place takes only
 * what the whole name leaves, and a few letters more, or a path would say too little.
 * @param {{ text: number, mono: number }} s sizes()
 * @param {number} room the pixels the three share, `gap` between them
 * @param {{ name: string, place?: string | null, changes?: string | null, whole?: boolean }} o @param {number} gap
 */
export function headFit(s, room, { name, place, changes, whole = false }, gap) {
  const full = wide(name, s.text), kept = Math.min(full, 0.6 * room);
  let left = room - kept;
  const taken = changes ? wide(changes, s.mono) + gap : 0;
  const shown = taken > 0 && left >= taken;
  if (shown) left -= taken;
  if (whole) left -= full - kept;
  return { changes: shown, place: Boolean(place) && left - gap >= Math.min(wide(place, s.mono), wide(whole ? "1234567" : "12345", s.mono)) };
}

// A letter of the list's title: bold capitals, wider than most fonts'.
const CAPITAL = 0.68;

/**
 * What the list's title keeps in a narrow sidebar, where its buttons always stay: the number of spaces
 * goes first, then the counters of those out of view become one, then none.
 * @param {ReturnType<typeof import("./eva.js").sizes>} s @param {number} width the block's
 * @param {{ title: string, kanji: number, count: string, up: number, down: number, buttons: number }} o
 *   `kanji`: how many characters its Japanese has, 0 while off; `buttons`: how many it has
 * @returns {{ count: boolean, counters: "each" | "one" | "none" }}
 */
export function titleFit(s, width, { title, kanji, count, up, down, buttons }) {
  const gap = s.compact ? 6 : 8;
  // eva.js's secHead(): its insets, its heading, the room between, the buttons.
  const heading = kanji > 0 ? kanji * s.kanji * 0.67 + gap + title.length * s.label * CAPITAL : title.length * (s.label + 3) * CAPITAL;
  const room = width - (s.pad * 2 - 4) - heading - gap * 2 - buttons * (s.compact ? 18 : 22);
  const counter = (/** @type {number} */ n) => (n > 0 ? wide(`${n}  `, s.mono) + COUNTER * 2 + gap : 0);
  const each = counter(up) + counter(down);
  if (room >= each + wide(count, s.mono) + gap) return { count: true, counters: "each" };
  if (room >= each) return { count: false, counters: "each" };
  return { count: false, counters: room >= counter(up + down) ? "one" : "none" };
}

/** The inset of a counter in the list's title. */
export const COUNTER = 4;
