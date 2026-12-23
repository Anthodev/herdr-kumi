import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  NOTES, ReleaseManifestError, TOP, archiveName, changelogVersions, main, recentNotes, releaseManifest, releaseText,
  verifyArchive,
} from "../scripts/release-manifest.mjs";
import { MANIFEST, manifestText, modFiles } from "../scripts/sync-install.mjs";

const OLDER = ["1.3.0", "1.2.0", "1.1.0", "1.0.0", "0.9.0", "0.8.0", "0.7.0", "0.6.0", "0.5.0", "0.4.0", "0.3.0"];
const CHANGELOG = [
  "# Changelog\n\n## [Unreleased]\n\n- next\n",
  "## [1.4.0] - 2026-12-20\n\nFour.\n\n### Fixed\n\n- a fix\n",
  "## [1.4.0-rc.1]\n\nFour, early.\n",
  ...OLDER.map(v => `## [${v}] - 2026-12-01\n\nNotes of ${v}.\n`),
].join("\n");
const COMMIT = "c".repeat(64);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

test("a release carries its notes and those of the sections below, ten at most, newest first", () => {
  assert.deepEqual(changelogVersions(CHANGELOG), ["1.4.0", "1.4.0-rc.1", ...OLDER]);
  const stable = recentNotes(CHANGELOG, "1.4.0");
  assert.deepEqual(Object.keys(stable), ["1.4.0", ...OLDER.slice(0, NOTES - 1)], "a stable release skips release candidates");
  assert.equal(stable["1.4.0"], "Four.\n\n### Fixed\n\n- a fix\n");
  assert.equal(stable["1.3.0"], "Notes of 1.3.0.\n");
  assert.deepEqual(Object.keys(recentNotes(CHANGELOG, "1.4.0-rc.1")), ["1.4.0-rc.1", ...OLDER.slice(0, NOTES - 1)]);
  assert.deepEqual(Object.keys(recentNotes(CHANGELOG, "1.1.0", 3)), ["1.1.0", "1.0.0", "0.9.0"]);
  assert.deepEqual(Object.keys(recentNotes(CHANGELOG, "0.3.0")), ["0.3.0"]);
  assert.throws(() => recentNotes(CHANGELOG, "2.0.0"), /no '## \[2\.0\.0\]' section/);
  assert.throws(() => recentNotes("## [1.0.0]\n\n## [0.9.0]\nx\n", "1.0.0"), /empty/);
});

test("the notes the app shows leave out what holds an image", () => {
  const table = "| Before | After |\n| --- | --- |\n| ![a](https://x/a.png) | ![b](https://x/b.png) |";
  const notes = recentNotes(`## [1.0.0]\n\nNew look.\n\n${table}\n\n![c](https://x/c.png)\n\n- a [link](https://x)\n`, "1.0.0");
  assert.equal(notes["1.0.0"], "New look.\n\n- a [link](https://x)\n");
});

const archiveOf = tag => ({ name: archiveName(tag), bytes: Buffer.from("archive bytes") });

test("kumi-release.json names the release, its commit and its archive, and refuses what doesn't agree", () => {
  const release = releaseManifest({ tag: "v1.4.0", commit: COMMIT, version: "1.4.0", changelog: CHANGELOG, archive: archiveOf("v1.4.0") });
  assert.deepEqual(Object.keys(release), ["schema", "version", "tag", "commit", "archive", "notes"]);
  assert.deepEqual({ ...release, notes: undefined }, {
    schema: 1, version: "1.4.0", tag: "v1.4.0", commit: COMMIT, notes: undefined,
    archive: { name: "herdr-kumi-v1.4.0.tar.gz", size: 13, sha256: sha256("archive bytes") },
  });
  assert.equal(Object.keys(release.notes).length, NOTES);
  assert.deepEqual(JSON.parse(releaseText(release)), release);
  assert.match(releaseText(release), /\n$/);

  const make = changes => releaseManifest({
    tag: "v1.4.0", commit: COMMIT, version: "1.4.0", changelog: CHANGELOG, archive: archiveOf("v1.4.0"), ...changes,
  });
  assert.throws(() => make({ version: "1.3.0" }), /VERSION says "1\.3\.0", the tag v1\.4\.0/);
  assert.throws(() => make({ version: "1.4.0\r" }), ReleaseManifestError);
  assert.throws(() => make({ tag: "1.4.0" }), /not a release tag/);
  for (const commit of ["c".repeat(40), "C".repeat(64), `${COMMIT}\n`]) assert.throws(() => make({ commit }), /full SHA-256 id/);
  assert.throws(() => make({ archive: { name: "herdr-kumi-1.4.0.tar.gz", bytes: Buffer.from("") } }), /not herdr-kumi-v1\.4\.0\.tar\.gz/);
  assert.equal(make({ tag: "v1.4.0-rc.1", version: "1.4.0-rc.1", archive: archiveOf("v1.4.0-rc.1") }).tag, "v1.4.0-rc.1");
});

