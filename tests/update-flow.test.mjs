// kumi-tabs' updater end to end in node: a fake Herdr io over a temporary Herdr home, a loopback release
// server (kumi-release.json, the archives, the blob API and a dumb-HTTP herdr-kumi.git) built from a copy
// of this workspace (1.3.9, then 1.4.0 with upstream changes), the real apply.sh run detached, and a second
// Updater standing for the kumi-tabs a swap reloads (it reads VERSION from disk).
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, chmodSync, existsSync, lstatSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from "node:fs";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { VARIANTS, markerText, variantPaths } from "../mods/kumi-tabs/panel-layout.js";
import { main as syncInstall } from "../scripts/sync-install.mjs";
import { MAX_RESUMES, createJournal, serializeJournal } from "../mods/kumi-tabs/update/journal.js";
import {
  JOURNAL_ID, archivedBackupName, backupName, decodeBase64, journalId, kumiErrors, manualCommands, newKeys, resumeCommand,
  shellWord,
} from "../mods/kumi-tabs/update/report.js";
import * as shell from "../mods/kumi-tabs/update/shell.js";
import { MODE_KEY, STATUS_KEY, Updater } from "../mods/kumi-tabs/update/updater.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OLD = "1.3.9";
const NEW = "1.4.0";
const PARTS = ["mods", "layouts", "themes", "keys.json", "VERSION", ".gitignore", "link.sh"];
const FILES = {
  untouched: "mods/kumi-agents/main.js",
  merged: "mods/kumi-tabs/sidebar.js",
  conflict: "mods/kumi-tabs/pane-glyph.js",
  keptEdit: "mods/kumi-tabs/alias.js",
  exec: "mods/kumi-pane/integrations/claude-statusline.sh",
  execKept: "mods/kumi-pane/integrations/agent-integrations.sh",
  localOnly: "mods/kumi-agents/my-notes.txt",
  gpui: "mods/kumi-tabs/gpui-kit.d.ts",
};
const UPSTREAM_LINE = "// kumi 1.4.0: upstream line\n";
const LOCAL_TWEAK = "// my local tweak\n";
const NEW_KEY = { section: "layout:herdr-kumi", key: "alt-shift-u", action: "kumi-tabs.update-notes" };

/** The build shared by every test: trees, archives, git repos, the server. */
const W = { dir: "", port: 0, releaseText: "", commit: "", hits: [], latest: null, gitEnv: {} };
let server;

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`not JSON: ${String(text).slice(0, 80)} (${error})`);
  }
}

function cleanEnv(home) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_") || key === "KUMI_UPDATE_SOURCE") delete env[key];
  return {
    ...env, HOME: home, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Kumi Test", GIT_AUTHOR_EMAIL: "kumi@example.invalid",
    GIT_COMMITTER_NAME: "Kumi Test", GIT_COMMITTER_EMAIL: "kumi@example.invalid",
  };
}

function loopback(port) {
  return `http://127.0.0.1:${port}`;
}

function put(path, text, mode = 0o644) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
}

function read(dir, path) {
  return readFileSync(join(dir, path), "utf8");
}

function replaceLine(file, index, line) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines[index] = line.replace(/\n$/, "");
  writeFileSync(file, lines.join("\n"));
}

function sha(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** relative path → "<mode> <sha256>" of every file under `dir`. */
function snapshot(dir) {
  const out = new Map();
  const walk = rel => {
    for (const entry of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else out.set(path, `${(statSync(join(dir, path)).mode & 0o777).toString(8)} ${sha(readFileSync(join(dir, path)))}`);
    }
  };
  walk("");
  return out;
}

function modeOf(dir, path) {
  return statSync(join(dir, path)).mode & 0o777;
}

/** A tree like the release archive's herdr-kumi/, at `version`, install/ regenerated. */
function buildTree(dir, version, change) {
  mkdirSync(dir, { recursive: true });
  for (const part of PARTS) execFileSync("cp", ["-a", join(ROOT, part), join(dir, part)]);
  // Ignored files (Herdr's gpui-kit.d.ts) are never in a release.
  execFileSync("find", [join(dir, "mods"), "-name", "gpui-kit.d.ts", "-delete"]);
  writeFileSync(join(dir, "VERSION"), `${version}\n`);
  change?.(dir);
  const errors = [];
  assert.equal(syncInstall([], dir, { log() {}, error: line => errors.push(line) }), 0, errors.join("\n"));
}

function upstream(dir) {
  appendFileSync(join(dir, FILES.untouched), "// kumi 1.4.0: upstream change\n");
  writeFileSync(join(dir, FILES.merged), `// kumi 1.4.0: upstream header\n${read(dir, FILES.merged)}`);
  replaceLine(join(dir, FILES.conflict), 2, UPSTREAM_LINE);
  appendFileSync(join(dir, FILES.exec), "# kumi 1.4.0\n");
  rmSync(join(dir, "mods/kumi-toast-names"), { recursive: true });
  put(join(dir, "mods/kumi-newmod/mod.json"), '{\n  "place": "none",\n  "title": "New"\n}\n');
  put(join(dir, "mods/kumi-newmod/main.js"), "export default null;\n");
  const keys = parseJson(read(dir, "keys.json"));
  keys[NEW_KEY.section][NEW_KEY.key] = NEW_KEY.action;
  writeFileSync(join(dir, "keys.json"), `${JSON.stringify(keys, null, 2)}\n`);
}

function archive(tree, version) {
  const name = `herdr-kumi-v${version}.tar.gz`;
  const out = join(W.dir, "srv", "releases", "download", `v${version}`, name);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync("tar", ["-czf", out, "-C", dirname(tree), "herdr-kumi"], { env: { ...process.env, LC_ALL: "C" } });
  const bytes = readFileSync(out);
  return { name, size: bytes.length, sha256: sha(bytes) };
}

function emptyExceptGit(dir) {
  for (const entry of readdirSync(dir)) if (entry !== ".git") rmSync(join(dir, entry), { recursive: true, force: true });
}

/** A PATH holding the programs the updater and apply.sh run, but no git. */
function noGitPath(dir) {
  mkdirSync(dir, { recursive: true });
  const tools = ["sh", "find", "sort", "cat", "wc", "tr", "sha256sum", "shasum", "curl", "tar", "gzip", "mkdir", "rm", "mv",
    "cp", "chmod", "ps", "grep", "setsid", "nohup", "readlink", "rmdir", "date", "sleep", "env", "printf", "kill", "head",
    "tail", "sed", "cut", "touch", "ln", "basename", "dirname", "pwd", "ls", "stat", "od"];
  for (const tool of tools) {
    const found = execFileSync("sh", ["-c", 'command -v "$1" || true', "sh", tool], { encoding: "utf8" }).trim();
    if (found.startsWith("/")) execFileSync("ln", ["-s", found, join(dir, tool)]);
  }
  return dir;
}

/** herdr-kumi.git: v1.3.9 then v1.4.0 (SHA-256 ids), served as dumb HTTP. */
function buildRepos(oldTree, newTree) {
  const env = W.gitEnv;
  const work = join(W.dir, "git", "work");
  const git = (...args) => execFileSync("git", ["-C", work, ...args], { env, encoding: "utf8" }).trim();
  mkdirSync(work, { recursive: true });
  execFileSync("git", ["init", "-q", "--object-format=sha256", "-b", "main", work], { env });
  execFileSync("cp", ["-a", `${oldTree}/.`, work]);
  git("add", "-A");
  git("commit", "-q", "-m", OLD);
  git("tag", `v${OLD}`);
  const bare = join(W.dir, "srv", "herdr-kumi.git");
  execFileSync("git", ["clone", "-q", "--bare", work, bare], { env });
  emptyExceptGit(work);
  // Both VERSION files have one size and may have one time: git could take the new one for the old.
  git("read-tree", "--empty");
  execFileSync("cp", ["-a", `${newTree}/.`, work]);
  git("add", "-A");
  git("commit", "-q", "-m", NEW);
  git("tag", `v${NEW}`);
  git("push", "-q", bare, `refs/tags/v${NEW}`);
  execFileSync("git", ["--git-dir", bare, "update-server-info"], { env });
  return git("rev-parse", `v${NEW}^{commit}`);
}

/** GitHub's blob API: base64 content, wrapped every 60 characters. */
function serveBlob(id, response) {
  const file = W.blobs.get(id);
  if (!file) {
    response.writeHead(404);
    response.end("{}");
    return;
  }
  const content = readFileSync(file).toString("base64").replace(/.{60}/g, "$&\n");
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ sha: id, size: statSync(file).size, encoding: "base64", content }));
}

