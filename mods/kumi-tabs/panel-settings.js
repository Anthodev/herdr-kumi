// kumi: source for the synced panel-settings helper. Edit here, then run scripts/sync-panels.sh.
// Pure and I/O-free (no "herdr" import): callers pass shared() values and injected
// readDir/readText, so the same module runs under Herdr and under Node tests.

/** The shared key holding the settings: `shared(PANEL_SETTINGS_KEY)`. One key for both layouts. */
export const PANEL_SETTINGS_KEY = "kumi.panelSettings";

/**
 * The integrated panels, in the order of the bases' `panel-body` stack.
 * `icon` is the button's predefined icon: a user's choice wins over it, and a mod's
 * published look (`<mod>.button`, see resolvePanelButtonIcon) over the default.
 * @typedef {{ id: string, mod: string, title: string, icon: string | null }} BuiltinPanel
 */
export const BUILTIN_PANELS = Object.freeze([
  { id: "files", mod: "kumi-files", title: "Files", icon: "mods/kumi-side/icons/lucide/folder.svg" },
  { id: "search", mod: "kumi-project-search", title: "Search", icon: "mods/kumi-files/search.svg" },
  { id: "sessions", mod: "kumi-sessions", title: "Sessions", icon: "mods/kumi-sessions/clock.svg" },
  { id: "notes", mod: "kumi-notes", title: "Notes", icon: "mods/kumi-notes/list-todo.svg" },
  { id: "gitlab", mod: "gitlab-reviews", title: "GitLab", icon: "mods/gitlab-reviews/gitlab.svg" },
].map((panel) => Object.freeze(panel)));

/** The side panel's stacks: each panel lives in one, its home half (a person's choice, upper by default). */
export const HALF_STACKS = Object.freeze({ upper: "panel-body", lower: "panel-body-2" });
/**
 * What is hidden and sized for a half. Never `panel-body` itself: Herdr keeps that click, and a Kumi from before the
 * split (an Undo), which only shows and hides the whole side panel, would open it empty for good.
 */
export const HALF_ROOMS = Object.freeze({ upper: "panel-upper", lower: "panel-body-2" });

/** The integrated panel ids, in panel-body order. */
export const BUILTIN_PANEL_IDS = Object.freeze(BUILTIN_PANELS.map((panel) => panel.id));

/** @type {Map<string, BuiltinPanel>} */
const BUILTIN_BY_ID = new Map(BUILTIN_PANELS.map((panel) => [panel.id, panel]));
/** The builtin panels by the folder name of their mod. @type {Map<string, BuiltinPanel>} */
const BUILTIN_BY_MOD = new Map(BUILTIN_PANELS.map((panel) => [panel.mod, panel]));
const MOD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ICON_PATH = /^mods\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\.svg$/;
/** Kumi's vendored Lucide icons, shipped in kumi-side's folder: `${LUCIDE_ICONS}/<name>.svg`. */
export const LUCIDE_ICONS = "mods/kumi-side/icons/lucide";
const LUCIDE_PATH = /^mods\/kumi-side\/icons\/lucide\/[a-z0-9-]+\.svg$/;
// Where link.sh used to link the Lucide icons; a choice saved there is moved to LUCIDE_ICONS.
const LEGACY_LUCIDE_PATH = /^kumi\/icons\/lucide\/([a-z0-9-]+\.svg)$/;
// The Herdr Power Tools mods Kumi now ships as `kumi-<name>` clones (same svgs): an icon saved
// from `mods/<name>/` is moved to `mods/kumi-<name>/`.
const CLONED_MODS = new Set(["hide-names", "project-search", "machine-stats", "pane-menu",
  "editor-links", "toast-names", "go-to", "go-to-file", "file-editor"]);
const EXT_PREFIX = "ext-";
/** At most this many svgs per mod in the catalog, and in the icon picker's Kumi group. */
const SVG_LIMIT = 48;

