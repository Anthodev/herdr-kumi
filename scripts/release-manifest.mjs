#!/usr/bin/env node
// Usage: node scripts/release-manifest.mjs --archive <file> --tag vX.Y.Z --commit <sha> --output kumi-release.json
//        node scripts/release-manifest.mjs --verify-archive <file>
// Describes a release for Kumi's updater, which reads it from releases/latest/download/kumi-release.json: version,
// tag, commit, the archive's name, size and sha256, and the notes of the last versions. The archive is checked first:
// one top folder, herdr-kumi/, whose mods/kumi-* files are exactly those its install/manifest.txt lists. VERSION and
// CHANGELOG.md are read from the archive, the tagged tree, never from the working tree.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import { extractReleaseNotes, parseTag, TAG_RE } from "./release-notes.mjs";
import { MANIFEST, manifestText, modFiles, parseManifest } from "./sync-install.mjs";

export const SCHEMA = 1;
export const TOP = "herdr-kumi";
/** How many versions' notes a release carries, its own included. */
export const NOTES = 10;
const COMMIT_RE = /^[0-9a-f]{64}$/;
const USAGE = [
  "usage: node scripts/release-manifest.mjs --archive <file> --tag vX.Y.Z --commit <sha> --output <file>",
  "       node scripts/release-manifest.mjs --verify-archive <file>",
].join("\n");

export class ReleaseManifestError extends Error {}

/** The release asset release.yml builds for `tag`. */
export const archiveName = tag => `${TOP}-${tag}.tar.gz`;

// `## [<version>]`, alone or followed by ` - <date>`: a section heading as release-notes.mjs reads one.
const HEADING = /^## \[([^\]]*)\](?: - .*)?$/;

/** The released versions CHANGELOG.md has a section for, in its order (newest first). */
export function changelogVersions(changelog) {
  const versions = [];
  for (const line of String(changelog).replace(/\r\n?/g, "\n").split("\n")) {
    const match = HEADING.exec(line);
    if (match && TAG_RE.test(`v${match[1]}`) && !versions.includes(match[1])) versions.push(match[1]);
  }
  return versions;
}

const prerelease = version => parseTag(`v${version}`).prerelease;

/** The update dialog loads no image: a paragraph or a table that holds one would leave a blank there. */
const withoutImages = notes => notes.split(/\n{2,}/).filter(block => !/!\[[^\]]*\]\(/.test(block)).join("\n\n");

/** The notes of `version` and of the sections below it, `count` at most; a stable release skips release candidates. */
export function recentNotes(changelog, version, count = NOTES) {
  const versions = changelogVersions(changelog);
  const at = versions.indexOf(version);
  if (at < 0) throw new ReleaseManifestError(`no '## [${version}]' section in CHANGELOG.md`);
  const stable = !prerelease(version);
  const picked = versions.slice(at).filter(v => v === version || !stable || !prerelease(v)).slice(0, count);
  return Object.fromEntries(picked.map(v => [v, withoutImages(extractReleaseNotes(changelog, v))]));
}

/** kumi-release.json's content; `archive` is `{ name, bytes }`. */
export function releaseManifest({ tag, commit, version, changelog, archive }) {
  if (parseTag(tag).version !== version) throw new ReleaseManifestError(`VERSION says ${JSON.stringify(version)}, the tag ${tag}`);
  if (!COMMIT_RE.test(commit)) throw new ReleaseManifestError(`commit '${commit}' is not a full SHA-256 id (64 lowercase hex)`);
  if (archive.name !== archiveName(tag)) throw new ReleaseManifestError(`the archive is named ${archive.name}, not ${archiveName(tag)}`);
  return {
    schema: SCHEMA,
    version,
    tag,
    commit,
    archive: { name: archive.name, size: archive.bytes.length, sha256: createHash("sha256").update(archive.bytes).digest("hex") },
    notes: recentNotes(changelog, version),
  };
}

export const releaseText = release => `${JSON.stringify(release, null, 2)}\n`;

