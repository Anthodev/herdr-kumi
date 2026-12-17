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
const powerTools = [
  "hide-names", "toast-names", "pane-menu", "machine-stats", "back-and-forward",
  "quick-actions", "project-search", "go-to", "go-to-file", "editor-links",
  "file-editor", "agent-usage", "powertools-settings",
];
const layoutFiles = ["herdr-kumi.json", "herdr-kumi-glass.json"];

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
    if (parent.startsWith("kumi")) assert.equal(existsSync(join(f.home, "layouts")), false);
    if (parent === "kumi") assert.match(result.stderr, /skip kumi\/icons: unsafe parent/);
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

function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "kumi install "));
  const home = join(parent, "herdr-app");
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  return {
    home,
    install(...mods) {
      for (const mod of mods) {
        const dir = join(home, "mods", mod);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "mod.json"), "{}");
      }
    },
    run() {
      return execFileSync("sh", [join(root, "link.sh")], {
        env: { ...process.env, HERDR_APP_HOME: home },
        encoding: "utf8",
      });
    },
    runArgs(...args) {
      return spawnSync("sh", [join(root, "link.sh"), ...args], {
        env: { ...process.env, HERDR_APP_HOME: home },
        encoding: "utf8",
      });
    },
  };
}

test("links the checkout version under Kumi's own name", t => {
  const { home, run } = fixture(t);
  const version = join(home, "kumi-version");
  run();
  assert.equal(readlinkSync(version), join(root, "VERSION"));
  assert.equal(readFileSync(version, "utf8"), readFileSync(join(root, "VERSION"), "utf8"));
  rmSync(version);
  writeFileSync(version, "keep this file");
  run();
  assert.equal(readFileSync(version, "utf8"), "keep this file");
});

test("links the icons folder at kumi/icons, idempotently, and leaves a foreign one alone", t => {
  const { home, runArgs } = fixture(t);
  const icons = join(home, "kumi", "icons");
  const first = runArgs();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /linked kumi\/icons/);
  assert.equal(readlinkSync(icons), join(root, "icons"));
  assert.ok(existsSync(join(icons, "lucide", "index.json")));
  const again = runArgs();
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout + again.stderr, /kumi\/icons/);
  assert.equal(readlinkSync(icons), join(root, "icons"));

  rmSync(icons);
  mkdirSync(icons);
  writeFileSync(join(icons, "mine.svg"), "<svg/>");
  const foreign = runArgs();
  assert.equal(foreign.status, 0, foreign.stderr);
  assert.match(foreign.stderr, /skip kumi\/icons: exists and is not a link/);
  assert.deepEqual(readdirSync(icons), ["mine.svg"]);
});

test("suggests the missing companions by upstream project and leaves them uninstalled", t => {
  const { home, install, run } = fixture(t);
  install("hide-names");
  const report = run();
  assert.match(report, /Missing companion mods/);
  assert.match(report, /Herdr Power Tools.*https:\/\/github\.com\/stefanoginella\/herdr-powertools.*\n.*toast-names/);
  // The preview is Kumi's own clone (kumi-preview), linked like the other mods: no Roundup companion.
  assert.doesNotMatch(report, /\b(?:hide-names|herdr-jj|gitlab-reviews|roundup-preview)\b|Herdr Roundup/);
  assert.equal(readlinkSync(join(home, "mods", "kumi-preview")), join(root, "mods", "kumi-preview"));
  assert.throws(() => readFileSync(join(home, "mods", "roundup-preview", "mod.json")), { code: "ENOENT" });
  for (const [file, title] of [["herdr-kumi.json", "kumi"], ["herdr-kumi-glass.json", "kumi Glass"]]) {
    const base = join(home, "kumi", "base", file);
    assert.equal(readlinkSync(base), join(root, "layouts", file));
    const installed = join(home, "layouts", file);
    assert.equal(lstatSync(installed).isSymbolicLink(), false);
    assert.equal(JSON.parse(readFileSync(installed, "utf8")).title, title);
  }
});

test("does not suggest anything when all companions are installed, without suggesting the Jujutsu or GitLab panels", t => {
  const { home, install, run } = fixture(t);
  install(...powerTools);
  writeFileSync(join(home, "keys.json"), "existing keys");
  assert.doesNotMatch(run(), /Missing companion mods|herdr-jj|gitlab-reviews/);
  assert.equal(readFileSync(join(home, "keys.json"), "utf8"), "existing keys");
});

test("fresh install links bases and writes real managed layouts with marker and last copy", t => {
  const { home, run } = fixture(t);
  run();
  for (const file of layoutFiles) {
    const base = join(home, "kumi", "base", file);
    assert.equal(readlinkSync(base), join(root, "layouts", file));
    const installed = join(home, "layouts", file);
    assert.equal(lstatSync(installed).isSymbolicLink(), false);
    const baseBytes = readFileSync(join(root, "layouts", file));
    assert.deepEqual(readFileSync(installed), baseBytes);
    assert.deepEqual(JSON.parse(readFileSync(join(home, "kumi", "managed", file), "utf8")), {
      v: 1,
      layout: `layouts/${file}`,
      base: `kumi/base/${file}`,
      source: join(root, "layouts", file),
    });
    assert.deepEqual(
      readFileSync(join(home, "kumi", "managed", file.replace(/\.json$/, ".last.json"))),
      baseBytes,
    );
  }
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
    assert.deepEqual(readFileSync(installed), readFileSync(join(root, "layouts", file)));
    assert.equal(
      JSON.parse(readFileSync(join(home, "kumi", "managed", file), "utf8")).source,
      join(root, "layouts", file),
    );
  }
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

test("--repair-layouts backs up and rewrites managed layouts, leaving shared.json and .state intact", t => {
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
  rmSync(join(home, "themes", "kumi-dark.json"));

  const res = runArgs("--repair-layouts");
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /repaired layouts\/herdr-kumi\.json/);
  const baseBytes = readFileSync(join(root, "layouts", "herdr-kumi.json"));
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
  assert.equal(existsSync(join(home, "themes", "kumi-dark.json")), false);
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
