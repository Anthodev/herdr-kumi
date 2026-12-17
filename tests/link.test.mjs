import { spawnSync } from "node:child_process";
import { execFileSync } from "node:child_process";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync,
  rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
// Optional companions link.sh suggests; everything else Kumi needs ships as mods/kumi-*.
const companions = ["back-and-forward", "quick-actions", "copy-indicator"];
// Power Tools mods cloned into Kumi as kumi-<name>.
const cloned = [
  "hide-names", "project-search", "machine-stats", "pane-menu", "editor-links",
  "toast-names", "go-to", "go-to-file", "file-editor",
];
const layoutFiles = ["herdr-kumi.json", "herdr-kumi-glass.json"];
const baseRel = file => `mods/kumi-tabs/install/layouts/${file}`;
const basePath = file => join(root, baseRel(file));
const v2Marker = file => ({
  v: 2, layout: `layouts/${file}`, base: baseRel(file), source: basePath(file),
});
// Exactly what link.sh 1.x wrote for this checkout.
const v1MarkerText = file => JSON.stringify({
  v: 1, layout: `layouts/${file}`, base: `kumi/base/${file}`, source: join(root, "layouts", file),
}) + "\n";

for (const parent of ["layouts", "kumi", "kumi/base", "kumi/managed", "mods", "themes"]) {
  test(`installation refuses the symlinked parent ${parent}`, t => {
    const f = fixture(t);
    const outside = join(dirname(f.home), "outside");
    mkdirSync(outside);
    mkdirSync(dirname(join(f.home, parent)), { recursive: true });
    symlinkSync(outside, join(f.home, parent));
    const result = f.runArgs();
    assert.equal(result.status, 0);
    assert.match(result.stderr, /skip .*: unsafe parent/);
    assert.deepEqual(readdirSync(outside), []);
    if (["kumi", "kumi/managed", "mods", "themes"].includes(parent)) {
      assert.equal(existsSync(join(f.home, "layouts")), false);
    }
    if (parent === "kumi") assert.match(result.stderr, /skip kumi\/icons: unsafe parent/);
    if (parent === "mods") assert.match(result.stderr, /skip layouts\/herdr-kumi\.json: mods\/kumi-tabs does not link/);
  });
}

test("repair refuses a symlinked layouts parent before writing backups or markers", t => {
  const f = fixture(t);
  f.run();
  const outside = join(dirname(f.home), "outside");
  mkdirSync(outside);
  for (const name of layoutFiles) writeFileSync(join(outside, name), "leave alone");
  rmSync(join(f.home, "layouts"), { recursive: true });
  symlinkSync(outside, join(f.home, "layouts"));
  const result = f.runArgs("--repair-layouts");
  assert.equal(result.status, 0);
  assert.match(result.stderr, /skip layouts\/herdr-kumi\.json: unsafe parent/);
  assert.equal(existsSync(join(dirname(f.home), "herdr-app-backups")), false);
  for (const name of layoutFiles) assert.equal(readFileSync(join(outside, name), "utf8"), "leave alone");
});

function localToday() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function backupDirWithSuffix(home, suffix) {
  const backupsRoot = join(dirname(home), "herdr-app-backups");
  const dir = readdirSync(backupsRoot).find(name => name.endsWith(suffix));
  assert.ok(dir, `expected a *${suffix} backup dir under ${backupsRoot}`);
  return join(backupsRoot, dir);
}

/** Every path under dir (links not followed), with file bytes or link targets. */
function snapshot(dir) {
  const out = {};
  const walk = rel => {
    const path = join(dir, rel);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) out[rel] = `-> ${readlinkSync(path)}`;
    else if (stat.isDirectory()) {
      out[rel] = "dir";
      for (const name of readdirSync(path)) walk(rel ? join(rel, name) : name);
    } else out[rel] = readFileSync(path, "utf8");
  };
  if (existsSync(dir)) walk("");
  return out;
}

function gone(path) {
  assert.throws(() => lstatSync(path), { code: "ENOENT" }, `${path} should not exist`);
}

function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "kumi install "));
  const home = join(parent, "herdr-app");
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  function runWithEnv(env, ...args) {
    return spawnSync("sh", [join(root, "link.sh"), ...args], {
      env: { ...process.env, ...env, HERDR_APP_HOME: home },
      encoding: "utf8",
    });
  }
  return {
    home,
    install(...mods) {
      for (const mod of mods) {
        const dir = join(home, "mods", mod);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "mod.json"), "{}");
      }
    },
    put(rel, text) {
      mkdirSync(dirname(join(home, rel)), { recursive: true });
      writeFileSync(join(home, rel), text);
    },
    link(rel, target) {
      mkdirSync(dirname(join(home, rel)), { recursive: true });
      symlinkSync(target, join(home, rel));
    },
    run() {
      return execFileSync("sh", [join(root, "link.sh")], {
        env: { ...process.env, HERDR_APP_HOME: home },
        encoding: "utf8",
      });
    },
    runArgs: (...args) => runWithEnv({}, ...args),
    runWithEnv,
  };
}