// An archive as release.yml packs it: herdr-kumi/ with mods, VERSION and CHANGELOG.md; `change` alters it after the
// manifest was written.
function pack(t, change = () => {}) {
  const work = mkdtempSync(join(tmpdir(), "kumi release-manifest "));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const src = join(work, "src");
  const tree = join(src, TOP);
  const write = (path, text, mode = 0o644) => {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), text);
    chmodSync(join(tree, path), mode);
  };
  write("mods/kumi-a/main.js", "export default 1;\n");
  write("mods/kumi-a/run.sh", "#!/bin/sh\n", 0o755);
  write("mods/kumi-tabs/install/VERSION", "1.4.0\n");
  write("VERSION", "1.4.0\n");
  write("CHANGELOG.md", CHANGELOG);
  write(MANIFEST, manifestText(modFiles(tree, { rules: [], skip: [MANIFEST] })));
  change({ src, tree, write });
  const archive = join(work, archiveName("v1.4.0"));
  execFileSync("tar", ["-czf", archive, "-C", src, "."]);
  return { work, archive };
}

function cli(...argv) {
  const lines = [];
  const code = main(argv, { log: line => lines.push(line), error: line => lines.push(line) });
  return { code, lines };
}

test("an archive matching its manifest is verified and described in kumi-release.json", t => {
  const { work, archive } = pack(t);
  assert.deepEqual(verifyArchive(archive), []);
  assert.deepEqual(cli("--verify-archive", archive), { code: 0, lines: [`${archive}: its mods/kumi-* files match ${MANIFEST}`] });

  const output = join(work, "kumi-release.json");
  const run = cli("--archive", archive, "--tag", "v1.4.0", "--commit", COMMIT, "--output", output);
  assert.equal(run.code, 0, run.lines.join("\n"));
  const release = JSON.parse(readFileSync(output, "utf8"));
  const bytes = readFileSync(archive);
  assert.deepEqual(release.archive, { name: "herdr-kumi-v1.4.0.tar.gz", size: bytes.length, sha256: sha256(bytes) });
  assert.deepEqual([release.schema, release.version, release.tag, release.commit], [1, "1.4.0", "v1.4.0", COMMIT]);
  assert.equal(release.notes["1.4.0"], "Four.\n\n### Fixed\n\n- a fix\n");
  assert.equal(readFileSync(output, "utf8"), releaseText(release));

  const wrong = cli("--archive", archive, "--tag", "v1.3.0", "--commit", COMMIT, "--output", join(work, "other.json"));
  assert.deepEqual(wrong, { code: 1, lines: ['release manifest: VERSION says "1.4.0", the tag v1.3.0'] });
  const renamed = join(work, "kumi.tar.gz");
  renameSync(archive, renamed);
  assert.match(cli("--archive", renamed, "--tag", "v1.4.0", "--commit", COMMIT, "--output", output).lines[0], /named kumi\.tar\.gz/);
});

