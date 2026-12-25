// kumi: the side panel's two halves at work: opens, closes and moves panels, and remembers each space's pair.
import { checking, layout, notify, run, setShared, shared } from "herdr";
import {
  HALF_WEIGHTS, HALVES, atRest, closedPair, hasEmptyRoom, isClosed, otherHalf, pairCommands, pairToKeep, pairToSave, panelHomes,
  panelNodes, placePair, sameHomes, samePair, savedPair, shownPair,
} from "./panel-halves.js";
import { HALF_ROOMS, PANEL_SETTINGS_KEY, panelEntries, withPanelHalves } from "./panel-settings.js";
import { panelCatalog, syncPanelsNow } from "./panel-sync.js";
import { panelBecameUnavailable } from "./panel-toolbar.js";

/** @typedef {import("./panel-halves.js").PanelPair} PanelPair */
/** @typedef {import("./panel-halves.js").PanelHalf} PanelHalf */
/** @typedef {{ id: string } | undefined} Space */

const STORE = "panels";
// back-and-forward puts a step's panel back 300 ms after its space switch: until this ends, a restore doesn't
// record the state it is replacing.
const PENDING_MS = 1000;
// Longer than writing the layouts (panel-layout.js retries a conflicting write) and Herdr's reload of the file.
const MOVE_MS = 4000;

// A panel's home is what the settings say; the layout file follows a moment later (panel-sync.js), and only then can
// the panel be selected in its new stack. What waits for it is shared by every copy of the mod: a popup asks, the tab
// bar does the rest (a popup's tasks stop when it closes).
/** The panels to open once they are in their new half, and the space that asked. @type {{ space: string, id: string, half: PanelHalf }[]} */
let opens = [];
/** Homes changed and the layouts may not follow yet: until when that is normal, and whether they were asked to. @type {{ until: number, asked: boolean } | null} */
let moving = null;
/** The homes last seen in the settings, undefined before the first look: only a change is waited for. @type {string | undefined} */
let homesSeen = undefined;
/** What the halves showed before the layout passed through homes nobody wants any more (a move taken back). @type {PanelPair | null} */
let held = null;
/** The panels with a button, as the tab bar last drew them. @type {string[]} */
let buttons = [];

function savedPanels() {
  try {
    const panels = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    if (panels && typeof panels === "object" && !Array.isArray(panels)) return panels;
  } catch {}
  return {};
}

/** An applet isn't a panel any more: a space forgets the one it remembered. @param {string} space */
function savedOf(space) {
  const saved = savedPair(savedPanels()[space]);
  if (!saved || isClosed(saved)) return saved;
  const applets = new Set(entries().filter(entry => entry.opens === "applet").map(entry => entry.id));
  return { upper: applets.has(saved.upper) ? null : saved.upper, lower: applets.has(saved.lower) ? null : saved.lower };
}

/** @param {string} space @param {PanelPair} pair */
function savePair(space, pair) {
  const panels = savedPanels(), value = pairToSave(pair);
  if (checking() || JSON.stringify(panels[space]) === JSON.stringify(value)) return;
  localStorage.setItem(STORE, JSON.stringify({ ...panels, [space]: value }));
}

/** What a space chose, saved without the panels that have no button (pairToKeep). @param {string} space @param {PanelPair} want */
function saveChoice(space, want) {
  const saved = placePair(savedOf(space) ?? closedPair(), panelHomes(panelNodes(layout())), true);
  savePair(space, pairToKeep(want, saved, buttons) ?? want);
}

const entries = () => panelEntries(shared(PANEL_SETTINGS_KEY), panelCatalog());

/** A panel's home as last asked for, whether the layout follows yet or not. @param {string} id @returns {PanelHalf} */
export function homeOf(id) {
  return entries().find(entry => entry.id === id)?.half ?? panelHomes(panelNodes(layout())).get(id) ?? "upper";
}

/** The pair shown, or the one being put back while a move is taken back. @returns {PanelPair} */
export const shownNow = nodes => held ?? shownPair(nodes);