/** A home as link.sh 1.x left it for this checkout, before the gallery-ready layout. */
function v1Install(f) {
  f.link("mods/kumi-tabs", join(root, "mods", "kumi-tabs"));
  for (const theme of ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light"]) {
    f.link(`themes/${theme}.json`, join(root, "themes", `${theme}.json`));
  }
  for (const file of layoutFiles) {
    const v = file.replace(/\.json$/, "");
    f.link(`kumi/base/${file}`, join(root, "layouts", file));
    f.put(`kumi/managed/${file}`, v1MarkerText(file));
    f.put(`layouts/${file}`, `{"title":"generated ${v}"}\n`);
    f.put(`kumi/managed/${v}.last.json`, `{"title":"generated ${v}"}\n`);
    f.put(`kumi/managed/${v}.pending.json`, "null");
  }
  f.link("kumi/icons", join(root, "icons"));
  f.link("kumi-version", join(root, "VERSION"));
  f.put("layouts/.state/herdr-kumi.json", '{"app":{"theme":"kumi-dark"}}\n');
  f.put("shared.json", '{"kumi.panels":{"v":1}}');
  f.put("themes/mine.json", "{}");
  f.put("keys.json", "existing keys");
  // The Power Tools mods Kumi used before it cloned them, installed separately.
  f.install("hide-names", "machine-stats", "file-editor");
}

test("fresh install writes v2 markers from the kumi-tabs base, without icons, version or base links", t => {
  const { home, runArgs } = fixture(t);
  const res = runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, "");
  for (const file of layoutFiles) {
    const installed = join(home, "layouts", file);
    assert.equal(lstatSync(installed).isSymbolicLink(), false);
    const baseBytes = readFileSync(basePath(file));
    assert.deepEqual(readFileSync(installed), baseBytes);
    const markerText = readFileSync(join(home, "kumi", "managed", file), "utf8");
    assert.equal(markerText, JSON.stringify(v2Marker(file)) + "\n");
    assert.deepEqual(
      readFileSync(join(home, "kumi", "managed", file.replace(/\.json$/, ".last.json"))),
      baseBytes,
    );
    // The installed layout names Kumi themes, linked before it was written.
    for (const theme of Object.values(JSON.parse(baseBytes.toString()).theme)) {
      assert.equal(readlinkSync(join(home, "themes", `${theme}.json`)), join(root, "themes", `${theme}.json`));
    }
  }
  assert.equal(readlinkSync(join(home, "mods", "kumi-tabs")), join(root, "mods", "kumi-tabs"));
  gone(join(home, "kumi", "base"));
  gone(join(home, "kumi", "icons"));
  gone(join(home, "kumi-version"));
  assert.equal(existsSync(join(dirname(home), "herdr-app-backups")), false);
});

test("a second run changes nothing", t => {
  const { home, runArgs } = fixture(t);
  assert.equal(runArgs().status, 0);
  const before = snapshot(dirname(home));
  const again = runArgs();
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stderr, "");
  assert.doesNotMatch(again.stdout, /^(?:linked|installed|migrated|removed|pointed) /m);
  assert.deepEqual(snapshot(dirname(home)), before);
});

test("suggests only the optional companions by upstream project and leaves them uninstalled", t => {
  const { home, install, run } = fixture(t);
  install("back-and-forward");
  const report = run();
  assert.match(report, /merge its sections into .*keys\.json by hand/);
  const suggestions = report.slice(report.indexOf("Missing optional companion mods"));
  assert.match(suggestions, /^Missing optional companion mods/);
  assert.match(suggestions,
    /Herdr Power Tools \(4201bca\) — https:\/\/github\.com\/stefanoginella\/herdr-powertools\/tree\/4201bca\n\s+quick-actions\n/);
  assert.match(suggestions,
    /Herdr Extensions \(8944edd\) — https:\/\/github\.com\/mike-bronner\/herdr-extensions\/tree\/8944edd\/copy-indicator\n\s+copy-indicator\n/);
  assert.doesNotMatch(suggestions, new RegExp(String.raw`(?:^|\s)(?:${[
    "back-and-forward", ...cloned, "agent-usage", "powertools-settings", "herdr-jj",
    "gitlab-reviews", "herdr-gitlab-reviews", "roundup-preview",
  ].join("|")})(?:\s|$)|Herdr Roundup`, "m"));
  for (const name of cloned) {
    assert.equal(readlinkSync(join(home, "mods", `kumi-${name}`)), join(root, "mods", `kumi-${name}`));
  }
  // The preview is Kumi's own clone (kumi-preview), linked like the other mods.
  assert.equal(readlinkSync(join(home, "mods", "kumi-preview")), join(root, "mods", "kumi-preview"));
  for (const name of companions.filter(name => name !== "back-and-forward")) {
    gone(join(home, "mods", name));
  }
});

