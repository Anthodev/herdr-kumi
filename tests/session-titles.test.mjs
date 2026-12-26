// session-titles.js (kumi-spaces) fallback: the newest transcript written since a
// pi-like process (pi, omo, omp) started, looked up through lookSessions() — the
// file's only export — with a real `sh`/`grep`/`find`. The GNU branch (probed on
// the real `find`/`ps`, never inferred from `stat`) runs the host tools; the BSD
// branch is simulated with `ps`/`stat` shims first in PATH (BSD ps has no
// `etimes`, BSD stat has no `-c`), so both run on any host.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";

const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const herdr = moduleUrl(`
  export const io = {};
  ${"agents appHome exec hc home readTextFile settings terminals window".split(" ")
    .map((name) => `export const ${name} = (...args) => io.${name}(...args);`).join("\n")}
`);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return specifier === "herdr" ? { url: herdr, shortCircuit: true } : next(specifier, context);
  },
});
const { lookSessions, ompMainFiles } = await import("../mods/kumi-spaces/session-titles.js").finally(() => hooks.deregister());
const { io } = await import(herdr);

const state = {
  homeDir: "",
  agents: [],
  foreground: new Map(),
  binDir: null,
  etime: null,
  transportDelayMs: 0,
  realFind: "",
  platform: "linux",
  wsl: null,
  calls: [],
  lsofFile: null,
};

function run(cmd, args) {
  state.calls.push(`${cmd} ${(args ?? []).join(" ")}`);
  return new Promise((resolve) => {
    const env = { ...process.env };
    // homes() reads these; keep the usual places whatever the host exports.
    delete env.CLAUDE_CONFIG_DIR;
    delete env.CODEX_HOME;
    delete env.PI_CODING_AGENT_DIR;
    if (state.binDir) env.PATH = `${state.binDir}:${env.PATH}`;
    if (state.etime !== null) env.KUMI_FAKE_ETIME = state.etime;
    if (state.realFind) env.KUMI_REAL_FIND = state.realFind;
    if (state.lsofFile) env.KUMI_FAKE_LSOF_FILE = state.lsofFile;
    execFile(cmd, args, { encoding: "utf8", env, timeout: 10_000 }, async (error, stdout, stderr) => {
      // Simulated transport delay: the command has finished (and captured its
      // wall time in the shell) long before the result reaches the module.
      const script = cmd === "sh" ? String(args[1] ?? "") : "";
      if (state.transportDelayMs && script.includes("ps -o etime=")) {
        const delay = state.transportDelayMs;
        state.transportDelayMs = 0;
        await new Promise((r) => setTimeout(r, delay));
      }
      let code = 1;
      if (!error) code = 0;
      else if (typeof error.code === "number") code = error.code;
      resolve({
        code,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
      });
    });
  });
}

Object.assign(io, {
  agents: () => state.agents,
  appHome: () => `${state.homeDir}/.config/herdr-app`,
  exec: run,
  hc: async () => ({ code: 0, stdout: "", stderr: "" }),
  home: () => state.homeDir,
  settings: () => ({ wsl: state.wsl }),
  window: () => (state.platform ? { platform: state.platform, visible: true } : null),
  readTextFile: async (p) => {
    try { return await fs.promises.readFile(p, "utf8"); } catch { return null; }
  },
  terminals: () => state.agents.map((a) => ({ address: a.address, foreground: state.foreground.get(a.address) ?? null })),
});

let root = "";
let shimDir = "";
let gnuPsDir = "";
let mixedDir = "";