function serve(request, response) {
  W.hits.push(request.url);
  const url = decodeURIComponent(request.url.split("?")[0]);
  if (url.startsWith("/api/git/blobs/")) {
    serveBlob(url.slice("/api/git/blobs/".length), response);
    return;
  }
  if (url === "/redirect") {
    response.writeHead(302, { location: "/releases/latest/download/kumi-release.json" });
    response.end();
    return;
  }
  if (W.hideOld && url.startsWith(`/releases/download/v${OLD}/`)) {
    response.writeHead(404);
    response.end("not found");
    return;
  }
  if (url === "/releases/latest/download/kumi-release.json") {
    const latest = W.latest ?? { status: 200, body: W.releaseText };
    if (latest === "offline") {
      request.socket.destroy();
      return;
    }
    response.writeHead(latest.status, { "content-type": "application/json" });
    response.end(latest.body);
    return;
  }
  const file = normalize(join(W.dir, "srv", url));
  if (!file.startsWith(join(W.dir, "srv")) || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    response.end("not found");
    return;
  }
  response.writeHead(200);
  response.end(readFileSync(file));
}

before(async () => {
  W.dir = mkdtempSync(join(tmpdir(), "kumi flow build "));
  W.gitEnv = cleanEnv(W.dir);
  const oldTree = join(W.dir, "old", "herdr-kumi");
  const newTree = join(W.dir, "new", "herdr-kumi");
  buildTree(oldTree, OLD);
  buildTree(newTree, NEW, upstream);
  archive(oldTree, OLD);
  const fresh = archive(newTree, NEW);
  W.commit = buildRepos(oldTree, newTree);
  W.oldTree = oldTree;
  W.newTree = newTree;
  W.blobs = new Map(read(oldTree, "mods/kumi-tabs/install/manifest.txt").split("\n").filter(Boolean)
    .map(line => line.split(" ")).map(([, id, ...path]) => [id, join(oldTree, path.join(" "))]));
  W.noGitPath = noGitPath(join(W.dir, "no-git-bin"));
  W.releaseText = `${JSON.stringify({
    schema: 1, version: NEW, tag: `v${NEW}`, commit: W.commit, archive: fresh,
    notes: { [NEW]: "- The self-updater.\n", [OLD]: "- Before.\n" },
  }, null, 2)}\n`;
  server = createServer(serve);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  W.port = server.address().port;
});

after(() => {
  server?.close();
  if (W.dir) rmSync(W.dir, { recursive: true, force: true });
});

/** A Herdr home: a copy of 1.3.9 with local edits, a local-only file and Herdr's gpui-kit.d.ts. */
function copyHome(t, edits = {}) {
  const f = fixture(t);
  execFileSync("cp", ["-a", join(W.oldTree, "mods"), join(f.home, "mods")]);
  appendFileSync(join(f.home, FILES.merged), LOCAL_TWEAK);
  appendFileSync(join(f.home, FILES.keptEdit), "// kept local edit\n");
  put(join(f.home, FILES.localOnly), "my notes\n");
  put(join(f.home, FILES.gpui), "// written by Herdr\n");
  if (edits.conflict) replaceLine(join(f.home, FILES.conflict), 2, "// my own line\n");
  return f;
}

function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "kumi flow "));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const home = join(parent, "herdr app");
  mkdirSync(join(home, "kumi"), { recursive: true });
  writeFileSync(join(home, "keys.json"), "{}\n");
  const herdrApp = join(parent, "bin", "herdr-app");
  put(herdrApp, [
    "#!/bin/sh",
    `p='${parent.replaceAll("'", "'\\''")}'`,
    'case $1 in',
    '  check) [ -d "$2" ] || exit 2; if [ -e "$p/refuse-${2##*/}" ]; then echo "refused ${2##*/}" >&2; exit 1; fi ;;',
    '  status) if [ -f "$p/status.json" ]; then cat "$p/status.json"; else echo \'{"layout":"herdr-kumi","errors":[]}\'; fi ;;',
    'esac',
    "",
  ].join("\n"), 0o755);
  W.latest = null;
  W.hideOld = false;
  return {
    parent, home, herdrApp, env: cleanEnv(parent), shared: new Map(), notices: [], runs: [], dialogs: [], logs: [],
    offset: 0, herdrUpdates: { mode: "notify", off_because: null }, source: loopback(W.port),
  };
}

