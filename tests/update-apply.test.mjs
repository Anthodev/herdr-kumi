import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, lstatSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
const applySh = join(root, "mods", "kumi-tabs", "update", "apply.sh");
const OK = { ok: true, errors: [] };
const NOT_OK = { ok: false, errors: ["mod kumi-a: reloading failed"] };

/** No inherited git redirection, no user or system git config, HOME in the fixture. */
function cleanEnv(parent) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  return {
    ...env, HOME: parent, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Kumi Test", GIT_AUTHOR_EMAIL: "kumi@example.invalid",
    GIT_COMMITTER_NAME: "Kumi Test", GIT_COMMITTER_EMAIL: "kumi@example.invalid",
  };
}

function put(path, text, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
}

/** Every path under dir (links not followed): link target, or mode (+ bytes for files). */
function tree(dir) {
  const out = {};
  if (!existsSync(dir)) return out;
  const walk = rel => {
    for (const name of readdirSync(join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(join(dir, r));
      if (st.isSymbolicLink()) out[r] = `link ${readlinkSync(join(dir, r))}`;
      else if (st.isDirectory()) {
        out[r] = `dir ${(st.mode & 0o777).toString(8)}`;
        walk(r);
      } else out[r] = `file ${(st.mode & 0o777).toString(8)} ${readFileSync(join(dir, r), "utf8")}`;
    }
  };
  walk("");
  return out;
}

const pick = (snap, re) => Object.fromEntries(Object.entries(snap).filter(([k]) => re.test(k)));
const omit = (snap, re) => Object.fromEntries(Object.entries(snap).filter(([k]) => !re.test(k)));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(pred, ms = 15000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await sleep(20);
  }
}

function readState(f) {
  try {
    return readFileSync(join(f.journal, "state"), "utf8").trim();
  } catch {
    return "none";
  }
}

function writeJournal(f, name, text) {
  writeFileSync(join(f.journal, name), text);
}

/**
 * Runs the journal's copy of apply.sh. With `ack`, plays the new kumi-tabs:
 * writes the ack once the state is "swapped" (a string is written as is),
 * after `beforeAck` (what the person does while the new version runs).
 */
function run(f, cmd, { ack, journal = f.journal, beforeAck = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("sh", [join(f.journal, "apply.sh"), cmd, journal], {
      env: f.env, stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", d => { stdout += d; });
    child.stderr.on("data", d => { stderr += d; });
    const ackPath = join(f.journal, "ack");
    const ackText = typeof ack === "string" ? ack : JSON.stringify(ack);
    const timer = ack === undefined ? null : setInterval(() => {
      if (readState(f) === "swapped" && !existsSync(ackPath)) {
        beforeAck?.(f);
        writeFileSync(ackPath, ackText);
      }
    }, 15);
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (timer) clearInterval(timer);
      resolve({ code, signal, stdout, stderr });
    });
  });
}

function runSync(f, cmd, journal = f.journal) {
  return spawnSync("sh", [join(f.journal, "apply.sh"), cmd, journal], { env: f.env, encoding: "utf8" });
}

// --- copy mode ---------------------------------------------------------------

const REPLACED = /^(kumi-a|kumi-r|kumi-tabs)(\/|$)/;
const STAGED = ["kumi-n", "kumi-a", "kumi-tabs"];

/**
 * A copy install: kumi-a and kumi-tabs replaced, kumi-n added, kumi-r removed,
 * kumi-keep and a foreign mod left alone. Paths hold spaces on purpose.
 */
function copyFixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "kumi apply "));
  const cleanup = () => rmSync(parent, { recursive: true, force: true });
  t.after(cleanup);
  const home = join(parent, "herdr app");
  const mods = join(home, "mods");
  const journal = join(home, "kumi", "update", "u1");
  const stage = join(journal, "stage");
  const mod = (base, name, files) => {
    for (const [file, text, mode] of files) put(join(base, name, file), text, mode);
  };
  mod(mods, "kumi-tabs", [["mod.json", "{}"], ["main.js", "tabs 1"], ["install/VERSION", "1.0.0\n"]]);
  mod(mods, "kumi-a", [["mod.json", "{}"], ["main.js", "a 1"], ["tool.sh", "echo a1\n", 0o755]]);
  mod(mods, "kumi-r", [["mod.json", "{}"], ["main.js", "r 1"]]);
  mod(mods, "kumi-keep", [["mod.json", "{}"], ["main.js", "keep"]]);
  mod(mods, "other", [["mod.json", "{}"], ["main.js", "other"]]);
  mod(stage, "kumi-tabs", [["mod.json", "{}"], ["main.js", "tabs 2"], ["install/VERSION", "1.1.0\n"]]);
  mod(stage, "kumi-a", [["mod.json", "{}"], ["main.js", "a 2"], ["tool.sh", "echo a2\n", 0o755]]);
  mod(stage, "kumi-n", [["mod.json", "{}"], ["main.js", "n 2"], ["bin/run.sh", "echo n\n", 0o755]]);
  copyFileSync(applySh, join(journal, "apply.sh"));
  const backup = join(home, "kumi", "backups", "2026-12-18-update-1.0.0-1.1.0");
  const f = {
    parent, home, mods, journal, stage, backup, cleanup, env: cleanEnv(parent),
    backupMods: join(backup, "mods"),
  };
  writeJournal(f, "home", home); // no final newline: optional
  writeJournal(f, "mods.add", "kumi-n\n");
  writeJournal(f, "mods.replace", "kumi-a\nkumi-tabs\n");
  writeJournal(f, "mods.remove", "kumi-r\n");
  writeJournal(f, "backup", `${backup}\n`);
  writeJournal(f, "ack-timeout", "2\n");
  f.oldMods = tree(mods);
  f.stageTree = tree(stage);
  f.newMods = { ...omit(f.oldMods, REPLACED), ...f.stageTree };
  return f;
}

function assertAllOld(f, label = "") {
  assert.deepEqual(tree(f.mods), f.oldMods, `mods/ back to the old install ${label}`);
  assert.deepEqual(tree(f.stage), f.stageTree, `stage/ holds the new folders ${label}`);
  assert.deepEqual(tree(f.backupMods), {}, `nothing left in the backup ${label}`);
}

function assertAllNew(f, label = "") {
  assert.deepEqual(tree(f.mods), f.newMods, `mods/ holds the new install ${label}`);
  assert.deepEqual(tree(f.stage), {}, `stage/ emptied ${label}`);
  assert.deepEqual(tree(f.backupMods), pick(f.oldMods, REPLACED), `old folders in the backup ${label}`);
}

test("swap moves added, replaced and removed mods once the ack is ok", async t => {
  const f = copyFixture(t);
  const r = await run(f, "swap", { ack: OK });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readState(f), "done");
  assertAllNew(f);
  assert.equal(statSync(join(f.mods, "kumi-a", "tool.sh")).mode & 0o777, 0o755);
  assert.equal(statSync(join(f.mods, "kumi-n", "bin", "run.sh")).mode & 0o777, 0o755);
  assert.equal(readFileSync(join(f.journal, "kind"), "utf8"), "copy\n");
  assert.deepEqual(readFileSync(join(f.journal, "steps"), "utf8").trim().split("\n"), [
    "in kumi-n", "out kumi-a", "in kumi-a", "out kumi-tabs", "in kumi-tabs", "out kumi-r",
  ]);
  assert.equal(existsSync(join(f.journal, "pid")), false, "the pid file is removed on exit");
  assert.equal(existsSync(join(f.journal, "error")), false);
});

test("an ack that is not ok rolls the swap back", async t => {
  const f = copyFixture(t);
  const r = await run(f, "swap", { ack: NOT_OK });
  assert.equal(r.code, 3, r.stderr);
  assert.equal(readState(f), "rolled-back");
  assertAllOld(f);
  assert.equal(statSync(join(f.stage, "kumi-a", "tool.sh")).mode & 0o777, 0o755);
  assert.match(readFileSync(join(f.journal, "error"), "utf8"), /reported errors: .*reloading failed/);
});

test("no ack within the timeout rolls the swap back", async t => {
  const f = copyFixture(t);
  const started = Date.now();
  const r = await run(f, "swap");
  assert.equal(r.code, 3, r.stderr);
  assert.ok(Date.now() - started >= 1900, "waited for the configured 2 s");
  assert.equal(readState(f), "rolled-back");
  assertAllOld(f);
  assert.match(readFileSync(join(f.journal, "error"), "utf8"), /no ack within 2s/);
});

