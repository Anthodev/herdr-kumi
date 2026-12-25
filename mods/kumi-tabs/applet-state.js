// kumi: the applets' rules, as values (tests/applets.test.mjs runs this in node): the size of a window, its corner
// mark's place, which windows are open and which must close.

/** @typedef {import("./panel-settings.js").PanelEntry} PanelEntry */
/** @typedef {{ width: number, height: number }} Size */

/** An applet's window when its mod declares no size: a share of Herdr's. */
const DEFAULT_SIZE = Object.freeze({ width: 0.6, height: 0.75 });
/** Under this, in px, a declared length is a mistake (a share written 1.2, a size of 2 by 3). */
const LEAST = Object.freeze({ width: 240, height: 160 });
/** What stays of Herdr's window around the largest applet, both sides together. */
const MARGIN = 32;

/** A length in px, up to 1 a share of `room` (Herdr's own rule); a share of an unknown room can't be told. */
const inPx = (length, room) => (length > 1 ? length : length * (room ?? Infinity));

/** One length kept as declared while it fits `room`; the default for one too small to use, unless that is smaller still. */
function fitted(declared, fallback, least, room) {
  const usable = inPx(declared, room) >= Math.min(least, inPx(fallback, room));
  const want = usable ? declared : fallback;
  if (room === undefined || !(room > MARGIN)) return want;
  const most = Math.floor(room - MARGIN);
  return inPx(want, room) > most ? most : want;
}

/**
 * The window's size, as openOverlay() takes it. A height in px is the mod's own: the bar goes on top of it.
 * @param {import("./panel-settings.js").OverlaySize | null} declared @param {number} bar the title bar's height
 * @param {Size | undefined} view Herdr's window, in the mods' pixels
 * @returns {Size}
 */
export function appletSize(declared, bar, view) {
  const width = declared?.width ?? DEFAULT_SIZE.width, height = declared?.height ?? DEFAULT_SIZE.height;
  return {
    width: fitted(width, DEFAULT_SIZE.width, LEAST.width, view?.width),
    height: fitted(height > 1 ? height + bar : height, DEFAULT_SIZE.height, LEAST.height + bar, view?.height),
  };
}

/** The side of the corner mark on an applet's button. */
export const MARK = 5;
/** A button's icon at most: a panel without one shows its initial in a box of 16. */
const ICON = 16;

/**
 * How far from the button's corner its mark stays: clear of the icon in the middle of a small cell, and of the label
 * when there is one, whose padding is then the room.
 * @param {number} cell @param {number} height @param {number | null} padding a labelled button's, else null
 */
export function markInset(cell, height, padding) {
  const room = padding === null ? (Math.max(cell, height) - ICON) / 2 : padding;
  const most = cell < 26 && padding === null ? 2 : 4;
  return Math.max(1, Math.min(most, room - MARK));
}

/**
 * The applets' windows on screen. Each window's own title bar adds itself and leaves when it closes, however that
 * happens, so nothing is written down that could outlive a window.
 */
export class OpenApplets {
  /** @type {Map<string, string>} the panel each window shows, by overlay id */
  #windows = new Map();
  /** @type {Map<string, unknown>} the read of mods/ that first missed a window's mod, by overlay id */
  #missed = new Map();
  /** @type {(() => void)[]} */
  #waiting = [];

  /** @param {string} overlay @param {string} id */
  add(overlay, id) {
    this.#windows.set(overlay, id);
    this.#changed();
  }

  /** @param {string} overlay */
  remove(overlay) {
    this.#missed.delete(overlay);
    if (this.#windows.delete(overlay)) this.#changed();
  }

  /** The panel's window, null: closed. The last one, when a window replaces another. @param {string} id */
  windowOf(id) {
    return [...this.#windows].filter(([, panel]) => panel === id).at(-1)?.[0] ?? null;
  }

  /** Every window, by overlay id. @returns {string[]} */
  all() {
    return [...this.#windows.keys()];
  }

  /**
   * The windows whose panel isn't an applet with a button any more: at once when a person chose so, at the second read
   * of mods/ in a row that misses the mod, as one read can fall in the middle of its update.
   * @param {PanelEntry[]} entries @param {unknown} read the catalog `entries` come from, a new one at each read
   * @returns {string[]}
   */
  strays(entries, read) {
    if (!this.#windows.size) return [];
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    return [...this.#windows].filter(([overlay, id]) => {
      const entry = byId.get(id);
      if (!entry?.enabled || entry.opens !== "applet") return true;
      if (isApplet(entry)) {
        this.#missed.delete(overlay);
        return false;
      }
      if (!this.#missed.has(overlay)) this.#missed.set(overlay, read);
      return this.#missed.get(overlay) !== read;
    }).map(([overlay]) => overlay);
  }

  /** Resolves at the next window opened or closed. @returns {Promise<void>} */
  change() {
    return new Promise(resolve => { this.#waiting.push(resolve); });
  }

  #changed() {
    for (const resolve of this.#waiting.splice(0)) resolve();
  }
}

/** Whether a panel's button opens an applet. @param {PanelEntry} entry */
export function isApplet({ enabled, installed, eligible, opens }) {
  return opens === "applet" && enabled && installed && eligible;
}

/** The button's tooltip. @param {string} label @param {boolean} open */
export function appletTip(label, open) {
  return `${label}\n${open ? "Click to close its applet" : "Opens as an applet, above the space"}`;
}
