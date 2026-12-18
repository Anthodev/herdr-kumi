import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CHECK_INTERVAL, FIRST_CHECK_DELAY, GITHUB_SOURCE, InvalidRelease, MAX_ARCHIVE_BYTES, RETRY_DELAY, archiveName,
  archiveUrl, blobApiUrl, compareVersions, defaultMode, gitFetchUrl, latestReleaseUrl, nextCheckAt, notesSince,
  parseRelease, parseVersion, resolveSource, retryDelay, tagOf, tagRefspec, validateRelease,
} from "../mods/kumi-tabs/update/release.js";

const COMMIT = "c".repeat(64);
const SHA = "5".repeat(64);
const BLOB = "b".repeat(64);
const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 11, 18, 9, 0, 0);

function release(fields = {}) {
  return {
    schema: 1, version: "1.4.0", tag: "v1.4.0", commit: COMMIT,
    archive: { name: "herdr-kumi-v1.4.0.tar.gz", size: 1300000, sha256: SHA },
    notes: { "1.4.0": "New things", "1.3.9": "A fix", "1.3.0": "Older" },
    ...fields,
  };
}

test("versions are X.Y.Z only", () => {
  const valid = [
    ["0.0.0", [0, 0, 0]], ["1.2.3", [1, 2, 3]], ["10.20.30", [10, 20, 30]],
    ["9007199254740991.0.0", [9007199254740991, 0, 0]],
  ];
  for (const [text, [major, minor, patch]] of valid) {
    assert.deepEqual(parseVersion(text), { major, minor, patch }, text);
  }
  const invalid = [
    "", "1", "1.2", "1.2.3.4", "v1.2.3", "01.2.3", "1.02.3", "1.2.03", "1.2.3-rc.1", "1.2.3+build", " 1.2.3",
    "1.2.3 ", "1.2.3\n", "1..3", "a.b.c", "1.2.-3", "1.2.3/../x", "９.0.0", "9007199254740992.0.0", null, undefined, 123,
    ["1.2.3"],
  ];
  for (const text of invalid) assert.equal(parseVersion(text), null, JSON.stringify(text));
});

test("versions compare numerically and refuse anything else", () => {
  const cases = [
    ["1.2.3", "1.2.3", 0], ["1.2.10", "1.2.9", 1], ["1.10.0", "1.9.9", 1], ["2.0.0", "10.0.0", -1],
    ["0.0.1", "0.0.0", 1], ["1.3.9", "1.4.0", -1], ["2.0.0", "1.99.99", 1],
  ];
  for (const [a, b, expected] of cases) assert.equal(compareVersions(a, b), expected, `${a} vs ${b}`);
  assert.throws(() => compareVersions("1.2.3", "v1.2.4"), InvalidRelease);
  assert.throws(() => compareVersions(null, "1.2.4"), InvalidRelease);
});

test("tag, archive name and refspec are built from a valid version only", () => {
  assert.equal(tagOf("1.4.0"), "v1.4.0");
  assert.equal(archiveName("1.4.0"), "herdr-kumi-v1.4.0.tar.gz");
  assert.equal(tagRefspec("1.4.0"), "+refs/tags/v1.4.0:refs/tags/v1.4.0");
  for (const build of [tagOf, archiveName, tagRefspec]) {
    assert.throws(() => build("1.4.0:refs/heads/main"), InvalidRelease);
    assert.throws(() => build("v1.4.0"), InvalidRelease);
  }
});

test("a valid kumi-release.json gives its known fields, frozen", () => {
  const checked = validateRelease({ ...release(), extra: "ignored" });
  assert.deepEqual(checked, release());
  assert.ok(Object.isFrozen(checked) && Object.isFrozen(checked.archive) && Object.isFrozen(checked.notes));
  assert.deepEqual(parseRelease(JSON.stringify(release())), release());
  assert.deepEqual(validateRelease(release({ notes: {} })).notes, {});
});