test("an ack still being written is not read as an answer", async t => {
  const f = copyFixture(t);
  const r = await run(f, "swap", { ack: '{"ok":true,"errors":[' });
  assert.equal(r.code, 3, r.stderr);
  assert.equal(readState(f), "rolled-back");
  assertAllOld(f);
});

test("a stale ack is removed before the swap", async t => {
  const f = copyFixture(t);
  writeJournal(f, "ack", JSON.stringify(OK));
  const r = await run(f, "swap");
  assert.equal(r.code, 3, r.stderr);
  assertAllOld(f);
});

test("rollback undoes a done update, removed mods included, and is idempotent", async t => {
  const f = copyFixture(t);
  const swapped = await run(f, "swap", { ack: OK });
    assert.equal(swapped.code, 0);
  // Herdr adds its typings to a loaded mod: the Undo keeps them with the new folder.
  put(join(f.mods, "kumi-n", "gpui-kit.d.ts"), "// typings");
  const stageAfterUndo = { ...f.stageTree, "kumi-n/gpui-kit.d.ts": "file 644 // typings" };
  for (const pass of [1, 2]) {
    const r = runSync(f, "rollback");
    assert.equal(r.status, 0, `pass ${pass}: ${r.stderr}`);
    assert.equal(readState(f), "rolled-back");
    assert.deepEqual(tree(f.mods), f.oldMods, `pass ${pass}`);
    assert.deepEqual(tree(f.stage), stageAfterUndo, `pass ${pass}`);
    assert.deepEqual(tree(f.backupMods), {}, `pass ${pass}`);
  }
  const undo = readFileSync(join(f.journal, "steps"), "utf8").trim().split("\n").filter(l => l.startsWith("undo-"));
  assert.deepEqual(undo, [
    "undo-out kumi-r", "undo-in kumi-tabs", "undo-out kumi-tabs", "undo-in kumi-a", "undo-out kumi-a", "undo-in kumi-n",
  ]);
});

test("rollback and resume before any swap change nothing", async t => {
  const f = copyFixture(t);
  assert.equal(runSync(f, "rollback").status, 0);
  assert.equal(runSync(f, "resume").status, 0);
  assert.equal(readState(f), "none");
  assert.deepEqual(tree(f.mods), f.oldMods);
});

test("a second swap on a started journal is refused", async t => {
  const f = copyFixture(t);
  const swapped = await run(f, "swap", { ack: OK });
    assert.equal(swapped.code, 0);
  const r = runSync(f, "swap");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /already started \(state done\)/);
  assertAllNew(f);
});

/** Kills swap at checkpoint n (test hook), then resumes; returns false once swap ran to the end. */
async function killThenResume(t, n, ack, killResumeAt = 0) {
  const f = copyFixture(t);
  writeJournal(f, "test-stop-after", `${n}\n`);
  const first = await run(f, "swap", { ack });
  if (first.signal === null) {
    assert.equal(first.code, ack.ok ? 0 : 3, first.stderr);
    if (ack.ok) assertAllNew(f, `(swap ran through, n=${n})`);
    else assertAllOld(f, `(swap ran through, n=${n})`);
    f.cleanup();
    return false;
  }
  assert.equal(first.signal, "SIGKILL", `n=${n}: ${first.stderr}`);
  rmSync(join(f.journal, "test-stop-after"));
  const before = readState(f);
  const allMoved = STAGED.every(m => !existsSync(join(f.stage, m)));
  const forward = ack.ok && (["swapped", "finishing", "done"].includes(before) || (before === "swapping" && allMoved));
  const label = `(killed at ${n} in state ${before}${killResumeAt ? `, resume killed at ${killResumeAt}` : ""})`;
  if (killResumeAt) {
    writeJournal(f, "test-stop-after", `${killResumeAt}\n`);
    const second = await run(f, "resume", { ack });
    rmSync(join(f.journal, "test-stop-after"));
    if (second.signal === null) {
      assert.equal(second.code, forward ? 0 : 3, `${label} ${second.stderr}`);
      f.cleanup();
      return "resume ran through";
    }
  }
  const last = await run(f, "resume", { ack });
  assert.equal(last.code, forward ? 0 : 3, `${label} ${last.stderr}`);
  assert.equal(readState(f), forward ? "done" : "rolled-back", label);
  if (forward) assertAllNew(f, label);
  else assertAllOld(f, label);
  assert.equal(existsSync(join(f.journal, "pid")), false, label);
  f.cleanup();
  return true;
}