/** The io kumi-tabs gives the updater, over node. */
function makeIo(f) {
  return {
    appHome: () => f.home,
    exec: (command, args = [], options = {}) => new Promise((resolve, reject) => {
      execFile(command, args, {
        cwd: options.cwd ?? f.parent, timeout: options.timeout ?? 30_000, env: f.env, maxBuffer: 8 << 20, encoding: "utf8",
      }, (error, stdout, stderr) => {
        if (error && typeof error.code === "string") reject(error);
        else resolve({ code: error ? (error.code ?? 128) : 0, stdout, stderr });
      });
    }),
    async fetchText(url) {
      const response = await fetch(url);
      return { status: response.status, ok: response.ok, text: await response.text() };
    },
    async readText(path) {
      try {
        return await readFile(path, "utf8");
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async writeText(path, text, expected) {
      await mkdir(dirname(path), { recursive: true });
      if (expected === null) {
        await writeFile(path, text, { flag: "wx" });
        return null;
      }
      const current = await readFile(path, "utf8").catch(() => null);
      if (current !== expected) throw new Error("The file changed outside Herdr");
      await writeFile(`${path}.tmp`, text);
      await rename(`${path}.tmp`, path);
      return null;
    },
    writeFile: (path, data) => writeFile(path, data),
    mkdir: path => mkdir(path, { recursive: true }),
    list: path => readdir(path),
    remove: path => unlink(path),
    shared: key => (f.shared.has(key) ? structuredClone(f.shared.get(key)) : null),
    setShared: (key, value) => f.shared.set(key, structuredClone(value)),
    notify: notice => f.notices.push(notice),
    run: (name, args) => f.runs.push({ name, args }),
    updates: () => f.herdrUpdates,
    knownAgents: async () => [{ name: "nope", run: ["nope"], installed: false }, { name: "pi", run: ["pi"], installed: true }],
    openDialog: () => f.dialogs.push(Date.now()),
    closeApplets: () => f.closeApplets?.(),
    env: async name => (name === "KUMI_UPDATE_SOURCE" ? f.source : null),
    now: () => Date.now() + f.offset,
    log: line => f.logs.push(line),
  };
}

/** A kumi-tabs module's updater (a new one stands for the copy a swap reloads). */
function updater(f, owner, options = {}) {
  return new Updater(makeIo(f), {
    settleMs: 0, statusGapMs: 0, ackGiveUpMs: 0, ackTimeout: 20, herdrApp: f.herdrApp, owner, ...options,
  });
}

async function until(what, check, timeout = 30_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

function journalDirs(f) {
  const root = join(f.home, "kumi", "update");
  if (!existsSync(root)) return [];
  return readdirSync(root).filter(name => /^\d{8}T/.test(name)).sort().map(name => join(root, name));
}

function journalDir(f) {
  const dirs = journalDirs(f);
  assert.equal(dirs.length, 1, `one journal: ${dirs.join(", ")}`);
  return dirs[0];
}

function scriptState(dir) {
  return existsSync(join(dir, "state")) ? readFileSync(join(dir, "state"), "utf8").trim() : null;
}

function journalOf(dir) {
  return parseJson(readFileSync(join(dir, "journal.json"), "utf8"));
}

/** Ticks `u` (the swapped-in kumi-tabs) until apply.sh ended in `state` and `u` settled it (or removed it). */
async function settle(u, dir, state) {
  const settled = () => !existsSync(join(dir, "journal.json")) || journalOf(dir).settled === true;
  await until(`apply.sh ${state}`, async () => {
    await u.tick();
    return !existsSync(dir) || (scriptState(dir) === state && existsSync(join(dir, "exit")));
  });
  await until("the journal settled", async () => {
    if (settled()) return true;
    await u.tick();
    return settled();
  });
}

function status(f) {
  return f.shared.get(STATUS_KEY);
}

function titles(f) {
  return f.notices.map(notice => notice.title);
}

test("a check finds the release, announces it once and keeps the person's files untouched", async t => {
  const f = copyHome(t);
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.tick();
  assert.equal(status(f).state, "idle");
  assert.equal(status(f).installed, OLD);
  assert.equal(status(f).mode, "copy");
  await u.check(true);
  assert.equal(status(f).state, "available");
  assert.equal(status(f).latest, NEW);
  assert.deepEqual(status(f).notes.map(note => note.version), [NEW]);
  assert.deepEqual(titles(f), [`Kumi ${NEW} is available`]);
  assert.equal(f.notices[0].action.name, "kumi-tabs.update-notes");
  await u.check(true);
  assert.equal(f.notices.length, 1, "one notification per release");
  assert.deepEqual(snapshot(join(f.home, "mods")), before);
  assert.deepEqual(journalDirs(f), []);
});

test("an update replaces, merges, carries and keeps exec bits; Undo puts the exact old install back", async t => {
  const f = copyHome(t);
  writeFileSync(join(f.parent, "status.json"), JSON.stringify({ errors: ["mod kumi-quota: there before the update"] }));
  const older = join(f.home, "kumi", "backups", "2026-01-01-update-1.3.7-1.3.8");
  put(join(older, "mods", "kumi-x", "mod.json"), "{}");
  // The person's own files in kumi/notes stand beside the updater's own folders: neither the update nor Undo touches them.
  put(join(f.home, "kumi/notes/notes.json"), "their tasks\n");
  put(join(f.home, "kumi/notes/notes.corrupt-20261224-160523.json"), "{oops\n");
  const notes = snapshot(join(f.home, "kumi/notes"));
  const before = snapshot(join(f.home, "mods"));
  const side = snapshot(join(f.home, "mods", "kumi-side"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  await until("the swap", () => scriptState(dir) === "swapped");
  // kumi-tabs was swapped: its module reloads, the old one's tasks are stranded. The new one acks.
  const u2 = updater(f, "b");
  await settle(u2, dir, "done");

  const home = f.home;
  assert.equal(read(home, FILES.untouched), read(W.newTree, FILES.untouched), "an untouched file is replaced");
  const merged = read(home, FILES.merged);
  assert.ok(merged.startsWith("// kumi 1.4.0: upstream header\n") && merged.endsWith(LOCAL_TWEAK), "a local edit is merged");
  assert.ok(read(home, FILES.keptEdit).endsWith("// kept local edit\n"), "an edit of a file the release didn't change stays");
  assert.equal(read(home, FILES.localOnly), "my notes\n");
  assert.equal(read(home, FILES.gpui), "// written by Herdr\n");
  assert.equal(read(home, FILES.exec), read(W.newTree, FILES.exec));
  assert.equal(modeOf(home, FILES.exec), 0o755);
  assert.equal(modeOf(home, FILES.execKept), 0o755);
  assert.ok(existsSync(join(home, "mods", "kumi-newmod", "mod.json")), "a new mod is added");
  assert.ok(!existsSync(join(home, "mods", "kumi-toast-names")), "a dropped mod leaves");
  assert.equal(read(home, "mods/kumi-tabs/install/VERSION").trim(), NEW);
  assert.equal(read(home, "mods/kumi-tabs/install/manifest.txt"), read(W.newTree, "mods/kumi-tabs/install/manifest.txt"));
  assert.deepEqual(snapshot(join(home, "mods", "kumi-side")), side, "an unchanged mod isn't touched");
  const backup = join(home, "kumi", "backups", readdirSync(join(home, "kumi", "backups")).find(name => name.includes(`update-${OLD}-${NEW}`)));
  assert.ok(existsSync(join(backup, "mods", "kumi-toast-names", "mod.json")));
  assert.ok(read(backup, FILES.merged).endsWith(LOCAL_TWEAK), "the old kumi-tabs is backed up");
  assert.ok(existsSync(join(f.parent, "herdr-app-backups", "2026-01-01-kumi-update-1.3.7-1.3.8", "mods", "kumi-x", "mod.json")),
    "an older update backup moves to herdr-app-backups/");
  assert.ok(!existsSync(older));

  assert.deepEqual(snapshot(join(home, "kumi/notes")), notes, "the tasks aren't the updater's");

  const done = status(f);
  assert.equal(done.state, "updated");
  assert.equal(done.installed, NEW);
  assert.equal(done.canUndo, true);
  assert.deepEqual(done.newKeys, [NEW_KEY]);
  assert.deepEqual(done.notes.map(note => note.version), [NEW]);
  assert.ok(titles(f).includes(`Kumi updated to ${NEW}`));
  assert.ok(!existsSync(join(dir, "extract")) && !existsSync(join(dir, "download")), "work files are removed");

  await u2.check(true);
  assert.ok(titles(f).includes(`Kumi ${NEW} is up to date`));

  // Herdr writes its typings into the mods it loads: not an edit of the person's.
  put(join(home, FILES.gpui), "// written by a newer Herdr\n");
  put(join(home, "mods/kumi-newmod/gpui-kit.d.ts"), "// written by Herdr\n");
  const closedAt = [];
  f.closeApplets = () => {
    closedAt.push(read(home, "mods/kumi-tabs/install/VERSION").trim());
    throw new Error("no such overlay");
  };
  await u2.undo();
  assert.deepEqual(closedAt, [NEW], "the applets close once, before the old version is back; a refusal doesn't stop the Undo");
  await until("the Undo", () => scriptState(dir) === "rolled-back");
  const u3 = updater(f, "c");
  await settle(u3, dir, "rolled-back");
  assert.deepEqual(snapshot(join(f.home, "mods")), before, "Undo restores every file and mode");
  assert.deepEqual(snapshot(join(f.home, "kumi/notes")), notes, "nor Undo's");
  assert.equal(status(f).installed, OLD);
  assert.equal(status(f).undone, NEW);
  assert.equal(status(f).canUndo, false);
  assert.equal(status(f).state, "available");
  const back = f.notices.find(notice => notice.title === `Kumi is back to ${OLD}`);
  assert.equal(back?.body, `The update to ${NEW} was undone.`, "nothing changed since the update: nothing kept");
  assert.ok(!existsSync(join(backup, "undone")));
  assert.ok(!existsSync(dir), "the journal goes once the Undo is reported");
});

test("the updated notice names the layouts left alone for their edits, not one only rewritten", async t => {
  const f = copyHome(t);
  const written = '{"id":"root","type":"row","children":[]}';
  const rewritten = '{ "children": [], "type": "row", "id": "root" }\n';
  const edited = written.replace("row", "column");
  const layouts = (...texts) => VARIANTS.forEach((variant, index) => {
    const paths = variantPaths(f.home, variant);
    put(paths.marker, markerText(variant, null));
    put(paths.last, written);
    put(paths.layout, texts[index]);
  });
  layouts(written, rewritten);
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  await until("the swap", () => scriptState(dir) === "swapped");
  const told = async () => {
    const next = updater(f, "b");
    await settle(next, dir, "done");
    await next.close();
    return f.notices.filter(notice => notice.title === `Kumi updated to ${NEW}`).at(-1).body;
  };
  const plain = "Click for the notes and Undo. 1 new key to add to keys.json.";
  assert.equal(await told(), plain);

  // A journal not settled yet, as after a reload cut the report short, is told again.
  const again = () => {
    writeFileSync(join(dir, "journal.json"), `${JSON.stringify({ ...journalOf(dir), settled: false }, null, 2)}\n`);
    return told();
  };
  const glassNote = "herdr-kumi-glass has your edits, so it kept its old layout: run Kumi: Repair layouts to update it.";
  layouts(rewritten, edited);
  assert.equal(await again(), `${plain} ${glassNote}`);
  layouts(edited, edited);
  assert.equal(await again(),
    `${plain} herdr-kumi and herdr-kumi-glass have your edits, so they kept their old layouts: run Kumi: Repair layouts to update them.`);
  const unreadable = variantPaths(f.home, "herdr-kumi").layout;
  rmSync(unreadable);
  mkdirSync(unreadable);
  assert.equal(await again(), `${plain} ${glassNote}`, "an unreadable layout isn't reported, and the update still settles");
});

test("Undo keeps the files changed since the update with its backup, in undone/<version>", async t => {
  const f = copyHome(t);
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  await until("the swap", () => scriptState(dir) === "swapped");
  const u2 = updater(f, "b");
  await settle(u2, dir, "done");
  const backup = readFileSync(join(dir, "backup"), "utf8").trim();

  appendFileSync(join(f.home, FILES.merged), "// edited after the update\n");
  put(join(f.home, "mods/kumi-newmod/mine.js"), "// my file in the new mod\n");
  await u2.undo();
  await until("the Undo", () => scriptState(dir) === "rolled-back");
  await settle(updater(f, "c"), dir, "rolled-back");

  assert.deepEqual(snapshot(join(f.home, "mods")), before, "Undo restores the old install");
  const kept = join(backup, "undone", NEW);
  assert.ok(read(kept, "kumi-tabs/sidebar.js").endsWith("// edited after the update\n"), "the later edit is kept");
  assert.equal(read(kept, "kumi-newmod/mine.js"), "// my file in the new mod\n", "a file added since is kept");
  assert.equal(read(kept, "kumi-newmod/main.js"), "export default null;\n", "with the rest of the update's folders");
  const back = f.notices.find(notice => notice.title === `Kumi is back to ${OLD}`);
  assert.ok(back?.body.includes(kept), back?.body);
  assert.ok(!existsSync(dir), "the journal goes, the edits stay");
});

test("a conflict stops the update with nothing touched; ask an agent; Replace my edits backs them up", async t => {
  const f = copyHome(t, { conflict: true });
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  assert.deepEqual(snapshot(join(f.home, "mods")), before, "nothing touched");
  const dir = journalDir(f);
  assert.equal(journalOf(dir).state, "aborted");
  assert.equal(status(f).state, "conflict");
  assert.deepEqual(status(f).conflicts, [{ path: FILES.conflict, kind: "merge" }]);
  for (const side of ["local", "base", "new", "merged"]) assert.ok(existsSync(join(dir, "conflicts", `${FILES.conflict}.${side}`)), side);
  assert.match(readFileSync(join(dir, "conflicts", "REPORT.md"), "utf8"), /pane-glyph\.js` \| merge/);
  assert.ok(!existsSync(join(dir, "stage")) && !existsSync(join(dir, "extract")));
  const notice = f.notices.find(item => item.title.includes("conflict"));
  assert.equal(notice?.action.name, "kumi-tabs.update-notes");

  await u.askAgent();
  assert.equal(f.runs.length, 1);
  assert.equal(f.runs[0].name, "tab.new");
  assert.deepEqual(f.runs[0].args.argv, ["pi"]);
  assert.equal(f.runs[0].args.folder, f.home);
  assert.ok(f.runs[0].args.task.includes(join(dir, "conflicts", "REPORT.md")));

  await u.apply({ resolve: "take" });
  const next = journalDirs(f).at(-1);
  assert.notEqual(next, dir, "a fresh journal");
  assert.equal(journalOf(next).resolve, "take");
  assert.ok(existsSync(join(dir, "conflicts", "REPORT.md")), "the conflict report stays while the update runs");
  await until("the swap", () => scriptState(next) === "swapped");
  await settle(updater(f, "b"), next, "done");
  assert.equal(read(f.home, FILES.conflict), read(W.newTree, FILES.conflict), "the release's file replaces the edit");
  const backup = readFileSync(join(next, "backup"), "utf8").trim();
  assert.match(read(backup, `edits/${FILES.conflict}`), /my own line/, "the edit is backed up");
  assert.equal(status(f).state, "updated");
  assert.deepEqual(journalDirs(f), [next], "the conflict report goes once a later update is done");
});

test("Replace my edits holds for the release whose conflicts were shown; another one is planned again", async t => {
  const f = copyHome(t, { conflict: true });
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const shown = journalDir(f);
  // The conflicts shown were those of an older release; the latest one is NEW.
  const journal = journalOf(shown);
  writeFileSync(join(shown, "journal.json"), `${JSON.stringify({ ...journal, to: "1.3.10" }, null, 2)}\n`);

  await u.command("update-replace-edits");
  assert.ok(!journalDirs(f).some(dir => journalOf(dir).launched), "no swap launched");
  assert.deepEqual(snapshot(join(f.home, "mods")), before, "nothing replaced");
  assert.match(read(f.home, FILES.conflict), /my own line/);
  const dirs = journalDirs(f);
  assert.equal(dirs.length, 2, "the older conflict report stays (the newest one is kept)");
  const again = journalOf(dirs.at(-1));
  assert.equal(again.to, NEW);
  assert.equal(again.state, "aborted");
  assert.equal(again.resolve ?? null, null, "planned without replacing");
  assert.deepEqual(again.conflicts, [{ path: FILES.conflict, kind: "merge" }]);
  assert.equal(status(f).state, "conflict");
  assert.equal(titles(f).filter(title => title.includes("conflict with your edits")).length, 2, "the conflicts are shown again");

  // Another update attempt keeps only the newest conflict report.
  await u.apply();
  const left = journalDirs(f);
  assert.equal(left.length, 2);
  assert.ok(!left.includes(shown), "an older conflict report goes when a newer one exists");
});

test("a conflict report stays for an agent, but isn't the status once a later plan of the release goes through", async t => {
  const f = copyHome(t, { conflict: true });
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const report = journalDir(f);
  assert.equal(status(f).state, "conflict");
  // The person drops the conflicting edit; the update then stops for another reason.
  writeFileSync(join(f.home, FILES.conflict), read(W.oldTree, FILES.conflict));
  writeFileSync(join(f.parent, "refuse-kumi-newmod"), "");
  await u.apply();
  assert.equal(status(f).state, "error");
  assert.ok(existsSync(join(report, "conflicts", "REPORT.md")), "the report stays");
  assert.equal(journalOf(report).resolved, true);
  await u.close();
  await updater(f, "b").tick();
  assert.equal(status(f).state, "available", "the next start doesn't show the old conflicts");
  assert.deepEqual(status(f).conflicts, []);
});

test("a stage prepared earlier in the same session is checked again before the swap: a later edit is merged", async t => {
  const f = copyHome(t);
  f.shared.set(MODE_KEY, { mode: "auto" });
  const u = updater(f, "a");
  f.offset += 61_000;
  await u.tick();
  const staged = journalDir(f);
  assert.equal(journalOf(staged).state, "staged");
  // An edit after the stage was made, in a mod the update replaces (the release appends to this file).
  const file = join(f.home, FILES.untouched);
  writeFileSync(file, `// my edit after staging\n${readFileSync(file, "utf8")}`);

  await u.apply();
  const dir = journalDirs(f).at(-1);
  assert.notEqual(dir, staged, "planned again from the files as they are now");
  await until("the swap", () => scriptState(dir) === "swapped");
  await settle(updater(f, "b"), dir, "done");
  const text = read(f.home, FILES.untouched);
  assert.ok(text.startsWith("// my edit after staging\n"), "the edit is still there");
  assert.ok(text.endsWith("// kumi 1.4.0: upstream change\n"), "merged with the release's change");
  assert.equal(status(f).state, "updated");
});

test("a not-ok ack rolls the swap back and the old kumi-tabs reports it", async t => {
  const f = copyHome(t);
  const before = snapshot(join(f.home, "mods"));
  const old = "mod kumi-quota: an old trouble";
  writeFileSync(join(f.parent, "status.json"), JSON.stringify({ errors: [old] }));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  await until("the swap", () => scriptState(dir) === "swapped");
  const broken = "mod kumi-tabs: reloading failed: SyntaxError";
  writeFileSync(join(f.parent, "status.json"), JSON.stringify({ errors: [old, "mod other: not Kumi's", broken] }));
  const u2 = updater(f, "b");
  await until("the rollback", async () => {
    await u2.tick();
    return scriptState(dir) === "rolled-back";
  });
  assert.deepEqual(parseJson(readFileSync(join(dir, "ack"), "utf8")), { ok: false, errors: [broken] }, "only what the update broke");
  const u3 = updater(f, "c");
  await settle(u3, dir, "rolled-back");
  assert.deepEqual(snapshot(join(f.home, "mods")), before);
  assert.equal(status(f).state, "error");
  assert.match(status(f).error, /rolled back/);
  assert.ok(titles(f).includes(`Kumi: the update to ${NEW} was rolled back`));
});

test("auto stages in the background, swaps at the next start, and a swap killed midway resumes", async t => {
  const f = copyHome(t);
  f.shared.set(MODE_KEY, { mode: "auto" });
  const before = snapshot(join(f.home, "mods"));
  const looks = () => W.hits.filter(hit => hit.endsWith("kumi-release.json")).length;
  const start = looks();
  const u = updater(f, "a");
  await u.tick();
  assert.equal(looks(), start, "no look in the first minute");
  f.offset += 61_000;
  await u.tick();
  const dir = journalDir(f);
  assert.equal(journalOf(dir).state, "staged");
  assert.equal(status(f).state, "staged");
  assert.deepEqual(snapshot(join(f.home, "mods")), before, "staged only");
  assert.deepEqual(f.notices, []);
  await u.tick();
  assert.equal(scriptState(dir), null, "no swap before the next start");
  // apply.sh kills itself right after `state swapped` (its test hook), as a crash would.
  const count = name => readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean).length;
  writeFileSync(join(dir, "test-stop-after"), `${2 + 2 * count("mods.add") + 4 * count("mods.replace")}\n`);
  await u.close();

  const next = updater(f, "a2");
  await next.tick();
  await until("the killed swap", () => existsSync(join(dir, "exit")));
  assert.equal(scriptState(dir), "swapped");
  rmSync(join(dir, "test-stop-after"));
  const fresh = updater(f, "c");
  await fresh.tick(); // Start resume, then probe again immediately, even before its PID may be visible.
  await settle(fresh, dir, "done");
  assert.equal(journalOf(dir).attempts, 1, "one apply.sh resume");
  assert.equal(status(f).state, "updated");
  assert.equal(read(f.home, FILES.untouched), read(W.newTree, FILES.untouched));
  assert.ok(titles(f).includes(`Kumi updated to ${NEW}`));
});

/** A copy with a controllable clock and PID probe. Record detached launches without starting apply.sh. */
function recovery(t, fields, onProbe) {
  const f = fixture(t);
  const staged = fields.state === "staged";
  put(join(f.home, "mods/kumi-tabs/install/VERSION"), `${staged ? OLD : NEW}\n`);
  const at = new Date();
  const id = journalId(OLD, NEW, at);
  const dir = join(f.home, "kumi/update", id);
  const journal = createJournal({ id, mode: "copy", from: OLD, to: NEW });
  put(join(dir, "journal.json"), serializeJournal({ ...journal, state: "swapped", ...fields }));
  if (!staged) put(join(dir, "state"), `${fields.state ?? "swapped"}\n`);

  const io = makeIo(f), exec = io.exec, launches = [];
  io.now = () => at.getTime() + f.offset;
  io.exec = async (command, args, options) => {
    if (args.at(-1) === join(dir, "pid") && onProbe?.(dir) === true) return { code: 0, stdout: "", stderr: "" };
    if (args.includes(join(dir, "launch.sh"))) {
      launches.push(args.at(-2));
      return { code: 0, stdout: "", stderr: "" };
    }
    return exec(command, args, options);
  };
  return { f, dir, io, launches };
}

for (const [attempts, command] of [[0, "resume"], [MAX_RESUMES, "rollback"]]) {
  test(`a detached ${command} gets time to take the PID lock, but a fresh failure retries immediately`, async t => {
    const { f, dir, io, launches } = recovery(t, { attempts, launched: new Date().toISOString() });
    put(join(dir, "exit"), attempts ? "resume 137\n" : "swap 137\n");
    const u = new Updater(io);
    await u.tick();
    await u.tick();
    assert.deepEqual(launches, [command], "the previous exit counts only once");
    const fresh = new Updater(io);
    f.offset += 19_999;
    await fresh.tick();
    assert.equal(journalOf(dir).attempts, attempts + 1, "grace survives a reload");
    f.offset += 1;
    await fresh.tick();
    assert.deepEqual(launches, [command, command], "no PID or exit by the deadline");
    put(join(dir, "exit"), `${command} 137\n`);
    await fresh.tick();
    assert.deepEqual(launches, [command, command, command], "the new exit ends the grace period");
  });
}

test("only the new lock owner consumes a failed resume and starts the last retry", async t => {
  const { dir, io, launches } = recovery(t, { attempts: 1 });
  const a = new Updater(io, { owner: "a" });
  const b = new Updater(io, { owner: "b" });
  await a.tick(); // Resume #2.
  await a.tick(); // Still waiting for its PID; the lock must remain available for takeover.
  await b.tick();
  assert.equal(parseJson(read(dirname(dir), "lock")).owner, "b");
  put(join(dir, "exit"), "resume 137\n");
  await a.tick();
  assert.equal(journalOf(dir).attempts, 2);
  assert.equal(read(dir, "exit"), "resume 137\n");
  await b.tick();
  assert.deepEqual(launches, ["resume", "resume"]);
  assert.equal(journalOf(dir).attempts, MAX_RESUMES);
});

test("a small backward clock adjustment does not skip a detached resume's grace", async t => {
  const { f, dir, io, launches } = recovery(t, { attempts: 1 });
  const u = new Updater(io);
  await u.tick();
  f.offset -= 100;
  await u.tick();
  assert.deepEqual(launches, ["resume"]);
  assert.equal(journalOf(dir).attempts, 2);
  f.offset += 20_100;
  await u.tick();
  assert.deepEqual(launches, ["resume", "resume"]);
});

test("a staged swap waits for a live PID even after grace expires", async t => {
  let alive = true;
  const launched = new Date().toISOString();
  const { f, dir, io } = recovery(t, { state: "staged", launched }, () => alive);
  f.offset = Date.parse(launched) - io.now() + 20_000;
  put(join(dir, "stage/marker"), "staged");
  const u = new Updater(io);
  await u.tick();
  assert.equal(journalOf(dir).state, "staged");
  assert.equal(read(dir, "stage/marker"), "staged");
  alive = false;
  await u.tick();
  assert.equal(journalOf(dir).state, "aborted");
});

test("Undo does not mistake the successful swap's exit for a failed rollback", async t => {
  const { dir, io, launches } = recovery(t, { state: "done", settled: true });
  put(join(dir, "exit"), "swap 0\n");
  const u = new Updater(io);
  await u.undo();
  await u.tick();
  assert.deepEqual(launches, ["rollback"]);
  assert.equal(journalOf(dir).attempts, 0);
});

test("a late swap exit cannot end Undo's launch grace, but a failed rollback can", async t => {
  const { dir, io, launches } = recovery(t, { state: "done", settled: true });
  const u = new Updater(io);
  await u.undo();
  put(join(dir, "exit"), "swap 0\n"); // launch.sh wrote this after Undo cleared the old exit.
  await u.tick();
  assert.deepEqual(launches, ["rollback"]);
  assert.equal(journalOf(dir).attempts, 0);
  put(join(dir, "exit"), "rollback 137\n");
  await u.tick();
  assert.deepEqual(launches, ["rollback", "rollback"]);
  assert.equal(journalOf(dir).attempts, 1);
});

for (const attempts of [1, MAX_RESUMES]) {
  test(`apply.sh finishes during the PID probe (attempts: ${attempts}): no extra resume or rollback`, async t => {
    const { f, dir, io, launches } = recovery(t, { attempts }, dir => put(join(dir, "state"), "done\n"));
    const u = new Updater(io);
    await u.tick();
    await u.tick();
    assert.deepEqual(launches, []);
    assert.equal(journalOf(dir).attempts, attempts);
    assert.equal(journalOf(dir).settled, true);
    assert.equal(status(f).state, "updated");
  });
}

test("herdr-app check refusing a new mod stops the update before anything moves", async t => {
  const f = copyHome(t);
  writeFileSync(join(f.parent, "refuse-kumi-newmod"), "");
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  assert.equal(journalOf(dir).state, "aborted");
  assert.match(journalOf(dir).error, /herdr-app check refused the new kumi-newmod/);
  assert.equal(scriptState(dir), null);
  assert.deepEqual(snapshot(join(f.home, "mods")), before);
  assert.equal(status(f).state, "error");
  assert.ok(titles(f).includes(`Kumi: the update to ${NEW} stopped`));
});

test("one updater at a time: a fresh lock waits; a stale lock or a gone Herdr's lock is taken", async t => {
  const f = copyHome(t);
  const lock = join(f.home, "kumi", "update", "lock");
  const a = updater(f, "a");
  await a.tick();
  assert.equal(parseJson(readFileSync(lock, "utf8")).owner, "a");
  const b = updater(f, "b");
  await b.tick();
  await b.check(true);
  assert.equal(parseJson(readFileSync(lock, "utf8")).owner, "a");
  assert.equal(status(f).latest, null, "the waiting one doesn't check");
  assert.ok(titles(f).includes("Kumi: another Herdr copy is updating Kumi"));

  const at = new Date(Date.now()).toISOString();
  writeFileSync(lock, JSON.stringify({ owner: "gone", pid: 2 ** 22 + 4242, at, journal: null }));
  await updater(f, "c").tick();
  assert.equal(parseJson(readFileSync(lock, "utf8")).owner, "c", "its Herdr is gone");

  writeFileSync(lock, JSON.stringify({ owner: "old", pid: process.pid, at: new Date(Date.now() - 3 * 60_000).toISOString(), journal: null }));
  await updater(f, "d").tick();
  assert.equal(parseJson(readFileSync(lock, "utf8")).owner, "d", "stale after 2 min");
});

test("offline, 403 or 429: no error shown, the next look waits 1 h, then 2 h; Check now says why", async t => {
  const f = copyHome(t);
  W.latest = { status: 429, body: "slow down" };
  const looks = () => W.hits.filter(hit => hit.endsWith("kumi-release.json")).length;
  const start = looks();
  const u = updater(f, "a");
  await u.tick();
  f.offset += 61_000;
  await u.tick();
  assert.equal(looks() - start, 1);
  assert.equal(status(f).failures, 1);
  assert.equal(status(f).state, "idle");
  await u.tick();
  f.offset += 59 * 60_000;
  await u.tick();
  assert.equal(looks() - start, 1, "an hour's wait");
  f.offset += 2 * 60_000;
  await u.tick();
  assert.equal(looks() - start, 2);
  f.offset += 61 * 60_000;
  await u.tick();
  assert.equal(looks() - start, 2, "then two hours");
  f.offset += 60 * 60_000;
  await u.tick();
  assert.equal(looks() - start, 3);
  assert.equal(status(f).failures, 3);
  assert.deepEqual(f.notices, [], "silent");

  W.latest = "offline";
  await u.check(true);
  assert.equal(status(f).state, "error");
  assert.match(status(f).error, /Could not check for updates/);
  assert.deepEqual(titles(f), ["Kumi: could not check for updates"]);
  W.latest = null;
  await u.check(true);
  assert.equal(status(f).state, "available");
  assert.equal(status(f).failures, 0);
  assert.equal(status(f).error, null);
});

/** A SHA-256 clone of herdr-kumi.git at v1.3.9 linked into a Herdr home by link.sh. */
function checkoutHome(t, { branch = false } = {}) {
  const f = fixture(t);
  const repo = join(f.parent, "kumi checkout");
  const args = ["--single-branch", "--branch", branch ? "main" : `v${OLD}`];
  execFileSync("git", ["clone", "-q", "--no-local", ...args, join(W.dir, "srv", "herdr-kumi.git"), repo], { env: f.env });
  mkdirSync(join(f.home, "mods"), { recursive: true });
  execFileSync("sh", [join(repo, "link.sh")], { env: { ...f.env, HERDR_APP_HOME: f.home }, stdio: "ignore" });
  f.repo = repo;
  f.git = (...rest) => execFileSync("git", ["-C", repo, ...rest], { env: f.env, encoding: "utf8" }).trim();
  return f;
}

test("a checkout on a branch gets the commands to run, never a change", async t => {
  const f = checkoutHome(t, { branch: true });
  const head = f.git("rev-parse", "HEAD");
  const u = updater(f, "a");
  await u.check(true);
  assert.equal(status(f).mode, "checkout");
  assert.equal(status(f).state, "manual");
  assert.match(status(f).manual, new RegExp(`git fetch --no-tags \\S+herdr-kumi\\.git \\+refs/tags/v${NEW}:refs/tags/v${NEW}`));
  assert.match(status(f).manual, /sh link\.sh/);
  assert.ok(titles(f).includes(`Kumi ${NEW} is available`));
  await u.apply();
  assert.deepEqual(journalDirs(f), []);
  assert.equal(f.dialogs.length, 1, "Update opens the commands");
  assert.equal(f.git("rev-parse", "HEAD"), head);
  assert.equal(f.git("tag", "-l", `v${NEW}`), "", "nothing fetched");

  // The commands as shown, pasted into a shell without HERDR_APP_HOME (async: this process serves the fetch).
  const env = { ...f.env };
  delete env.HERDR_APP_HOME;
  await new Promise((resolve, reject) => {
    execFile("sh", ["-e", "-c", status(f).manual], { env, cwd: f.parent }, (error, _out, stderr) => {
      if (error) reject(new Error(`${error.message}\n${stderr}`));
      else resolve(null);
    });
  });
  assert.equal(f.git("rev-parse", "HEAD"), W.commit);
  assert.equal(read(f.home, "mods/kumi-tabs/install/VERSION").trim(), NEW, "link.sh linked the Herdr home's mods");
  assert.ok(existsSync(join(f.home, "mods", "kumi-newmod", "mod.json")));
});

test("a tagged checkout: the tag over loopback git, its commit checked, checkout-swap, ack, Undo", async t => {
  const f = checkoutHome(t);
  assert.equal(f.git("tag", "-l", `v${NEW}`), "");
  const u = updater(f, "a");
  await u.check(true);
  assert.equal(status(f).state, "available");
  await u.apply();
  const dir = journalDir(f);
  assert.equal(journalOf(dir).mode, "checkout");
  assert.equal(journalOf(dir).commit, W.commit);
  await until("the checkout swap", () => scriptState(dir) === "swapped", 60_000);
  const u2 = updater(f, "b");
  await settle(u2, dir, "done");
  assert.equal(f.git("rev-parse", "HEAD"), W.commit);
  assert.equal(read(f.home, "mods/kumi-tabs/install/VERSION").trim(), NEW);
  assert.ok(existsSync(join(f.home, "mods", "kumi-newmod")));
  assert.ok(!existsSync(join(f.home, "mods", "kumi-toast-names")), "the dangling link goes");
  assert.equal(status(f).state, "updated");
  assert.deepEqual(status(f).newKeys, [NEW_KEY]);

  await u2.undo();
  await until("the checkout rollback", () => scriptState(dir) === "rolled-back", 60_000);
  await settle(updater(f, "c"), dir, "rolled-back");
  assert.equal(f.git("rev-parse", "HEAD"), f.git("rev-parse", `v${OLD}^{commit}`));
  assert.equal(read(f.home, "mods/kumi-tabs/install/VERSION").trim(), OLD);
  assert.equal(status(f).installed, OLD);
  assert.ok(titles(f).includes(`Kumi is back to ${OLD}`));
});

test("a checkout edited during the swap is never forced back: the update is reported stuck, with why and how", async t => {
  const f = checkoutHome(t);
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  const dir = journalDir(f);
  await until("the checkout swap", () => scriptState(dir) === "swapped", 60_000);
  // While v1.4.0 runs: an edit of a file the update doesn't change, then the new code reports a failure.
  const edited = join(f.repo, "mods", "kumi-side", "main.js");
  appendFileSync(edited, "// my edit during the swap\n");
  writeFileSync(join(f.parent, "status.json"), JSON.stringify({ errors: ["mod kumi-tabs: reloading failed"] }));
  const u2 = updater(f, "b");
  await until("the stuck report", async () => {
    await u2.tick();
    return titles(f).includes("Kumi: the update is stuck");
  }, 60_000);
  assert.equal(status(f).state, "error");
  assert.match(status(f).error, /local changes \(mods\/kumi-side\/main\.js\): save them/, "why");
  assert.ok(status(f).error.includes(resumeCommand(dir)), "how");
  assert.ok(readFileSync(edited, "utf8").endsWith("// my edit during the swap\n"), "the edit is kept");
  assert.equal(f.git("rev-parse", "HEAD"), W.commit, "nothing forced");
});

test("without the installed release's archive, merge bases come from the blob API, checked by id", async t => {
  const f = copyHome(t);
  W.hideOld = true;
  const u = updater(f, "a");
  await u.check(true);
  const start = W.hits.length;
  await u.apply();
  const dir = journalDir(f);
  const base = read(W.oldTree, "mods/kumi-tabs/install/manifest.txt").split("\n").find(line => line.endsWith(` ${FILES.merged}`)).split(" ")[1];
  assert.ok(W.hits.slice(start).includes(`/api/git/blobs/${base}`), "the merge base from the API");
  await until("the swap", () => scriptState(dir) === "swapped");
  await settle(updater(f, "b"), dir, "done");
  const merged = read(f.home, FILES.merged);
  assert.ok(merged.startsWith("// kumi 1.4.0: upstream header\n") && merged.endsWith(LOCAL_TWEAK));
});

test("without git: blob ids are hashed by hand and a merge becomes a conflict", async t => {
  const f = copyHome(t);
  f.env = { ...f.env, PATH: W.noGitPath };
  const before = snapshot(join(f.home, "mods"));
  const u = updater(f, "a");
  await u.check(true);
  await u.apply();
  assert.equal(status(f).state, "conflict", status(f).error ?? "");
  assert.deepEqual(status(f).conflicts, [{ path: FILES.merged, kind: "merge" }]);
  assert.deepEqual(snapshot(join(f.home, "mods")), before);
});

test("report helpers: new keys, Kumi's status errors, base64, backup names, manual commands", () => {
  const keys = sections => JSON.stringify(sections);
  assert.deepEqual(newKeys(
    keys({ a: { "alt-x": "x", "alt-y": "y" } }),
    keys({ a: { "alt-x": "x", "alt-y": "y2", "alt-z": { command: "z" } }, b: { f1: "one" } }),
    keys({ b: { f1: "one" } }),
  ), [{ section: "a", key: "alt-y", action: "y2" }, { section: "a", key: "alt-z", action: '{"command":"z"}' }]);
  assert.deepEqual(newKeys(null, keys({ a: { "alt-x": "x" } })), [], "an unreadable old list lists nothing");

  const statusText = JSON.stringify({ errors: ["mod kumi-tabs: reloading", "mod kumi-old: gone", "mod other: x", { mod: "kumi-side" }] });
  assert.deepEqual(kumiErrors(statusText, ["kumi-old"]), ["mod kumi-tabs: reloading", '{"mod":"kumi-side"}']);
  assert.equal(kumiErrors("not json"), null);
  assert.equal(kumiErrors("{}"), null);

  const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 10, 65]);
  for (let n = 0; n <= bytes.length; n++) {
    const encoded = bytes.subarray(0, n).toString("base64");
    assert.deepEqual(Buffer.from(decodeBase64(`${encoded.slice(0, 3)}\n${encoded.slice(3)}`)), bytes.subarray(0, n));
  }
  assert.throws(() => decodeBase64("abc"));
  assert.throws(() => decodeBase64("ab$="));

  const at = new Date("2026-12-18T09:53:00.123Z");
  assert.equal(journalId("1.3.9", "1.4.0", at), "20261218T095300.123Z-1.3.9-1.4.0");
  assert.match(journalId("1.3.9", "1.4.0", at), JOURNAL_ID);
  assert.equal(backupName("1.3.9", "1.4.0", at), "2026-12-18-update-1.3.9-1.4.0");
  assert.equal(archivedBackupName("2026-12-18-update-1.3.9-1.4.0-2"), "2026-12-18-kumi-update-1.3.9-1.4.0-2");
  assert.equal(archivedBackupName("2026-12-18"), null, "install.js's own backups stay");

  const manual = manualCommands({ mode: "checkout", checkout: "/home/a b/it's" }, "1.4.0", "/home/a b/herdr app");
  assert.match(manual, /^cd '\/home\/a b\/it'\\''s'\n/);
  assert.match(manual, /git fetch --no-tags https:\/\/github\.com\/Anthodev\/herdr-kumi\.git \+refs\/tags\/v1\.4\.0:refs\/tags\/v1\.4\.0/);
  assert.match(manual, /^git checkout v1\.4\.0$/m);
  assert.match(manual, /^HERDR_APP_HOME='\/home\/a b\/herdr app' sh link\.sh$/m);
  assert.match(manual, /^sh -c '[^']*touch -h[^']*' sh '\/home\/a b\/herdr app'$/m, "the reload after link.sh");
  assert.ok(manual.split("\n").every(line => line.startsWith("#") || !line.includes("#")), "no trailing comment: zsh would pass it on");
  assert.match(manualCommands({ mode: "unknown", checkout: null }, "1.4.0", "/h"), /releases\/tag\/v1\.4\.0/);
  assert.equal(shellWord("/plain/path"), "/plain/path");
  assert.equal(resumeCommand("/h a/kumi/update/x"), "sh '/h a/kumi/update/x/apply.sh' resume '/h a/kumi/update/x'");
});

test("the manual reload touches the Herdr home's links, kumi-tabs last, and nothing else", t => {
  const home = mkdtempSync(join(tmpdir(), "kumi reload "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const dir of ["src/kumi-tabs", "src/kumi-side", "mods/kumi-copy", "themes"]) mkdirSync(join(home, dir), { recursive: true });
  put(join(home, "src/kumi-dark.json"), "{}");
  put(join(home, "themes/mine.json"), "{}");
  symlinkSync(join(home, "src/kumi-tabs"), join(home, "mods/kumi-tabs"));
  symlinkSync(join(home, "src/kumi-side"), join(home, "mods/kumi-side"));
  symlinkSync(join(home, "src/kumi-dark.json"), join(home, "themes/kumi-dark.json"));
  const paths = ["mods/kumi-tabs", "mods/kumi-side", "themes/kumi-dark.json", "mods/kumi-copy", "themes/mine.json"];
  const past = new Date("2020-01-01T00:00:00Z");
  for (const path of paths) lutimesSync(join(home, path), past, past);
  const reload = manualCommands({ mode: "checkout", checkout: "/k" }, "1.4.0", home).split("\n").at(-1);
  execFileSync("sh", ["-c", reload], { env: cleanEnv(home) });
  const mtime = path => lstatSync(join(home, path)).mtimeMs;
  for (const path of paths.slice(0, 3)) assert.ok(mtime(path) > past.getTime(), `${path} touched`);
  for (const path of paths.slice(3)) assert.equal(mtime(path), past.getTime(), `${path} isn't a link: left alone`);
  assert.ok(mtime("mods/kumi-tabs") >= mtime("mods/kumi-side"), "kumi-tabs last");
});

test("shell: a loopback download follows no redirect; git ignores the caller's git variables", async t => {
  const f = fixture(t);
  const io = makeIo(f);
  const base = loopback(W.port);
  await assert.rejects(shell.download(io.exec, `${base}/redirect`, join(f.parent, "dl", "a"), "loopback"), /Downloading/);
  assert.ok(!existsSync(join(f.parent, "dl", "a")));
  await shell.download(io.exec, `${base}/releases/latest/download/kumi-release.json`, join(f.parent, "dl", "b"), "loopback");
  assert.equal(readFileSync(join(f.parent, "dl", "b"), "utf8"), W.releaseText);

  const work = join(W.dir, "git", "work");
  const nowhere = join(f.parent, "nowhere");
  f.env = { ...f.env, GIT_DIR: nowhere, GIT_COMMON_DIR: nowhere, GIT_OBJECT_DIRECTORY: nowhere, GIT_ALTERNATE_OBJECT_DIRECTORIES: nowhere };
  const state = await shell.checkoutState(io.exec, work, NEW);
  assert.equal(state.top, execFileSync("sh", ["-c", 'cd -P -- "$1" && pwd -P', "sh", work], { encoding: "utf8" }).trim());
  assert.equal(state.head, W.commit);
  assert.equal(state.tag, W.commit);
  assert.equal(state.branch, true);
  assert.equal(state.dirty, false);
});