/** Whether a panel of the layout isn't in its home. One whose mod is missing stays where it is (panel-layout.js). */
function astray(homes) {
  return entries().some(({ id, half, installed }) => installed && homes.has(id) && homes.get(id) !== half);
}

/** Gives panels another home. @param {Record<string, PanelHalf>} halves */
function movePanels(halves) {
  if (checking()) return;
  moving = { until: Date.now() + MOVE_MS, asked: false };
  if (Object.entries(halves).every(([id, half]) => homeOf(id) === half)) return;
  setShared(PANEL_SETTINGS_KEY, withPanelHalves(shared(PANEL_SETTINGS_KEY), panelCatalog(), halves));
}

/**
 * Has the layouts written once homes changed, here or in the Panels dialog, and says so once when they don't follow.
 * Called on each draw of a tab bar and at each of its ticks. @param {import("gpui-kit").Context | import("gpui-kit").AsyncContext} cx
 */
export function followSettings(cx) {
  if (checking()) return;
  const homes = entries().filter(entry => entry.half === "lower").map(entry => entry.id).sort().join();
  const changed = homesSeen !== undefined && homes !== homesSeen;
  homesSeen = homes;
  if (changed && moving?.asked !== false) moving = { until: Date.now() + MOVE_MS, asked: false };
  if (!moving) return;
  if (!moving.asked) {
    moving.asked = true;
    cx.timer.after(0, syncPanelsNow);
    return;
  }
  if (Date.now() < moving.until) return;
  moving = null;
  cx.timer.after(0, cx => {
    cx.notify();
    // A write that takes longer still counts: what waits in `opens` opens then.
    if (astray(panelHomes(panelNodes(layout())))) notify({
      title: "Kumi: the panel hasn't moved yet",
      body: "The installed layout doesn't follow the Panels choice. If it was edited, run Kumi: Repair layouts from the palette.",
      level: "warning",
    });
  });
}

/** Back to the halves' first shares. */
export function resetSplit() {
  if (checking()) return;
  for (const half of HALVES) run("layout.resize", { id: HALF_ROOMS[half], weight: HALF_WEIGHTS[half] });
}

/** Each of the two shown panels takes the other's half. */
export function swapHalves() {
  const { upper, lower } = shownNow(panelNodes(layout()));
  if (upper !== null && lower !== null) movePanels({ [upper]: otherHalf(homeOf(upper)), [lower]: otherHalf(homeOf(lower)) });
}

export class SplitPanel {
  /** @type {PanelPair | null} what the last draw saw */
  pair = null;
  /** @type {{ want: PanelPair } | null} */
  pending = null;
  /** @type {string | undefined} */
  space = undefined;
  /** @type {string[] | undefined} */
  available = undefined;
  /** @type {import("./panel-halves.js").PanelHomes | null} */
  homes = null;

  /** @param {PanelPair} want */
  show(want, cx) {
    if (checking()) return;
    const pending = { want };
    this.pending = pending;
    // The commands and a reset can both land before the next paint.
    cx.timer.after(PENDING_MS, cx => {
      if (this.pending !== pending) return;
      this.pending = null;
      cx.notify();
    });
    for (const { name, args } of pairCommands(panelNodes(layout()), want)) run(name, args);
  }

  /** @param {Space} space @param {PanelPair} want */
  choose(space, want, cx) {
    if (space) saveChoice(space.id, want);
    // A choice made while a move is held replaces what the hold would put back.
    if (held) held = want;
    this.show(want, cx);
  }

  /** Opens a panel in a half, which becomes its home. @param {Space} space @param {string} id @param {PanelHalf} half */
  openIn(space, id, half, cx) {
    const nodes = panelNodes(layout()), there = panelHomes(nodes).get(id) === half;
    opens = opens.filter(open => open.id !== id);
    if (there && homeOf(id) === half) {
      this.choose(space, { ...shownNow(nodes), [half]: id }, cx);
      return;
    }
    if (space) opens.push({ space: space.id, id, half });
    movePanels({ [id]: half });
  }

  /** @param {Space} space @param {string} id */
  openInOther(space, id, cx) {
    this.openIn(space, id, otherHalf(homeOf(id)), cx);
  }

