// kumi: source for the synced names and palettes of Kumi's themes. Edit here, then run
// scripts/sync-eva.sh. Pure but for the `io` it is given, so tests run it in node.
//
// Kumi ships five theme files (themes/, and their pristine copies in kumi-tabs' install/). What a
// person makes of them, an accent, a Glass opacity, Catppuccin's variants, is a file of its own
// name derived from a shipped one, never written over it: those can be links into a checkout, and
// they are the updater's.
//   kumi-dark, kumi-light, kumi-glass-dark, kumi-glass-light   as shipped
//   …-accent          with the accent chosen for the family (one file, rewritten when it changes)
//   kumi-catppuccin, kumi-glass-catppuccin                     from catppuccin-mocha, with its accent
//   …-<0 to 100>      a Glass theme at that opacity
// A variant is Kumi's while its file holds what Kumi wrote last (RECORD, as install.js's
// themes.json for the shipped ones). Edited since, it changes on a click only, backed up first.
import { contrast, darkenTo } from "./color.js";
import { glassCatppuccin, withGlassOpacity } from "./glass-opacity.js";

/** Catppuccin Mocha's accents, in its own order. */
export const MOCHA = Object.freeze({
  rosewater: "#f5e0dc", flamingo: "#f2cdcd", pink: "#f5c2e7", mauve: "#cba6f7", red: "#f38ba8",
  maroon: "#eba0ac", peach: "#fab387", yellow: "#f9e2af", green: "#a6e3a1", teal: "#94e2d5",
  sky: "#89dceb", sapphire: "#74c7ec", blue: "#89b4fa", lavender: "#b4befe",
});

/** The same fourteen in Catppuccin Latte, the light flavor. */
export const LATTE = Object.freeze({
  rosewater: "#dc8a78", flamingo: "#dd7878", pink: "#ea76cb", mauve: "#8839ef", red: "#d20f39",
  maroon: "#e64553", peach: "#fe640b", yellow: "#df8e1d", green: "#40a02b", teal: "#179299",
  sky: "#04a5e5", sapphire: "#209fb5", blue: "#1e66f5", lavender: "#7287fd",
});

/** The accent choice that keeps a theme's own. */
export const OWN = "theme";
// The darkest surface an accent is read on in Light: its canvas, under the section titles.
export const LIGHT_SURFACE = "#d8d8de";

/**
 * The themes that share an accent, Glass or not. `key`: the shared value that remembers it;
 * `own`: whether the theme has an accent of its own to go back to (its default).
 * @typedef {"dark" | "catppuccin" | "light"} Family
 * @type {Readonly<Record<Family, { key: string, own: boolean }>>}
 */
export const FAMILIES = Object.freeze({
  dark: { key: "kumi.accent.dark", own: true },
  catppuccin: { key: "kumi.accent", own: false },
  light: { key: "kumi.accent.light", own: true },
});

/** @type {Readonly<Record<string, { family: Family, source: string, glass: boolean }>>} */
const BASES = Object.freeze({
  "kumi-dark": { family: "dark", source: "kumi-dark", glass: false },
  "kumi-catppuccin": { family: "catppuccin", source: "catppuccin-mocha", glass: false },
  "kumi-light": { family: "light", source: "kumi-light", glass: false },
  "kumi-glass-dark": { family: "dark", source: "kumi-glass-dark", glass: true },
  "kumi-glass-catppuccin": { family: "catppuccin", source: "catppuccin-mocha", glass: true },
  "kumi-glass-light": { family: "light", source: "kumi-glass-light", glass: true },
});

/**
 * A Kumi theme, whatever its accent and opacity. `accent`: it wears its family's chosen accent.
 * @typedef {{ base: string, family: Family, source: string, glass: boolean, accent: boolean, opacity: number | null }} Variant
 */

/** What a theme's name says, null when it isn't Kumi's. @param {unknown} name @returns {Variant | null} */
export function parseTheme(name) {
  // The bare palette, chosen from Herdr's own theme menu.
  if (name === "catppuccin-mocha") return { base: "kumi-catppuccin", ...BASES["kumi-catppuccin"], accent: false, opacity: null };
  const m = /^(kumi-(?:glass-)?(?:dark|catppuccin|light))(-accent)?(?:-(100|[1-9]?\d))?$/.exec(String(name ?? ""));
  if (!m) return null;
  const [, base, accent, opacity] = m;
  const known = BASES[base];
  if ((accent && !FAMILIES[known.family].own) || (opacity !== undefined && !known.glass)) return null;
  return { base, ...known, accent: Boolean(accent), opacity: opacity === undefined ? null : Number(opacity) };
}