test("does not suggest anything when all companions are installed, without suggesting the Jujutsu or GitLab panels", t => {
  const { home, install, run } = fixture(t);
  install(...companions);
  writeFileSync(join(home, "keys.json"), "existing keys");
  assert.doesNotMatch(run(), /Missing optional companion mods|herdr-jj|gitlab-reviews/);
  assert.equal(readFileSync(join(home, "keys.json"), "utf8"), "existing keys");
});

test("migrates a v1 install: v2 markers, own links removed and recorded, everything else untouched", t => {
  const f = fixture(t);
  const { home } = f;
  v1Install(f);
  const linksBackup = join(dirname(home), "herdr-app-backups", `${localToday()}-kumi-links`);
  mkdirSync(linksBackup, { recursive: true });
  writeFileSync(join(linksBackup, "kumi-version.link"), "previous backup\n");
  const untouched = [
    ...layoutFiles.flatMap(file => {
      const v = file.replace(/\.json$/, "");
      return [`layouts/${file}`, `kumi/managed/${v}.last.json`, `kumi/managed/${v}.pending.json`];
    }),
    "layouts/.state/herdr-kumi.json", "shared.json", "themes/mine.json", "keys.json",
    "mods/hide-names", "mods/hide-names/mod.json", "mods/machine-stats", "mods/file-editor",
    "mods/kumi-tabs", "themes/kumi-dark.json",
  ];
  const before = snapshot(home);

  const res = f.runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, "");
  const after = snapshot(home);
  for (const rel of untouched) assert.equal(after[rel], before[rel], rel);
  for (const file of layoutFiles) {
    assert.match(res.stdout, new RegExp(`migrated kumi/managed/${file.replace(".", "\\.")} to v2`));
    assert.equal(
      readFileSync(join(home, "kumi", "managed", file), "utf8"),
      JSON.stringify(v2Marker(file)) + "\n",
    );
    assert.equal(
      readFileSync(join(linksBackup, "kumi", "base", `${file}.link`), "utf8"),
      join(root, "layouts", file) + "\n",
    );
  }
  gone(join(home, "kumi", "base"));
  gone(join(home, "kumi", "icons"));
  gone(join(home, "kumi-version"));
  assert.match(res.stdout, /removed kumi\/icons \(link to .*icons, recorded in .*kumi-links\/kumi\/icons\.link\)/);
  assert.match(res.stdout, /removed kumi-version /);
  assert.equal(readFileSync(join(linksBackup, "kumi", "icons.link"), "utf8"), join(root, "icons") + "\n");
  assert.equal(readFileSync(join(linksBackup, "kumi-version.link"), "utf8"), "previous backup\n");
  assert.equal(readFileSync(join(linksBackup, "kumi-version.link.1"), "utf8"), join(root, "VERSION") + "\n");
  // Old Power Tools installs stay; their kumi-* clones are linked next to them.
  for (const name of ["hide-names", "machine-stats", "file-editor"]) {
    assert.equal(lstatSync(join(home, "mods", name)).isDirectory(), true);
    assert.equal(readlinkSync(join(home, "mods", `kumi-${name}`)), join(root, "mods", `kumi-${name}`));
  }
  assert.equal(existsSync(join(dirname(home), "herdr-app-backups", `${localToday()}-kumi-layouts`)), false);

  const backups = snapshot(join(dirname(home), "herdr-app-backups"));
  const installed = snapshot(home);
  const again = f.runArgs();
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /^(?:linked|installed|migrated|removed|pointed) /m);
  assert.deepEqual(snapshot(join(dirname(home), "herdr-app-backups")), backups);
  assert.deepEqual(snapshot(home), installed);
});