  /**
   * Homes nobody asks for any more, passing through the layout (a move taken back while it was being written): nothing
   * is shown or recorded from them. The first pair seen before is put back when they are gone. Another space doesn't wait.
   * @param {{ id: string }} space @param {import("./panel-halves.js").PanelHomes} homes
   */
  holds(space, homes) {
    const passing = Boolean(space.id === this.space && moving && this.homes && !sameHomes(this.homes, homes) && astray(homes));
    if (passing) held ??= this.pending?.want ?? this.pair;
    return passing;
  }

  /** What to show once panels changed stacks (a move, the Panels dialog, an external added or gone), else null: a
   *  shown panel stays shown, in its new half, and the half it left closes. */
  followMove(now, homes) {
    const last = this.homes, back = held;
    this.homes = homes;
    held = null;
    if (!last || (!back && sameHomes(last, homes))) return null;
    const before = back ?? this.pending?.want ?? this.pair ?? now, want = placePair(before, homes);
    // The panel that moved takes its new half, whatever was there.
    for (const id of [before.upper, before.lower]) {
      const home = homes.get(id);
      if (home && last.has(id) && last.get(id) !== home) want[home] = id;
    }
    return want;
  }

  /** The panels that reached the half they were to open in: this space's, by half; another space's join its saved pair. */
  arrived(space, homes, available) {
    const here = {}, waiting = [];
    for (const open of opens) {
      const { id, half } = open;
      if (homeOf(id) !== half) continue;
      if (homes.get(id) !== half) waiting.push(open);
      else if (!available.includes(id)) continue;
      else if (open.space === space.id) here[half] = id;
      else savePair(open.space, { ...placePair(savedOf(open.space) ?? closedPair(), homes, true), [half]: id });
    }
    opens = waiting;
    return here;
  }

  /**
   * On each draw. The first space follows the saved layout clicks; only a space switch restores a pair from the
   * mod's own store. Unchecking a shown panel closes its half once; the user can still open Search by command
   * without its button.
   * @param {Space} space @param {ReturnType<typeof panelNodes>} nodes
   * @param {string[]} available the panels with a button
   */
  sync(space, nodes, available, cx) {
    followSettings(cx);
    if (!space || !nodes.panel) return;
    const homes = panelHomes(nodes);
    if (this.holds(space, homes)) return;
    buttons = available;
    const now = shownPair(nodes), opened = this.arrived(space, homes, available);
    const want = this.wanted(space, nodes, { homes, now, available, opened });
    this.pair = now;
    this.available = available;
    if (want) {
      if (Object.keys(opened).length) this.choose(space, want, cx);
      else this.show(want, cx);
      return;
    }
    if (this.pending && !samePair(this.pending.want, now)) return;
    this.pending = null;
    const saved = savedOf(space.id);
    const keep = pairToKeep(now, saved && placePair(saved, homes, true), available);
    if (keep) savePair(space.id, keep);
  }

  /** The space's saved pair on a switch to it, else null. @returns {PanelPair | null} */
  restored(space, homes, available) {
    if (space.id === this.space) return null;
    const switching = this.space !== undefined;
    this.space = space.id;
    this.pending = null;
    if (!switching) return null;
    const saved = placePair(savedOf(space.id) ?? closedPair(), homes);
    for (const half of HALVES) if (!available.includes(saved[half])) saved[half] = null;
    return saved;
  }

  /** The pair to show instead of the one on screen, or null. @returns {PanelPair | null} */
  wanted(space, nodes, { homes, now, available, opened }) {
    const followed = this.followMove(now, homes);
    const kept = id => (id !== null && panelBecameUnavailable(this.available, available, id) ? null : id);
    const { upper, lower } = this.restored(space, homes, available) ?? followed ?? now;
    const want = { upper: kept(upper), lower: kept(lower), ...opened };
    if (!samePair(want, now)) return want;
    // Never an empty half (its last panel's mod went), nor an empty column (an outside mod showed it). Closed, by
    // Search's shortcut too, the column is left as atRest() wants it.
    const untidy = nodes.panel.hidden ? atRest(nodes).length > 0 : hasEmptyRoom(nodes);
    return !this.pending && untidy ? now : null;
  }
}
