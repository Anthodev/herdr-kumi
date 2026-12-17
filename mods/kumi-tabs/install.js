// Kumi's bootstrap for an install that copied only layouts/ and mods/ (the Herdr gallery): the
// themes, the managed markers (adopt the copied layout, create a missing variant), a check for
// missing kumi-* mods, and the palette's repair. Every file goes through `io`; panel-sync.js runs
// it before reconcile(), which then writes the layout from its base.
import {
  INSTALL_DIR, LayoutWriteConflict, VARIANTS, explainsTransition, markerText, markerVersion, parse,
  pendingIntents, serializeVariant, themesReady, variantPaths,
} from "./panel-layout.js";

const THEME_RECORD = "kumi/managed/themes.json";
const GALLERY_THEME = { light: "paper", dark: "graphite" };
const MAX_ATTEMPTS = 3;
const MAX_BACKUPS = 50;
const ROOT_MODS = ["link_handlers", "terminal_menu", "toast"];
const RETRY = new Set(["waiting", "busy"]);

/**
 * @typedef {import("./panel-layout.js").LayoutIO & { mkdir: (path: string) => Promise<unknown> }} InstallIO
 * "managed": left to reconcile(); "unmanaged": not Kumi's (an edit, or an unknown marker), left alone;
 * "waiting": its themes aren't listed by `themes()` yet; "busy": another writer moved first.
 * @typedef {"managed" | "adopted" | "created" | "repaired" | "unchanged" | "unmanaged" | "waiting" | "busy" | "invalid-base"} InstallStatus
 * @typedef {{ variant: string, status: InstallStatus, backup?: string }} InstallResult
 * @typedef {{ themes: string[], variants: InstallResult[], missingMods: string[], retry: boolean }} InstallReport
 * @typedef {{ appHome: string, themeNames: string[] | null, date: string }} InstallContext
 * @typedef {{ last: string | null, marker: string | null, installed: string | null }} VariantState
 */

function folderOf(path) {
  return path.slice(0, path.lastIndexOf("/"));
}

/** Herdr's writeTextFile needs the parent folder; a failed mkdir shows up in the write after it. */
async function ensureFolder(io, path) {
  await io.mkdir(folderOf(path)).catch(() => undefined);
}

/** False when the file no longer matches `expected` (null: when it exists): another writer moved first. */
async function tryWrite(io, path, text, expected) {
  try {
    await io.writeText(path, text, expected);
    return true;
  } catch (error) {
    if (error instanceof LayoutWriteConflict) return false;
    throw error;
  }
}

function today() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function sameJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]));
}
/** The only tolerated structural difference is a unique suffix of mod names. */
function handlerAdditions(installed, expected) {
  if (!installed || !expected || typeof installed !== "object" || typeof expected !== "object" ||
      Array.isArray(installed) || Array.isArray(expected)) return null;
  if (sameJson(installed, expected)) return [];
  const { link_handlers: actual, ...other } = installed;
  const { link_handlers: required, ...rest } = expected;
  const prefix = required === undefined ? [] : required;
  if (!Array.isArray(actual) || !Array.isArray(prefix) || actual.length <= prefix.length ||
      !prefix.every((name, index) => name === actual[index]) || new Set(actual).size !== actual.length ||
      !sameJson(other, rest)) return null;
  const additions = actual.slice(prefix.length);
  return additions.every(name => typeof name === "string" && /^[\w][\w.-]*$/.test(name)) ? additions : null;
}

function galleryAdditions(installed, base) {
  if (!base || typeof base !== "object" || Array.isArray(base)) return null;
  return handlerAdditions(installed, { ...base, theme: GALLERY_THEME });
}

/** An unmodified gallery copy uses the Herdr built-in theme pair, regardless of key order. */
export function matchesBase(installedText, baseText) {
  return galleryAdditions(parse(installedText), parse(baseText))?.length === 0;
}

/** Herdr records first sight as `links:<mod>`; the mod must still advertise link rules. */
async function verifiedAdditions(io, appHome, additions) {
  if (additions === null) return false;
  if (additions.length === 0) return true;
  const seen = parse(await io.readText(`${appHome}/seen.json`).catch(() => null));
  if (!Array.isArray(seen) || !additions.every(name => seen.includes(`links:${name}`))) return false;
  const manifests = await Promise.all(additions.map(name =>
    io.readText(`${appHome}/mods/${name}/mod.json`).catch(() => null)));
  return manifests.every(text => {
    const rules = parse(text)?.link_handlers;
    return Array.isArray(rules) && rules.some(rule =>
      (rule?.kind === "file" || rule?.kind === "url") && typeof rule.pattern === "string");
  });
}

/** A re-copy must not silently discard or reorder handlers in the last managed snapshot. */
function retainsHandlers(installed, previous) {
  const prior = previous?.link_handlers;
  if (prior === undefined || (Array.isArray(prior) && prior.length === 0)) return true;
  const current = installed?.link_handlers;
  if (!Array.isArray(prior) || !Array.isArray(current)) return false;
  let index = 0;
  for (const name of current) {
    if (name === prior[index]) index++;
  }
  return index === prior.length;
}