test("leaves foreign v1 leftovers alone with a message and records nothing", t => {
  const f = fixture(t);
  const { home } = f;
  const elsewhere = join(dirname(home), "elsewhere");
  mkdirSync(elsewhere);
  f.link("kumi/base/herdr-kumi.json", join(elsewhere, "herdr-kumi.json"));
  f.put("kumi/base/herdr-kumi-glass.json", "real file");
  f.put("kumi/icons/lucide/mine.svg", "<svg/>");
  f.link("kumi-version", join(elsewhere, "VERSION"));
  const before = snapshot(join(home, "kumi"));

  const res = f.runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /keep kumi\/base\/herdr-kumi\.json: links outside this checkout/);
  assert.match(res.stderr, /keep kumi\/base\/herdr-kumi-glass\.json: not a link/);
  assert.match(res.stderr, /keep kumi\/icons: not a link/);
  assert.match(res.stderr, /keep kumi-version: links outside this checkout/);
  const after = snapshot(join(home, "kumi"));
  for (const rel of ["base", "base/herdr-kumi.json", "base/herdr-kumi-glass.json", "icons/lucide/mine.svg"]) {
    assert.equal(after[rel], before[rel], rel);
  }
  assert.equal(readlinkSync(join(home, "kumi-version")), join(elsewhere, "VERSION"));
  assert.equal(existsSync(join(dirname(home), "herdr-app-backups")), false);
});

test("keeps a v1 marker from another checkout and its base link", t => {
  const f = fixture(t);
  const { home } = f;
  const other = { v: 1, layout: "layouts/herdr-kumi.json", base: "kumi/base/herdr-kumi.json", source: "/elsewhere/kumi/layouts/herdr-kumi.json" };
  const otherText = JSON.stringify(other) + "\n";
  f.put("layouts/herdr-kumi.json", "generated elsewhere");
  f.put("kumi/managed/herdr-kumi.json", otherText);
  f.link("kumi/base/herdr-kumi.json", join(root, "layouts", "herdr-kumi.json"));

  const res = f.runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /keep kumi\/managed\/herdr-kumi\.json: v1 marker from another checkout/);
  assert.match(res.stderr, /keep kumi\/base\/herdr-kumi\.json: kumi\/managed\/herdr-kumi\.json is still a v1 marker/);
  assert.equal(readFileSync(join(home, "kumi", "managed", "herdr-kumi.json"), "utf8"), otherText);
  assert.equal(readFileSync(join(home, "layouts", "herdr-kumi.json"), "utf8"), "generated elsewhere");
  assert.equal(readlinkSync(join(home, "kumi", "base", "herdr-kumi.json")), join(root, "layouts", "herdr-kumi.json"));
});

test("manages no layout while mods/kumi-tabs is not this checkout's link", t => {
  const f = fixture(t);
  const { home } = f;
  f.install("kumi-tabs");
  f.put("layouts/herdr-kumi.json", "generated");
  f.put("kumi/managed/herdr-kumi.json", v1MarkerText("herdr-kumi.json"));
  f.link("kumi/base/herdr-kumi.json", join(root, "layouts", "herdr-kumi.json"));

  const res = f.runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /skip mods\/kumi-tabs: exists and is not a link/);
  assert.match(res.stderr, /skip layouts\/herdr-kumi\.json: mods\/kumi-tabs does not link to this checkout/);
  assert.match(res.stderr, /keep kumi\/base\/herdr-kumi\.json: .* still a v1 marker/);
  assert.equal(readFileSync(join(home, "kumi", "managed", "herdr-kumi.json"), "utf8"), v1MarkerText("herdr-kumi.json"));
  assert.equal(readFileSync(join(home, "layouts", "herdr-kumi.json"), "utf8"), "generated");
  gone(join(home, "layouts", "herdr-kumi-glass.json"));
  gone(join(home, "kumi", "managed", "herdr-kumi-glass.json"));
});

test("points kumi-tabs' sourceless v2 marker at this checkout, leaving the layout alone", t => {
  const { home, run, runArgs } = fixture(t);
  run();
  const marker = join(home, "kumi", "managed", "herdr-kumi.json");
  const installed = join(home, "layouts", "herdr-kumi.json");
  writeFileSync(marker, JSON.stringify({ ...v2Marker("herdr-kumi.json"), source: null }));
  writeFileSync(installed, "regenerated by kumi-tabs");
  const res = runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /pointed kumi\/managed\/herdr-kumi\.json at this checkout/);
  assert.equal(readFileSync(marker, "utf8"), JSON.stringify(v2Marker("herdr-kumi.json")) + "\n");
  assert.equal(readFileSync(installed, "utf8"), "regenerated by kumi-tabs");
});

