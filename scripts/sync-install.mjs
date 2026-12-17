#!/usr/bin/env node
// Usage: node scripts/sync-install.mjs [--check]
// Writes mods/kumi-tabs/install/ from the root layouts, themes/ and VERSION: what kumi-tabs installs when a gallery
// copied only the layouts and the mod folders. The root layouts name Herdr's built-in themes, so such a copy applies
// before Kumi's theme files exist; the bases here name Kumi's themes again. --check names each stale, missing or
// unknown file and exits 1.
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const INSTALL = "mods/kumi-tabs/install";
/** The themes each installed base names, by layout. */
export const KUMI_THEMES = {
  "herdr-kumi": { light: "kumi-light", dark: "kumi-dark" },
  "herdr-kumi-glass": { light: "kumi-glass-light", dark: "kumi-glass-dark" },
};
/** The only themes a root layout may name: a gallery copy holds no theme file, and Herdr refuses a layout whose theme is missing. */
export const BUILTIN_THEMES = ["graphite", "ink", "moss", "paper"];
const USAGE = "usage: node scripts/sync-install.mjs [--check]";

/** Formatted as scripts/glass-layout.mjs writes the layouts. */
export const layoutText = layout => `${JSON.stringify(layout, null, 2)}\n`;

function parseLayout(name, text) {
  let layout = null;
  try {
    layout = JSON.parse(text);
  } catch (e) {
    throw new Error(`layouts/${name}.json: ${e instanceof Error ? e.message : e}`);
  }
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) throw new Error(`layouts/${name}.json: not a JSON object`);
  return layout;
}

/** The base kumi-tabs installs for a root layout: the same layout, its root `theme` replaced in place by `theme`. */
export function installedLayout(layout, theme) {
  return layoutText({ ...layout, theme: { ...theme } });
}

function themeNames(theme) {
  if (typeof theme === "string") return [theme];
  if (theme && typeof theme === "object" && !Array.isArray(theme)) return Object.values(theme);
  return [];
}

/** Why a root layout's theme does not suit a gallery copy, or null. */
export function rootThemeProblem(layout) {
  const names = themeNames(layout?.theme);
  const builtins = BUILTIN_THEMES.join(", ");
  if (names.length === 0) return `no root theme: name Herdr's built-ins (${builtins})`;
  const foreign = names.filter(name => !BUILTIN_THEMES.includes(name));
  if (foreign.length === 0) return null;
  return `its root theme names ${foreign.join(", ")}, not one of Herdr's built-ins (${builtins}): a gallery copy would be refused`;
}

/** What install/ is made of: the root layouts' text, themes/*.json and VERSION as bytes. */
export function readSources(root = ROOT) {
  const layouts = {};
  for (const name of Object.keys(KUMI_THEMES)) layouts[name] = readFileSync(join(root, "layouts", `${name}.json`), "utf8");
  const themes = {};
  for (const file of readdirSync(join(root, "themes")).filter(file => file.endsWith(".json")).sort()) {
    themes[file] = readFileSync(join(root, "themes", file));
  }
  return { layouts, themes, version: readFileSync(join(root, "VERSION")) };
}

/** Every file install/ should hold, by its path in install/, as bytes. */
export function installFiles({ layouts, themes, version }) {
  const files = new Map();
  for (const [name, theme] of Object.entries(KUMI_THEMES)) {
    files.set(`layouts/${name}.json`, Buffer.from(installedLayout(parseLayout(name, layouts[name]), theme)));
  }
  for (const [file, bytes] of Object.entries(themes)) files.set(`themes/${file}`, Buffer.from(bytes));
  files.set("VERSION", Buffer.from(version));
  return files;
}

/** The root layouts' problems, one line each. */
export function sourceProblems({ layouts }) {
  return Object.entries(layouts).flatMap(([name, text]) => {
    const problem = rootThemeProblem(parseLayout(name, text));
    return problem ? [`layouts/${name}.json: ${problem}`] : [];
  });
}