test("each difference between an archive and its manifest is named, and nothing is described", t => {
  const { work, archive } = pack(t, ({ tree, write }) => {
    write("mods/kumi-a/main.js", "export default 2;\n");
    chmodSync(join(tree, "mods/kumi-a/run.sh"), 0o644);
    write("mods/kumi-a/new.js", "new\n");
    rmSync(join(tree, "mods/kumi-tabs/install/VERSION"));
  });
  const problems = [
    "differs from the manifest: mods/kumi-a/main.js",
    "differs from the manifest: mods/kumi-a/run.sh",
    "missing from the archive: mods/kumi-tabs/install/VERSION",
    "not in the manifest: mods/kumi-a/new.js",
  ];
  assert.deepEqual(verifyArchive(archive), problems);
  const run = cli("--verify-archive", archive);
  assert.deepEqual(run, { code: 1, lines: [...problems, `${archive}: its mods/kumi-* files don't match ${MANIFEST}`] });
  const output = join(work, "kumi-release.json");
  const build = cli("--archive", archive, "--tag", "v1.4.0", "--commit", COMMIT, "--output", output);
  assert.equal(build.code, 1);
  assert.match(build.lines[0], /doesn't match its manifest:\ndiffers from the manifest: mods\/kumi-a\/main\.js\n/);
  assert.throws(() => readFileSync(output), { code: "ENOENT" });
});

test("an archive is refused for its top level, a missing or unsorted manifest, or a link", t => {
  const extra = pack(t, ({ src }) => writeFileSync(join(src, "README.md"), "x"));
  assert.deepEqual(verifyArchive(extra.archive), [`the archive holds README.md, ${TOP} at its top, not ${TOP}/ alone`]);
  const bare = pack(t, ({ tree }) => rmSync(join(tree, MANIFEST)));
  assert.deepEqual(verifyArchive(bare.archive), [`the archive has no ${TOP}/${MANIFEST}`]);
  const unsorted = pack(t, ({ tree, write }) => {
    const lines = readFileSync(join(tree, MANIFEST), "utf8").trimEnd().split("\n");
    write(MANIFEST, `${lines.reverse().join("\n")}\n`);
  });
  assert.deepEqual(verifyArchive(unsorted.archive), [`${MANIFEST} is not sorted by path bytes`]);
  const linked = pack(t, ({ tree }) => symlinkSync("main.js", join(tree, "mods/kumi-a/alias.js")));
  assert.deepEqual(cli("--verify-archive", linked.archive), {
    code: 1, lines: ["release manifest: mods/kumi-a/alias.js: a symbolic link; the manifest records regular files only"],
  });
  const missing = cli("--verify-archive", join(linked.work, "none.tar.gz"));
  assert.equal(missing.code, 1);
  assert.match(missing.lines[0], /^release manifest: tar -xzf .*none\.tar\.gz failed: /);
});

// release.yml's packaging guard, run as written against a `tar -tzf` listing: the generated gpui-kit.d.ts
// (gitignored, made locally by Herdr's tooling) must be refused, while a tracked source declaration such as
// mods/kumi-*/globals.d.ts — hand-written, and listed in the manifest — ships.
test("release packaging refuses generated declarations but ships tracked source ones", t => {
  const workflow = readFileSync(fileURLToPath(new URL("../.github/workflows/release.yml", import.meta.url)), "utf8");
  const lines = workflow.split("\n");
  const messageAt = lines.findIndex(l => l.includes("generated type declarations"));
  assert.ok(messageAt >= 0, "release.yml names the generated declarations it refuses");
  const line = lines.slice(0, messageAt).reverse().find(l => /^\s*if\s+.*<<< "\$listing"; then$/.test(l));
  assert.ok(line, "release.yml guards the archive listing before verifying it");
  const condition = line.trim().replace(/^if\s+/, "").replace(/; then$/, "");
  const refused = listing => {
    try {
      execFileSync("bash", ["-c", `listing="$LISTING"; if ${condition}; then exit 1; fi`],
        { encoding: "utf8", env: { ...process.env, LISTING: listing } });
      return false;
    } catch (e) {
      assert.equal(e.status, 1);
      return true;
    }
  };
  const source = "herdr-kumi/mods/kumi-editor-links/main.js\nherdr-kumi/mods/kumi-editor-links/globals.d.ts\n" +
    "herdr-kumi/mods/kumi-file-editor/globals.d.ts\n";
  assert.equal(refused(source), false, "tracked globals.d.ts are sources, listed in the manifest");
  assert.equal(refused("herdr-kumi/mods/kumi-side/gpui-kit.d.ts\n"), true, "gpui-kit.d.ts is generated");
  assert.equal(refused("herdr-kumi/mods/kumi-preview/viewers/gpui-kit.d.ts\n"), true, "at any depth");
  const sourced = pack(t, ({ tree, write }) => {
    write("mods/kumi-a/globals.d.ts", "declare var URL: object;\n");
    write(MANIFEST, manifestText(modFiles(tree, { rules: [], skip: [MANIFEST] })));
  });
  assert.deepEqual(verifyArchive(sourced.archive), [], "a source declaration the manifest lists ships as listed");
});

test("bad arguments print the usage and exit 2", () => {
  for (const argv of [[], ["--archive", "a"], ["--verify-archive"], ["--verify-archive", "a", "--tag", "v1.0.0"], ["--force", "x"],
    ["--verify-archive", "a", "--verify-archive", "b"]]) {
    const run = cli(...argv);
    assert.equal(run.code, 2, argv.join(" "));
    assert.match(run.lines[0], /\nusage: node scripts\/release-manifest\.mjs --archive/);
  }
});
