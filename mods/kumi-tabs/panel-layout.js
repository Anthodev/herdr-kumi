import { FEATURES, modSwitches } from "./mod-switches.js";
import { discoverPanelMods, HALF_ROOMS, HALF_STACKS, panelEntries } from "./panel-settings.js";

export const VARIANTS = Object.freeze(["herdr-kumi", "herdr-kumi-glass"]);
/** Kumi's own copies of its bases and themes (scripts/sync-install.mjs), relative to appHome:
 *  a gallery install copies only layouts/ and mods/, so kumi-tabs installs from here. */
export const INSTALL_DIR = "mods/kumi-tabs/install";
const MAX_ATTEMPTS = 3;
/** The root fields that name one mod: without them Herdr uses its own. */
const ROOT_FIELDS = ["terminal_menu", "toast"];
const CONTAINERS = new Set(["row", "column", "stack"]);
const variantsInFlight = new Map();

export class InvalidPanelLayout extends Error { }
export class LayoutWriteConflict extends Error { }

/**
 * @typedef {{
 *   readDir: (path: string) => Promise<string[]>,
 *   readText: (path: string) => Promise<string | null>,
 *   writeText: (path: string, text: string, expected: string | null) => Promise<unknown>,
 * }} LayoutIO
 * @typedef {{ marker: string, layout: string, last: string, pending: string, base: string }} VariantPaths
 * @typedef {VariantPaths & { source: string | null }} ManagedLayout
 * @typedef {{ before: string, after: string, writer?: string }} LayoutIntent
 * "waiting": the composed layout names a theme `themes()` doesn't list yet; Herdr would refuse it.
 * @typedef {"written" | "unchanged" | "foreign" | "invalid-base" | "unmanaged" | "waiting"} LayoutStatus
 * @typedef {{ variant: string, status: LayoutStatus, basePath?: string }} LayoutResult
 */

export function parse(text) {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Whether two parsed JSON values hold the same content: key order aside, array order kept. */
export function sameJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]));
}

function validateNode(node, ids) {
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    throw new InvalidPanelLayout("Expected a layout node");
  }
  if (node.type !== "block" && !CONTAINERS.has(node.type)) {
    throw new InvalidPanelLayout("Unknown layout node type");
  }
  if (node.id !== undefined) {
    if (typeof node.id !== "string" || ids.has(node.id)) {
      throw new InvalidPanelLayout("Invalid or duplicate layout node ID");
    }
    ids.add(node.id);
  }
  if (CONTAINERS.has(node.type) || node.children !== undefined) {
    if (!Array.isArray(node.children)) throw new InvalidPanelLayout("Expected a children array");
  }
}

function inspectTree(tree) {
  const ids = new Set();
  const nodes = [tree];
  let upper = null, lower = null, room = null;
  const blocks = [], parents = [];
  while (nodes.length) {
    const node = nodes.pop();
    validateNode(node, ids);
    if (node.id === HALF_STACKS.upper) upper = node;
    if (node.id === HALF_STACKS.lower) lower = node;
    if (node.id === HALF_ROOMS.upper) room = node;
    if (node.type === "block") blocks.push(node);
    if (node.children) {
      parents.push(node);
      for (const child of node.children) nodes.push(child);
    }
  }
  if (upper?.type !== "stack") throw new InvalidPanelLayout("Base has no panel-body stack");
  // A base from before the split has no lower half: every panel stays in the upper one.
  if (lower && lower.type !== "stack") throw new InvalidPanelLayout("Base's panel-body-2 is not a stack");
  return { upper, lower, room: room ?? upper, blocks, parents, ids };
}

const holds = (stack, id) => stack.children.some(child => child.id === id);

/** For an `active` that names no child: Herdr would report it while showing the first one. `missing`: the
 *  builtins without their mod, never picked. */