for (const ack of [OK, NOT_OK]) {
  test(`a kill at any step then resume leaves all old or all new (ack ok: ${ack.ok})`, async t => {
    let n = 1;
    while (await killThenResume(t, n, ack)) n++;
    assert.ok(n > 12, `expected a checkpoint per step, got ${n - 1}`);
  });
}

test("a resume killed in turn is resumed again", async t => {
  // Swap kill points: mid-swap (rollback), between the two kumi-tabs renames,
  // all moved but still "swapping", waiting for the ack, finishing.
  for (const [ack, points] of [[OK, [3, 9, 11, 12, 14]], [NOT_OK, [3, 12]]]) {
    for (const n of points) {
      let m = 1;
      while ((await killThenResume(t, n, ack, m)) === true) m++;
    }
  }
});

test("a kill between kumi-tabs' two moves leaves the exact resume command and the old kumi-tabs' place", async t => {
  const f = copyFixture(t);
  // Checkpoints: swapping (1), kumi-n in (2, 3), kumi-a out and in (4-7), kumi-tabs out (8, 9).
  writeJournal(f, "test-stop-after", "9\n");
  const first = await run(f, "swap", { ack: OK });
  assert.equal(first.signal, "SIGKILL", first.stderr);
  rmSync(join(f.journal, "test-stop-after"));
  assert.ok(!existsSync(join(f.mods, "kumi-tabs")), "no kumi-tabs installed");
  const jd = realpathSync(f.journal);
  const command = `sh '${jd}/apply.sh' resume '${jd}'`;
  const old = join(realpathSync(f.backupMods), "kumi-tabs");
  assert.ok(existsSync(join(old, "mod.json")));
  for (const name of ["error", "apply.log"]) {
    const text = readFileSync(join(f.journal, name), "utf8");
    assert.ok(text.includes(command) && text.includes(old), `${name}: ${text}`);
  }
  // The command as written, from anywhere.
  const r = spawnSync("sh", ["-c", command], { env: f.env, encoding: "utf8", cwd: f.parent });
  assert.equal(r.status, 3, r.stderr);
  assertAllOld(f);
});

test("path and name checks refuse before touching anything", async t => {
  const cases = [
    ["a ../ name", f => writeJournal(f, "mods.add", "../evil\n")],
    ["a name walking out of mods", f => writeJournal(f, "mods.add", "kumi-n/../../x\n")],
    ["an absolute name", f => writeJournal(f, "mods.replace", "/tmp/kumi-a\n")],
    ["a non-kumi name", f => writeJournal(f, "mods.remove", "other\n")],
    ["an upper-case name", f => writeJournal(f, "mods.add", "Kumi-N\n")],
    ["a bare kumi-", f => writeJournal(f, "mods.add", "kumi-\n")],
    ["a mod in two lists", f => writeJournal(f, "mods.remove", "kumi-r\nkumi-a\n")],
    ["kumi-tabs removed", f => writeJournal(f, "mods.remove", "kumi-tabs\n")],
    ["a backup outside the home", f => writeJournal(f, "backup", join(f.parent, "elsewhere"))],
    ["a backup escaping with ..", f => writeJournal(f, "backup", `${f.home}/kumi/backups/../../escape`)],
    ["a nested backup", f => writeJournal(f, "backup", `${f.home}/kumi/backups/a/b`)],
    ["a relative backup", f => writeJournal(f, "backup", "kumi/backups/x")],
    ["a symlinked backups folder", f => {
      mkdirSync(join(f.parent, "outside"));
      symlinkSync(join(f.parent, "outside"), join(f.home, "kumi", "backups"));
    }],
    ["a symlinked stage folder", f => {
      mkdirSync(join(f.parent, "outside"));
      renameSync(join(f.stage, "kumi-a"), join(f.parent, "outside", "kumi-a"));
      symlinkSync(join(f.parent, "outside", "kumi-a"), join(f.stage, "kumi-a"));
    }],
    ["a linked installed mod", f => {
      renameSync(join(f.mods, "kumi-a"), join(f.parent, "kumi-a"));
      symlinkSync(join(f.parent, "kumi-a"), join(f.mods, "kumi-a"));
    }],
    ["a missing stage folder", f => rmSync(join(f.stage, "kumi-n"), { recursive: true })],
    ["an added mod already installed", f => mkdirSync(join(f.mods, "kumi-n"))],
    ["a relative home", f => writeJournal(f, "home", "herdr app")],
    ["a home that does not hold the journal", f => {
      mkdirSync(join(f.parent, "other", "mods"), { recursive: true });
      writeJournal(f, "home", join(f.parent, "other"));
    }],
    ["a bad ack timeout", f => writeJournal(f, "ack-timeout", "1; rm -rf /\n")],
  ];
  const journalNoise = /^herdr app\/kumi\/update\/u1\/(apply\.log|error)$/;
  for (const [label, mutate] of cases) {
    const f = copyFixture(t);
    mutate(f);
    const before = omit(tree(f.parent), journalNoise);
    const r = runSync(f, "swap");
    assert.equal(r.status, 2, `${label}: ${r.stderr}`);
    assert.match(r.stderr, /refused/, label);
    assert.deepEqual(omit(tree(f.parent), journalNoise), before, `${label}: nothing changed`);
    f.cleanup();
  }
});

