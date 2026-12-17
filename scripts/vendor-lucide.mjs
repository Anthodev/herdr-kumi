#!/usr/bin/env node
// Vendors Lucide (lucide-static, ISC) into mods/kumi-side/icons/lucide/ for the Panels dialog's icon
// picker: one svg per icon and index.json, [{ n: name, t: "search words" }] from Lucide's tags. The
// icons live in a mod folder and carry their LICENSE (also kept as licenses/lucide-LICENSE) because a
// gallery install copies only the layouts and the mod folders. The package also ships its old names
// as copies of the same drawings: they are not vendored, they join the words of the icon they copy. A run downloads the pinned tarball, checks its integrity, unpacks it in a
// temporary folder and only reads it (nothing from the package runs). --check checks the vendored
// files, offline.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.94.0";
const TARBALL = `https://registry.npmjs.org/lucide-static/-/lucide-static-${VERSION}.tgz`;
const INTEGRITY = "sha512-g/BZwgqPboPZwtf7CUJgHCK//zBBzVB4xbFRSBEgY6vad5fFY+YkgIWvRtsxQHnW8QM1WlAkrL/wD48xk8QmuQ==";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "mods/kumi-side/icons/lucide";
const outDir = join(root, OUT);
const indexFile = join(outDir, "index.json");
const LICENSES = [`${OUT}/LICENSE`, "licenses/lucide-LICENSE"];
// The names lib/panel-settings.js accepts in `${LUCIDE_ICONS}/<name>.svg`.
const ICON_NAME = /^[a-z0-9-]+$/;
// What Lucide's drawings are made of; anything else (a script, a link, a style) stops the run.
const ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "line", "polygon", "polyline", "rect"]);
const ATTRIBUTES = new Set(["xmlns", "width", "height", "viewBox", "fill", "stroke", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points"]);

/** One line, like Kumi's own icons: no license comment (the LICENSE beside them), no CSS class. */
function normalizeSvg(text) {
  const flat = text.replace(/<!--[\s\S]*?-->/g, "").replace(/\sclass="[^"]*"/g, "").replace(/\s+/g, " ");
  return `${flat.replace(/\s*(\/?>)\s*/g, "$1").trim()}\n`;
}

function tagProblem(tag, attrs) {
  if (!ELEMENTS.has(tag)) return `element <${tag}>`;
  let rest = attrs;
  for (const [whole, attr] of attrs.matchAll(/\s([\w:-]+)="[^"<>]*"/g)) {
    if (!ATTRIBUTES.has(attr)) return `attribute ${attr} on <${tag}>`;
    rest = rest.replace(whole, "");
  }
  if (/^\s*\/?$/.test(rest)) return null;
  return `unexpected text in <${tag}>`;
}

/** Why a normalized svg is refused, or null. */
function svgProblem(text) {
  if (!/^<svg [^>]*>[\s\S]*<\/svg>\n$/.test(text)) return "not one <svg> element on one line";
  if (/<[!?]|&/.test(text)) return "a comment, declaration or entity";
  if (!text.slice(0, text.indexOf(">")).includes(' stroke="currentColor"')) return 'no stroke="currentColor"';
  for (const [, tag, attrs] of text.matchAll(/<([^\s/>]+)([^>]*)>/g)) {
    const problem = tagProblem(tag, attrs);
    if (problem) return problem;
  }
  return null;
}

/** The icon's search words: its tags' words, then its old names, minus its own name and parts. */
function iconWords(iconName, tags, aliases) {
  const own = new Set([iconName, ...iconName.split("-")]);
  const words = new Set();
  for (const word of [...tags.flatMap(tag => String(tag).toLowerCase().split(/\s+/)), ...aliases]) {
    if (word && !own.has(word)) words.add(word);
  }
  return [...words].join(" ");
}

function readIcons(pkg) {
  const icons = new Map();
  const files = readdirSync(join(pkg, "icons")).filter(file => file.endsWith(".svg")).sort();
  for (const file of files) {
    const iconName = file.slice(0, -".svg".length);
    if (!ICON_NAME.test(iconName)) throw new Error(`unexpected icon file name: ${file}`);
    const svg = normalizeSvg(readFileSync(join(pkg, "icons", file), "utf8"));
    const problem = svgProblem(svg);
    if (problem) throw new Error(`icons/${file}: ${problem}`);
    icons.set(iconName, svg);
  }
  return icons;
}

function readTags(pkg) {
  let tags;
  try {
    tags = JSON.parse(readFileSync(join(pkg, "tags.json"), "utf8"));
  } catch (e) {
    throw new Error(`tags.json: ${e instanceof Error ? e.message : e}`);
  }
  const valid = list => Array.isArray(list) && list.every(tag => typeof tag === "string");
  if (!tags || typeof tags !== "object" || !Object.values(tags).every(valid)) throw new Error("tags.json: not { name: [tags] }");
  return tags;
}

/** Tagged icons, plus any untagged one that copies no tagged drawing; the copies become words. */
function buildIndex(icons, tags) {
  const tagged = iconName => Object.hasOwn(tags, iconName);
  const firstOf = new Map();
  for (const [iconName, svg] of icons) if (tagged(iconName) && !firstOf.has(svg)) firstOf.set(svg, iconName);
  const aliases = new Map();
  const kept = [];
  for (const [iconName, svg] of icons) {
    const twin = tagged(iconName) ? undefined : firstOf.get(svg);
    if (twin === undefined) { kept.push(iconName); continue; }
    aliases.set(twin, [...(aliases.get(twin) ?? []), iconName]);
  }
  return kept.sort().map(iconName => ({ n: iconName, t: iconWords(iconName, tags[iconName] ?? [], aliases.get(iconName) ?? []) }));
}

const indexText = index => `[\n${index.map(icon => JSON.stringify(icon)).join(",\n")}\n]\n`;

function writeVendored(icons, index, license) {
  mkdirSync(outDir, { recursive: true });
  const keep = new Set(index.map(icon => `${icon.n}.svg`));
  for (const file of readdirSync(outDir)) {
    if (file.endsWith(".svg") && !keep.has(file)) rmSync(join(outDir, file));
  }
  for (const { n } of index) writeFileSync(join(outDir, `${n}.svg`), icons.get(n));
  writeFileSync(indexFile, indexText(index));
  for (const file of LICENSES) writeFileSync(join(root, file), license);
}

async function download() {
  const response = await fetch(TARBALL);
  if (!response.ok) throw new Error(`${TARBALL}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (integrity !== INTEGRITY) throw new Error(`lucide-static ${VERSION}: integrity mismatch (${integrity})`);
  return bytes;
}

function vendoredBytes() {
  return readdirSync(outDir).reduce((sum, file) => sum + statSync(join(outDir, file)).size, 0);
}

async function vendor() {
  const tmp = mkdtempSync(join(tmpdir(), "kumi-lucide-"));
  try {
    const archive = join(tmp, "lucide-static.tgz");
    writeFileSync(archive, await download());
    const unpacked = join(tmp, "unpacked");
    mkdirSync(unpacked);
    execFileSync("tar", ["-xzf", archive, "-C", unpacked,
      "package/package.json", "package/LICENSE", "package/tags.json", "package/icons"], { stdio: ["ignore", "ignore", "inherit"] });
    const pkg = join(unpacked, "package");
    const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
    if (manifest.name !== "lucide-static" || manifest.version !== VERSION) {
      throw new Error(`unexpected package ${manifest.name}@${manifest.version}`);
    }
    const icons = readIcons(pkg);
    const index = buildIndex(icons, readTags(pkg));
    writeVendored(icons, index, readFileSync(join(pkg, "LICENSE"), "utf8"));
    const kb = Math.round(vendoredBytes() / 1024);
    console.log(`lucide-static ${VERSION}: ${index.length} icons (${icons.size - index.length} old names as words), ${OUT} ${kb} KB`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function entryProblem(entry, previous) {
  const keys = entry && typeof entry === "object" ? Object.keys(entry).join(",") : "";
  if (keys !== "n,t" || typeof entry.n !== "string" || typeof entry.t !== "string") return "not { n, t } strings";
  if (!ICON_NAME.test(entry.n)) return "a name outside [a-z0-9-]";
  if (entry.t !== entry.t.trim() || entry.t.includes("  ") || entry.t !== entry.t.toLowerCase()) return "words not lower case, one space apart";
  if (previous !== null && entry.n <= previous) return "out of order or repeated";
  const file = join(outDir, `${entry.n}.svg`);
  if (!existsSync(file)) return "no svg";
  return svgProblem(readFileSync(file, "utf8"));
}

function readIndex(problems) {
  try {
    const text = readFileSync(indexFile, "utf8");
    const index = JSON.parse(text);
    if (!Array.isArray(index)) { problems.push(`${OUT}/index.json: not an array`); return []; }
    if (text !== indexText(index)) problems.push(`${OUT}/index.json: not one entry per line, as written here`);
    return index;
  } catch (e) {
    problems.push(`${OUT}/index.json: ${e instanceof Error ? e.message : e}`);
    return [];
  }
}

/** Both copies of Lucide's license: present, its ISC text, and the same. */
function licenseProblems() {
  const problems = [];
  const texts = LICENSES.map(file => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null));
  LICENSES.forEach((file, i) => {
    if (!texts[i]?.startsWith("ISC License")) problems.push(`${file}: missing or not Lucide's ISC license`);
  });
  if (!problems.length && texts[0] !== texts[1]) problems.push(`${LICENSES[0]}: differs from ${LICENSES[1]}`);
  return problems;
}

function check() {
  const problems = [];
  const index = readIndex(problems);
  let previous = null;
  for (const entry of index) {
    const problem = entryProblem(entry, previous);
    if (problem) problems.push(`${OUT}/index.json: ${JSON.stringify(entry?.n ?? entry)}: ${problem}`);
    if (typeof entry?.n === "string") previous = entry.n;
  }
  const listed = new Set(index.map(entry => `${entry?.n}.svg`));
  const files = existsSync(outDir) ? readdirSync(outDir) : [];
  for (const file of files) {
    if (file !== "index.json" && file !== "LICENSE" && !listed.has(file)) problems.push(`${OUT}/${file}: not in index.json`);
  }
  problems.push(...licenseProblems());
  if (index.length === 0) problems.push(`${OUT}: no icons`);
  for (const problem of problems.slice(0, 20)) console.error(problem);
  if (problems.length > 20) console.error(`… and ${problems.length - 20} more`);
  if (problems.length) {
    console.error(`${OUT} is stale or damaged: run node scripts/vendor-lucide.mjs`);
    return false;
  }
  console.log(`${OUT}: ${index.length} icons, ${Math.round(vendoredBytes() / 1024)} KB, consistent with index.json`);
  return true;
}

try {
  if (process.argv.includes("--check")) process.exitCode = check() ? 0 : 1;
  else await vendor();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
