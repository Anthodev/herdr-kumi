// Git blob ids and the texts that carry them: install/manifest.txt, `sha256sum` output and the release
// archive's `tar -tzvf` listing. Pure: updater.js runs the hashing and the listing through exec.
// The repo uses SHA-256 object ids, so a file's blob id is sha256(blobHeader(size) + content), what
// `git hash-object` prints there, computed without git:
// `{ printf 'blob %d\0' "$size"; cat "$file"; } | sha256sum`.

/** The manifest can't list itself (its id depends on its own text): the planner always takes the new one. */
export const MANIFEST_PATH = "mods/kumi-tabs/install/manifest.txt";
/** The archive's top folder (release.yml: `git archive --prefix=herdr-kumi/`). */
export const ARCHIVE_ROOT = "herdr-kumi";
/** Regular files only: a symlink (120000) or a submodule (160000) is refused. */
export const FILE_MODES = Object.freeze(["100644", "100755"]);
/** Bounds for the archive listing (the release is about 3,000 files and 4 MB unpacked). */
export const LISTING_LIMITS = Object.freeze({ entries: 20000, bytes: 256 * 1024 * 1024 });

const BLOB_ID = /^[0-9a-f]{64}$/;
const MANIFEST_LINE = /^(\d{6}) ([0-9a-f]{64}) (.+)$/;
const CHECKSUM_LINE = /^([0-9a-f]{64}) [ *](.+)$/;
// A backslash in a listed or hashed name is an escape (newline, non-ASCII in the C locale…): refused.
const UNSAFE_CHARS = /[\p{Cc}\\]/u;
const NAME_ESCAPES = new Map([["\\", "\\"], ["n", "\n"], ["r", "\r"]]);
// GNU tar: `-rw-r--r-- root/root  1234 2026-12-18 09:16 herdr-kumi/x` (one space before the name).
const GNU_ENTRY = /^(\S)\S{9} +\S+ +(\d+(?:,\d+)?) \d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})? (.*)$/;
// bsdtar (macOS) under LC_ALL=C: `-rw-r--r--  0 root   root  1234 Dec 18 09:16 herdr-kumi/x`.
const BSD_ENTRY = /^(\S)\S{9}[ +] +\d+ +\S+ +\S+ +(\d+(?:,\d+)?) +(?:\S+ +\d{1,2}|\d{1,2} +\S+) +(?:\d{1,2}:\d{2}|\d{4}) (.*)$/;

export class InvalidManifest extends Error { }
export class InvalidChecksums extends Error { }
export class UnsafeArchive extends Error { }

/**
 * @typedef {{ mode: string, id: string }} ManifestEntry
 * @typedef {{ hash: string, path: string }} Checksum
 * `size` is null for a device (`major,minor`), refused by validateTarListing anyway.
 * @typedef {{ type: string, size: number | null, name: string }} TarEntry
 * Paths are relative to herdr-kumi/; `dirs` leaves out the top folder itself.
 * @typedef {{ files: string[], dirs: string[], bytes: number }} ArchiveListing
 */

/** @param {unknown} id */
export function isBlobId(id) {
  return typeof id === "string" && BLOB_ID.test(id);
}

/** The bytes git hashes before a file's content: `blob <size>\0`. */
export function blobHeader(size) {
  if (!Number.isSafeInteger(size) || size < 0) throw new RangeError(`Not a file size: ${size}`);
  return `blob ${size}\0`;
}

function safeSegment(segment) {
  return segment !== "" && segment !== "." && segment !== "..";
}

/**
 * A repo-relative file path under `mods/kumi-<name>/`, safe to move around: no empty, `.` or `..`
 * segment, no backslash or control character.
 * @param {unknown} path
 */
export function isModPath(path) {
  if (typeof path !== "string" || UNSAFE_CHARS.test(path)) return false;
  const segments = path.split("/");
  return segments.length >= 3 && segments[0] === "mods" && /^kumi-./.test(segments[1]) &&
    segments.every(safeSegment);
}

/** Code point order, which is UTF-8 byte order: the order of `git ls-files`. */
export function comparePaths(a, b) {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const x = a.codePointAt(i);
    const y = b.codePointAt(i);
    if (x !== y) return x < y ? -1 : 1;
  }
  return Math.sign(a.length - b.length);
}

function lines(text) {
  const all = text.split("\n");
  if (all.at(-1) === "") all.pop();
  return all;
}

function manifestEntry(line, number) {
  const match = MANIFEST_LINE.exec(line);
  if (!match) throw new InvalidManifest(`manifest.txt line ${number} is not "<mode> <blob id> <path>"`);
  const [, mode, id, path] = match;
  if (!FILE_MODES.includes(mode)) throw new InvalidManifest(`manifest.txt line ${number}: mode ${mode} is not a regular file`);
  if (!isModPath(path) || path === MANIFEST_PATH) {
    throw new InvalidManifest(`manifest.txt line ${number}: ${JSON.stringify(path)} is not a mods/kumi-* file`);
  }
  return { mode, id, path };
}

/**
 * install/manifest.txt (`<mode> <blob id> <path>` per line, LF) → path → { mode, id }.
 * @param {string} text
 * @returns {Map<string, ManifestEntry>}
 */
export function parseManifest(text) {
  if (typeof text !== "string") throw new InvalidManifest("manifest.txt is not text");
  /** @type {Map<string, ManifestEntry>} */
  const entries = new Map();
  lines(text).forEach((line, index) => {
    const { mode, id, path } = manifestEntry(line, index + 1);
    if (entries.has(path)) throw new InvalidManifest(`manifest.txt lists ${path} twice`);
    entries.set(path, { mode, id });
  });
  if (!entries.size) throw new InvalidManifest("manifest.txt is empty");
  return entries;
}