before(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kumi-session-titles-"));
  state.homeDir = path.join(root, "home");
  await fs.promises.mkdir(state.homeDir, { recursive: true });

  // The BSD tools session-titles must cope with: `ps -o etime=` (no GNU
  // `etimes`), `stat -f` (no GNU `-c`; `%.9Fm` is the fractional-seconds form
  // of FreeBSD/macOS stat). The real `find` runs the `-exec stat` of the BSD
  // branch exactly as on macOS.
  shimDir = path.join(root, "bin");
  gnuPsDir = path.join(root, "bin-gnu-ps");
  mixedDir = path.join(root, "bin-mixed");
  for (const dir of [shimDir, gnuPsDir, mixedDir]) await fs.promises.mkdir(dir);
  // Captured before any shimmed PATH is used: what the BSD-find wrapper delegates to.
  try { state.realFind = execFileSync("which", ["find"], { encoding: "utf8" }).trim(); } catch { state.realFind = ""; }
  const ps = `#!/usr/bin/env node
const args = process.argv.slice(2).join(" ");
if (args.includes("etimes")) { process.stderr.write("ps: etimes: keyword not found\\n"); process.exit(1); }
if (args.includes("etime")) { process.stdout.write("  " + (process.env.KUMI_FAKE_ETIME ?? "00:00") + "\\n"); process.exit(0); }
process.exit(1);
`;
  // GNU-shaped ps: `etimes` answers whole seconds, `etime` the mm:ss form of the same age.
  const psGnu = `#!/usr/bin/env node
const args = process.argv.slice(2).join(" ");
const secs = Number(process.env.KUMI_FAKE_ETIME ?? 0);
if (args.includes("etimes")) { process.stdout.write("  " + secs + "\\n"); process.exit(0); }
if (args.includes("etime")) { process.stdout.write(String(Math.floor(secs / 60)).padStart(2, "0") + ":" + String(secs % 60).padStart(2, "0") + "\\n"); process.exit(0); }
process.exit(1);
`;
  // BSD-shaped find: no GNU `-printf`/`-newermt`, everything else delegates to the real find.
  const findBsd = `#!/usr/bin/env node
const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (args.includes("-printf") || args.some((a) => a.startsWith("-newermt"))) { process.stderr.write("find: unknown primary\\n"); process.exit(1); }
const r = spawnSync(process.env.KUMI_REAL_FIND || "/usr/bin/find", args, { stdio: "inherit" });
process.exit(r.status ?? 1);
`;
  const stat = `#!/usr/bin/env node
const fs = require("fs");
const args = process.argv.slice(2);
if (args[0] === "-c") { process.stderr.write("stat: illegal option -- c\\n"); process.exit(1); }
if (args[0] === "-f") {
  const fractional = String(args[1] ?? "").includes("F");
  for (const f of args.slice(2)) {
    try {
      const ms = Math.round(fs.statSync(f).mtimeMs);
      const sec = Math.floor(ms / 1000);
      const when = fractional ? sec + "." + String((ms - sec * 1000) * 1000000).padStart(9, "0") : String(sec);
      process.stdout.write(when + " " + f + "\\n");
    } catch { /* gone */ }
  }
  process.exit(0);
}
process.exit(1);
`;
  const writeShim = async (dir, name, body) => {
    const file = path.join(dir, name);
    await fs.promises.writeFile(file, body);
    await fs.promises.chmod(file, 0o755);
  };
  // Simulated lsof (run on this Linux host): prints $KUMI_FAKE_LSOF_FILE, else fails like an absent process.
  const lsof = `#!/usr/bin/env node
const fs = require("fs");
const f = process.env.KUMI_FAKE_LSOF_FILE;
if (!f || !fs.existsSync(f)) process.exit(1);
process.stdout.write(fs.readFileSync(f, "utf8"));
`;
  await writeShim(shimDir, "lsof", lsof);
  await writeShim(shimDir, "ps", ps);
  await writeShim(shimDir, "stat", stat);
  await writeShim(gnuPsDir, "ps", psGnu);
  // Mixed environment: BSD ps + BSD find, but the host's own stat (GNU on Linux).
  await writeShim(mixedDir, "ps", ps);
  await writeShim(mixedDir, "find", findBsd);
});

after(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});

function reset() {
  state.agents = [];
  state.foreground = new Map();
  state.binDir = null;
  state.etime = null;
  state.transportDelayMs = 0;
  state.platform = "linux";
  state.wsl = null;
  state.calls = [];
  state.lsofFile = null;
}

/** BSD tools in PATH, answering `etime` with the given process age. */
function useBsd(etime) {
  state.binDir = shimDir;
  state.etime = etime;
}

/** GNU-shaped ps in PATH (real find/stat), answering `etimes` with whole seconds. */
function useGnuPs(etimes) {
  state.binDir = gnuPsDir;
  state.etime = String(etimes);
}

/** BSD ps + BSD find in PATH, the host stat left in place (mixed environment). */
function useMixed(etime) {
  state.binDir = mixedDir;
  state.etime = etime;
}

/** Whether a host command (no shims) succeeds. */
function hostOk(cmd, args) {
  return new Promise((resolve) => execFile(cmd, args, { timeout: 10_000 }, (error) => resolve(!error)));
}

let counter = 0;
const uuid = () => {
  counter += 1;
  return `${String(counter).padStart(8, "0")}-2222-4333-8444-${String(counter).padStart(12, "0")}`;
};