function resetActive(stack, missing) {
  const first = stack.children.find(child => typeof child.id === "string" && !missing.has(child.id))?.id;
  if (first === undefined) delete stack.active;
  else stack.active = first;
}

/**
 * Search names stacks in its props: `back` (what closing it shows again, in its own half) and, on its
 * key-only copy, `show` (itself).
 */
function retargetSearch({ upper, lower, blocks }) {
  const stackOf = id => (holds(lower, id) ? lower.id : upper.id);
  for (const { id, content } of blocks) {
    const { back, show } = content?.props ?? {};
    if (back?.stack === upper.id) back.stack = stackOf(id);
    if (show?.stack === upper.id) show.stack = stackOf(show.child);
  }
}

/** Moves the builtins whose home is the lower half there. One whose mod is missing stays: alone in the
 *  lower stack, it would be shown on a cold start, and Herdr would refuse the layout. */
function moveToLower(upper, lower, entries) {
  const homes = new Set(entries.filter(entry =>
    entry.kind === "builtin" && entry.installed && entry.half === "lower").map(entry => entry.id));
  const moved = upper.children.filter(child => homes.has(child.id));
  if (!moved.length) return false;
  upper.children = upper.children.filter(child => !homes.has(child.id));
  lower.children.push(...moved);
  return true;
}

/** The features the layouts hold by a block or a root field. The other mods are opened by one that asks modLive();
 *  Files' and Sessions' block stays, as unchecking a panel only takes its button. Notes' go: its other one reminds. */
const IN_LAYOUT = new Set(["search", "notes", "agents", "quota", "stats", "quick", "panemenu", "toast"]);

/**
 * The mods the layouts do without: those of the features that are off. @param {unknown} modsRaw `kumi.mods` @param {unknown} settings
 * @returns {Set<string>}
 */
export function modsLeftOut(modsRaw, settings) {
  const { live } = modSwitches(modsRaw, settings);
  return new Set(FEATURES.filter(({ id }) => IN_LAYOUT.has(id) && !live(id)).flatMap(({ mods }) => mods));
}

/** Takes these mods' blocks and root fields out: a hidden block would keep running, and Herdr keep the click.
 *  @returns {boolean} whether the base had one */
function leaveOut(tree, parents, mods) {
  let found = false;
  for (const parent of parents) {
    const kept = parent.children.filter(child => !mods.has(child.content?.mod));
    if (kept.length === parent.children.length) continue;
    parent.children = kept;
    found = true;
  }
  for (const field of ROOT_FIELDS) {
    if (!mods.has(tree[field])) continue;
    delete tree[field];
    found = true;
  }
  return found;
}

/**
 * Compose from the raw base; layout state (including saved clicks) is not part of this input.
 * @param {string} baseText @param {unknown} settings `kumi.panelSettings` @param {unknown} catalog
 * @param {unknown} [modsRaw] `kumi.mods`
 */
export function composePanelLayout(baseText, settings, catalog, modsRaw) {
  const tree = parse(baseText);
  const { upper, lower, room, blocks, parents, ids } = inspectTree(tree);

  const entries = panelEntries(settings, catalog);
  // An applet opens in a window of its own (applets.js): it has no block.
  const external = entries.filter(entry =>
    entry.kind === "external" && entry.enabled && entry.installed && entry.eligible && entry.opens === "sidebar");
  const less = leaveOut(tree, parents, modsLeftOut(modsRaw, settings));
  const moved = lower !== null && moveToLower(upper, lower, entries);
  if (!external.length && !moved && !less) return baseText;

  const lostActive = typeof upper.active === "string" && !holds(upper, upper.active);
  for (const { id, name, half } of external) {
    if (ids.has(id)) throw new InvalidPanelLayout(`Base already uses generated ID ${id}`);
    const stack = lower !== null && half === "lower" ? lower : upper;
    stack.children.push({ id, type: "block", hidden: true, content: { mod: name } });
  }
  const missing = new Set(entries.filter(entry => (moved || less) && entry.kind === "builtin" && !entry.installed).map(entry => entry.id));
  if (lostActive) resetActive(upper, missing);
  if (upper.children.every(child => missing.has(child.id))) {
    // Nothing left above but a panel whose mod is missing (GitLab): an outside mod showing the column must not show it.
    room.hidden = true;
    for (const child of upper.children) child.hidden = true;
  }
  if (lower !== null) {
    if (lower.children.length && !holds(lower, lower.active)) resetActive(lower, missing);
    retargetSearch({ upper, lower, blocks });
  }

  return formatLike(tree, baseText);
}