test("does not remove a v1 link when the backup parent is unsafe", t => {
  const f = fixture(t);
  const { home } = f;
  f.link("kumi-version", join(root, "VERSION"));
  const outside = join(dirname(home), "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(dirname(home), "herdr-app-backups"));
  const res = f.runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /skip kumi-version: unsafe parent/);
  assert.equal(readlinkSync(join(home, "kumi-version")), join(root, "VERSION"));
  assert.deepEqual(readdirSync(outside), []);
});

test("migrates legacy layout symlinks with a backup of target and bytes, then is idempotent", t => {
  const { home, runArgs } = fixture(t);
  const layoutsDir = join(home, "layouts");
  mkdirSync(layoutsDir, { recursive: true });
  for (const file of layoutFiles) {
    symlinkSync(join(root, "layouts", file), join(layoutsDir, file));
  }
  const backupDir = join(
    dirname(home), "herdr-app-backups", `${localToday()}-kumi-layouts`,
  );
  mkdirSync(backupDir, { recursive: true });
  writeFileSync(join(backupDir, "herdr-kumi.json"), "previous backup");

  const res = runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /migrated layouts\/herdr-kumi\.json/);
  assert.match(res.stdout, /migrated layouts\/herdr-kumi-glass\.json/);

  for (const file of layoutFiles) {
    const installed = join(layoutsDir, file);
    assert.equal(lstatSync(installed).isSymbolicLink(), false);
    assert.deepEqual(readFileSync(installed), readFileSync(basePath(file)));
    assert.deepEqual(JSON.parse(readFileSync(join(home, "kumi", "managed", file), "utf8")), v2Marker(file));
  }
  gone(join(home, "kumi", "base"));
  assert.equal(readFileSync(join(backupDir, "herdr-kumi.json"), "utf8"), "previous backup");
  assert.deepEqual(
    readFileSync(join(backupDir, "herdr-kumi.json.1")),
    readFileSync(join(root, "layouts", "herdr-kumi.json")),
  );
  assert.equal(
    readFileSync(join(backupDir, "herdr-kumi.json.1.link"), "utf8").trim(),
    join(root, "layouts", "herdr-kumi.json"),
  );
  assert.deepEqual(
    readFileSync(join(backupDir, "herdr-kumi-glass.json")),
    readFileSync(join(root, "layouts", "herdr-kumi-glass.json")),
  );
  assert.equal(
    readFileSync(join(backupDir, "herdr-kumi-glass.json.link"), "utf8").trim(),
    join(root, "layouts", "herdr-kumi-glass.json"),
  );

  const before = readdirSync(backupDir).sort();
  const installedBefore = readFileSync(join(layoutsDir, "herdr-kumi.json"));
  const rerun = runArgs();
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.doesNotMatch(rerun.stdout, /migrated/);
  assert.deepEqual(readdirSync(backupDir).sort(), before);
  assert.deepEqual(readFileSync(join(layoutsDir, "herdr-kumi.json")), installedBefore);
});

test("rerun leaves a managed layout, marker and last copy untouched and writes no backup", t => {
  const { home, run } = fixture(t);
  run();
  const installed = join(home, "layouts", "herdr-kumi.json");
  writeFileSync(installed, "regenerated by kumi-tabs");
  const marker = join(home, "kumi", "managed", "herdr-kumi.json");
  const last = join(home, "kumi", "managed", "herdr-kumi.last.json");
  const markerBefore = readFileSync(marker);
  const lastBefore = readFileSync(last);
  run();
  assert.equal(readFileSync(installed, "utf8"), "regenerated by kumi-tabs");
  assert.deepEqual(readFileSync(marker), markerBefore);
  assert.deepEqual(readFileSync(last), lastBefore);
  assert.equal(existsSync(join(dirname(home), "herdr-app-backups")), false);
});

test("leaves a foreign real file and a foreign symlink untouched, without marker", t => {
  const { home, runArgs } = fixture(t);
  const layoutsDir = join(home, "layouts");
  mkdirSync(layoutsDir, { recursive: true });
  writeFileSync(join(layoutsDir, "herdr-kumi.json"), "foreign real layout");
  const elsewhere = join(home, "elsewhere.json");
  writeFileSync(elsewhere, "elsewhere bytes");
  symlinkSync(elsewhere, join(layoutsDir, "herdr-kumi-glass.json"));

  const res = runArgs();
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /skip layouts\/herdr-kumi\.json:.*\(not managed by Kumi\)/);
  assert.match(res.stderr, /skip layouts\/herdr-kumi-glass\.json:.*\(not managed by Kumi\)/);
  assert.equal(readFileSync(join(layoutsDir, "herdr-kumi.json"), "utf8"), "foreign real layout");
  assert.equal(lstatSync(join(layoutsDir, "herdr-kumi.json")).isSymbolicLink(), false);
  assert.equal(readlinkSync(join(layoutsDir, "herdr-kumi-glass.json")), elsewhere);
  for (const file of layoutFiles) {
    assert.equal(existsSync(join(home, "kumi", "managed", file)), false);
  }
});