/**
 * @typedef {{ icon: string, tint: boolean }} PublishedPanelButton
 * @typedef {"upper" | "lower"} PanelHalf
 * @typedef {"sidebar" | "applet"} PanelOpens where a panel opens: in the side panel, or as an applet, a window above the space
 * @typedef {{ width: number | null, height: number | null }} OverlaySize px, or up to 1 a share of the window; null: not declared
 * @typedef {{ id: string, enabled: boolean, icon?: string, half?: "lower", opens?: PanelOpens }} PanelSettingItem
 *   absent `half`: upper; absent `opens` (externals only): see effectiveOpens()
 * @typedef {{ v: 1, items: PanelSettingItem[] }} PanelSettings
 * @typedef {{ name: string, title: string, place: string | null, overlay: boolean, overlaySize: OverlaySize | null,
 *   icon: string | null, svgs: string[], eligible: boolean, reason: string | null }} DiscoveredPanelMod
 * @typedef {{ id: string, kind: "builtin" | "external", name: string, title: string,
 *   icon: string | null, iconSource: "user" | "mod" | null, enabled: boolean,
 *   installed: boolean, eligible: boolean, overlay: boolean,
 *   overlaySize: OverlaySize | null, half: PanelHalf, opens: PanelOpens }} PanelEntry
 */

/** @returns {value is Record<string, any>} */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validModName(name) {
  if (typeof name !== "string") return false;
  return MOD_NAME.test(name);
}

/** An appHome-relative `mods/<folder>/<file>.svg` of safe names, as `svg()` takes it. */
function safeIconPath(path) {
  return typeof path === "string" && ICON_PATH.test(path) && !path.includes("..");
}

function validIconPath(path) {
  return safeIconPath(path) && path.length <= 200;
}

/** What a user may choose: a mod's svg, or a Lucide icon (`${LUCIDE_ICONS}/<name>.svg`). */
function validIconChoice(path) {
  if (typeof path === "string" && path.length <= 200 && LUCIDE_PATH.test(path)) return true;
  return validIconPath(path);
}

/** A saved icon choice at its current place: legacy Lucide and cloned-mod paths moved, any other value as is. */
function movedIconChoice(path) {
  if (typeof path !== "string") return path;
  const lucide = LEGACY_LUCIDE_PATH.exec(path);
  if (lucide !== null) return `${LUCIDE_ICONS}/${lucide[1]}`;
  const folder = path.split("/")[1];
  if (path.startsWith("mods/") && CLONED_MODS.has(folder)) return `mods/kumi-${path.slice("mods/".length)}`;
  return path;
}

/** The panel id of an external mod folder: `extId("foo") === "ext-foo"`, else null. */
export function extId(name) {
  if (!validModName(name)) return null;
  return `${EXT_PREFIX}${name}`;
}

/** The mod folder name of an external panel id, else null (builtins included). */
export function extName(id) {
  if (typeof id !== "string") return null;
  if (!id.startsWith(EXT_PREFIX)) return null;
  const name = id.slice(EXT_PREFIX.length);
  if (!validModName(name)) return null;
  return name;
}

/** A name from a catalog entry: a string, `{ name }`, or `{ id: "ext-…" }`. */
function catalogName(entry) {
  if (typeof entry === "string") return entry;
  if (!isRecord(entry)) return null;
  if (typeof entry.name === "string") return entry.name;
  return extName(entry.id);
}

/** Whether a catalog entry may become a panel: a real external mod, not ineligible. */
function catalogAppendable(entry, name) {
  if (!validModName(name)) return false;
  if (BUILTIN_BY_MOD.has(name)) return false;
  if (name.startsWith("kumi-")) return false;
  if (isRecord(entry) && entry.eligible === false) return false;
  return true;
}

/** Appends catalog externals missing from `items` as disabled, in catalog order. */
function appendCatalogExternals(items, catalog) {
  if (!Array.isArray(catalog)) return items;
  const seen = new Set(items.map((item) => item.id));
  for (const entry of catalog) {
    const name = catalogName(entry);
    if (name === null || !catalogAppendable(entry, name)) continue;
    const id = extId(name);
    if (id === null || seen.has(id)) continue;
    items.push({ id, enabled: false });
    seen.add(id);
  }
  return items;
}

/** @returns {value is PanelOpens} */
function isOpens(value) {
  return value === "sidebar" || value === "applet";
}