/** A transcript named as pi-like tools name it, with its mtime set. */
function transcript(tool, slug, title, mtimeMs, opts = {}) {
  const id = opts.id ?? uuid();
  const dir = path.join(state.homeDir, `.${tool}/agent/sessions`, slug);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${opts.stamp ?? "2026-06-01T12-00-00"}_${id}.jsonl`);
  const line = JSON.stringify({ type: "session", id, cwd: "/work/project-distinctive", title });
  fs.writeFileSync(file, `${line}\n`);
  const at = new Date(mtimeMs);
  fs.utimesSync(file, at, at);
  return id;
}

/** A real process keeping `files` open for writing, like omp keeps its transcript. */
async function holdOpen(t, files) {
  const script = path.join(root, "hold-open.cjs");
  await fs.promises.writeFile(script, 'const fs = require("fs"); for (const p of process.argv.slice(2)) fs.openSync(p, "a"); process.stdout.write("ready\\n"); setInterval(() => {}, 1000);\n');
  const child = spawn(process.execPath, [script, ...files], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => child.kill("SIGKILL"));
  await once(child.stdout, "data");
  return child;
}

const ompFile = (slug, id, stamp = "2026-06-01T12-00-00") =>
  path.join(state.homeDir, ".omp/agent/sessions", slug, `${stamp}_${id}.jsonl`);

/** Simulated lsof output (this suite runs on the host; no native macOS lsof). */
async function fakeLsof(lines) {
  const f = path.join(root, "lsof-out.txt");
  await fs.promises.writeFile(f, `${lines.join("\n")}\n`);
  state.lsofFile = f;
}

function agent(address, tool, cwd, pid, argv = [tool]) {
  state.agents.push({ address, app: tool, program: { key: tool, name: tool } });
  state.foreground.set(address, { name: tool, cwd, pid, argv });
}

const HOUR = 3_600_000;

test("host tools (GNU or BSD): the newest omp transcript since the process started, under home", async (t) => {
  reset();
  const sleep = spawn("sleep", ["60"], { stdio: "ignore" });
  t.after(() => sleep.kill());
  // Leave a margin around the cutoff: ps and date round independently to whole seconds.
  const spawnedAt = Date.now();
  const cwd = path.join(state.homeDir, "dev", "api");
  // omp's slug under home: the path from home, one leading dash.
  transcript("omp", "-dev-api", "Old Session Before Start", spawnedAt - HOUR);
  transcript("omp", "-dev-api", "Middle Session After Start", spawnedAt + 5_000);
  transcript("omp", "-dev-api", "Newest GNU Session", spawnedAt + 10_000);
  agent("t1", "omp", cwd, sleep.pid);
  assert.deepEqual(await lookSessions({}), { t1: "Newest GNU Session" });
});

test("BSD tools: outside-home omp slug, day age, newest since the process started", async () => {
  reset();
  useBsd("2-03:04:05");
  const now = Date.now();
  transcript("omp", "--private-tmp--", "Ancient BSD Session", now - 3 * 24 * HOUR);
  transcript("omp", "--private-tmp--", "Two Day Old BSD Session", now - 47 * HOUR);
  transcript("omp", "--private-tmp--", "Recent BSD Session", now - 60_000);
  agent("t1", "omp", "/private/tmp", 424_242);
  assert.deepEqual(await lookSessions({}), { t1: "Recent BSD Session" });
});

// One fresh-enough (or too old) transcript per age shape: inside the window is
// found, before the process started is not — each shape parsed as what it is.
for (const [name, etime, ageMs, found] of [
  ["mm:ss, written since the start", "10:00", 60_000, true],
  ["mm:ss, written before the start", "10:00", HOUR, false],
  ["hh:mm:ss, written since the start", "3:04:05", 2 * HOUR, true],
  ["hh:mm:ss, written before the start", "3:04:05", 4 * HOUR, false],
  ["dd-hh:mm:ss, written since the start", "2-03:04:05", 47 * HOUR, true],
  ["dd-hh:mm:ss, written before the start", "2-03:04:05", 52 * HOUR, false],
]) {
  test(`BSD tools, process age ${name}`, async () => {
    reset();
    useBsd(etime);
    const cwd = `/private/tmp/age-case-${counter}`;
    const slug = `--${cwd.slice(1).replace(/\//g, "-")}--`;
    transcript("omp", slug, "Age Case Session Title", Date.now() - ageMs);
    agent("t1", "omp", cwd, 424_242);
    assert.deepEqual(await lookSessions({}), found ? { t1: "Age Case Session Title" } : {});
  });
}