test("never writes layouts/.state", t => {
  const { home, run } = fixture(t);
  const stateDir = join(home, "layouts", ".state");
  mkdirSync(stateDir, { recursive: true });
  const state = join(stateDir, "herdr-kumi.json");
  const bytes = Buffer.from('{"pane":1}\nsecond line\n');
  writeFileSync(state, bytes);
  run();
  run();
  assert.deepEqual(readFileSync(state), bytes);
  assert.deepEqual(readdirSync(stateDir), ["herdr-kumi.json"]);
});

test("--repair-layouts backs up and rewrites managed layouts from the kumi-tabs base, leaving shared.json and .state intact", t => {
  const { home, run, runArgs } = fixture(t);
  run();
  const installed = join(home, "layouts", "herdr-kumi.json");
  writeFileSync(installed, "tampered with external mods");
  const shared = join(home, "kumi", "shared.json");
  writeFileSync(shared, '{"prefs":true}');
  const stateDir = join(home, "layouts", ".state");
  mkdirSync(stateDir, { recursive: true });
  const state = join(stateDir, "herdr-kumi.json");
  const stateBytes = Buffer.from('{"kept":true}\n');
  writeFileSync(state, stateBytes);
  rmSync(join(home, "themes", "catppuccin-mocha.json"));

  const res = runArgs("--repair-layouts");
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /repaired layouts\/herdr-kumi\.json/);
  const baseBytes = readFileSync(basePath("herdr-kumi.json"));
  assert.deepEqual(readFileSync(installed), baseBytes);
  const backupDir = backupDirWithSuffix(home, "-kumi-layouts-repair");
  assert.equal(
    readFileSync(join(backupDir, "herdr-kumi.json"), "utf8"),
    "tampered with external mods",
  );
  assert.deepEqual(
    readFileSync(join(home, "kumi", "managed", "herdr-kumi.last.json")),
    baseBytes,
  );
  assert.equal(readFileSync(shared, "utf8"), '{"prefs":true}');
  assert.deepEqual(readFileSync(state), stateBytes);
  gone(join(home, "themes", "catppuccin-mocha.json"));
});

test("--repair-layouts migrates this checkout's v1 marker and leaves the v1 links to a full run", t => {
  const f = fixture(t);
  const { home } = f;
  v1Install(f);
  const res = f.runArgs("--repair-layouts");
  assert.equal(res.status, 0, res.stderr);
  for (const file of layoutFiles) {
    assert.match(res.stdout, new RegExp(`repaired layouts/${file.replace(".", "\\.")}`));
    assert.deepEqual(readFileSync(join(home, "layouts", file)), readFileSync(basePath(file)));
    assert.equal(
      readFileSync(join(home, "kumi", "managed", file), "utf8"),
      JSON.stringify(v2Marker(file)) + "\n",
    );
    assert.equal(readlinkSync(join(home, "kumi", "base", file)), join(root, "layouts", file));
  }
  assert.equal(readlinkSync(join(home, "kumi-version")), join(root, "VERSION"));
  assert.equal(readlinkSync(join(home, "kumi", "icons")), join(root, "icons"));
  // Repair-only: nothing else is linked.
  gone(join(home, "mods", "kumi-side"));
});

test("--repair-layouts skips a variant whose kumi-tabs base is missing", t => {
  const { home, run, runArgs } = fixture(t);
  run();
  rmSync(join(home, "mods", "kumi-tabs"));
  const installed = join(home, "layouts", "herdr-kumi.json");
  writeFileSync(installed, "tampered");
  const res = runArgs("--repair-layouts");
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /skip layouts\/herdr-kumi\.json: missing base mods\/kumi-tabs\/install\/layouts\/herdr-kumi\.json/);
  assert.equal(readFileSync(installed, "utf8"), "tampered");
  assert.equal(existsSync(join(dirname(home), "herdr-app-backups")), false);
});