test("the journal dir must be absolute and sit at <home>/kumi/update/<id>", t => {
  const f = copyFixture(t);
  const relative = spawnSync("sh", [join(f.journal, "apply.sh"), "swap", "kumi/update/u1"], {
    env: f.env, encoding: "utf8", cwd: f.home,
  });
  assert.equal(relative.status, 2);
  const elsewhere = join(f.parent, "journal");
  mkdirSync(join(elsewhere, "stage"), { recursive: true });
  copyFileSync(join(f.journal, "apply.sh"), join(elsewhere, "apply.sh"));
  for (const name of ["home", "mods.add", "mods.replace", "mods.remove", "backup"]) {
    copyFileSync(join(f.journal, name), join(elsewhere, name));
  }
  const r = runSync(f, "swap", elsewhere);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /must be <home>\/kumi\/update\/<id>/);
  assert.equal(runSync(f, "nope").status, 2);
  assert.deepEqual(tree(f.mods), f.oldMods);
});

test("a second invocation is refused while the first runs; a stale pid is not", async t => {
  const f = copyFixture(t);
  writeJournal(f, "ack-timeout", "30");
  const first = run(f, "swap");
  await waitFor(() => readState(f) === "swapped");
  for (const cmd of ["rollback", "resume", "swap"]) {
    const r = runSync(f, cmd);
    assert.equal(r.status, 75, `${cmd}: ${r.stderr}`);
    assert.match(r.stderr, /busy/);
  }
  writeJournal(f, "ack", JSON.stringify(OK));
  const r = await first;
  assert.equal(r.code, 0, r.stderr);
  assertAllNew(f);

  // A dead pid, and a live process that is not apply.sh (a reused pid).
  for (const pid of ["999999999", String(process.pid)]) {
    const g = copyFixture(t);
    writeJournal(g, "pid", `${pid}\n`);
    const s = await run(g, "swap", { ack: OK });
    assert.equal(s.code, 0, `pid ${pid}: ${s.stderr}`);
    assertAllNew(g);
  }
});

// --- checkout mode -----------------------------------------------------------

const LINK_STUB = `#!/bin/sh
# Test stand-in for Kumi's link.sh: links this checkout's mods and themes.
set -eu
K=$(cd "$(dirname "$0")" && pwd)
H=\${HERDR_APP_HOME:?}
mkdir -p "$H/mods" "$H/themes"
for m in "$K"/mods/*/; do
  n=$(basename "$m")
  [ -L "$H/mods/$n" ] || [ -e "$H/mods/$n" ] || ln -s "$K/mods/$n" "$H/mods/$n"
done
for t in "$K"/themes/*.json; do
  n=$(basename "$t")
  [ -L "$H/themes/$n" ] || [ -e "$H/themes/$n" ] || ln -s "$K/themes/$n" "$H/themes/$n"
done
`;

/**
 * A SHA-256 work tree at v1.0.0 (detached) linked into a Herdr home. v1.1.0
 * changes kumi-tabs, removes kumi-x and adds kumi-y and a theme.
 */
function checkoutFixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "kumi apply co "));
  const cleanup = () => rmSync(parent, { recursive: true, force: true });
  t.after(cleanup);
  const env = cleanEnv(parent);
  const repo = join(parent, "kumi repo");
  const home = join(parent, "herdr app");
  const journal = join(home, "kumi", "update", "c1");
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { env, encoding: "utf8" }).trim();
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", "--object-format=sha256", "-b", "main", repo], { env });
  put(join(repo, "link.sh"), LINK_STUB, 0o755);
  put(join(repo, ".gitignore"), "gpui-kit.d.ts\n");
  put(join(repo, "mods", "kumi-tabs", "mod.json"), "{}");
  put(join(repo, "mods", "kumi-tabs", "main.js"), "tabs 1");
  put(join(repo, "mods", "kumi-x", "mod.json"), "{}");
  put(join(repo, "themes", "kumi-dark.json"), "{}");
  git("add", "-A");
  git("commit", "-q", "-m", "v1");
  git("tag", "v1.0.0");
  put(join(repo, "mods", "kumi-tabs", "main.js"), "tabs 2");
  rmSync(join(repo, "mods", "kumi-x"), { recursive: true });
  put(join(repo, "mods", "kumi-y", "mod.json"), "{}");
  put(join(repo, "themes", "kumi-new.json"), "{}");
  git("add", "-A");
  git("commit", "-q", "-m", "v2");
  git("tag", "v1.1.0");
  git("checkout", "-q", "--detach", "v1.0.0");
  // Herdr writes an ignored gpui-kit.d.ts into every mod it loads.
  put(join(repo, "mods", "kumi-tabs", "gpui-kit.d.ts"), "//");
  put(join(repo, "mods", "kumi-x", "gpui-kit.d.ts"), "//");
  mkdirSync(join(home, "mods"), { recursive: true });
  execFileSync("sh", [join(repo, "link.sh")], { env: { ...env, HERDR_APP_HOME: home } });
  mkdirSync(journal, { recursive: true });
  copyFileSync(applySh, join(journal, "apply.sh"));
  const f = {
    parent, home, repo, journal, env, git, cleanup,
    from: git("rev-parse", "v1.0.0^{commit}"), to: git("rev-parse", "v1.1.0^{commit}"),
  };
  writeJournal(f, "home", `${home}\n`);
  writeJournal(f, "checkout", `${repo}\n`);
  writeJournal(f, "from", "1.0.0\n");
  writeJournal(f, "to", "1.1.0\n");
  writeJournal(f, "commit", `${f.to}\n`);
  writeJournal(f, "ack-timeout", "2\n");
  f.oldLinks = {
    "mods/kumi-tabs": `link ${repo}/mods/kumi-tabs`, "mods/kumi-x": `link ${repo}/mods/kumi-x`,
    "themes/kumi-dark.json": `link ${repo}/themes/kumi-dark.json`,
  };
  f.newLinks = {
    "mods/kumi-tabs": `link ${repo}/mods/kumi-tabs`, "mods/kumi-y": `link ${repo}/mods/kumi-y`,
    "themes/kumi-dark.json": `link ${repo}/themes/kumi-dark.json`,
    "themes/kumi-new.json": `link ${repo}/themes/kumi-new.json`,
  };
  return f;
}

function homeLinks(f) {
  return pick(tree(f.home), /^(mods|themes)\/[^/]+$/);
}

function head(f) {
  const attached = spawnSync("git", ["-C", f.repo, "symbolic-ref", "-q", "HEAD"], { env: f.env }).status === 0;
  return attached ? "attached" : f.git("rev-parse", "HEAD");
}

function assertCheckout(f, version, label = "") {
  const old = version === "old";
  assert.equal(head(f), old ? f.from : f.to, `HEAD ${label}`);
  assert.equal(f.git("status", "--porcelain", "--untracked-files=no"), "", `clean tree ${label}`);
  assert.deepEqual(homeLinks(f), old ? f.oldLinks : f.newLinks, `links ${label}`);
}