function formatLike(tree, reference) {
  const indent = reference.match(/\n([ \t]+)"/)?.[1] ?? 2;
  const finalNewline = reference.match(/\r?\n$/)?.[0] ?? "";
  return JSON.stringify(tree, null, indent) + finalNewline;
}

/**
 * For gallery installs the managed snapshot carries the local handler order. Only read it
 * after verifying ownership of the snapshot; a checkout source still controls its own list.
 */
function carryLinkHandlers(composed, installed) {
  const retained = parse(installed)?.link_handlers;
  if (!Array.isArray(retained) || !retained.every(name => typeof name === "string")) return composed;
  const tree = parse(composed);
  const shipped = tree.link_handlers ?? [];
  if (!Array.isArray(shipped)) return composed;
  const handlers = [...retained, ...shipped.filter(name => !retained.includes(name))];
  if (Array.isArray(tree.link_handlers) && handlers.length === shipped.length &&
      handlers.every((name, index) => name === shipped[index])) return composed;
  if (tree.link_handlers === undefined && handlers.length === 0) return composed;
  tree.link_handlers = handlers;
  return formatLike(tree, composed);
}

/** @returns {VariantPaths} */
export function variantPaths(appHome, variant) {
  const prefix = `${appHome}/kumi/managed/${variant}`;
  return {
    marker: `${prefix}.json`,
    layout: `${appHome}/layouts/${variant}.json`,
    base: `${appHome}/${INSTALL_DIR}/layouts/${variant}.json`,
    last: `${prefix}.last.json`,
    pending: `${prefix}.pending.json`,
  };
}

/** Marker v2. `source`: the base in a checkout (link.sh), read first so edits there apply. */
export function markerText(variant, source) {
  const base = `${INSTALL_DIR}/layouts/${variant}.json`;
  return JSON.stringify({ v: 2, layout: `layouts/${variant}.json`, base, source }) + "\n";
}

/** 2, 1 (link.sh before v2: base kumi/base/<v>.json, source <checkout>/layouts/<v>.json) or 0 (not Kumi's). */
export function markerVersion(marker, variant) {
  if (!marker || typeof marker !== "object" || marker.layout !== `layouts/${variant}.json`) return 0;
  const { source } = marker;
  if (source != null && (typeof source !== "string" || !source.startsWith("/"))) return 0;
  if (marker.v === 2 && marker.base === `${INSTALL_DIR}/layouts/${variant}.json`) return 2;
  if (marker.v === 1 && marker.base === `kumi/base/${variant}.json`) return 1;
  return 0;
}

/** The v1 source's checkout keeps its bases under INSTALL_DIR now; null when unreadable. */
async function migratedSource(io, variant, source) {
  if (typeof source !== "string") return null;
  const folder = source.slice(0, source.lastIndexOf("/"));
  const checkout = folder.slice(0, folder.lastIndexOf("/"));
  const candidate = `${checkout}/${INSTALL_DIR}/layouts/${variant}.json`;
  const text = await io.readText(candidate).catch(() => null);
  return text === null ? null : candidate;
}

/** Reads the marker, rewriting a v1 one as v2. @returns {Promise<ManagedLayout | null>} */
async function readMarker(io, appHome, variant) {
  const paths = variantPaths(appHome, variant);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const text = await io.readText(paths.marker);
    const marker = parse(text);
    const version = markerVersion(marker, variant);
    if (version === 2) return { ...paths, source: marker.source ?? null };
    if (version !== 1) return null;
    const source = await migratedSource(io, variant, marker.source);
    try {
      await io.writeText(paths.marker, markerText(variant, source), text);
      return { ...paths, source };
    } catch (error) {
      if (!(error instanceof LayoutWriteConflict)) throw error;
    }
  }
  return null;
}