/** Which of the panel's cards a theme's name belongs to, null for another's theme. @param {unknown} name */
export const themeBase = name => parseTheme(name)?.base ?? null;

/** The accent remembered for a family, from its shared value: one of the fourteen, or OWN. @param {Family} family @param {unknown} stored */
export function accentChoice(family, stored) {
  if (typeof stored === "string" && Object.prototype.hasOwnProperty.call(MOCHA, stored)) return stored;
  return FAMILIES[family].own ? OWN : "lavender";
}

/** An accent as a family shows it: Mocha's on dark, Latte's darkened until it reads on light. @param {Family} family @param {string} accent */
export function accentColor(family, accent) {
  return family === "light" ? darkenTo(LATTE[accent], LIGHT_SURFACE) : MOCHA[accent];
}

/** The name a base theme goes by with these choices. @param {string} base @param {string} accent @param {number | null} opacity */
export function variantName(base, accent, opacity) {
  const { family, glass } = BASES[base];
  const worn = FAMILIES[family].own && accent !== OWN ? "-accent" : "";
  return `${base}${worn}${glass && opacity !== null ? `-${opacity}` : ""}`;
}

/**
 * A base theme's colors with an accent and an opacity. The states keep their own colors.
 * @param {string} base @param {Record<string, string>} colors its source's @param {string} accent @param {number | null} opacity
 * @returns {Record<string, string>}
 */
export function variantColors(base, colors, accent, opacity) {
  const { family, glass } = BASES[base];
  let out = { ...colors };
  if (accent !== OWN) {
    out.accent = accentColor(family, accent);
    const ink = out.accent_foreground;
    if (!ink || contrast(ink, out.accent) < 4.5) out.accent_foreground = contrast("#ffffff", out.accent) >= 4.5 ? "#ffffff" : "#09090b";
  }
  if (base === "kumi-glass-catppuccin") out = glassCatppuccin(out);
  return glass && opacity !== null ? withGlassOpacity({ colors: out }, opacity).colors : out;
}

/** kumi-tabs' pristine copies of the shipped themes: what every variant is made from. */
const SHIPPED = "mods/kumi-tabs/install/themes";
/** What Kumi wrote last in each variant: { v: 1, variants: { <name>: <text> } }. */
const RECORD = "kumi/managed/variants.json";
// Any Glass opacity makes a file: the record stays small, and readable (readTextFile stops at 1 MiB).
const MAX_RECORDED = 40;
const MAX_ATTEMPTS = 5;
const MAX_BACKUPS = 50;
/**
 * `writeTextFile` refuses a file that no longer holds `expected`; `mkdir` makes the parents too.
 * @typedef {{ readTextFile: (path: string) => Promise<string | null>, writeTextFile: (path: string, text: string, expected: string | null) => Promise<unknown>, mkdir: (path: string) => Promise<unknown> }} ThemeIO
 */
/**
 * `text`: what a variant's file should hold; `old`: what it does; `known`: what Kumi wrote last.
 * @typedef {{ name: string, path: string, text: string, old: string | null, known: string | undefined }} Draft
 */

