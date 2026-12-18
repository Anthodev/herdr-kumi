// Kumi's release contract and update policy: X.Y.Z versions, the kumi-release.json asset (schema 1,
// built by the release workflow), the fixed GitHub URLs or a loopback test source, the effective mode
// and when to look again. Pure: updater.js fetches, reads the environment and keeps the clock.

export const REPO = "Anthodev/herdr-kumi";
export const RELEASE_ASSET = "kumi-release.json";
export const RELEASE_SCHEMA = 1;
/** The archive's size limit, as curl's `--max-filesize 50M`. */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
/** @type {readonly string[]} */
export const MODES = Object.freeze(["notify", "auto", "off"]);
export const DEFAULT_MODE = "notify";
export const FIRST_CHECK_DELAY = 60 * 1000;
export const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
export const RETRY_DELAY = 60 * 60 * 1000;

const GITHUB_WEB = `https://github.com/${REPO}`;
const GITHUB_GIT = `https://github.com/${REPO}.git`;
const GITHUB_API = `https://api.github.com/repos/${REPO}`;
const LOOPBACK_REFUSED = "Update source ignored: only http://127.0.0.1:<port>/<path> is allowed";
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const HEX64 = /^[0-9a-f]{64}$/;
const LOOPBACK = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})((?:\/[A-Za-z0-9._~-]+)*)\/?$/;

export class InvalidRelease extends Error { }

/**
 * @typedef {{ major: number, minor: number, patch: number }} Version
 * @typedef {{ name: string, size: number, sha256: string }} ReleaseArchive
 * `notes`: version → markdown, the last few versions up to this one.
 * @typedef {{ schema: 1, version: string, tag: string, commit: string, archive: ReleaseArchive,
 *   notes: Readonly<Record<string, string>> }} Release
 * Where releases come from; `warning` says why a given override was refused.
 * @typedef {{ kind: "github" | "loopback", web: string, git: string, api: string, warning: string | null }} ReleaseSource
 * @typedef {{ mode?: string, off_because?: string | null }} HerdrUpdates
 */

/** @type {ReleaseSource} */
export const GITHUB_SOURCE = Object.freeze({
  kind: "github", web: GITHUB_WEB, git: GITHUB_GIT, api: GITHUB_API, warning: null,
});

function shown(value) {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** @returns {value is Record<string, any>} */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * `X.Y.Z` only: no `v`, pre-release, build or leading zero.
 * @param {unknown} text
 * @returns {Version | null}
 */
export function parseVersion(text) {
  const match = typeof text === "string" ? VERSION.exec(text) : null;
  if (!match) return null;
  const [major, minor, patch] = match.slice(1).map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  return { major, minor, patch };
}

function version(text) {
  const parsed = parseVersion(text);
  if (!parsed) throw new InvalidRelease(`Not an X.Y.Z version: ${shown(text)}`);
  return parsed;
}

/** -1, 0 or 1; throws InvalidRelease unless both are X.Y.Z. */
export function compareVersions(a, b) {
  const x = version(a);
  const y = version(b);
  return Math.sign(x.major - y.major || x.minor - y.minor || x.patch - y.patch);
}

export function tagOf(text) {
  version(text);
  return `v${text}`;
}

/** The release archive's file name (release.yml). */
export function archiveName(text) {
  version(text);
  return `herdr-kumi-v${text}.tar.gz`;
}

/** `git fetch` refspec for exactly the version's tag. */
export function tagRefspec(text) {
  const tag = tagOf(text);
  return `+refs/tags/${tag}:refs/tags/${tag}`;
}

function validateArchive(archive, text) {
  if (!isRecord(archive)) throw new InvalidRelease("kumi-release.json: archive is not an object");
  if (archive.name !== archiveName(text)) {
    throw new InvalidRelease(`kumi-release.json: archive ${shown(archive.name)} is not ${archiveName(text)}`);
  }
  const { size, sha256 } = archive;
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ARCHIVE_BYTES) {
    throw new InvalidRelease(`kumi-release.json: bad archive size ${shown(size)}`);
  }
  if (typeof sha256 !== "string" || !HEX64.test(sha256)) {
    throw new InvalidRelease(`kumi-release.json: bad archive sha256 ${shown(sha256)}`);
  }
  return Object.freeze({ name: archive.name, size, sha256 });
}