function manifestDiff(listed, found) {
  const problems = [];
  for (const [path, want] of listed) {
    const got = found.get(path);
    if (!got) problems.push(`missing from the archive: ${path}`);
    else if (got.mode !== want.mode || got.id !== want.id) problems.push(`differs from the manifest: ${path}`);
  }
  for (const path of found.keys()) if (!listed.has(path)) problems.push(`not in the manifest: ${path}`);
  return problems;
}

/** Every reason the archive extracted in `dir` isn't herdr-kumi/ with mods/kumi-* as its manifest lists them. */
export function archiveProblems(dir) {
  const top = readdirSync(dir).sort();
  if (top.length !== 1 || top[0] !== TOP) return [`the archive holds ${top.join(", ") || "nothing"} at its top, not ${TOP}/ alone`];
  const tree = join(dir, TOP);
  let text = null;
  try {
    text = readFileSync(join(tree, MANIFEST), "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") return [`the archive has no ${TOP}/${MANIFEST}`];
    throw e;
  }
  // Every file of the archive is tracked: no .gitignore applies.
  const found = modFiles(tree, { rules: [], skip: [MANIFEST] });
  const problems = manifestDiff(parseManifest(text), found);
  if (!problems.length && manifestText(found) !== text) problems.push(`${MANIFEST} is not sorted by path bytes`);
  return problems;
}

/** `use(dir)` on the archive extracted by tar into a temporary folder, removed afterwards. */
export function withExtracted(archive, use) {
  const dir = mkdtempSync(join(tmpdir(), "kumi-release-"));
  try {
    try {
      execFileSync("tar", ["-xzf", archive, "-C", dir], { stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      throw new ReleaseManifestError(`tar -xzf ${archive} failed: ${String(e.stderr || e.message).trim()}`);
    }
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const verifyArchive = archive => withExtracted(archive, archiveProblems);

/** kumi-release.json's content for the archive at `archive`, once it matches its manifest. */
export function describeArchive({ archive, tag, commit }) {
  return withExtracted(archive, dir => {
    const problems = archiveProblems(dir);
    if (problems.length) throw new ReleaseManifestError(`${archive} doesn't match its manifest:\n${problems.join("\n")}`);
    const tree = join(dir, TOP);
    return releaseManifest({
      tag,
      commit,
      version: readFileSync(join(tree, "VERSION"), "utf8").replace(/\n$/, ""),
      changelog: readFileSync(join(tree, "CHANGELOG.md"), "utf8"),
      archive: { name: basename(archive), bytes: readFileSync(archive) },
    });
  });
}

function args(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!["--archive", "--tag", "--commit", "--output", "--verify-archive"].includes(flag)) throw new Error(`unknown argument '${flag}'`);
    if (value === undefined || flag.slice(2) in opts) throw new Error(`${flag} takes one value, once`);
    opts[flag.slice(2)] = value;
  }
  const keys = Object.keys(opts).sort().join(" ");
  if (keys !== "verify-archive" && keys !== "archive commit output tag") throw new Error("--verify-archive alone, or all of --archive, --tag, --commit and --output");
  return opts;
}

function verify(archive, out) {
  const problems = verifyArchive(archive);
  for (const problem of problems) out.error(problem);
  if (problems.length) {
    out.error(`${archive}: its mods/kumi-* files don't match ${MANIFEST}`);
    return 1;
  }
  out.log(`${archive}: its mods/kumi-* files match ${MANIFEST}`);
  return 0;
}

export function main(argv = process.argv.slice(2), out = console) {
  let opts = null;
  try {
    opts = args(argv);
  } catch (e) {
    out.error(`${e.message}\n${USAGE}`);
    return 2;
  }
  try {
    if ("verify-archive" in opts) return verify(opts["verify-archive"], out);
    const release = describeArchive(opts);
    writeFileSync(opts.output, releaseText(release));
    const versions = Object.keys(release.notes).join(", ");
    out.log(`wrote ${opts.output}: ${release.tag}, ${release.archive.name} (${release.archive.size} bytes), notes of ${versions}`);
    return 0;
  } catch (e) {
    out.error(`release manifest: ${e instanceof Error ? e.message : e}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = main();