test("checkout-swap moves the detached checkout to v<to> and relinks once the ack is ok", async t => {
  const f = checkoutFixture(t);
  const past = new Date("2020-01-01T00:00:00Z");
  for (const rel of Object.keys(f.oldLinks)) lutimesSync(join(f.home, rel), past, past);
  const r = await run(f, "checkout-swap", { ack: OK });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(readState(f), "done");
  assertCheckout(f, "new");
  // kumi-x's folder survives in the checkout (ignored typings), its link does not.
  assert.equal(readFileSync(join(f.journal, "removed-links"), "utf8"), `mods/kumi-x\t${f.repo}/mods/kumi-x\n`);
  const mtime = rel => lstatSync(join(f.home, rel)).mtimeMs;
  for (const rel of ["mods/kumi-tabs", "themes/kumi-dark.json"]) assert.ok(mtime(rel) > past.getTime(), `${rel} touched`);
  assert.ok(mtime("mods/kumi-tabs") >= mtime("themes/kumi-dark.json"), "kumi-tabs touched last");
  assert.equal(readFileSync(join(f.journal, "kind"), "utf8"), "checkout\n");
  assert.equal(readFileSync(join(f.journal, "from-id"), "utf8"), `${f.from}\n`);
  assert.equal(f.from.length, 64, "SHA-256 ids");
});

test("checkout-swap rolls back to v<from> when the ack is not ok", async t => {
  const f = checkoutFixture(t);
  const r = await run(f, "checkout-swap", { ack: NOT_OK });
  assert.equal(r.code, 3, r.stderr);
  assert.equal(readState(f), "rolled-back");
  assertCheckout(f, "old");
  assert.match(readFileSync(join(f.journal, "removed-links"), "utf8"), /^mods\/kumi-y\t.*\nthemes\/kumi-new\.json\t/);
});

test("checkout-swap rolls back when no ack comes", async t => {
  const f = checkoutFixture(t);
  const r = await run(f, "checkout-swap");
  assert.equal(r.code, 3, r.stderr);
  assertCheckout(f, "old");
  assert.match(readFileSync(join(f.journal, "error"), "utf8"), /no ack within 2s/);
});

test("checkout-rollback undoes a done update and is idempotent", async t => {
  const f = checkoutFixture(t);
  const swapped = await run(f, "checkout-swap", { ack: OK });
    assert.equal(swapped.code, 0);
  put(join(f.repo, "mods", "kumi-y", "gpui-kit.d.ts"), "//");
  for (const pass of [1, 2]) {
    const r = runSync(f, "checkout-rollback");
    assert.equal(r.status, 0, `pass ${pass}: ${r.stderr}`);
    assert.equal(readState(f), "rolled-back");
    assertCheckout(f, "old", `pass ${pass}`);
  }
});

test("checkout-rollback of a done update keeps local edits", async t => {
  const f = checkoutFixture(t);
  const swapped = await run(f, "checkout-swap", { ack: OK });
    assert.equal(swapped.code, 0);
  writeFileSync(join(f.repo, "mods", "kumi-tabs", "main.js"), "my edit");
  const r = runSync(f, "checkout-rollback");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /local changes/);
  assert.equal(readState(f), "done");
  assert.equal(head(f), f.to);
  assert.equal(readFileSync(join(f.repo, "mods", "kumi-tabs", "main.js"), "utf8"), "my edit");
});

test("an in-flight checkout rollback never forces over an edit of a tracked file", async t => {
  // Edited while v<to> runs, then a not-ok ack: a file the update doesn't change, then one it does.
  for (const path of ["themes/kumi-dark.json", "mods/kumi-tabs/main.js"]) {
    const f = checkoutFixture(t);
    const r = await run(f, "checkout-swap", { ack: NOT_OK, beforeAck: () => writeFileSync(join(f.repo, path), "my edit") });
    assert.equal(r.code, 1, `${path}: ${r.stderr}`);
    assert.match(readFileSync(join(f.journal, "error"), "utf8"), /local changes \(.*\): save them/, path);
    assert.equal(readState(f), "swapped", `${path}: nothing rolled back yet`);
    assert.equal(head(f), f.to, path);
    assert.equal(readFileSync(join(f.repo, path), "utf8"), "my edit", `${path}: the edit is kept`);
    f.cleanup();
  }
});