test("--repair-layouts leaves variants without marker alone", t => {
  const { home, run, runArgs } = fixture(t);
  run();
  const glass = join(home, "layouts", "herdr-kumi-glass.json");
  writeFileSync(glass, "foreign now");
  rmSync(join(home, "kumi", "managed", "herdr-kumi-glass.json"));

  const res = runArgs("--repair-layouts");
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /repaired layouts\/herdr-kumi\.json/);
  assert.doesNotMatch(res.stdout, /repaired layouts\/herdr-kumi-glass\.json/);
  assert.equal(readFileSync(glass, "utf8"), "foreign now");
  const backupDir = backupDirWithSuffix(home, "-kumi-layouts-repair");
  assert.equal(existsSync(join(backupDir, "herdr-kumi-glass.json")), false);
});

test("repair leaves an edit made during backup in place without updating metadata", t => {
  const f = fixture(t);
  const { home } = f;
  v1Install(f);
  const installed = join(home, "layouts", "herdr-kumi.json");
  const marker = join(home, "kumi", "managed", "herdr-kumi.json");
  const last = join(home, "kumi", "managed", "herdr-kumi.last.json");
  const before = "layout before the race\n";
  const concurrent = "layout edited while backing up\n";
  writeFileSync(installed, before);
  const lastBefore = readFileSync(last);

  const bin = join(dirname(home), "bin");
  mkdirSync(bin);
  const realCp = execFileSync("sh", ["-c", "command -v cp"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "cp"), [
    "#!/bin/sh",
    '"$REAL_CP" "$@" || exit',
    'if [ "$1" = "$RACE_LAYOUT" ]; then printf "%s" "$RACE_EDIT" > "$1"; fi',
    "",
  ].join("\n"), { mode: 0o755 });
  const result = f.runWithEnv({
    PATH: `${bin}:${process.env.PATH}`, REAL_CP: realCp,
    RACE_LAYOUT: installed, RACE_EDIT: concurrent,
  }, "--repair-layouts");

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /skip layouts\/herdr-kumi\.json: .*changed during repair/);
  assert.doesNotMatch(result.stdout, /repaired layouts\/herdr-kumi\.json/);
  assert.match(result.stdout, /repaired layouts\/herdr-kumi-glass\.json/);
  assert.equal(readFileSync(installed, "utf8"), concurrent);
  assert.equal(readFileSync(marker, "utf8"), v1MarkerText("herdr-kumi.json"));
  assert.deepEqual(readFileSync(last), lastBefore);
  const backupDir = backupDirWithSuffix(home, "-kumi-layouts-repair");
  assert.equal(readFileSync(join(backupDir, "herdr-kumi.json"), "utf8"), before);
});

test("repair records its replacement, not an edit made immediately after the rename", t => {
  const f = fixture(t);
  const { home } = f;
  f.run();
  const installed = join(home, "layouts", "herdr-kumi.json");
  const bin = join(dirname(home), "bin");
  mkdirSync(bin);
  const realMv = execFileSync("sh", ["-c", "command -v mv"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "mv"), [
    "#!/bin/sh",
    '"$REAL_MV" "$@" || exit',
    'if [ "$2" = "$RACE_LAYOUT" ]; then printf "%s" "edit after rename" > "$2"; fi',
    "",
  ].join("\n"), { mode: 0o755 });
  const result = f.runWithEnv({
    PATH: `${bin}:${process.env.PATH}`, REAL_MV: realMv, RACE_LAYOUT: installed,
  }, "--repair-layouts");

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /repaired layouts\/herdr-kumi\.json/);
  assert.equal(readFileSync(installed, "utf8"), "edit after rename");
  assert.deepEqual(
    readFileSync(join(home, "kumi", "managed", "herdr-kumi.last.json")),
    readFileSync(basePath("herdr-kumi.json")),
  );
});

for (const [label, markerBytes] of [
  ["arbitrary", "{}\n"],
  ["for another checkout", JSON.stringify({ ...v2Marker("herdr-kumi.json"), source: "/other/checkout/base.json" })],
  ["look-alike with extra bytes", `${JSON.stringify(v2Marker("herdr-kumi.json"))}\0\n`],
]) {
  test(`full install and repair respect a foreign marker (${label}) even if the layout is absent`, t => {
    const f = fixture(t);
    const { home } = f;
    f.run();
    const layout = join(home, "layouts", "herdr-kumi.json");
    rmSync(layout);
    f.put("kumi/managed/herdr-kumi.json", markerBytes);
    f.put("kumi/managed/herdr-kumi.last.json", "foreign last");
    f.put("kumi/managed/herdr-kumi.pending.json", "foreign pending");
    const managed = snapshot(join(home, "kumi", "managed"));

    for (const args of [[], ["--repair-layouts"]]) {
      const result = f.runArgs(...args);
      assert.equal(result.status, 0, result.stderr);
      gone(layout);
      assert.deepEqual(snapshot(join(home, "kumi", "managed")), managed);
    }

    f.put("layouts/herdr-kumi.json", "foreign layout");
    const result = f.runArgs("--repair-layouts");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(layout, "utf8"), "foreign layout");
    assert.deepEqual(snapshot(join(home, "kumi", "managed")), managed);
    gone(join(backupDirWithSuffix(home, "-kumi-layouts-repair"), "herdr-kumi.json"));
  });
}