test("a bad kumi-release.json is refused", () => {
  const archive = fields => release({ archive: { ...release().archive, ...fields } });
  const cases = [
    ["null", null], ["an array", [release()]], ["a string", "{}"],
    ["no schema", release({ schema: undefined })], ["schema 2", release({ schema: 2 })], ["schema '1'", release({ schema: "1" })],
    ["no version", release({ version: undefined })], ["version with v", release({ version: "v1.4.0" })],
    ["pre-release", release({ version: "1.4.0-rc.1", tag: "v1.4.0-rc.1" })],
    ["tag without v", release({ tag: "1.4.0" })], ["other tag", release({ tag: "v1.4.1" })],
    ["sha1 commit", release({ commit: "c".repeat(40) })], ["short commit", release({ commit: "c".repeat(63) })],
    ["long commit", release({ commit: "c".repeat(65) })], ["upper-case commit", release({ commit: "C".repeat(64) })],
    ["non-hex commit", release({ commit: "g".repeat(64) })],
    ["no archive", release({ archive: undefined })], ["archive array", release({ archive: [] })],
    ["version without tag in archive name", archive({ name: "herdr-kumi-1.4.0.tar.gz" })],
    ["other version's archive", archive({ name: "herdr-kumi-v1.3.9.tar.gz" })],
    ["path in archive name", archive({ name: "../herdr-kumi-v1.4.0.tar.gz" })], ["tgz", archive({ name: "herdr-kumi-v1.4.0.tgz" })],
    ["size 0", archive({ size: 0 })], ["negative size", archive({ size: -1 })], ["fractional size", archive({ size: 1.5 })],
    ["size as text", archive({ size: "1300000" })], ["too large", archive({ size: MAX_ARCHIVE_BYTES + 1 })],
    ["bad sha256", archive({ sha256: "5".repeat(63) })], ["no sha256", archive({ sha256: undefined })],
    ["no notes", release({ notes: undefined })], ["notes array", release({ notes: ["x"] })],
    ["note key with v", release({ notes: { "v1.4.0": "x" } })], ["note key not a version", release({ notes: { latest: "x" } })],
    ["note not text", release({ notes: { "1.4.0": { md: "x" } } })],
  ];
  for (const [label, json] of cases) assert.throws(() => validateRelease(json), InvalidRelease, label);
  assert.equal(validateRelease(archive({ size: MAX_ARCHIVE_BYTES })).archive.size, MAX_ARCHIVE_BYTES);
});

test("kumi-release.json text that isn't JSON is refused", () => {
  for (const text of ["", "{", "<html>Not found</html>", null]) {
    assert.throws(() => parseRelease(text), InvalidRelease, JSON.stringify(text));
  }
});

test("URLs point at the fixed repo", () => {
  const checked = validateRelease(release());
  assert.equal(latestReleaseUrl(), "https://github.com/Anthodev/herdr-kumi/releases/latest/download/kumi-release.json");
  assert.equal(archiveUrl(checked), "https://github.com/Anthodev/herdr-kumi/releases/download/v1.4.0/herdr-kumi-v1.4.0.tar.gz");
  assert.equal(gitFetchUrl(), "https://github.com/Anthodev/herdr-kumi.git");
  assert.equal(blobApiUrl(BLOB), `https://api.github.com/repos/Anthodev/herdr-kumi/git/blobs/${BLOB}`);
  assert.equal(latestReleaseUrl(GITHUB_SOURCE), latestReleaseUrl());
});

test("URL builders refuse what validation would refuse", () => {
  const checked = validateRelease(release());
  assert.throws(() => archiveUrl({ ...checked, version: "1.4.0/../../x" }), InvalidRelease);
  assert.throws(() => archiveUrl({ ...checked, tag: "v1.4.1" }), InvalidRelease);
  assert.throws(() => archiveUrl({ ...checked, archive: { ...checked.archive, name: "x.tar.gz" } }), InvalidRelease);
  for (const id of ["b".repeat(40), "../../user", `${BLOB}/x`, null]) {
    assert.throws(() => blobApiUrl(id), InvalidRelease, JSON.stringify(id));
  }
});