/** The theme names a layout's root `theme` uses (a name, or one per appearance). */
export function layoutThemes(text) {
  const theme = parse(text)?.theme;
  if (typeof theme === "string") return [theme];
  if (!theme || typeof theme !== "object") return [];
  return Object.values(theme).filter(name => typeof name === "string");
}

/** Herdr refuses a whole layout whose theme it doesn't list: never write one before its themes show. */
export function themesReady(text, themeNames) {
  if (!themeNames) return true;
  const listed = new Set(themeNames);
  return layoutThemes(text).every(name => listed.has(name));
}

async function readBase(io, paths) {
  if (paths.source !== null) {
    const text = await io.readText(paths.source).catch(() => null);
    if (text !== null) return text;
  }
  return io.readText(paths.base);
}

/** @returns {LayoutIntent[]} */
export function pendingIntents(text) {
  const value = parse(text);
  const candidates = Array.isArray(value) ? value : [value];
  return candidates.filter(intent => typeof intent?.before === "string" && typeof intent.after === "string");
}

/** Only a CAS intent with both observed endpoints can explain an installed change. */
export function explainsTransition(intent, last, installed) {
  return last !== installed && intent.before === last && intent.after === installed;
}

async function clearIntents(io, path, match) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const text = await io.readText(path);
    const pending = pendingIntents(text);
    const remaining = pending.filter(intent => !match(intent));
    if (remaining.length === pending.length) return;
    try {
      await io.writeText(path, remaining.length ? JSON.stringify(remaining) : "null", text);
      return;
    } catch (error) {
      if (!(error instanceof LayoutWriteConflict)) throw error;
    }
  }
}

/**
 * Whether the installed layout is a person's edit: other content than Kumi wrote last (a rewrite that only
 * moves keys or whitespace isn't one), and no pending intent explaining it.
 * @param {Pick<LayoutIO, "readText">} io @param {VariantPaths} paths
 */
async function isEdited(io, paths, last, installed) {
  if (installed === last) return false;
  const tree = parse(installed);
  // parse() gives null for any broken text: two of them don't hold the same content.
  if (tree !== null && sameJson(tree, parse(last))) return false;
  const pending = pendingIntents(await io.readText(paths.pending));
  if (pending.some(intent => explainsTransition(intent, last, installed))) return false;
  // A writer may have finalized between our reads.
  if (await io.readText(paths.last) !== last) throw new LayoutWriteConflict();
  return true;
}

/**
 * The managed variants reconcile() leaves alone for a person's edit. Writes nothing; a variant that can't be
 * read, or is being written, isn't reported.
 * @param {Pick<LayoutIO, "readText">} io @param {string} appHome
 */
export async function editedLayouts(io, appHome) {
  const edited = [];
  for (const variant of VARIANTS) {
    const paths = variantPaths(appHome, variant);
    try {
      if (markerVersion(parse(await io.readText(paths.marker)), variant) === 0) continue;
      const last = await io.readText(paths.last);
      const installed = await io.readText(paths.layout);
      if (last !== null && installed !== null && await isEdited(io, paths, last, installed)) edited.push(variant);
    } catch {}
  }
  return edited;
}

