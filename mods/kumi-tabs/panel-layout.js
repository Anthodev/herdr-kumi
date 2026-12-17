import { discoverPanelMods, panelEntries } from "./panel-settings.js";

const VARIANTS = ["herdr-kumi", "herdr-kumi-glass"];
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
 * @typedef {{ layout: string, last: string, pending: string, base: string, source: string | null }} ManagedLayout
 * @typedef {{ before: string, after: string, writer?: string }} LayoutIntent
 * @typedef {"written" | "unchanged" | "foreign" | "invalid-base" | "unmanaged"} LayoutStatus
 * @typedef {{ variant: string, status: LayoutStatus, basePath?: string }} LayoutResult
 */

function parse(text) {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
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

  const indent = baseText.match(/\n([ \t]+)"/)?.[1] ?? 2;
  const finalNewline = baseText.match(/\r?\n$/)?.[0] ?? "";
  return JSON.stringify(tree, null, indent) + finalNewline;
}

/** @returns {Promise<ManagedLayout | null>} */
async function readMarker(io, appHome, variant) {
  const prefix = `${appHome}/kumi/managed/${variant}`;
  const layout = `layouts/${variant}.json`;
  const base = `kumi/base/${variant}.json`;
  const marker = parse(await io.readText(`${prefix}.json`));
  if (marker?.v !== 1 || marker.layout !== layout || marker.base !== base) return null;
  const { source } = marker;
  if (source != null && (typeof source !== "string" || !source.startsWith("/"))) return null;
  return {
    layout: `${appHome}/${layout}`,
    base: `${appHome}/${base}`,
    source: source ?? null,
    last: `${prefix}.last.json`,
    pending: `${prefix}.pending.json`,
  };
}

async function readBase(io, paths) {
  if (paths.source !== null) {
    const text = await io.readText(paths.source).catch(() => null);
    if (text !== null) return text;
  }
  return io.readText(paths.base);
}

/** @returns {LayoutIntent[]} */
function pendingIntents(text) {
  const value = parse(text);
  const candidates = Array.isArray(value) ? value : [value];
  return candidates.filter(intent => typeof intent?.before === "string" && typeof intent.after === "string");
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

/** @returns {Promise<LayoutStatus>} */
async function applyLayout(io, paths, composed) {
  let last = await io.readText(paths.last);
  const installed = await io.readText(paths.layout);
  if (installed === null || last === null) return "foreign";

  if (installed !== last) {
    const pending = pendingIntents(await io.readText(paths.pending));
    const matches = intent => intent.before === last && intent.after === installed;
    if (!pending.some(matches)) {
      // A writer may have finalized between our reads.
      if (await io.readText(paths.last) !== last) throw new LayoutWriteConflict();
      return "foreign";
    }
    await io.writeText(paths.last, installed, last);
    // Keep other writers' intentions until they finish, including on recovery.
    const before = last;
    await clearIntents(io, paths.pending, intent => !intent.writer && intent.before === before && intent.after === installed);
    last = installed;
  }
  if (installed === composed) return "unchanged";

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

/** @template T @param {string} path @param {() => Promise<T>} task @returns {Promise<T>} */
async function serializeVariant(path, task) {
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
async function reconcileLayout(io, paths, settingsRaw, catalog) {
  let composed;
  try {
    composed = composePanelLayout(await readBase(io, paths), settingsRaw, catalog);
  } catch (error) {
    if (error instanceof InvalidPanelLayout) return "invalid-base";
    throw error;
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await applyLayout(io, paths, composed);
    } catch (error) {
      if (!(error instanceof LayoutWriteConflict) || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

/**
 * Reconcile managed variants using CAS writes. The adapter rejects stale writes
 * with LayoutWriteConflict; other I/O errors propagate after the variants settle.
 * @param {LayoutIO} io
 * @param {{ appHome: string, settingsRaw: unknown, onCatalog?: (catalog: import("./panel-settings.js").DiscoveredPanelMod[]) => void }} options
 * @returns {Promise<LayoutResult[]>}
 */
export async function reconcile(io, { appHome, settingsRaw, onCatalog }) {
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
    const status = await serializeVariant(paths.layout, () => reconcileLayout(io, paths, settingsRaw, catalog));
    return { variant, status, basePath: paths.source ?? paths.base };
  }));
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}