test("an in-flight checkout rollback skips a checkout already done, forces only over checkout residue", async t => {
  // Killed right after `log_step checkout to`: HEAD still at v<from>, clean.
  const f = checkoutFixture(t);
  writeJournal(f, "test-stop-after", "2\n");
  const killed = await run(f, "checkout-swap", { ack: OK });
  assert.equal(killed.signal, "SIGKILL");
  rmSync(join(f.journal, "test-stop-after"));
  const r = await run(f, "resume", { ack: OK });
  assert.equal(r.code, 3, r.stderr);
  assertCheckout(f, "old");
  assert.match(readFileSync(join(f.journal, "apply.log"), "utf8"), /HEAD is already at v1\.0\.0/);

  // The same kill, then git died midway: one file is v<to>'s, one v<to> drops is gone.
  const g = checkoutFixture(t);
  writeJournal(g, "test-stop-after", "2\n");
  const killedMidway = await run(g, "checkout-swap", { ack: OK });
  assert.equal(killedMidway.signal, "SIGKILL");
  rmSync(join(g.journal, "test-stop-after"));
  writeFileSync(join(g.repo, "mods", "kumi-tabs", "main.js"), "tabs 2");
  rmSync(join(g.repo, "mods", "kumi-x", "mod.json"));
  const s = await run(g, "resume", { ack: OK });
  assert.equal(s.code, 3, s.stderr);
  assert.equal(readState(g), "rolled-back");
  assertCheckout(g, "old");
  assert.equal(readFileSync(join(g.repo, "mods", "kumi-tabs", "main.js"), "utf8"), "tabs 1");
  assert.match(readFileSync(join(g.journal, "apply.log"), "utf8"), /forcing v1\.0\.0/);
});

test("checkout-swap refuses unless HEAD is detached at v<from> with clean tracked files", async t => {
  const cases = [
    ["HEAD on a branch at the tag", f => f.git("checkout", "-q", "-b", "local", "v1.0.0"), "attached"],
    ["HEAD at another commit", f => f.git("checkout", "-q", "--detach", "v1.1.0"), "to"],
    ["a dirty tracked file", f => writeFileSync(join(f.repo, "mods", "kumi-tabs", "main.js"), "edit"), "from"],
    ["a staged change", f => {
      writeFileSync(join(f.repo, "mods", "kumi-tabs", "main.js"), "edit");
      f.git("add", "mods/kumi-tabs/main.js");
    }, "from"],
    ["a commit that is not v<to>", f => writeJournal(f, "commit", "0".repeat(64)), "from"],
    ["an unknown version", f => writeJournal(f, "to", "9.9.9"), "from"],
    ["a version with a path", f => writeJournal(f, "to", "1.1.0/../x"), "from"],
    ["a checkout kumi-tabs does not link into", f => writeJournal(f, "checkout", f.parent), "from"],
    ["kumi-tabs installed as a copy", f => {
      rmSync(join(f.home, "mods", "kumi-tabs"));
      mkdirSync(join(f.home, "mods", "kumi-tabs"));
    }, "from"],
  ];
  for (const [label, mutate, at] of cases) {
    const f = checkoutFixture(t);
    mutate(f);
    const links = homeLinks(f);
    const expected = { attached: "attached", from: f.from, to: f.to }[at];
    const r = runSync(f, "checkout-swap");
    assert.equal(r.status, 2, `${label}: ${r.stderr}`);
    assert.match(r.stderr, /refused/, label);
    assert.equal(readState(f), "none", label);
    assert.equal(head(f), expected, label);
    assert.deepEqual(homeLinks(f), links, label);
    f.cleanup();
  }
});

test("a checkout-swap killed at any step is resumed to all old or all new", async t => {
  for (let n = 1; n < 60; n++) {
    const f = checkoutFixture(t);
    writeJournal(f, "test-stop-after", `${n}\n`);
    const first = await run(f, "checkout-swap", { ack: OK });
    if (first.signal === null) {
      assert.equal(first.code, 0, first.stderr);
      assertCheckout(f, "new", "(ran through)");
      assert.ok(n > 8, `expected a checkpoint per step, got ${n - 1}`);
      return;
    }
    assert.equal(first.signal, "SIGKILL", `n=${n}: ${first.stderr}`);
    rmSync(join(f.journal, "test-stop-after"));
    const before = readState(f);
    const atTo = head(f) === f.to && f.git("status", "--porcelain", "--untracked-files=no") === "";
    const forward = ["swapped", "finishing", "done"].includes(before) || (before === "swapping" && atTo);
    const label = `(killed at ${n} in state ${before})`;
    const r = await run(f, "resume", { ack: OK });
    assert.equal(r.code, forward ? 0 : 3, `${label} ${r.stderr}`);
    assert.equal(readState(f), forward ? "done" : "rolled-back", label);
    assertCheckout(f, forward ? "new" : "old", label);
    f.cleanup();
  }
  assert.fail("checkout-swap never ran through");
});
