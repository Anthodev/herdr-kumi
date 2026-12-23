import { discoverPanelMods, panelEntries } from "./panel-settings.js";

export const VARIANTS = Object.freeze(["herdr-kumi", "herdr-kumi-glass"]);
/** Kumi's own copies of its bases and themes (scripts/sync-install.mjs), relative to appHome:
 *  a gallery install copies only layouts/ and mods/, so kumi-tabs installs from here. */
export const INSTALL_DIR = "mods/kumi-tabs/install";
const MAX_ATTEMPTS = 3;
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
  let body = null;
  while (nodes.length) {
    const node = nodes.pop();
    validateNode(node, ids);
    if (node.id === "panel-body") body = node;
    if (node.children) {
      for (const child of node.children) nodes.push(child);
    }
  }
  if (body?.type !== "stack") throw new InvalidPanelLayout("Base has no panel-body stack");
  return { body, ids };
}

/** Compose from the raw base; layout state (including saved clicks) is not part of this input. */
export function composePanelLayout(baseText, settings, catalog) {
  const tree = parse(baseText);
  const { body, ids } = inspectTree(tree);

  const external = panelEntries(settings, catalog).filter(entry =>
    entry.kind === "external" && entry.enabled && entry.installed && entry.eligible);
  if (!external.length) return baseText;

  const resetActive = typeof body.active === "string" &&
    !body.children.some(child => child.id === body.active);
  for (const { id, name } of external) {
    if (ids.has(id)) throw new InvalidPanelLayout(`Base already uses generated ID ${id}`);
    body.children.push({ id, type: "block", hidden: true, content: { mod: name } });
  }
  if (resetActive) body.active = body.children.find(child => typeof child.id === "string")?.id;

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
async function reconcileLayout(io, paths, settingsRaw, catalog, themeNames) {
  let composed;
  try {
    composed = composePanelLayout(await readBase(io, paths), settingsRaw, catalog);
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
 * @param {{ appHome: string, settingsRaw: unknown, themeNames?: string[] | null, onCatalog?: (catalog: import("./panel-settings.js").DiscoveredPanelMod[]) => void }} options
 * @returns {Promise<LayoutResult[]>}
 */
export async function reconcile(io, { appHome, settingsRaw, themeNames = null, onCatalog }) {
  const markers = await Promise.all(VARIANTS.map(variant => readMarker(io, appHome, variant)));
  const catalog = markers.some(Boolean)
    ? await discoverPanelMods({ modsDir: `${appHome}/mods`, readDir: io.readDir, readText: io.readText })
    : [];
  // kumi: the tab bar reads the catalog this run discovered (titles/icons) instead of rediscovering;
  // when no layout is managed there are no generated blocks to name, so it stays empty.
  if (typeof onCatalog === "function") onCatalog(catalog);
  const results = await Promise.allSettled(markers.map(async (paths, index) => {
    const variant = VARIANTS[index];
    if (paths === null) return { variant, status: /** @type {const} */ ("unmanaged") };
    const status = await serializeVariant(paths.layout,
      () => reconcileLayout(io, paths, settingsRaw, catalog, themeNames));
    return { variant, status, basePath: paths.source ?? paths.base };
  }));
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}
