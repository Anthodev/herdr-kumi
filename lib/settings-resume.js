// kumi: source for what a theme pick leaves to do after a layout switch. Edit here, then run
// scripts/sync-eva.sh.
//
// Glass is a layout of its own (herdr-kumi-glass): switching it on or off runs layout.switch, which
// closes the settings window and stops its tasks before the themes are applied. What is left is
// written to a shared value first, and the first Kumi mod to start in the new layout does it:
// `resumeSettings(cx)`, called from init by kumi-side's top bar and by kumi-tabs, always on screen.
import { appHome, checking, layout, readTextFile, run, setShared, shared, writeTextFile } from "herdr";
import { openSettingsWindow, sizes, sizesOf } from "./eva.js";

/** @typedef {import("gpui-kit").Context | import("gpui-kit").AsyncContext} Cx */

export const SETTINGS_RESUME_KEY = "kumi.settingsResume";
/** What is older was left by a switch that never came: a Herdr closed meanwhile, a refused layout. */
export const RESUME_MS = 10000;
const POLL_MS = 100;
// The layout switched to is in `layout()` a moment after its mods start.
const SETTLE_MS = 300;

/**
 * `layout`: the one switched to; `tab`: the window's; `themes`: to give to app.theme, in order;
 * `appearance`: for settings.json, null to leave it as it is; `at`: when, in epoch milliseconds.
 * @typedef {{ layout: string, tab: string, themes: string[], appearance: "light" | "dark" | null, at: number }} SettingsLeft
 */

/** The shared value when it is still worth doing at `now`, else null. @param {unknown} raw @param {number} now @returns {SettingsLeft | null} */
export function settingsLeft(raw, now) {
  const value = /** @type {any} */ (raw);
  if (!value || typeof value !== "object" || typeof value.layout !== "string" || typeof value.at !== "number") return null;
  if (now < value.at || now - value.at > RESUME_MS) return null;
  const { appearance } = value;
  return {
    layout: value.layout, at: value.at, tab: typeof value.tab === "string" ? value.tab : "appearance",
    themes: Array.isArray(value.themes) ? value.themes.filter((/** @type {unknown} */ name) => typeof name === "string") : [],
    appearance: appearance === "light" || appearance === "dark" ? appearance : null,
  };
}

/** A JSON object from text; null when it isn't one (a file being written, a hand edit gone wrong). @param {string} text */
export function parseObject(text) {
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

export const settingsPath = () => `${appHome()}/settings.json`;

/** Rewrites settings.json through `mutate` (false: leave it), read again if it changed meanwhile. @param {(data: Record<string, any>) => unknown} mutate */
export async function editSettings(mutate) {
  const path = settingsPath();
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = await readTextFile(path);
    const data = text ? parseObject(text) : {};
    if (!data || mutate(data) === false) return;
    try {
      await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`, text);
      return;
    } catch { /* written meanwhile: read it again */ }
  }
}

/** settings.json's `appearance`; null: the system's. @param {"light" | "dark" | null} value */
export function saveAppearance(value) {
  return editSettings(data => {
    if (value === null ? !("appearance" in data) : data.appearance === value) return false;
    if (value === null) delete data.appearance;
    else data.appearance = value;
    return true;
  });
}

/** @param {string[]} names */
export function applyThemes(names) {
  for (const name of names) run("app.theme", { name });
}

/** @param {any} node @param {string} id @returns {any} */
function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/**
 * The sidebar and the side panel are narrower in Compact. The density option can't `set` them, Herdr
 * would then refuse to fold or drag them: a width still at its default follows here, a person's own stays.
 * @param {ReturnType<typeof sizes>} from @param {ReturnType<typeof sizes>} to
 */
export function fitWidths(from, to) {
  // Folded, the sidebar has the rail's width: what it reopens at is remembered apart (sidebar.js's sidebarWidthKey).
  const remembered = JSON.stringify(["sidebar.width", shared("layout")]);
  if (shared(remembered) === from.side) setShared(remembered, to.side);
  for (const [id, key] of /** @type {const} */ ([["sidebar", "side"], ["panel", "panel"]])) {
    if (findNode(layout(), id)?.size?.px === from[key]) run("layout.resize", { id, px: to[key] });
  }
}

/** @param {import("gpui-kit").AsyncContext} cx @param {SettingsLeft} left @param {boolean} reopen */
async function finish(cx, left, reopen) {
  applyThemes(left.themes);
  if (left.appearance) await saveAppearance(left.appearance).catch(() => {});
  // After the appearance: the window reads it as it opens.
  if (reopen) openSettingsWindow({ tab: left.tab });
  await cx.sleep(SETTLE_MS);
  // The layout switched to keeps its own widths, from when it was last shown: the density may have changed since.
  const to = sizes();
  fitWidths(sizesOf(to.compact ? "normal" : "compact"), to);
}

/**
 * Does what a layout switch left to do, once whoever calls: from a mod's init, in the new layout.
 * Nothing left, or not for this layout: nothing happens. `reopen: false`: the window is still there.
 * @param {Cx} cx @param {{ reopen?: boolean }} [o]
 */
export function resumeSettings(cx, o = {}) {
  if (checking() || !shared(SETTINGS_RESUME_KEY)) return;
  cx.spawn(async cx => {
    // A mod can start before `shared("layout")` names the layout it starts in.
    for (let waited = 0; waited <= RESUME_MS; waited += POLL_MS) {
      const left = settingsLeft(shared(SETTINGS_RESUME_KEY), Date.now());
      if (!left) break;
      if (shared("layout") === left.layout) {
        // First, so that no other copy does it too.
        setShared(SETTINGS_RESUME_KEY, null);
        await finish(cx, left, o.reopen !== false);
        return;
      }
      await cx.sleep(POLL_MS);
    }
    if (shared(SETTINGS_RESUME_KEY)) setShared(SETTINGS_RESUME_KEY, null);
  });
}

/**
 * Switches the layout and has the rest done in it. A caller the switch doesn't stop does it itself.
 * @param {Cx} cx @param {Omit<SettingsLeft, "at">} left
 */
export function switchLayout(cx, left) {
  setShared(SETTINGS_RESUME_KEY, { ...left, at: Date.now() });
  run("layout.switch", { name: left.layout });
  cx.timer.after(SETTLE_MS, cx => resumeSettings(cx, { reopen: false }));
}