for (const [name, etime] of [["garbage", "garbage"], ["empty", ""]]) {
  test(`BSD tools, ${name} process age yields no session`, async () => {
    reset();
    useBsd(etime);
    const cwd = `/private/tmp/bad-age-${name}`;
    transcript("omp", `--private-tmp-bad-age-${name}--`, "Fresh Session Title", Date.now());
    agent("t1", "omp", cwd, 424_242);
    assert.deepEqual(await lookSessions({}), {});
  });
}

const piSlug = (cwd) => `--${cwd.replace(/^\//, "").replace(/\//g, "-")}--`;

for (const [name, tool, place] of [
  ["omp at home itself", "omp", (/** @type {string} */ home) => ({ cwd: home, slug: "-" })],
  ["omp under home", "omp", (/** @type {string} */ home) => ({ cwd: path.join(home, "dev/undercase"), slug: "-dev-undercase" })],
  ["omp in a sibling of home", "omp", (/** @type {string} */ home) => { const cwd = `${home}-evil/api`; return { cwd, slug: piSlug(cwd) }; }],
  ["omp outside home, colon in the path", "omp", () => ({ cwd: "/Volumes/LS/code:v4/api-v4", slug: "--Volumes-LS-code-v4-api-v4--" })],
  ["pi under home keeps the full-path slug", "pi", (/** @type {string} */ home) => { const cwd = path.join(home, "dev/picase"); return { cwd, slug: piSlug(cwd) }; }],
]) {
  test(`BSD tools, slug: ${name}`, async () => {
    reset();
    useBsd("01:00");
    const { cwd, slug } = place(state.homeDir);
    transcript(tool, slug, "Slug Case Session Title", Date.now());
    agent("t1", tool, cwd, 424_242);
    assert.deepEqual(await lookSessions({}), { t1: "Slug Case Session Title" });
  });
}

test("an explicit resume wins over the newest fallback transcript", async () => {
  reset();
  useBsd("01:00");
  const cwd = path.join(state.homeDir, "dev", "explicitcase");
  const resumed = transcript("omp", "-dev-explicitcase", "Resumed Session Title", Date.now() - 120_000);
  transcript("omp", "-dev-explicitcase", "Fallback Newer Session", Date.now());
  agent("t1", "omp", cwd, 424_242, ["omp", "--resume", resumed]);
  assert.deepEqual(await lookSessions({}), { t1: "Resumed Session Title" });
});

test("two omp agents in one folder: the fallback stays ambiguous, no title", async () => {
  reset();
  useBsd("01:00");
  const cwd = path.join(state.homeDir, "dev", "ambiguous");
  transcript("omp", "-dev-ambiguous", "Ambiguous Session Title", Date.now());
  agent("t1", "omp", cwd, 424_242);
  agent("t2", "omp", cwd, 424_243);
  assert.deepEqual(await lookSessions({}), {});
});

test("GNU find: a transcript 750ms before the computed start is refused, one after the start is kept", async (t) => {
  reset();
  // Truly GNU find on this host, or the test says so instead of passing vaguely.
  if (!(await hostOk("find", ["/", "-maxdepth", "0", "-newermt", "@0", "-printf", ""]))) {
    t.skip("GNU find not present on this host");
    return;
  }
  // Integer start (date +%s minus a 60s etimes) fixed by the second: the old
  // file sits 750ms before it, whatever the fraction of the setup instant;
  // the new one 10s after it, so a second boundary crossed meanwhile cannot
  // flip either side.
  const nominalStart = Math.floor(Date.now() / 1000) - 60;
  useGnuPs(60);
  const beforeCwd = path.join(state.homeDir, "dev", "gnu-before");
  const afterCwd = path.join(state.homeDir, "dev", "gnu-after");
  transcript("omp", "-dev-gnu-before", "Just Before GNU Start", nominalStart * 1000 - 750);
  transcript("omp", "-dev-gnu-after", "Just After GNU Start", nominalStart * 1000 + 10_000);
  agent("t1", "omp", beforeCwd, 424_242);
  agent("t2", "omp", afterCwd, 424_243);
  assert.deepEqual(await lookSessions({}), { t2: "Just After GNU Start" });
});

test("BSD tools: a result delayed in transport does not move the start past a fresh transcript", async () => {
  reset();
  useBsd("01:00");
  state.transportDelayMs = 3_000;
  const nominalStart = Math.floor(Date.now() / 1000) - 60;
  const cwd = path.join(state.homeDir, "dev", "delayed");
  transcript("omp", "-dev-delayed", "Fresh Delayed Session", nominalStart * 1000 + 500);
  agent("t1", "omp", cwd, 424_242);
  assert.deepEqual(await lookSessions({}), { t1: "Fresh Delayed Session" });
});