test("full install leaves orphaned last metadata alone", t => {
  const f = fixture(t);
  f.put("kumi/managed/herdr-kumi.last.json", "foreign last");
  const result = f.runArgs();
  assert.equal(result.status, 0, result.stderr);
  gone(join(f.home, "layouts", "herdr-kumi.json"));
  gone(join(f.home, "kumi", "managed", "herdr-kumi.json"));
  assert.equal(readFileSync(join(f.home, "kumi", "managed", "herdr-kumi.last.json"), "utf8"), "foreign last");
});

test("repair does not trust symlinked markers or replace symlinked last copies", t => {
  const f = fixture(t);
  const { home } = f;
  f.run();
  for (const [metadata, variant] of [
    ["herdr-kumi.json", "herdr-kumi"],
    ["herdr-kumi-glass.last.json", "herdr-kumi-glass"],
  ]) {
    const path = join(home, "kumi", "managed", metadata);
    const foreign = join(dirname(home), metadata);
    writeFileSync(foreign, readFileSync(path));
    rmSync(path);
    symlinkSync(foreign, path);
    f.put(`layouts/${variant}.json`, "leave this layout untouched");
  }
  const before = snapshot(home);
  const result = f.runArgs("--repair-layouts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(snapshot(home), before);
  gone(join(dirname(home), "herdr-app-backups"));
});

test("repair will not use a base from another installed copy of kumi-tabs", t => {
  const f = fixture(t);
  const { home } = f;
  f.run();
  rmSync(join(home, "mods", "kumi-tabs"));
  const file = "herdr-kumi.json";
  f.put(baseRel(file), "another install's base");
  f.put(`layouts/${file}`, "layout to preserve");
  const before = snapshot(home);

  const result = f.runArgs("--repair-layouts");

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /skip layouts\/herdr-kumi\.json: mods\/kumi-tabs does not link to this checkout/);
  assert.deepEqual(snapshot(home), before);
  gone(join(dirname(home), "herdr-app-backups"));
});

test("repair recreates a missing layout with the runtime's sourceless v2 marker", t => {
  const f = fixture(t);
  const { home } = f;
  f.run();
  rmSync(join(home, "layouts", "herdr-kumi.json"));
  f.put("kumi/managed/herdr-kumi.json", JSON.stringify({ ...v2Marker("herdr-kumi.json"), source: null }));
  const result = f.runArgs("--repair-layouts");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(join(home, "layouts", "herdr-kumi.json")), readFileSync(basePath("herdr-kumi.json")));
  assert.deepEqual(JSON.parse(readFileSync(join(home, "kumi", "managed", "herdr-kumi.json"), "utf8")), v2Marker("herdr-kumi.json"));
});

test("install and repair skip only the variant whose required theme is unavailable", t => {
  const f = fixture(t);
  const { home } = f;
  f.link("themes/kumi-dark.json", join(dirname(home), "missing-theme.json"));
  for (const args of [[], ["--repair-layouts"]]) {
    const result = f.runArgs(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /skip layouts\/herdr-kumi\.json: .*themes\/kumi-dark\.json/);
    gone(join(home, "layouts", "herdr-kumi.json"));
    assert.deepEqual(
      readFileSync(join(home, "layouts", "herdr-kumi-glass.json")),
      readFileSync(basePath("herdr-kumi-glass.json")),
    );
    if (!args.length) {
      gone(join(home, "kumi", "managed", "herdr-kumi.json"));
      f.put("kumi/managed/herdr-kumi.json", JSON.stringify(v2Marker("herdr-kumi.json")));
    }
  }
});

test("unknown option prints usage and exits 2 without installing anything", t => {
  const { home, runArgs } = fixture(t);
  for (const args of [["--bogus"], ["--repair-layouts", "extra"]]) {
    const res = runArgs(...args);
    assert.equal(res.status, 2, res.stderr);
    assert.match(res.stderr, /Usage:/);
    assert.match(res.stderr, /--repair-layouts/);
  }
  assert.equal(existsSync(join(home, "layouts")), false);
});