/** @returns {PanelSettingItem | null} */
function validPanelItem(entry) {
  if (!isRecord(entry)) return null;
  if (typeof entry.id !== "string") return null;
  const id = entry.id;
  if (!BUILTIN_BY_ID.has(id) && extName(id) === null) return null;
  let enabled = true;
  if (entry.enabled !== undefined) {
    if (typeof entry.enabled !== "boolean") return null;
    enabled = entry.enabled;
  }
  /** @type {PanelSettingItem} */
  const item = { id, enabled };
  const icon = movedIconChoice(entry.icon);
  if (validIconChoice(icon)) item.icon = icon;
  if (entry.half === "lower") item.half = "lower";
  if (extName(id) !== null && isOpens(entry.opens)) item.opens = entry.opens;
  return item;
}

/** Inserts each missing builtin after the last already-present builtin before it. */
function insertMissingBuiltins(items) {
  const present = new Set(items.map((item) => item.id));
  for (const panel of BUILTIN_PANELS) {
    if (present.has(panel.id)) continue;
    let at = 0;
    const before = BUILTIN_PANEL_IDS.slice(0, BUILTIN_PANEL_IDS.indexOf(panel.id));
    for (const id of before) {
      const index = items.findIndex((item) => item.id === id);
      if (index >= 0) at = index + 1;
    }
    items.splice(at, 0, { id: panel.id, enabled: true });
    present.add(panel.id);
  }
  return items;
}

function defaultItems(catalog) {
  const items = BUILTIN_PANELS.map((panel) => ({ id: panel.id, enabled: true }));
  return appendCatalogExternals(items, catalog);
}

/**
 * Always returns a valid `{ v: 1, items }`, never mutating `raw`.
 * Absent/invalid input (not a record, `v !== 1`, or `items` not an array) yields the
 * builtins enabled in panel-body order. Otherwise: user order is kept, the first of
 * any duplicates wins, entries with a non-string id, an unknown non-`ext-` id, an
 * invalid mod name or a non-boolean `enabled` are dropped (a missing `enabled`
 * means true), and missing builtins are added enabled at their default place.
 * A panel's optional `icon`, a builtin's or an external's, is kept when it is a
 * `mods/<folder>/<file>.svg` path of safe names (no `..`) or a `mods/kumi-side/icons/lucide/<name>.svg`
 * (`[a-z0-9-]` name), even while an external's mod is absent; any other value is dropped.
 * Older choices are moved first: `kumi/icons/lucide/<name>.svg` (link.sh's old Lucide link) to
 * `mods/kumi-side/icons/lucide/`, and `mods/<name>/…` of a Power Tools mod Kumi now ships as a
 * clone (hide-names, project-search…) to `mods/kumi-<name>/…`.
 * `half: "lower"` keeps a panel's home in the lower half; absent or any other value is the upper one.
 * `opens` keeps an external's `"sidebar"` or `"applet"`; any other value, or one on a builtin, is dropped.
 * Externals absent from the settings are disabled: when `catalog` is given they are
 * appended listed with `enabled: false` (eligible ones only, in catalog order);
 * without a catalog they stay unlisted. Choices for mods not currently installed
 * are kept, so they reappear when the mod returns.
 * @param {unknown} raw
 * @param {unknown} [catalog] entries as from discoverPanelMods (or bare names)
 * @returns {PanelSettings}
 */