test("BSD tools: sub-second mtimes decide within one whole second, ahead of the name stamp", async () => {
  reset();
  useBsd("01:00");
  const second = Math.floor(Date.now() / 1000) * 1000;
  const cwd = path.join(state.homeDir, "dev", "subsecond");
  transcript("omp", "-dev-subsecond", "Earlier Subsecond Session", second + 100, { stamp: "2026-06-01T12-00-01" });
  transcript("omp", "-dev-subsecond", "Later Subsecond Session", second + 900, { stamp: "2026-06-01T12-00-00" });
  agent("t1", "omp", cwd, 424_242);
  assert.deepEqual(await lookSessions({}), { t1: "Later Subsecond Session" });
});

test("BSD tools: equal mtimes fall back to the name stamp, then to the path", async () => {
  reset();
  useBsd("01:00");
  const at = Date.now() - 30_000;
  const stampCwd = path.join(state.homeDir, "dev", "tie-stamp");
  transcript("omp", "-dev-tie-stamp", "Earlier Stamp Session", at,
    { stamp: "2026-06-01T12-00-00", id: "eeeeeeee-2222-4333-8444-eeeeeeeeeee1" });
  transcript("omp", "-dev-tie-stamp", "Later Stamp Session", at,
    { stamp: "2026-06-01T12-00-01", id: "11111111-2222-4333-8444-111111111111" });
  agent("t1", "omp", stampCwd, 424_242);
  const lexCwd = path.join(state.homeDir, "dev", "tie-lex");
  // Greatest path created first: the winner must not be the find order.
  transcript("omp", "-dev-tie-lex", "Lex Greatest Session", at,
    { id: "ffffffff-2222-4333-8444-ffffffffffff" });
  transcript("omp", "-dev-tie-lex", "Lex Smallest Session", at,
    { id: "00000000-2222-4333-8444-000000000001" });
  agent("t2", "omp", lexCwd, 424_243);
  assert.deepEqual(await lookSessions({}), { t1: "Later Stamp Session", t2: "Lex Greatest Session" });
});

test("mixed tools: GNU stat with a BSD find still finds the newest transcript", async (t) => {
  reset();
  if (!(await hostOk("stat", ["-c", "%Y", "/"]))) {
    t.skip("GNU stat not present on this host");
    return;
  }
  if (!state.realFind) {
    t.skip("no real find to delegate to");
    return;
  }
  useMixed("01:00");
  const cwd = path.join(state.homeDir, "dev", "mixedcase");
  transcript("omp", "-dev-mixedcase", "Mixed Older Session", Date.now() - 120_000);
  transcript("omp", "-dev-mixedcase", "Mixed Newest Session", Date.now() - 30_000);
  agent("t1", "omp", cwd, 424_242);
  assert.deepEqual(await lookSessions({}), { t1: "Mixed Newest Session" });
});

test("ompMainFiles parsing (from this Linux host): only main files under the configured omp home", () => {
  const home = "/custom omp/home";
  const slug = "-dev-api";
  const id = "11111111-2222-4333-8444-111111111111";
  const id2 = "22222222-2222-4333-8444-222222222222";
  const main = `${home}/sessions/${slug}/2026-06-01T12-00-00_${id}.jsonl`;
  assert.deepEqual(ompMainFiles([main], `${home}/`), [{ file: main, id }]);
  // Nested child files, uuid-less names, other homes and deleted descriptors are not main files.
  assert.deepEqual(ompMainFiles([
    `${home}/sessions/${slug}/${id}/${id2}.jsonl`,
    `${home}/sessions/${slug}/SidebarProbe.jsonl`,
    `${home}/sessions/${slug}/changes.jsonl`,
    `${home}-evil/sessions/${slug}/2026-06-01T12-00-00_${id}.jsonl`,
    `${main} (deleted)`,
    `pipe:[123]`,
  ], home), []);
  // macOS /private aliases of the same file dedupe; the path returned is the first as printed.
  const aliasHome = "/tmp/omp-home";
  const aliasMain = `${aliasHome}/sessions/${slug}/2026-06-01T12-00-00_${id}.jsonl`;
  assert.deepEqual(ompMainFiles([`/private${aliasMain}`, aliasMain], aliasHome, true), [{ file: `/private${aliasMain}`, id }]);
  // Linux (the default): /private is a real folder — no alias matching either way, and a home
  // under a real /private/tmp is kept verbatim, file path as printed.
  assert.deepEqual(ompMainFiles([`/private${aliasMain}`], aliasHome), []);
  assert.deepEqual(ompMainFiles([aliasMain], `/private${aliasHome}`), []);
  assert.deepEqual(ompMainFiles([`/private${aliasMain}`], `/private${aliasHome}`), [{ file: `/private${aliasMain}`, id }]);
  // Spaces in home and slug survive.
  const spaceMain = `${home}/sessions/-dev api/2026-06-01T12-00-00_${id2}.jsonl`;
  assert.deepEqual(ompMainFiles([spaceMain], home), [{ file: spaceMain, id: id2 }]);
});

