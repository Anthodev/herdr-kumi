#!/usr/bin/env node
// Usage: node scripts/sync-install.mjs [--check]
// Writes mods/kumi-tabs/install/ from the root layouts, themes/, VERSION and keys.json: what kumi-tabs installs when a
// gallery copied only the layouts and the mod folders. The root layouts name Herdr's built-in themes, so such a copy
// applies before Kumi's theme files exist; the bases here name Kumi's themes again. install/manifest.txt lists every
// file git tracks under mods/kumi-* but itself, as `git ls-files -s` without the stage: the updater tells a user's edits
// from a release's files by it, so it is regenerated with every commit, without git (a gallery copy has none).
// --check names each stale, missing or unknown file and exits 1.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const INSTALL = "mods/kumi-tabs/install";
const MANIFEST_FILE = "manifest.txt";
/** The manifest's path in the repo. */
export const MANIFEST = `${INSTALL}/${MANIFEST_FILE}`;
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

/** What install/ is made of: the root layouts' text, themes/*.json, VERSION and keys.json as bytes. */
export function readSources(root = ROOT) {
  const layouts = {};
  for (const name of Object.keys(KUMI_THEMES)) layouts[name] = readFileSync(join(root, "layouts", `${name}.json`), "utf8");
  const themes = {};
  for (const file of readdirSync(join(root, "themes")).filter(file => file.endsWith(".json")).sort()) {
    themes[file] = readFileSync(join(root, "themes", file));
  }
  return { layouts, themes, version: readFileSync(join(root, "VERSION")), keys: readFileSync(join(root, "keys.json")) };
}

/** Every file install/ should hold but the manifest, by its path in install/, as bytes. */
export function installFiles({ layouts, themes, version, keys }) {
  const files = new Map();
  for (const [name, theme] of Object.entries(KUMI_THEMES)) {
    files.set(`layouts/${name}.json`, Buffer.from(installedLayout(parseLayout(name, layouts[name]), theme)));
  }
  for (const [file, bytes] of Object.entries(themes)) files.set(`themes/${file}`, Buffer.from(bytes));
  files.set("VERSION", Buffer.from(version));
  files.set("keys.json", Buffer.from(keys));
  return files;
}

/** Git's id of a blob holding `bytes` in a SHA-256 repository (`git hash-object`): sha256 of `blob <size>\0` + bytes. */
export function blobId(bytes) {
  return createHash("sha256").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const escapeRe = text => text.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

// `**` is special as a whole path component only (`**/x`, `x/**`, `x/**/y`); anywhere else it is `*`.
function starToken(glob, i) {
  let end = i;
  while (glob[end + 1] === "*") end++;
  const whole = end > i && (i === 0 || glob[i - 1] === "/") && (end + 1 === glob.length || glob[end + 1] === "/");
  if (!whole) return { re: "[^/]*", end };
  if (end + 1 === glob.length) return { re: ".*", end };
  return { re: "(?:.*/)?", end: end + 1 };
}

// A bracket expression as git's wildmatch reads it: `!` or `^` negates, a leading `]` is literal, `\` escapes, and it
// never matches `/`.
function classToken(glob, start) {
  let i = start + 1;
  const negate = glob[i] === "!" || glob[i] === "^";
  if (negate) i++;
  const first = i;
  let body = "";
  for (; i < glob.length; i++) {
    const c = glob[i];
    if (c === "]" && i > first) return { re: `(?!/)[${negate ? "^" : ""}${body}]`, end: i };
    if (c === "[" && glob[i + 1] === ":") throw new Error(`.gitignore: ${glob}: character classes ([:name:]) are not supported`);
    if (c === "\\" && i + 1 < glob.length) body += escapeRe(glob[++i]);
    else body += c === "-" ? "-" : escapeRe(c);
  }
  throw new Error(`.gitignore: ${glob}: a '[' is never closed`);
}

function globToken(glob, i) {
  const c = glob[i];
  if (c === "*") return starToken(glob, i);
  if (c === "?") return { re: "[^/]", end: i };
  if (c === "[") return classToken(glob, i);
  if (c === "\\" && i + 1 < glob.length) return { re: escapeRe(glob[i + 1]), end: i + 1 };
  return { re: escapeRe(c), end: i };
}

/** A .gitignore pattern as a regular expression over a path, with git's wildmatch rules (`*` stays in one folder). */
function globRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const token = globToken(glob, i);
    re += token.re;
    i = token.end;
  }
  return new RegExp(`^${re}$`);
}

// Trailing spaces end a pattern unless escaped with a backslash, as in git's trim_trailing_spaces().
function trimTrailingSpaces(line) {
  let cut = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === " ") {
      if (cut < 0) cut = i;
      continue;
    }
    if (line[i] === "\\") i++;
    cut = -1;
  }
  return cut < 0 ? line : line.slice(0, cut);
}

function ignoreRule(line) {
  let pattern = trimTrailingSpaces(line.replace(/\r$/, ""));
  if (!pattern || pattern.startsWith("#")) return null;
  const negate = pattern.startsWith("!");
  if (negate) pattern = pattern.slice(1);
  const dirOnly = pattern.endsWith("/");
  if (dirOnly) pattern = pattern.slice(0, -1);
  // A slash at the start or in the middle ties the pattern to the root; else it matches a name at any depth.
  const anchored = pattern.includes("/");
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  if (!pattern) return null;
  return { negate, dirOnly, anchored, re: globRegExp(pattern) };
}