/** kumi-* mods a base uses: every block's `mod`, plus the root's link_handlers, terminal_menu and toast. */
export function kumiMods(text) {
  const tree = parse(text);
  const names = new Set();
  const visit = value => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "mod" && typeof child === "string") names.add(child);
      else visit(child);
    }
  };
  visit(tree);
  for (const key of ROOT_MODS) {
    for (const name of [tree?.[key]].flat()) {
      if (typeof name === "string") names.add(name);
    }
  }
  return [...names].filter(name => name.startsWith("kumi-")).sort();
}

/** kumi/managed/themes.json: { v: 1, themes: { <name>: <the text Kumi last wrote> } }. */
function recordedThemes(text) {
  const themes = parse(text)?.themes;
  return themes && typeof themes === "object" && !Array.isArray(themes) ? themes : {};
}

async function recordTheme(io, path, name, written) {
  await ensureFolder(io, path);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const text = await io.readText(path);
    const recorded = recordedThemes(text);
    if (recorded[name] === written) return;
    const themes = { ...recorded, [name]: written };
    if (await tryWrite(io, path, `${JSON.stringify({ v: 1, themes }, null, 2)}\n`, text)) return;
  }
  throw new Error(`${path} kept changing while Kumi recorded its themes`);
}

/**
 * A theme file is Kumi's while it holds what Kumi wrote last: absent or Kumi's, it gets the shipped
 * text; a link (link.sh) or an edit is someone else's and stays.
 * @returns {Promise<"written" | "record" | null>} "record": Kumi's already, its record lags
 */
async function installTheme(io, path, text, recorded) {
  const current = await io.readText(path);
  if (current === text) return recorded !== undefined && recorded !== text ? "record" : null;
  if (current !== null && current !== recorded) return null;
  if (current === null) await ensureFolder(io, path);
  return await tryWrite(io, path, text, current) ? "written" : null;
}

/** @returns {Promise<string[]>} the themes written */
async function installThemes(io, appHome) {
  const from = `${appHome}/${INSTALL_DIR}/themes`;
  const listed = await io.readDir(from).catch(() => []);
  const files = listed.filter(file => /^\w[\w.-]*\.json$/.test(file)).sort();
  const recordPath = `${appHome}/${THEME_RECORD}`;
  const recorded = recordedThemes(await io.readText(recordPath));
  const written = [];
  for (const file of files) {
    const name = file.slice(0, -".json".length);
    const text = await io.readText(`${from}/${file}`);
    const done = text === null ? null : await installTheme(io, `${appHome}/themes/${file}`, text, recorded[name]);
    // Persist each successful write before touching the next theme. If a first write is interrupted
    // before recording, identical bytes alone cannot distinguish it from a pre-existing user file.
    if (done) await recordTheme(io, recordPath, name, text);
    if (done === "written") written.push(name);
  }
  return written;
}

/** `last` is read first: an adoption by another writer after that read makes our CAS on it fail. */
async function readVariant(io, paths) {
  const last = await io.readText(paths.last);
  const marker = await io.readText(paths.marker);
  const installed = await io.readText(paths.layout);
  return { last, marker, installed };
}

/**
 * Records `text` as what Kumi wrote last, then marks the variant: reconcile() skips a variant
 * until its marker exists, and rewrites it from the base from then on.
 * @param {VariantState} state
 */
async function claim(io, paths, variant, state, text, writeMarker) {
  await ensureFolder(io, paths.marker);
  if (state.last !== text && !(await tryWrite(io, paths.last, text, state.last))) return false;
  if (!writeMarker) return true;
  return tryWrite(io, paths.marker, markerText(variant, null), state.marker);
}

/** @returns {Promise<InstallStatus>} */
async function createVariant(io, paths, variant, state, base) {
  await ensureFolder(io, paths.layout);
  // Stage the exact base before creating the missing layout, so a failed marker write is recoverable.
  if (!(await claim(io, paths, variant, state, base, false))) return "busy";
  if (!(await tryWrite(io, paths.layout, base, null))) return "busy";
  return await tryWrite(io, paths.marker, markerText(variant, null), state.marker) ? "created" : "busy";
}

/**
 * Adopts an identifiable gallery copy, creates a missing variant, and accepts verified Herdr
 * appends to a managed gallery layout. A checkout marker does not authorize re-adoption.
 * @param {InstallContext} ctx @returns {Promise<InstallStatus>}
 */