test("Linux: omp's open transcript (/proc/<pid>/fd) beats a stale --resume and a newer fallback file, without find or lsof", async (t) => {
  if (process.platform !== "linux") { t.skip("Linux /proc fixture"); return; }
  reset();
  const slug = "-dev-exactcase";
  const cwd = path.join(state.homeDir, "dev", "exactcase");
  const held = transcript("omp", slug, "Exact Held Session", Date.now() - HOUR);
  transcript("omp", slug, "Newer Fallback Session", Date.now());
  const stale = transcript("omp", slug, "Stale Resumed Session", Date.now() - 2 * HOUR);
  const child = await holdOpen(t, [ompFile(slug, held)]);
  agent("t1", "omp", cwd, child.pid, ["omp", "--resume", stale]);
  assert.deepEqual(await lookSessions({}), { t1: "Exact Held Session" });
  assert.ok(state.calls.some((c) => c.includes("readlink /proc/$1/fd/*")), state.calls.join("\n"));
  assert.ok(!state.calls.some((c) => c.includes("for f in /proc")), state.calls.join("\n"));
  assert.ok(!state.calls.some((c) => c.startsWith("find ")), state.calls.join("\n"));
  assert.ok(!state.calls.some((c) => c.startsWith("lsof ")), state.calls.join("\n"));
});

test("Linux: two omp in one folder each get the title of the transcript their own process holds open", async (t) => {
  if (process.platform !== "linux") { t.skip("Linux /proc fixture"); return; }
  reset();
  const slug = "-dev-twopen";
  const cwd = path.join(state.homeDir, "dev", "twopen");
  const idA = transcript("omp", slug, "First Open Session", Date.now() - HOUR);
  const idB = transcript("omp", slug, "Second Open Session", Date.now());
  const a = await holdOpen(t, [ompFile(slug, idA)]);
  const b = await holdOpen(t, [ompFile(slug, idB)]);
  agent("t1", "omp", cwd, a.pid);
  agent("t2", "omp", cwd, b.pid);
  assert.deepEqual(await lookSessions({}), { t1: "First Open Session", t2: "Second Open Session" });
});

test("Linux: nested child and deleted descriptors held by omp are ignored beside the main transcript", async (t) => {
  if (process.platform !== "linux") { t.skip("Linux /proc fixture"); return; }
  reset();
  const slug = "-dev-exactnested";
  const cwd = path.join(state.homeDir, "dev", "exactnested");
  const held = transcript("omp", slug, "Exact Main Session", Date.now() - HOUR);
  const heldFile = ompFile(slug, held);
  const nestedDir = heldFile.slice(0, -".jsonl".length);
  fs.mkdirSync(nestedDir, { recursive: true });
  const nested = path.join(nestedDir, "SidebarProbe.jsonl");
  fs.writeFileSync(nested, `${JSON.stringify({ type: "session", id: uuid(), cwd: "/x", title: "Nested Child Session" })}\n`);
  const dead = transcript("omp", slug, "Deleted Session", Date.now() - 2 * HOUR);
  const deadFile = ompFile(slug, dead);
  const child = await holdOpen(t, [heldFile, nested, deadFile]);
  fs.unlinkSync(deadFile);
  agent("t1", "omp", cwd, child.pid, ["omp", "--resume", dead]);
  assert.deepEqual(await lookSessions({}), { t1: "Exact Main Session" });
});

test("simulated lsof (Linux host): the open main file wins (aliases deduped), and a switch under the same pid is followed", async () => {
  reset();
  state.platform = "macos";
  useBsd("01:00");
  const slug = "-dev-mac case";
  const cwd = path.join(state.homeDir, "dev", "mac case");
  const idA = transcript("omp", slug, "Mac First Session", Date.now() - HOUR);
  const idB = transcript("omp", slug, "Mac Second Session", Date.now());
  const fileA = ompFile(slug, idA);
  const fileB = ompFile(slug, idB);
  await fakeLsof(["p424242", "f3", `n${fileA}`, `n/private${fileA}`, "n/dev/null"]);
  agent("t1", "omp", cwd, 424_242, ["omp", "--resume", idB]);
  const memo = {};
  assert.deepEqual(await lookSessions(memo), { t1: "Mac First Session" });
  assert.ok(state.calls.some((c) => c.startsWith("lsof ")), state.calls.join("\n"));
  assert.ok(!state.calls.some((c) => c.startsWith("find ")), state.calls.join("\n"));
  await fakeLsof(["p424242", `n${fileB}`, `n${path.dirname(fileB)}/SidebarProbe.jsonl`]);
  assert.deepEqual(await lookSessions(memo), { t1: "Mac Second Session" });
});