// Override → base. URL tables are SCREAMING_CASE: pi-lens's hardcoded-url rule reads that as deliberate.
const LOOPBACK_OVERRIDES = [
  ["http://127.0.0.1:8765/rel", "http://127.0.0.1:8765/rel"],
  ["http://127.0.0.1:8765/rel/", "http://127.0.0.1:8765/rel"],
  ["  http://127.0.0.1:8765/a/b.c_d~e-f\n", "http://127.0.0.1:8765/a/b.c_d~e-f"],
  ["http://127.0.0.1:1", "http://127.0.0.1:1"], ["http://127.0.0.1:65535/", "http://127.0.0.1:65535"],
];
const REFUSED_OVERRIDES = [
  "https://127.0.0.1:8765/rel", "http://localhost:8765/rel", "http://127.0.0.2:8765/rel", "http://[::1]:8765/rel",
  "http://127.0.0.1/rel", "http://127.0.0.1:0/rel", "http://127.0.0.1:65536/rel", "http://127.0.0.1:08080/rel",
  "http://127.0.0.1:100000/rel", "http://user@127.0.0.1:8765/rel", "http://127.0.0.1:8765@evil.example/rel",
  "http://127.0.0.1.evil.example:8765/rel", "http://127.0.0.1:8765/../rel", "http://127.0.0.1:8765/a/./b",
  "http://127.0.0.1:8765//rel", "http://127.0.0.1:8765/rel?x=1", "http://127.0.0.1:8765/rel#x",
  "http://127.0.0.1:8765/%2e%2e", "HTTP://127.0.0.1:8765/rel", "http://127.0.0.1:8765/a b", "http://127.0.0.1:8765\n/rel",
  "file:///tmp/rel", "https://github.com/someone/else", 8765, { web: "http://127.0.0.1:1" },
];
const LOOPBACK = LOOPBACK_OVERRIDES[0][0];

test("a loopback override replaces GitHub with the same layout", () => {
  for (const [override, base] of LOOPBACK_OVERRIDES) {
    const source = resolveSource(override);
    assert.deepEqual(source, { kind: "loopback", web: base, git: `${base}/herdr-kumi.git`, api: `${base}/api`, warning: null });
  }
  const source = resolveSource(LOOPBACK);
  const checked = validateRelease(release());
  assert.equal(latestReleaseUrl(source), "http://127.0.0.1:8765/rel/releases/latest/download/kumi-release.json");
  assert.equal(archiveUrl(checked, source), "http://127.0.0.1:8765/rel/releases/download/v1.4.0/herdr-kumi-v1.4.0.tar.gz");
  assert.equal(gitFetchUrl(source), "http://127.0.0.1:8765/rel/herdr-kumi.git");
  assert.equal(blobApiUrl(BLOB, source), `http://127.0.0.1:8765/rel/api/git/blobs/${BLOB}`);
});

test("no override means GitHub, anything but loopback is refused with a warning", () => {
  for (const override of [undefined, null, "", "  \n"]) assert.equal(resolveSource(override), GITHUB_SOURCE);
  for (const override of REFUSED_OVERRIDES) {
    const source = resolveSource(override);
    assert.equal(source.kind, "github", JSON.stringify(override));
    assert.equal(source.web, GITHUB_SOURCE.web);
    assert.match(source.warning, /only http:\/\/127\.0\.0\.1/);
  }
});

test("release notes newer than the installed version, up to the release, newest first", () => {
  const notes = { "1.10.0": "too new", "1.3.0": "c", "1.2.1": "b", "1.2.0": "a", "1.1.0": "old" };
  const checked = { version: "1.3.0", notes };
  assert.deepEqual(notesSince(checked, "1.2.0"), [{ version: "1.3.0", markdown: "c" }, { version: "1.2.1", markdown: "b" }]);
  assert.deepEqual(notesSince(checked, "1.3.0"), []);
  const all = ["1.3.0", "1.2.1", "1.2.0", "1.1.0"];
  for (const installed of [null, "", "unknown", "v1.2.0"]) {
    assert.deepEqual(notesSince(checked, installed).map(note => note.version), all, JSON.stringify(installed));
  }
  assert.deepEqual(notesSince(validateRelease(release()), "1.3.9"), [{ version: "1.4.0", markdown: "New things" }]);
});