function validateNotes(notes) {
  if (!isRecord(notes)) throw new InvalidRelease("kumi-release.json: notes is not an object");
  const bad = Object.entries(notes).find(([key, markdown]) => !parseVersion(key) || typeof markdown !== "string");
  if (bad) throw new InvalidRelease(`kumi-release.json: bad note for ${shown(bad[0])}`);
  return Object.freeze({ ...notes });
}

/**
 * Checks kumi-release.json (parsed) and returns its known fields, frozen.
 * @param {unknown} json
 * @returns {Release}
 */
export function validateRelease(json) {
  if (!isRecord(json)) throw new InvalidRelease("kumi-release.json is not an object");
  if (json.schema !== RELEASE_SCHEMA) throw new InvalidRelease(`kumi-release.json: unsupported schema ${shown(json.schema)}`);
  const text = json.version;
  version(text);
  if (json.tag !== tagOf(text)) throw new InvalidRelease(`kumi-release.json: tag ${shown(json.tag)} is not v${text}`);
  if (typeof json.commit !== "string" || !HEX64.test(json.commit)) {
    throw new InvalidRelease(`kumi-release.json: bad commit ${shown(json.commit)}`);
  }
  const archive = validateArchive(json.archive, text);
  const notes = validateNotes(json.notes);
  return Object.freeze({ schema: RELEASE_SCHEMA, version: text, tag: json.tag, commit: json.commit, archive, notes });
}

/**
 * kumi-release.json as fetched (text) → validateRelease.
 * @param {string} text
 * @returns {Release}
 */
export function parseRelease(text) {
  if (typeof text !== "string") throw new InvalidRelease("kumi-release.json is not text");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new InvalidRelease("kumi-release.json is not JSON");
  }
  return validateRelease(json);
}

function loopbackBase(text) {
  const match = LOOPBACK.exec(text);
  if (!match || Number(match[1]) > 65535) return null;
  if (match[2].split("/").some(segment => segment === "." || segment === "..")) return null;
  return `http://127.0.0.1:${match[1]}${match[2]}`;
}

/**
 * GitHub, or a loopback test server when `override` (e.g. KUMI_UPDATE_SOURCE, trimmed) is exactly
 * `http://127.0.0.1:<port>[/<path>]`. Any other override is refused: GitHub stays the source and
 * `warning` says so. A loopback source serves GitHub's layout under its base: `releases/latest/download/…`,
 * `releases/download/<tag>/…`, `herdr-kumi.git` and `api/git/blobs/<id>`.
 * @param {unknown} override
 * @returns {ReleaseSource}
 */
export function resolveSource(override) {
  const text = typeof override === "string" ? override.trim() : override;
  if (text === undefined || text === null || text === "") return GITHUB_SOURCE;
  const base = typeof text === "string" ? loopbackBase(text) : null;
  if (!base) return Object.freeze({ ...GITHUB_SOURCE, warning: LOOPBACK_REFUSED });
  return Object.freeze({ kind: "loopback", web: base, git: `${base}/herdr-kumi.git`, api: `${base}/api`, warning: null });
}

/** @param {ReleaseSource} [source] */
export function latestReleaseUrl(source = GITHUB_SOURCE) {
  return `${source.web}/releases/latest/download/${RELEASE_ASSET}`;
}

/**
 * Built only from a version that passes validation.
 * @param {Pick<Release, "version" | "tag" | "archive">} release
 * @param {ReleaseSource} [source]
 */