/** @param {ManagedLayout} paths @returns {Promise<LayoutStatus>} */
async function applyLayout(io, paths, composed, ready) {
  let last = await io.readText(paths.last);
  const installed = await io.readText(paths.layout);
  if (installed === null || last === null) return "foreign";

  if (installed !== last) {
    if (await isEdited(io, paths, last, installed)) return "foreign";
    await io.writeText(paths.last, installed, last);
    // Keep other writers' intentions until they finish, including on recovery.
    const before = last;
    await clearIntents(io, paths.pending, intent => !intent.writer && explainsTransition(intent, before, installed));
    last = installed;
  }
  if (paths.source === null) composed = carryLinkHandlers(composed, installed);
  if (installed === composed) return "unchanged";
  if (!ready) return "waiting";

  const pendingText = await io.readText(paths.pending);
  const intent = { before: last, after: composed, writer: `${Date.now()}-${Math.random()}` };
  const pending = pendingIntents(pendingText);
  await io.writeText(paths.pending, JSON.stringify([...pending, intent]), pendingText);
  const ours = entry => entry.writer === intent.writer;
  try {
    await io.writeText(paths.layout, composed, installed);
  } catch (error) {
    if (error instanceof LayoutWriteConflict) await clearIntents(io, paths.pending, ours);
    throw error;
  }
  await io.writeText(paths.last, composed, last);
  await clearIntents(io, paths.pending, ours);
  return "written";
}

/** One task at a time per layout path in this runtime; CAS covers other runtimes.
 * @template T @param {string} path @param {() => Promise<T>} task @returns {Promise<T>} */
export async function serializeVariant(path, task) {
  const previous = variantsInFlight.get(path);
  const next = Promise.resolve(previous).catch(() => undefined).then(task);
  variantsInFlight.set(path, next);
  try {
    return await next;
  } finally {
    if (variantsInFlight.get(path) === next) variantsInFlight.delete(path);
  }
}

/** @returns {Promise<LayoutStatus>} */
async function reconcileLayout(io, paths, { settingsRaw, modsRaw, catalog, themeNames }) {
  let composed;
  try {
    composed = composePanelLayout(await readBase(io, paths), settingsRaw, catalog, modsRaw);
  } catch (error) {
    if (error instanceof InvalidPanelLayout) return "invalid-base";
    throw error;
  }
  const ready = themesReady(composed, themeNames);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await applyLayout(io, paths, composed, ready);
    } catch (error) {
      if (!(error instanceof LayoutWriteConflict) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

/**
 * Reconcile managed variants using CAS writes. The adapter rejects stale writes
 * with LayoutWriteConflict; other I/O errors propagate after the variants settle.
 * `themeNames`: what `themes()` lists; a layout naming another theme is not written ("waiting").
 * @param {LayoutIO} io
 * @param {{ appHome: string, settingsRaw: unknown, modsRaw?: unknown, themeNames?: string[] | null, onCatalog?: (catalog: import("./panel-settings.js").DiscoveredPanelMod[]) => void }} options
 * @returns {Promise<LayoutResult[]>}
 */
export async function reconcile(io, { appHome, settingsRaw, modsRaw, themeNames = null, onCatalog }) {
  const markers = await Promise.all(VARIANTS.map(variant => readMarker(io, appHome, variant)));
  // Whatever the markers say: an applet needs no block, so its button shows with an unmanaged layout too.
  const catalog = await discoverPanelMods({ modsDir: `${appHome}/mods`, readDir: io.readDir, readText: io.readText });
  // kumi: the tab bar reads the catalog this run discovered (titles/icons) instead of rediscovering.
  if (typeof onCatalog === "function") onCatalog(catalog);
  const results = await Promise.allSettled(markers.map(async (paths, index) => {
    const variant = VARIANTS[index];
    if (paths === null) return { variant, status: /** @type {const} */ ("unmanaged") };
    const status = await serializeVariant(paths.layout,
      () => reconcileLayout(io, paths, { settingsRaw, modsRaw, catalog, themeNames }));
    return { variant, status, basePath: paths.source ?? paths.base };
  }));
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}