test("the mode: the person's choice, else off when Herdr's updates are off, else notify", () => {
  const herdr = (mode, offBecause = null) => ({ mode, off_because: offBecause });
  const cases = [
    [{}, "notify"], [undefined, "notify"],
    [{ herdrUpdates: herdr("notify") }, "notify"], [{ herdrUpdates: herdr("auto") }, "notify"],
    [{ herdrUpdates: herdr("off") }, "off"], [{ herdrUpdates: herdr("auto", "HERDR_APP_NO_UPDATE") }, "off"],
    [{ herdrUpdates: null }, "notify"],
    [{ userMode: "auto", herdrUpdates: herdr("off") }, "auto"], [{ userMode: "notify", herdrUpdates: herdr("off") }, "notify"],
    [{ userMode: "off", herdrUpdates: herdr("auto") }, "off"],
    [{ userMode: "always", herdrUpdates: herdr("off") }, "off"], [{ userMode: null }, "notify"],
  ];
  for (const [choice, expected] of cases) assert.equal(defaultMode(choice), expected, JSON.stringify(choice));
});

test("retries wait 1 h, doubling up to the check interval", () => {
  assert.equal(RETRY_DELAY, HOUR);
  assert.equal(CHECK_INTERVAL, 6 * HOUR);
  const cases = [[0, 0], [-1, 0], [Number.NaN, 0], [undefined, 0], [1, HOUR], [2, 2 * HOUR], [2.5, 2 * HOUR],
    [3, 4 * HOUR], [4, 6 * HOUR], [5, 6 * HOUR], [1000, 6 * HOUR]];
  for (const [failures, delay] of cases) assert.equal(retryDelay(failures), delay, String(failures));
});

test("the next look: 60 s after start, 6 h after a success, backoff after failures, now when forced", () => {
  const now = START;
  const cases = [
    ["fresh install", { now, startedAt: START }, START + FIRST_CHECK_DELAY],
    ["no start time", { now }, now + FIRST_CHECK_DELAY],
    ["checked 1 h before start", { now, startedAt: START, checkedAt: START - HOUR }, START + 5 * HOUR],
    ["checked as ISO text", { now, startedAt: START, checkedAt: new Date(START - HOUR).toISOString() }, START + 5 * HOUR],
    ["checked 7 h before start", { now, startedAt: START, checkedAt: START - 7 * HOUR }, START + FIRST_CHECK_DELAY],
    ["checked in the future", { now, startedAt: START - HOUR, checkedAt: now + 3 * HOUR }, now + 6 * HOUR],
    ["unreadable checkedAt", { now, startedAt: START, checkedAt: "yesterday" }, START + FIRST_CHECK_DELAY],
    ["overdue", { now: START + 20 * HOUR, startedAt: START, checkedAt: START }, START + 20 * HOUR],
    ["1 failure", { now, startedAt: START - HOUR, failedAt: now, failures: 1 }, now + HOUR],
    ["2 failures", { now, startedAt: START - HOUR, failedAt: now, failures: 2 }, now + 2 * HOUR],
    ["3 failures", { now, startedAt: START - HOUR, failedAt: now, failures: 3 }, now + 4 * HOUR],
    ["9 failures", { now, startedAt: START - HOUR, failedAt: now, failures: 9 }, now + 6 * HOUR],
    ["failure before the due time", { now, startedAt: START - 2 * HOUR, checkedAt: now - HOUR, failedAt: now, failures: 1 },
      now + 5 * HOUR],
    ["failedAt without failures", { now, startedAt: START - HOUR, failedAt: now, failures: 0 }, now],
    ["mode off", { now, startedAt: START, mode: "off" }, null],
    ["mode auto", { now, startedAt: START, mode: "auto" }, START + FIRST_CHECK_DELAY],
    ["Check now", { now, startedAt: START, checkedAt: now, failedAt: now, failures: 3, force: true }, now],
    ["Check now in mode off", { now, startedAt: START, mode: "off", force: true }, now],
  ];
  for (const [label, state, expected] of cases) assert.equal(nextCheckAt(state), expected, label);
});