export function archiveUrl(release, source = GITHUB_SOURCE) {
  const name = archiveName(release.version);
  if (release.tag !== tagOf(release.version) || release.archive?.name !== name) {
    throw new InvalidRelease(`Archive ${shown(release.archive?.name)} does not belong to ${release.version}`);
  }
  return `${source.web}/releases/download/${release.tag}/${name}`;
}

/** @param {ReleaseSource} [source] */
export function gitFetchUrl(source = GITHUB_SOURCE) {
  return source.git;
}

/**
 * The GitHub API's blob (base64 JSON), the fallback for a merge base.
 * @param {string} id
 * @param {ReleaseSource} [source]
 */
export function blobApiUrl(id, source = GITHUB_SOURCE) {
  if (typeof id !== "string" || !HEX64.test(id)) throw new InvalidRelease(`Not a blob id: ${shown(id)}`);
  return `${source.api}/git/blobs/${id}`;
}

/**
 * The release notes newer than `installed` (all of them when it isn't X.Y.Z), up to the release's own
 * version, newest first.
 * @param {Pick<Release, "version" | "notes">} release
 * @param {string | null} installed
 * @returns {{ version: string, markdown: string }[]}
 */
export function notesSince(release, installed) {
  const floor = parseVersion(installed) ? installed : null;
  return Object.keys(release.notes)
    .filter(key => parseVersion(key) && compareVersions(key, release.version) <= 0)
    .filter(key => floor === null || compareVersions(key, floor) > 0)
    .sort((a, b) => compareVersions(b, a))
    .map(key => ({ version: key, markdown: release.notes[key] }));
}

/**
 * The mode in effect: the person's choice (`kumi.updates.mode`), else `off` when Herdr's own updates
 * are off (`updates().mode` or `off_because`), else `notify`.
 * @param {{ userMode?: string | null, herdrUpdates?: HerdrUpdates | null }} [choice]
 * @returns {string}
 */
export function defaultMode({ userMode, herdrUpdates } = {}) {
  if (MODES.includes(userMode)) return userMode;
  if (herdrUpdates?.mode === "off" || herdrUpdates?.off_because) return "off";
  return DEFAULT_MODE;
}

/** The wait after `failures` failed looks in a row: 1 h, doubling, at most CHECK_INTERVAL. */
export function retryDelay(failures) {
  if (!(failures >= 1)) return 0;
  return Math.min(CHECK_INTERVAL, RETRY_DELAY * 2 ** Math.min(Math.floor(failures) - 1, 16));
}

/** A time (ms or ISO text) capped at `now`, so a clock that went back can't postpone a look; else null. */
function pastTime(value, now) {
  const time = typeof value === "string" ? Date.parse(value) : value;
  return typeof time === "number" && Number.isFinite(time) ? Math.min(time, now) : null;
}

/**
 * When to look for a release next (ms, never before `now`), or null for never. The first look waits
 * FIRST_CHECK_DELAY after `startedAt`, the next CHECK_INTERVAL after the last success (`checkedAt`, ms
 * or ISO); after `failures` failed looks in a row, the last at `failedAt`, retryDelay(failures). `force`
 * (Check now) looks now, even in mode `off`, which otherwise never looks.
 * @param {{ now: number, startedAt?: number, checkedAt?: number | string | null,
 *   failedAt?: number | string | null, failures?: number, force?: boolean, mode?: string }} state
 * @returns {number | null}
 */
export function nextCheckAt({ now, startedAt, checkedAt, failedAt, failures, force, mode }) {
  if (force) return now;
  if (mode === "off") return null;
  let at = (Number.isFinite(startedAt) ? startedAt : now) + FIRST_CHECK_DELAY;
  const checked = pastTime(checkedAt, now);
  if (checked !== null) at = Math.max(at, checked + CHECK_INTERVAL);
  const failed = pastTime(failedAt, now);
  if (failed !== null && failures >= 1) at = Math.max(at, failed + retryDelay(failures));
  return Math.max(at, now);
}