test("simulated lsof (Linux host): two main files open for one pid is ambiguous, no arbitrary pick", async () => {
  reset();
  state.platform = "macos";
  useBsd("01:00");
  const slug = "-dev-ambiguous-open";
  const idA = transcript("omp", slug, "Ambiguous One Session", Date.now() - HOUR);
  const idB = transcript("omp", slug, "Ambiguous Two Session", Date.now());
  await fakeLsof([`n${ompFile(slug, idA)}`, `n${ompFile(slug, idB)}`]);
  agent("t1", "omp", path.join(state.homeDir, "dev", "ambiguous-open"), 424_242);
  assert.deepEqual(await lookSessions({}), {});
});

test("simulated lsof (Linux host): an established omp session whose switch is in flight (many open) loses its memo, then resolves again", async () => {
  reset();
  state.platform = "macos";
  useBsd("01:00");
  const slug = "-dev-switchmemo";
  const idA = transcript("omp", slug, "Before Switch Session", Date.now() - HOUR);
  const idB = transcript("omp", slug, "After Switch Session", Date.now());
  const fileA = ompFile(slug, idA);
  const fileB = ompFile(slug, idB);
  await fakeLsof([`n${fileA}`]);
  agent("t1", "omp", path.join(state.homeDir, "dev", "switchmemo"), 424_242);
  const memo = {};
  assert.deepEqual(await lookSessions(memo), { t1: "Before Switch Session" });
  assert.equal(memo.t1?.file, fileA);
  // Several transcripts open at once: confirmed ambiguity drops the memo entry outright, so
  // main.js stops deriving the old session's sub-agent folder from it.
  await fakeLsof([`n${fileA}`, `n${fileB}`]);
  assert.deepEqual(await lookSessions(memo), {});
  assert.equal(memo.t1, undefined);
  await fakeLsof([`n${fileB}`]);
  assert.deepEqual(await lookSessions(memo), { t1: "After Switch Session" });
});

test("a non-numeric omp pid reaches neither /proc enumeration nor lsof", async () => {
  reset();
  state.platform = "macos";
  useBsd("01:00");
  const slug = "-dev-badpid";
  transcript("omp", slug, "Bad Pid Session", Date.now());
  const cwd = path.join(state.homeDir, "dev", "badpid");
  agent("t1", "omp", cwd, "4242;touch-pwned");
  agent("t2", "omp", cwd, 424_243);
  assert.deepEqual(await lookSessions({}), {});
  assert.ok(!state.calls.some((c) => c.includes("touch-pwned")), state.calls.join("\n"));
});

// Titles made of prompts, told apart (tell-apart.js) through the real grep and cut.
const TEMPLATE = `Prototype the UI described below with exactly one \`designer\` subagent. You are the "dispatcher".\n\n${"Ne modifie aucun fichier déjà écrit. ".repeat(12)}\nBrief: `;
const whole = "Prototype the UI described below with exactly one `designer` subagent.";