async function settleVariant(io, ctx, variant, base) {
  const paths = variantPaths(ctx.appHome, variant);
  const state = await readVariant(io, paths);
  const marker = parse(state.marker);
  const version = markerVersion(marker, variant);
  if (state.marker !== null) {
    if (version === 0) return "unmanaged";
    if (version === 1 || marker.source != null || state.installed === null || state.installed === state.last) {
      return "managed";
    }
    const pending = pendingIntents(await io.readText(paths.pending));
    if (pending.some(intent => explainsTransition(intent, state.last, state.installed))) return "managed";
  }

  if (state.installed === null) {
    if (!themesReady(base, ctx.themeNames)) return "waiting";
    return createVariant(io, paths, variant, state, base);
  }

  const installed = parse(state.installed);
  const previous = parse(state.last);
  const fromGallery = retainsHandlers(installed, previous) &&
    await verifiedAdditions(io, ctx.appHome, galleryAdditions(installed, parse(base)));
  const appended = state.marker === null ? null : handlerAdditions(installed, previous);
  const fromHerdr = appended?.length > 0 && await verifiedAdditions(io, ctx.appHome, appended);
  const creation = state.marker === null && state.installed === base && state.last === base;
  if (!fromGallery && !fromHerdr && !creation) return state.marker === null ? "unmanaged" : "managed";
  if (!themesReady(base, ctx.themeNames)) return "waiting";
  return await claim(io, paths, variant, state, state.installed, state.marker === null) ? "adopted" : "busy";
}

/** Copies `text` to kumi/backups/<date>/ (mods write under appHome only), never over another backup. */
async function backUp(io, ctx, variant, text) {
  const folder = `${ctx.appHome}/kumi/backups/${ctx.date}`;
  await io.mkdir(folder).catch(() => undefined);
  for (let index = 0; index < MAX_BACKUPS; index++) {
    const name = index ? `${variant}.${index}` : variant;
    const path = `${folder}/${name}.json`;
    const existing = await io.readText(path);
    if (existing === text) return path;
    if (existing === null && await tryWrite(io, path, text, null)) return path;
  }
  throw new Error(`No free backup name for ${variant} in ${folder}`);
}

/**
 * The palette's repair: back up an installed file Kumi didn't write, then take the variant over
 * (marker and last copy) so reconcile() rewrites it from the base.
 * @param {InstallContext} ctx @returns {Promise<InstallResult>}
 */
async function repairVariant(io, ctx, variant, base) {
  const paths = variantPaths(ctx.appHome, variant);
  const state = await readVariant(io, paths);
  if (!themesReady(base, ctx.themeNames)) return { variant, status: "waiting" };
  let backup;
  if (state.installed !== null && state.installed !== state.last) {
    backup = await backUp(io, ctx, variant, state.installed);
  }
  if (state.installed === null) {
    await ensureFolder(io, paths.layout);
    if (!(await tryWrite(io, paths.layout, base, null))) return { variant, status: "busy" };
  }
  const writeMarker = markerVersion(parse(state.marker), variant) === 0;
  if (!(await claim(io, paths, variant, state, state.installed ?? base, writeMarker))) {
    return { variant, status: "busy", backup };
  }
  const changed = backup !== undefined || state.installed === null || writeMarker;
  return { variant, status: changed ? "repaired" : "unchanged", backup };
}

/** @param {InstallContext & { repair: boolean }} ctx @returns {Promise<InstallResult>} */
async function settle(io, ctx, variant, base) {
  if (parse(base) === null) return { variant, status: "invalid-base" };
  const { layout } = variantPaths(ctx.appHome, variant);
  if (ctx.repair) return serializeVariant(layout, () => repairVariant(io, ctx, variant, base));
  const status = await serializeVariant(layout, () => settleVariant(io, ctx, variant, base));
  return { variant, status };
}

/**
 * One notice per distinct set of missing mods; `shown`: the set noticed last ("" for none).
 * @param {string[]} missing @param {string} shown
 */
export function missingModsNotice(missing, shown) {
  const key = missing.join(", ");
  if (!key || key === shown) return { key, notice: null };
  return {
    key,
    notice: {
      title: "Kumi: mods missing",
      body: `Kumi's layouts use ${key}, absent from mods/. Copy every mods/kumi-* folder of Kumi again.`,
      level: /** @type {const} */ ("warning"),
    },
  };
}

async function missingMods(io, appHome, bases) {
  const wanted = new Set(bases.flatMap(kumiMods));
  if (!wanted.size) return [];
  const present = await io.readDir(`${appHome}/mods`).catch(() => null);
  if (!present) return [];
  const have = new Set(present);
  return [...wanted].filter(name => !have.has(name)).sort();
}

/**
 * Installs Kumi's themes and settles each variant before reconcile(). `themeNames` is what
 * `themes()` lists: a variant naming another theme waits (`retry`), since Herdr would refuse it.
 * A second run with nothing new writes nothing.
 * @param {InstallIO} io
 * @param {{ appHome: string, themeNames?: string[] | null, repair?: boolean, date?: string }} options
 * @returns {Promise<InstallReport>}
 */
export async function bootstrap(io, { appHome, themeNames = null, repair = false, date = today() }) {
  const ctx = { appHome, themeNames, repair, date };
  const themes = await serializeVariant(`${appHome}/themes`, () => installThemes(io, appHome));
  const bases = await Promise.all(VARIANTS.map(variant => io.readText(variantPaths(appHome, variant).base)));
  const settled = await Promise.allSettled(VARIANTS.map((variant, index) => settle(io, ctx, variant, bases[index])));
  const variants = settled.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
  return {
    themes,
    variants,
    missingMods: await missingMods(io, appHome, bases.filter(Boolean)),
    retry: variants.some(({ status }) => RETRY.has(status)),
  };
}