/** The rules of the repo's root .gitignore, in order. */
export function ignoreRules(text) {
  return String(text).split("\n").map(ignoreRule).filter(rule => rule !== null);
}

/** Whether git ignores the entry at `path` (from the repo root), its parent folders being kept: the last match wins. */
export function isIgnored(rules, path, isDir) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.re.test(rule.anchored ? path : name)) ignored = !rule.negate;
  }
  return ignored;
}

function readIgnoreRules(root) {
  try {
    return ignoreRules(readFileSync(join(root, ".gitignore"), "utf8"));
  } catch (e) {
    if (e?.code === "ENOENT") return [];
    throw e;
  }
}

const hasControl = text => [...text].some(c => c < " " || c === "\x7f");

function trackedFile(root, path, entry) {
  // A manifest line holds one path.
  if (hasControl(path)) throw new Error(`${JSON.stringify(path)}: a control character in a path under mods/`);
  if (entry.name === ".gitignore") throw new Error(`${path}: only the root .gitignore is read for the manifest; move its patterns there`);
  if (entry.isSymbolicLink()) throw new Error(`${path}: a symbolic link; the manifest records regular files only`);
  if (!entry.isFile()) throw new Error(`${path}: not a regular file; the manifest records regular files only`);
  const file = join(root, path);
  // Git records only the owner's execute bit.
  const mode = lstatSync(file).mode & 0o100 ? "100755" : "100644";
  return { mode, id: blobId(readFileSync(file)) };
}

/**
 * Every file git tracks under mods/kumi-* of `root` (those the root .gitignore doesn't ignore), by its path from the
 * root: `{ mode, id }` as `git ls-files -s` gives them. `skip` names paths (files or folders) left out.
 */
export function modFiles(root, { rules = readIgnoreRules(root), skip = [] } = {}) {
  const files = new Map();
  const visit = (path, entry) => {
    if (skip.includes(path) || isIgnored(rules, path, entry.isDirectory())) return;
    if (!entry.isDirectory()) {
      files.set(path, trackedFile(root, path, entry));
      return;
    }
    for (const child of readdirSync(join(root, path), { withFileTypes: true })) visit(`${path}/${child.name}`, child);
  };
  if (entryKind(join(root, "mods")) !== "directory" || isIgnored(rules, "mods", true)) return files;
  for (const entry of readdirSync(join(root, "mods"), { withFileTypes: true })) {
    if (entry.name.startsWith("kumi-")) visit(`mods/${entry.name}`, entry);
  }
  return files;
}

const byteOrder = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** `<mode> <id> <path>` per file, sorted by the paths' bytes as git's index is. */
export function manifestText(files) {
  return [...files.keys()].sort(byteOrder).map(path => `${files.get(path).mode} ${files.get(path).id} ${path}\n`).join("");
}

const MANIFEST_LINE = /^(100644|100755) ([0-9a-f]{64}) (.+)$/;

/** A manifest's files by path, as modFiles() gives them; throws on a malformed line. */
export function parseManifest(text) {
  const files = new Map();
  const lines = String(text).split("\n");
  if (lines.pop() !== "") throw new Error(`${MANIFEST}: the last line has no newline`);
  lines.forEach((line, i) => {
    const match = MANIFEST_LINE.exec(line);
    if (!match) throw new Error(`${MANIFEST}:${i + 1}: not '<mode> <sha256 blob id> <path>'`);
    if (files.has(match[3])) throw new Error(`${MANIFEST}:${i + 1}: ${match[3]} is listed twice`);
    files.set(match[3], { mode: match[1], id: match[2] });
  });
  return files;
}

/** The manifest of `root` once install/ holds exactly `files` (by their path in install/): what a sync writes. */
export function installedManifest(root, files) {
  const tracked = modFiles(root, { skip: [INSTALL] });
  for (const [path, bytes] of files) tracked.set(`${INSTALL}/${path}`, { mode: "100644", id: blobId(bytes) });
  return manifestText(tracked);
}

/** Every file install/ should hold, the manifest included, by its path in install/, as bytes. */
export function expectedInstall(root, sources) {
  const files = installFiles(sources);
  files.set(MANIFEST_FILE, Buffer.from(installedManifest(root, files)));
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

// install/ holds data only: the manifest records each of its files as 100644.
function installEntry(path, entry) {
  if (!entry.isFile() || lstatSync(path).mode & 0o100) return null;
  return readFileSync(path);
}

/** Every entry under `dir` but directories, by its path in `dir`: a regular file's bytes, else null (a link, an executable…). */
export function readInstall(dir) {
  const found = new Map();
  const walk = rel => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else found.set(path, installEntry(join(dir, path), entry));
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
  // The manifest last: it describes the files written before it.
  const written = [...stale, ...missing].sort().sort((a, b) => Number(a === MANIFEST_FILE) - Number(b === MANIFEST_FILE));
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
  const expected = expectedInstall(root, sources);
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
  const { written, removed } = writeInstall(join(root, INSTALL), expectedInstall(root, sources));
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