/** An agent whose session opens with `prompt`, resumed by its id. */
function prompted(address, tool, prompt, title = undefined) {
  const cwd = path.join(state.homeDir, "dev", "templates");
  const id = uuid(), said = (content) => `${JSON.stringify({ type: tool === "pi" ? "message" : "user", message: { role: "user", content } })}\n`;
  if (tool === "pi") {
    const dir = path.join(state.homeDir, ".pi/agent/sessions", piSlug(cwd));
    fs.mkdirSync(dir, { recursive: true });
    const head = `${JSON.stringify({ type: "session", id, cwd })}\n${title ? `${JSON.stringify({ type: "session_info", name: title })}\n` : ""}`;
    fs.writeFileSync(path.join(dir, `2026-06-01T12-00-00_${id}.jsonl`), head + said([{ type: "text", text: prompt }]));
  } else {
    const dir = path.join(state.homeDir, ".claude/projects/templates");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.jsonl`), said(prompt));
  }
  agent(address, tool, cwd, 424_242, [tool, "--resume", id]);
}

test("prompts from one template are titled by what follows it, whatever the tool", async () => {
  reset();
  prompted("t1", "pi", `${TEMPLATE}a calmer sidebar. Keep the cable.\nMore.`);
  prompted("t2", "claude", `${TEMPLATE}the settings window, with its tabs`);
  prompted("t3", "pi", "Fix the tests of the updater");
  const memo = {};
  const titles = { t1: "A calmer sidebar.", t2: "The settings window, with its tabs", t3: "Fix the tests of the updater" };
  assert.deepEqual(await lookSessions(memo), titles);
  assert.equal(memo.t1.title, whole, "the whole title stays, for a tooltip");
  assert.deepEqual(await lookSessions(memo), titles, "from the memo too");
});

test("a title the person or the tool chose stays, and tells nobody apart", async () => {
  reset();
  prompted("t1", "pi", `${TEMPLATE}a calmer sidebar`, "Calmer sidebar");
  prompted("t2", "claude", `${TEMPLATE}the settings window`);
  assert.deepEqual(await lookSessions({}), { t1: "Calmer sidebar", t2: whole });
});

test("the same prompt twice keeps today's title; what differs is shortened like any title", async () => {
  reset();
  prompted("t1", "pi", `${TEMPLATE}a calmer sidebar`);
  prompted("t2", "claude", `${TEMPLATE}a calmer sidebar`);
  prompted("t3", "claude", `${TEMPLATE}${"une barre très longue ".repeat(9)}`);
  const titles = await lookSessions({});
  assert.deepEqual([titles.t1, titles.t2], [whole, whole]);
  assert.match(titles.t3, /^Une barre très longue .*…$/);
  assert.ok(titles.t3.length <= 81);
});

test("a prompt longer than what is kept is the same in every tool's file", async () => {
  const long = Array.from({ length: 900 }, (_, i) => `mot${i} "é"\\ligne`).join(" ");
  // The cut falls anywhere in a word, a character or an escape: a longer start moves it.
  for (const start of ["", "x", "xy", "xyz", "é", "\n\t\"", "x".repeat(9)]) {
    reset();
    prompted("t1", "pi", `Prototype the settings window ${start} ${long}`);
    prompted("t2", "claude", `Prototype the settings window ${start} ${long}`);
    prompted("t3", "claude", `Prototype the settings window ${start} ${long} and only then the menu`);
    const memo = {}, titles = await lookSessions(memo);
    assert.deepEqual([titles.t1, titles.t2, titles.t3], [memo.t1.title, memo.t2.title, memo.t3.title], JSON.stringify(start));
    assert.ok(titles.t1.startsWith("Prototype the settings window"), titles.t1);
  }
});

test("an agent keeps what told it apart while its prompt does, whoever comes or goes", async () => {
  reset();
  prompted("t1", "pi", `${TEMPLATE}a calmer sidebar`);
  prompted("t2", "claude", `${TEMPLATE}the settings window`);
  const memo = {};
  await lookSessions(memo);
  const [first, second] = state.agents;
  state.agents = [first];
  assert.deepEqual(await lookSessions(memo), { t1: "A calmer sidebar" });
  assert.deepEqual(Object.keys(memo), ["t1"], "nothing stays of an agent gone");
  state.agents = [first, second];
  prompted("t3", "claude", `${TEMPLATE}a calmer sidebar`);
  assert.deepEqual(await lookSessions(memo), { t1: "A calmer sidebar", t2: "The settings window", t3: whole }, "the same prompt, come later");
  // Another session in the same terminal.
  state.agents = [];
  prompted("t1", "pi", "Fix the tests");
  assert.deepEqual(await lookSessions(memo), { t1: "Fix the tests" });
});

test("a title chosen later wins over what told its agent apart", async () => {
  reset();
  prompted("t1", "pi", `${TEMPLATE}a calmer sidebar`);
  prompted("t2", "claude", `${TEMPLATE}the settings window`);
  const memo = {};
  await lookSessions(memo);
  fs.appendFileSync(memo.t1.file, `${JSON.stringify({ type: "session_info", name: "Sidebar" })}\n`);
  memo.t1.at = 0;
  assert.deepEqual(await lookSessions(memo), { t1: "Sidebar", t2: "The settings window" });
});

test("what is kept of a prompt is bounded, and a cut character leaves no trace", async () => {
  reset();
  prompted("t1", "pi", `x${"é".repeat(20_000)}`);
  prompted("t2", "pi", `${"é".repeat(20_000)}`);
  const memo = {};
  await lookSessions(memo);
  for (const { prompt } of Object.values(memo)) {
    assert.ok(prompt.length > 1000 && prompt.length <= 4000);
    assert.ok(!prompt.includes("�"));
  }
});