/**
 * The manifest text for `entries`, sorted by path like `git ls-files`.
 * @param {Map<string, ManifestEntry>} entries
 */
export function serializeManifest(entries) {
  const text = [...entries].sort(([a], [b]) => comparePaths(a, b))
    .map(([path, { mode, id }]) => `${mode} ${id} ${path}\n`).join("");
  parseManifest(text);
  return text;
}

/** GNU coreutils escapes a name holding `\`, a newline or a CR, and marks its line with a leading `\`. */
function unescapeName(name, number) {
  let out = "";
  for (let i = 0; i < name.length; i++) {
    if (name[i] !== "\\") {
      out += name[i];
      continue;
    }
    const escaped = NAME_ESCAPES.get(name[i + 1]);
    if (escaped === undefined) throw new InvalidChecksums(`sha256sum line ${number}: bad escape in the file name`);
    out += escaped;
    i++;
  }
  return out;
}

function checksum(line, number) {
  const escaped = line.startsWith("\\");
  const match = CHECKSUM_LINE.exec(escaped ? line.slice(1) : line);
  if (!match) throw new InvalidChecksums(`sha256sum line ${number} is not "<hash>  <file>"`);
  return { hash: match[1], path: escaped ? unescapeName(match[2], number) : match[2] };
}

/**
 * `sha256sum` (or `shasum -a 256`) output, in order; a hashed stdin is named `-`.
 * @param {string} text
 * @returns {Checksum[]}
 */
export function parseSha256sum(text) {
  if (typeof text !== "string") throw new InvalidChecksums("sha256sum output is not text");
  return lines(text).map((line, index) => checksum(line, index + 1));
}

/**
 * A `tar -tzvf` listing (GNU tar, or bsdtar with LC_ALL=C) → its entries; an unreadable line is refused.
 * @param {string} text
 * @returns {TarEntry[]}
 */
export function parseTarListing(text) {
  if (typeof text !== "string") throw new UnsafeArchive("The archive listing is not text");
  return lines(text).map((line, index) => {
    const match = GNU_ENTRY.exec(line) ?? BSD_ENTRY.exec(line);
    if (!match) throw new UnsafeArchive(`The archive listing's line ${index + 1} is unreadable`);
    const [, type, size, name] = match;
    return { type, size: size.includes(",") ? null : Number(size), name };
  });
}

/** The entry's path under herdr-kumi/ ("" for the folder itself), or why it is refused. */
function entryPath({ type, size, name }) {
  const shown = JSON.stringify(name);
  if (type !== "-" && type !== "d") throw new UnsafeArchive(`${shown}: only files and folders are allowed`);
  // bsdtar lists a hard link as a file named "<name> link to <target>".
  if (UNSAFE_CHARS.test(name) || name.includes(" -> ") || name.includes(" link to ")) {
    throw new UnsafeArchive(`${shown}: unexpected characters or a link`);
  }
  const folder = type === "d";
  const bare = folder && name.endsWith("/") ? name.slice(0, -1) : name;
  if (bare === ARCHIVE_ROOT && folder) return "";
  if (!bare.startsWith(`${ARCHIVE_ROOT}/`)) throw new UnsafeArchive(`${shown} is outside ${ARCHIVE_ROOT}/`);
  const path = bare.slice(ARCHIVE_ROOT.length + 1);
  if (!path.split("/").every(safeSegment)) throw new UnsafeArchive(`${shown}: empty, . or .. in the path`);
  if (!folder && !Number.isSafeInteger(size)) throw new UnsafeArchive(`${shown}: bad size`);
  return path;
}

function underFile(path, files) {
  for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
    if (files.has(path.slice(0, slash))) return true;
  }
  return false;
}

/**
 * Refuses anything but regular files and folders under herdr-kumi/ (no link, device, absolute path,
 * `..`, duplicate, path under a file, or more than `limits`).
 * @param {TarEntry[]} entries
 * @param {{ entries?: number, bytes?: number }} [limits]
 * @returns {ArchiveListing}
 */
export function validateTarListing(entries, limits = LISTING_LIMITS) {
  const max = { ...LISTING_LIMITS, ...limits };
  if (!Array.isArray(entries) || !entries.length) throw new UnsafeArchive("The archive is empty");
  if (entries.length > max.entries) throw new UnsafeArchive(`The archive holds more than ${max.entries} entries`);
  /** @type {Map<string, number>} */
  const files = new Map();
  const dirs = new Set();
  for (const entry of entries) {
    const path = entryPath(entry);
    if (files.has(path) || dirs.has(path)) throw new UnsafeArchive(`${JSON.stringify(path)} appears twice in the archive`);
    if (entry.type === "d") dirs.add(path);
    else files.set(path, entry.size);
  }
  const bytes = [...files.values()].reduce((sum, size) => sum + size, 0);
  if (bytes > max.bytes) throw new UnsafeArchive(`The archive unpacks to more than ${max.bytes} bytes`);
  const nested = [...files.keys(), ...dirs].find(path => underFile(path, files));
  if (nested !== undefined) throw new UnsafeArchive(`${JSON.stringify(nested)} is inside a file`);
  dirs.delete("");
  return { files: [...files.keys()].sort(comparePaths), dirs: [...dirs].sort(comparePaths), bytes };
}