/** Paths of `expected` missing from `actual` or holding other bytes, and paths of `actual` not expected. */
export function compareInstall(expected, actual) {
  const stale = [];
  const missing = [];
  for (const [path, bytes] of expected) {
    if (!actual.has(path)) missing.push(path);
    else if (!actual.get(path)?.equals(bytes)) stale.push(path);
  }
  const unknown = [...actual.keys()].filter(path => !expected.has(path)).sort();
  return { stale, missing, unknown };
}

function entryKind(path) {
  try {
    const stat = lstatSync(path);
    if (stat.isDirectory()) return "directory";
    return "other";
  } catch (e) {
    if (e?.code === "ENOENT") return "none";
    throw e;
  }
}

/** Every entry under `dir` but directories, by its path in `dir`: a regular file's bytes, else null (a link…). */
export function readInstall(dir) {
  const found = new Map();
  const walk = rel => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else found.set(path, entry.isFile() ? readFileSync(join(dir, path)) : null);
    }
  };
  if (entryKind(dir) === "directory") walk("");
  return found;
}

function pruneEmptyDirectories(dir, rel = "") {
  for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    pruneEmptyDirectories(dir, path);
    if (readdirSync(join(dir, path)).length === 0) rmdirSync(join(dir, path));
  }
}

/** Makes `dir` hold exactly `expected`; returns the paths written and removed. */
export function writeInstall(dir, expected) {
  const kind = entryKind(dir);
  if (kind === "other") throw new Error(`${dir}: not a directory; remove it, then run again`);
  const { stale, missing, unknown } = compareInstall(expected, readInstall(dir));
  // A stale entry may be a link: writing through it would change its target.
  for (const path of [...unknown, ...stale]) rmSync(join(dir, path), { force: true });
  if (kind === "directory") pruneEmptyDirectories(dir);
  const written = [...stale, ...missing].sort();
  for (const path of written) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), expected.get(path));
  }
  return { written, removed: unknown };
}

/** Every reason the root layouts or install/ don't make a gallery install, one line each. */
export function installProblems(root = ROOT) {
  const sources = readSources(root);
  const dir = join(root, INSTALL);
  const expected = installFiles(sources);
  const problems = sourceProblems(sources);
  if (entryKind(dir) === "other") return [...problems, `stale: ${INSTALL} (not a directory)`];
  const { stale, missing, unknown } = compareInstall(expected, readInstall(dir));
  for (const path of stale) problems.push(`stale: ${INSTALL}/${path}`);
  for (const path of missing) problems.push(`missing: ${INSTALL}/${path}`);
  for (const path of unknown) problems.push(`stale: ${INSTALL}/${path} (not generated)`);
  return problems;
}

function check(root, out) {
  const problems = installProblems(root);
  for (const problem of problems) out.error(problem);
  if (problems.some(problem => /^(stale|missing): /.test(problem))) out.error(`${INSTALL} is stale: run node scripts/sync-install.mjs`);
  if (problems.length) return 1;
  out.log(`${INSTALL}: up to date`);
  return 0;
}

function sync(root, out) {
  const sources = readSources(root);
  const { written, removed } = writeInstall(join(root, INSTALL), installFiles(sources));
  for (const path of written) out.log(`wrote ${INSTALL}/${path}`);
  for (const path of removed) out.log(`removed ${INSTALL}/${path}`);
  if (!written.length && !removed.length) out.log(`${INSTALL}: up to date`);
  const problems = sourceProblems(sources);
  for (const problem of problems) out.error(problem);
  return problems.length ? 1 : 0;
}

export function main(argv = process.argv.slice(2), root = ROOT, out = console) {
  if (argv.some(arg => arg !== "--check")) {
    out.error(USAGE);
    return 2;
  }
  try {
    if (argv.includes("--check")) return check(root, out);
    return sync(root, out);
  } catch (e) {
    out.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main();