/** @param {string | null} text */
function parseObject(text) {
  try {
    const data = JSON.parse(text ?? "");
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

/** False when it can't be written, or no longer holds `expected`. @param {ThemeIO} io @param {string} path @param {string} text @param {string | null} expected */
async function tryWrite(io, path, text, expected) {
  try {
    await io.writeTextFile(path, text, expected);
    return true;
  } catch { return false; }
}

/** The record, empty when it is missing or unreadable. @param {ThemeIO} io @param {string} home */
async function readRecord(io, home) {
  const text = await io.readTextFile(`${home}/${RECORD}`).catch(() => null);
  const entries = Object.entries(parseObject(text)?.variants ?? {});
  /** @type {Map<string, string>} */
  const variants = new Map(entries.filter(([name, last]) => parseTheme(name) && typeof last === "string"));
  return { text, variants };
}

/** Remembers what Kumi leaves in a variant, among those that still have a file; false when it can't. @param {ThemeIO} io @param {string} home @param {string} name @param {string} written */
async function record(io, home, name, written) {
  await io.mkdir(`${home}/${RECORD.slice(0, RECORD.lastIndexOf("/"))}`).catch(() => undefined);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { text, variants } = await readRecord(io, home);
    if (variants.get(name) === written) return true;
    variants.delete(name);
    for (const other of variants.keys()) {
      const gone = await io.readTextFile(`${home}/themes/${other}.json`).then(there => there === null, () => false);
      if (gone) variants.delete(other);
    }
    const kept = [...variants, [name, written]].slice(-MAX_RECORDED);
    const next = `${JSON.stringify({ v: 1, variants: Object.fromEntries(kept) }, null, 2)}\n`;
    if (await tryWrite(io, `${home}/${RECORD}`, next, text)) return true;
  }
  return false;
}

/** Copies a variant's file to kumi/backups/<date>/, beside install.js's, never over another backup; throws when it can't. @param {ThemeIO} io @param {string} home @param {string} name @param {string} text */
async function backUp(io, home, name, text) {
  const now = new Date(), pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  const folder = `${home}/kumi/backups/${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  await io.mkdir(folder).catch(() => undefined);
  for (let index = 0; index < MAX_BACKUPS; index++) {
    const path = `${folder}/${index ? `${name}.${index}` : name}.json`;
    const there = await io.readTextFile(path);
    if (there === text || (there === null && await tryWrite(io, path, text, null))) return;
  }
  throw new Error(`no backup could be written in ${folder}`);
}

/** Null when it can't be made. @param {ThemeIO} io @param {string} home @param {string} name @param {string} base @param {string} accent @param {number | null} opacity @returns {Promise<Draft | null>} */
async function draft(io, home, name, base, accent, opacity) {
  const data = parseObject(await io.readTextFile(`${home}/${SHIPPED}/${BASES[base].source}.json`));
  if (!data?.colors?.background || !data.colors.chrome || !data.colors.foreground) return null;
  data.colors = variantColors(base, data.colors, accent, opacity);
  const path = `${home}/themes/${name}.json`;
  const old = await io.readTextFile(path);
  const { variants } = await readRecord(io, home);
  return { name, path, text: `${JSON.stringify(data, null, 2)}\n`, old, known: variants.get(name) };
}

/** Writes a variant's file unless it holds that already, then records it. @param {ThemeIO} io @param {string} home @param {Draft} d */
async function put(io, home, { name, path, text, old }) {
  if (old !== text) await io.writeTextFile(path, text, old);
  await record(io, home, name, text);
}

/** At a start, no one asked: a variant edited since Kumi wrote it stays. @param {ThemeIO} io @param {string} home @param {Draft} d */
async function follow(io, home, d) {
  const { name, text, old, known } = d;
  if (old !== null && old !== text && old !== known) {
    if (known !== undefined) return;
    // From 2.2.2 or before, which kept no record: edited or not, nobody can say. Backed up and
    // recorded as it is first: without a record, a later edit couldn't be told apart either.
    await backUp(io, home, name, old);
    if (!await record(io, home, name, old)) throw new Error(`${RECORD} could not be written`);
  }
  await put(io, home, d);
}

/**
 * A choice made in the Layout panel: makes sure its theme has an up-to-date file, and gives its
 * name; null when it can't be made. A shipped theme as it is needs none, and is never written. A
 * file Kumi didn't write as it is now is backed up first, and left as it is when that fails (throws).
 * @param {ThemeIO} io @param {string} home appHome() @param {string} base @param {string} accent @param {number | null} opacity
 * @returns {Promise<string | null>}
 */
export async function prepareVariant(io, home, base, accent, opacity) {
  const name = variantName(base, accent, opacity);
  if (name === BASES[base].source) return name;
  const d = await draft(io, home, name, base, accent, opacity);
  if (!d) return null;
  if (d.old !== null && d.old !== d.text && d.old !== d.known) await backUp(io, home, name, d.old);
  await put(io, home, d);
  return name;
}

/**
 * Brings the variants in use up to date with the shipped themes: after an update that changes a
 * palette, or an accent picked in the other layout. A variant edited by hand, and any other theme,
 * is left alone. Never throws: what could not be brought up to date is as it was, and told.
 * @param {ThemeIO} io @param {string} home @param {unknown[]} names the themes in use
 * @param {(key: string) => unknown} shared
 * @returns {Promise<string[]>} the problems met, one per variant
 */
export async function refreshVariants(io, home, names, shared) {
  const problems = [];
  for (const name of new Set(names)) {
    const v = parseTheme(name);
    if (!v || name === v.source) continue;
    const { key, own } = FAMILIES[v.family];
    try {
      const d = await draft(io, home, String(name), v.base, v.accent || !own ? accentChoice(v.family, shared(key)) : OWN, v.opacity);
      if (d) await follow(io, home, d);
    } catch (error) { problems.push(`${name}: ${error instanceof Error ? error.message : error}`); }
  }
  return problems;
}