export function normalizePanelSettings(raw, catalog) {
  if (!isRecord(raw) || raw.v !== 1 || !Array.isArray(raw.items)) {
    return { v: 1, items: defaultItems(catalog) };
  }
  const items = [];
  const seen = new Set();
  for (const entry of raw.items) {
    const item = validPanelItem(entry);
    if (item === null || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  insertMissingBuiltins(items);
  appendCatalogExternals(items, catalog);
  return { v: 1, items };
}

/**
 * The settings with some panels given another home half, everything else kept.
 * @param {unknown} raw @param {unknown} catalog as for normalizePanelSettings
 * @param {Record<string, PanelHalf>} halves by panel id
 * @returns {PanelSettings}
 */
export function withPanelHalves(raw, catalog, halves) {
  const { v, items } = normalizePanelSettings(raw, catalog);
  return { v, items: items.map((item) => {
    if (!Object.hasOwn(halves, item.id)) return item;
    const { half: _half, ...rest } = item;
    return halves[item.id] === "lower" ? { ...rest, half: "lower" } : rest;
  }) };
}

/**
 * Whether checking an external has to wait for its mod: it isn't installed, and nothing says how it opens, which only
 * its `mod.json` could.
 * @param {unknown} raw @param {unknown} catalog as for normalizePanelSettings @param {string} id
 */
export function waitsForMod(raw, catalog, id) {
  const name = extName(id), item = normalizePanelSettings(raw).items.find((entry) => entry.id === id);
  if (name === null || item === undefined || catalogByName(catalog).has(name)) return false;
  return !item.enabled && item.opens === undefined;
}

/**
 * The settings with one panel's button shown or hidden; unchanged for one that waitsForMod(). An external's effective `opens` is written with it: what an
 * absent one means depends on `enabled`, so either change would otherwise move the panel.
 * @param {unknown} raw @param {unknown} catalog as for normalizePanelSettings
 * @param {string} id @param {boolean} enabled
 * @returns {PanelSettings}
 */
export function withPanelShown(raw, catalog, id, enabled) {
  const { v, items } = normalizePanelSettings(raw, catalog);
  if (enabled && waitsForMod(raw, catalog, id)) return { v, items };
  const byName = catalogByName(catalog);
  return { v, items: items.map((item) => {
    if (item.id !== id) return item;
    const name = extName(id);
    return name === null ? { ...item, enabled } : { ...item, enabled, opens: effectiveOpens(item, byName.get(name)) };
  }) };
}

/**
 * The settings with one external opening in the side panel or as an applet; a builtin stays as it is.
 * @param {unknown} raw @param {unknown} catalog as for normalizePanelSettings
 * @param {string} id @param {PanelOpens} opens
 * @returns {PanelSettings}
 */
export function withPanelOpens(raw, catalog, id, opens) {
  const { v, items } = normalizePanelSettings(raw, catalog);
  if (extName(id) === null) return { v, items };
  return { v, items: items.map((item) => (item.id === id ? { ...item, opens } : item)) };
}

function joinPath(base, ...parts) {
  return [String(base).replace(/\/+$/, ""), ...parts].join("/");
}

async function safeReadText(readText, path) {
  try {
    const text = await readText(path);
    if (typeof text === "string") return text;
    return null;
  } catch {
    return null;
  }
}

async function safeReadDir(readDir, path) {
  try {
    const entries = await readDir(path);
    if (!Array.isArray(entries)) return null;
    return entries.filter((entry) => typeof entry === "string");
  } catch {
    return null;
  }
}

function parseManifest(text) {
  try {
    const parsed = JSON.parse(text);
    if (isRecord(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
}

function manifestTitle(manifest, name) {
  if (manifest === null) return name;
  if (typeof manifest.title !== "string") return name;
  if (!manifest.title.trim()) return name;
  return manifest.title.trim();
}

function manifestPlace(manifest) {
  if (manifest === null) return null;
  if (typeof manifest.place !== "string") return null;
  return manifest.place;
}

function declaredLength(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** @returns {OverlaySize | null} */
function manifestOverlaySize(manifest) {
  if (manifest === null || !manifest.overlay) return null;
  const { width, height } = isRecord(manifest.overlay) ? manifest.overlay : /** @type {Record<string, any>} */ ({});
  return { width: declaredLength(width), height: declaredLength(height) };
}

// A mod's other svgs are its own UI's icons (commit, trash…), never its identity: without
// `icon.svg` or `<name>.svg` it has no icon, and the tab bar draws its initial.
function pickIconFile(entries, name) {
  if (entries === null) return null;
  if (entries.includes("icon.svg")) return "icon.svg";
  const named = `${name}.svg`;
  if (entries.includes(named)) return named;
  return null;
}

function svgPaths(entries, name) {
  if (entries === null) return [];
  const files = entries.filter((entry) => entry.endsWith(".svg")).sort();
  return files.map((file) => `mods/${name}/${file}`).filter(validIconPath).slice(0, SVG_LIMIT);
}

/** Icon candidates probed by readText when no directory listing is available. */
async function probeIconFile(readText, modDir, name) {
  for (const file of ["icon.svg", `${name}.svg`]) {
    const text = await safeReadText(readText, joinPath(modDir, file));
    if (text !== null) return file;
  }
  return null;
}

function eligibilityReason(name, manifestValid, hasMain) {
  if (!manifestValid) return "invalid";
  if (BUILTIN_BY_MOD.has(name)) return "builtin";
  if (name.startsWith("kumi-")) return "kumi";
  if (!hasMain) return "no-view";
  return null;
}

/**
 * Lists the mods folder without ever running a mod. Only `mod.json` is read, plus a
 * listing of each mod folder (or, failing that, `main.js`/`icon.svg` probes through
 * `readText`). Folders without a readable `mod.json` are not mods and are skipped;
 * an unreadable/invalid manifest gives `eligible: false, reason: "invalid"`.
 * `reason` is null when eligible, else "no-view" (no `main.js`), "builtin" (already
 * an integrated panel's mod) or "kumi" (Kumi infrastructure, any `kumi-*` folder).
 * `overlay` only says the mod is made to open as one; it never affects eligibility, and neither
 * does `place: "none"` on its own. `overlaySize`: the width and height it declares, null without an overlay. `icon` is the appHome-relative path Herdr's
 * `svg()` takes (`mods/<name>/<file>.svg`): `icon.svg`, else `<name>.svg`, else null.
 * `svgs` lists the folder's `.svg` files the same way, sorted, at most 48, for the
 * icon picker (empty without a directory listing).
 * @param {{ modsDir?: string, readDir: (path: string) => Promise<string[]> | string[],
 *   readText: (path: string) => Promise<string | null> | string | null }} options
 * @returns {Promise<DiscoveredPanelMod[]>} sorted by name; rejects if mods/ cannot be listed
 */
export async function discoverPanelMods(options) {
  const opts = isRecord(options) ? options : {};
  const modsDir = typeof opts.modsDir === "string" && opts.modsDir ? opts.modsDir : "mods";
  if (typeof opts.readDir !== "function" || typeof opts.readText !== "function") {
    throw new TypeError("Panel discovery requires readDir and readText");
  }
  const rootEntries = await opts.readDir(modsDir);
  if (!Array.isArray(rootEntries)) throw new TypeError(`Could not list ${modsDir}`);
  const names = rootEntries.filter(validModName).sort();
  const catalog = [];
  for (const name of names) {
    const modDir = joinPath(modsDir, name);
    const text = await safeReadText(opts.readText, joinPath(modDir, "mod.json"));
    if (text === null) continue;
    const manifest = parseManifest(text);
    const entries = await safeReadDir(opts.readDir, modDir);
    let hasMain = entries !== null && entries.includes("main.js");
    if (!hasMain && entries === null) {
      hasMain = (await safeReadText(opts.readText, joinPath(modDir, "main.js"))) !== null;
    }
    let iconFile = pickIconFile(entries, name);
    if (iconFile === null && entries === null) {
      iconFile = await probeIconFile(opts.readText, modDir, name);
    }
    const reason = eligibilityReason(name, manifest !== null, hasMain);
    catalog.push({
      name,
      title: manifestTitle(manifest, name),
      place: manifestPlace(manifest),
      overlay: manifest !== null && Boolean(manifest.overlay),
      overlaySize: manifestOverlaySize(manifest),
      icon: iconFile === null ? null : `mods/${name}/${iconFile}`,
      svgs: svgPaths(entries, name),
      eligible: reason === null,
      reason,
    });
  }
  return catalog;
}

function catalogByName(catalog) {
  const byName = new Map();
  if (!Array.isArray(catalog)) return byName;
  for (const entry of catalog) {
    const name = catalogName(entry);
    if (name === null || !validModName(name) || byName.has(name)) continue;
    byName.set(name, entry);
  }
  return byName;
}

/**
 * The user's icon, else `fallback.icon`: a builtin's predefined one, an external mod's own.
 * @returns {{ icon: string | null, iconSource: "user" | "mod" | null }}
 */
function entryIcon(item, fallback) {
  if (typeof item.icon === "string") return { icon: item.icon, iconSource: "user" };
  if (typeof fallback.icon === "string" && fallback.icon) return { icon: fallback.icon, iconSource: "mod" };
  return { icon: null, iconSource: null };
}

/** @returns {PanelHalf} */
function homeHalf(item) {
  return item.half === "lower" ? "lower" : "upper";
}

/**
 * An external's choice, else the default: one already enabled was put in the side panel before there was a choice,
 * and stays there; a new one made to open as an overlay opens as an applet.
 * @param {PanelSettingItem} item @param {unknown} catalogEntry @returns {PanelOpens}
 */
function effectiveOpens(item, catalogEntry) {
  if (item.opens !== undefined) return item.opens;
  if (item.enabled) return "sidebar";
  return isRecord(catalogEntry) && catalogEntry.overlay ? "applet" : "sidebar";
}

/** @returns {PanelEntry} */
function externalEntry(item, name, catalogEntry) {
  const { id, enabled } = item, opens = effectiveOpens(item, catalogEntry);
  if (catalogEntry === undefined) {
    return { id, kind: "external", name, title: name, ...entryIcon(item, {}), enabled,
      installed: false, eligible: false, overlay: false, overlaySize: null, half: homeHalf(item), opens };
  }
  const cat = isRecord(catalogEntry) ? catalogEntry : {};
  let title = name;
  if (typeof cat.title === "string" && cat.title.trim()) title = cat.title.trim();
  let eligible = true;
  if (cat.eligible !== undefined) eligible = Boolean(cat.eligible);
  return { id, kind: "external", name, title, ...entryIcon(item, cat), enabled, installed: true,
    eligible, overlay: Boolean(cat.overlay), overlaySize: cat.overlaySize ?? null, half: homeHalf(item), opens };
}

/**
 * Whether a builtin's mod folder is there: listed in the catalog. With nothing discovered yet (no
 * catalog, or an empty one; a discovered catalog always lists Kumi's own `kumi-*` mods), every
 * builtin counts installed, so no button blinks out before the first discovery.
 */
function builtinInstalled(builtin, byName) {
  return byName.size === 0 || byName.has(builtin.mod);
}

/** @returns {PanelEntry} */
function entryForItem(item, byName) {
  const builtin = BUILTIN_BY_ID.get(item.id);
  if (builtin !== undefined) {
    return { id: item.id, kind: "builtin", name: builtin.mod, title: builtin.title,
      ...entryIcon(item, builtin), enabled: item.enabled, installed: builtinInstalled(builtin, byName),
      eligible: true, overlay: false, overlaySize: null, half: homeHalf(item), opens: "sidebar" };
  }
  const name = extName(item.id) ?? item.id;
  return externalEntry(item, name, byName.get(name));
}

/**
 * The effective panels in settings order, for the UI and the layout composition:
 * filter on `enabled && installed && eligible` to compose (and `opens === "sidebar"`: an applet has no block). Builtins are always
 * eligible (`name` is their mod folder) and installed when the catalog lists that
 * folder (GitLab without gitlab-reviews is not); before any discovery (no catalog,
 * or an empty one) every builtin counts installed. An external with no catalog
 * entry is `installed: false, eligible: false`, keeping its stored enabled choice;
 * catalog externals missing from the settings join it as disabled (see
 * normalizePanelSettings). `settings` may be raw shared() output. A panel's `icon` is the
 * user's valid choice (`iconSource: "user"`), else a builtin's predefined icon or an
 * external mod's own (`"mod"`), else null (its initial). `half` is its home half, `opens` where a click opens it.
 * @param {unknown} settings
 * @param {unknown} [catalog] entries as from discoverPanelMods
 * @returns {PanelEntry[]}
 */
export function panelEntries(settings, catalog) {
  const normalized = normalizePanelSettings(settings, catalog);
  const byName = catalogByName(catalog);
  return normalized.items.map((item) => entryForItem(item, byName));
}

/**
 * The shared key a panel mod publishes its button's look at: `shared("<mod>.button")`,
 * where the name is the mod's real folder (a builtin's `BUILTIN_PANELS[].mod`, an
 * external's folder: `entry.name`), never a panel id (`gitlab`, `ext-foo`). Null for
 * anything that is not a safe mod name. The mod that owns the state writes the key;
 * the tab bar only reads it, and Herdr redraws every mod when it changes.
 * @param {unknown} name
 * @returns {string | null}
 */
export function panelButtonKey(name) {
  if (!validModName(name)) return null;
  return `${name}.button`;
}

/**
 * A published button look, as read at `shared("<mod>.button")`: `{ icon, tint }` in the
 * shape of Herdr's `programs.json` entries. `icon` goes through the same path check as
 * a chosen icon (`mods/<folder>/<file>.svg` of safe names, no `..`; no URL, PNG or
 * deeper path, and no Lucide path: those are a person's choice, not a publication),
 * and `tint` must be a boolean: `true` for a one-colour glyph drawn tinted, `false`
 * for a picture drawn as is. Any other value, `null` included, is no publication.
 * Extra keys are ignored: a published look carries no tooltip.
 * @param {unknown} value
 * @returns {PublishedPanelButton | null}
 */
export function publishedPanelButton(value) {
  if (!isRecord(value)) return null;
  if (typeof value.tint !== "boolean") return null;
  if (!validIconPath(value.icon)) return null;
  return { icon: value.icon, tint: value.tint };
}

/**
 * The icon a panel button draws, and whether it is tinted: the person's choice
 * (`iconSource: "user"`, Lucide included) always wins, tinted; else the mod's
 * published look `published` (the caller reads it at `panelButtonKey(mod)`), valid
 * or ignored; else the panel's default icon (a builtin's predefined one, an
 * external's own), tinted. Null when the panel has no icon at all: the caller
 * draws its initial. `entry` is a panel entry (panelEntries) or a tab-bar
 * descriptor carrying its `icon` and `iconSource`.
 * @param {unknown} entry
 * @param {unknown} published the raw `shared("<mod>.button")` value
 * @returns {PublishedPanelButton | null}
 */
export function resolvePanelButtonIcon(entry, published) {
  const panel = isRecord(entry) ? entry : {};
  if (panel.iconSource === "user" && validIconChoice(panel.icon)) {
    return { icon: panel.icon, tint: true };
  }
  const look = publishedPanelButton(published);
  if (look !== null) return look;
  // Defaults come from the layout or installed-mod catalog, not the shared value.
  if (panel.iconSource !== "user" && (LUCIDE_PATH.test(panel.icon) || safeIconPath(panel.icon))) return { icon: panel.icon, tint: true };
  return null;
}

function catalogSvgs(entry) {
  if (!isRecord(entry) || !Array.isArray(entry.svgs)) return [];
  return entry.svgs.filter(validIconPath).slice(0, SVG_LIMIT);
}

function defaultIcon(name, entry) {
  const builtin = BUILTIN_BY_MOD.get(name);
  if (builtin !== undefined) return builtin.icon;
  if (isRecord(entry) && typeof entry.icon === "string" && entry.icon) return entry.icon;
  return null;
}

/**
 * The icons the Panels dialog offers the panel of mod `name` (an external's folder, or a
 * builtin's `BUILTIN_PANELS[].mod`): `modIcon`, its default (a builtin's predefined icon, an
 * external's own; null: its initial), `own`, its folder's other svgs (none while that mod is
 * not installed), and `kumi`, the `kumi-*` mods' svgs (installed with Kumi), one per file
 * name, at most 48, without those already offered (the dialog keys a cell by its path).
 * @param {string} name
 * @param {unknown} catalog entries as from discoverPanelMods
 * @returns {{ modIcon: string | null, own: string[], kumi: string[] }}
 */
export function panelIconChoices(name, catalog) {
  const byName = catalogByName(catalog);
  const entry = byName.get(name);
  const modIcon = defaultIcon(name, entry);
  const own = catalogSvgs(entry).filter((path) => path !== modIcon);
  const offered = new Set([modIcon, ...own]);
  const kumi = [];
  const files = new Set();
  for (const [folder, mod] of byName) {
    if (!folder.startsWith("kumi-")) continue;
    for (const path of catalogSvgs(mod)) {
      const file = path.slice(path.lastIndexOf("/") + 1);
      if (files.has(file)) continue;
      files.add(file);
      if (!offered.has(path)) kumi.push(path);
    }
  }
  return { modIcon, own, kumi: kumi.slice(0, SVG_LIMIT) };
}
