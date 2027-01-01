// Production discovery + transcript probes, including a real subprocess on each OS.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { agentPid, lookProcKids, processLook } from "../lib/proc-kids.js";

const herdr = `data:text/javascript,${encodeURIComponent(`
  export const io = {};
  export const window = () => ({ platform: io.platform });
  export const settings = () => ({ wsl: io.wsl });
  export const shared = () => io.rows;
  export const exec = (...args) => io.exec(...args);
  export const home = () => io.home;
  export const readTextFile = async path => {
    if (path.endsWith("/cmdline")) return io.read?.(path);
    return path.endsWith("proc-42.json") && io.sidecar ? JSON.stringify(io.sidecar) : null;
  };
`)}`;
const hooks = registerHooks({
  resolve(id, context, next) {
    return id === "herdr" ? { url: herdr, shortCircuit: true } : next(id, context);
  },
});
const { io } = await import(herdr);
const { dirnameOf, loadTranscript, tildePath } = await import("../mods/kumi-subagent/resolve.js").finally(() => hooks.deregister());
const ok = stdout => ({ code: 0, stdout, stderr: "" });

test("Windows resolves only the observed session directory; literal Unicode path and byte-truncation flag", async () => {
  const dir = "C:\\Temp 😀 ' $(echo 1)\\pi-jar-fork-01";
  const file = `${dir}\\session.jsonl`;
  const scripts = [];
  Object.assign(io, {
    platform: "windows", home: "c:/TEMP 😀 ' $(echo 1)", rows: [{ address: "proc:42", sessionDir: dir }],
    async exec(cmd, args, opts) {
      assert.equal(cmd, "powershell.exe");
      assert.ok(opts.timeout > 0);
      assert.equal(args.at(-2), "-EncodedCommand");
      const script = Buffer.from(args.at(-1), "base64").toString("utf16le");
      assert.ok(!script.includes("$(echo"));
      const input = /FromBase64String\('([^']+)'\)/.exec(script)[1];
      assert.equal(Buffer.from(input, "base64").toString("utf16le"), scripts.length ? file : dir);
      scripts.push(script);
      return ok(scripts.length === 1 ? file : "1é\n");
    },
  });
  assert.deepEqual(await loadTranscript({ pid: 42 }), { path: file, text: "é\n", truncated: true });
  assert.equal(dirnameOf(file), dir);
  assert.equal(tildePath(file), "~\\pi-jar-fork-01\\session.jsonl");
  assert.doesNotMatch(scripts[0], /env:TEMP|Recurse|Get-CimInstance/i);
  assert.match(scripts[1], /Seek/);
  assert.equal((await loadTranscript({ pid: 43 })).text, null);
  assert.equal(scripts.length, 2);
});

test("BSD: handle private aliases and day-long etime; never guess with missing or ambiguous evidence", async () => {
  const up = 86400 + 3600 + 2 * 60 + 3;
  // The probe may arrive after traversal/bridge delay; anchor time to ps.
  const sampled = 1_755_000_000;
  const start = (sampled - up) * 1000;
  let probe;
  const file = "/var/folders/é a/T/pi-jar-scout-1/file.jsonl";
  const candidate = (path, ms) => `FILE\t1\t${path}\t${JSON.stringify({ cwd: "/tmp/repo", timestamp: new Date(ms).toISOString() })}`;
  Object.assign(io, {
    platform: "macos", home: "/home/test", rows: [],
    async exec(cmd, args, opts) {
      assert.ok(opts.timeout > 0);
      if (cmd === "tail") return ok("found");
      assert.equal(cmd, "sh");
      assert.match(args[1], /lsof/);
      assert.match(args[1], /stat -f/);
      return ok(probe);
    },
  });
  const first = `CWD\t/private/tmp/repo\nUP\t01-01:02:03\t${sampled}\n${candidate(file, start)}`;
  probe = `${first}\n${candidate("/tmp/old.jsonl", start - 100000)}`;
  assert.equal((await loadTranscript({ pid: 42 })).path, file);
  for (probe of [`${first}\n${candidate("/tmp/tie.jsonl", start)}`, first.replace("01-01:02:03", ""),
    first.replace("/private/tmp/repo", "/wrong"), first.replace("/private/tmp/repo", "")]) {
    assert.equal((await loadTranscript({ pid: 42 })).path, null);
  }
});

test("BSD: the first scout's JSONL must not attach to a second scout in the same folder", async () => {
  const sampled = 1_755_000_000;
  const dir = "/var/folders/é a/T/pi-jar-scout-1";
  const file = `${dir}/one.jsonl`;
  const header = JSON.stringify({ cwd: "/tmp/repo", timestamp: new Date(sampled * 1000).toISOString() });
  const first = `CWD\t/tmp/repo\nUP\t00:01\t${sampled}\nFILE\t1\t${file}\t${header}`;
  let probe = first;
  Object.assign(io, {
    platform: "macos", home: "/home/test",
    rows: [42, 43].map(pid => ({ address: `proc:${pid}`, root: "t1", pid })),
    exec: async cmd => cmd === "tail" ? ok("found") : ok(probe),
  });
  assert.equal((await loadTranscript({ pid: 43 })).path, null);
  probe = `${first}\nSESSION\t${file}`;
  assert.equal((await loadTranscript({ pid: 42 })).path, file);
  io.rows = io.rows.slice(1);
  probe = `${first}\nSCOPED`;
  assert.equal((await loadTranscript({ pid: 43 })).path, null);
});

test("BSD: /tmp and /private/tmp aliases are a single candidate", async () => {
  const file = "/tmp/pi-jar-scout-1/one.jsonl";
  const header = JSON.stringify({ cwd: "/tmp/repo", timestamp: new Date().toISOString() });
  const probe = `CWD\t/tmp/repo\nUP\t00:01\nFILE\t1\t${file}\t${header}\nFILE\t1\t/private${file}\t${header}`;
  Object.assign(io, {
    platform: "macos", home: "/home/test", rows: [],
    exec: async cmd => cmd === "tail" ? ok("found") : ok(probe),
  });
  assert.equal((await loadTranscript({ pid: 42 })).path, file);
  io.exec = async cmd => cmd === "tail" ? ok("found") : ok(probe.replace(file, "/private" + file));
  assert.equal((await loadTranscript({ pid: 42 })).path, "/private" + file);
});

test("POSIX sidecars must match this process lifetime, PID and terminal", async () => {
  const now = Math.floor(Date.now() / 1000);
  const good = { v: 1, pid: 42, terminal: "t1", at: now * 1000, file: "/tmp/sidecar.jsonl" };
  const probe = `CWD\t/temp\nUP\t00:10\t${now}\n`;
  for (const platform of ["macos", "linux"]) {
    Object.assign(io, {
      platform, home: "/home/test", rows: [{ address: "proc:42", root: "t1" }],
      exec: async cmd => cmd === "tail" ? ok("ok") : ok(probe),
    });
    for (const fields of [{ v: 2 }, { at: good.at - 60_000 }, { pid: 99 }, { terminal: "t2" }, { at: null }]) {
      io.sidecar = { ...good, ...fields };
      assert.equal((await loadTranscript({ pid: 42 })).path, null);
    }
    io.sidecar = good;
    assert.equal((await loadTranscript({ pid: 42 })).path, good.file);
    assert.equal((await loadTranscript({ pid: 42, root: "t2" })).path, null);
    io.sidecar = null;
  }
});

test("Linux: never give a sibling's matching file to an unscoped worker", async () => {
  const file = "/tmp/pi-jar-fork-1/one.jsonl";
  const probe = `CWD\t/repo\nUP\t00:02\t101\nFILE\t100\t${file}\t{"cwd":"/repo"}`;
  Object.assign(io, {
    platform: "linux", home: "/home/test", rows: [{ address: "proc:42" }, { address: "proc:43" }],
    exec: async cmd => cmd === "tail" ? ok("found") : ok(probe),
  });
  assert.equal((await loadTranscript({ pid: 43 })).path, null);
  io.rows = io.rows.slice(1);
  assert.equal((await loadTranscript({ pid: 43 })).path, file);
});

test("WSL resolves through the POSIX probe and never calls PowerShell", async () => {
  const file = "/tmp/pi-jar-fork-x/abc.jsonl";
  Object.assign(io, {
    platform: "windows", wsl: "Ubuntu", home: "/home/test", rows: [],
    async exec(cmd) {
      if (cmd === "tail") return ok("hi");
      assert.equal(cmd, "sh");
      return ok(`CWD\t/repo\nUP\t00:02\t101\nFILE\t100\t${file}\t{"cwd":"/repo"}`);
    },
  });
  assert.equal((await loadTranscript({ pid: 42 })).text, "hi");
});

test("native: discover a real Node child and read its pi-jar JSONL tail", { timeout: 30_000 }, async (t) => {
  const platform = { linux: "linux", win32: "windows", darwin: "macos" }[process.platform];
  assert.ok(platform);
  if (process.env.KUMI_NATIVE_OS) assert.equal(process.env.KUMI_NATIVE_OS, process.platform);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "Kumi é ' [test] "));
  const children = [];
  t.after(async () => {
    // Windows keeps a handle on the child's cwd until the child exits.
    for (const child of children) {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    await fs.rm(root, { force: true, recursive: true, maxRetries: 3 });
  });
  const dir = await fs.mkdtemp(path.join(root, "pi-jar-scout-"));
  const file = path.join(dir, "é space.jsonl");
  const script = path.join(root, "cli.js");
  await fs.writeFile(script, 'console.log("ready"); setInterval(() => {}, 1000)');
  const launch = async (args, cwd = root) => {
    const child = spawn(process.execPath, [script, ...args], { cwd });
    children.push(child);
    await once(child.stdout, "data");
    return child;
  };
  const child = await launch(["--session-dir", dir]);
  const helper = await launch(["--mcp"]);
  const end = '{"type":"message","message":{"role":"user","content":"café 😀"}}\n';
  const header = JSON.stringify({ type: "session", cwd: root, timestamp: new Date().toISOString() });
  await fs.writeFile(file, [header, JSON.stringify({ extra: "x".repeat(1_100_000) }), end].join("\n"));
  const failures = [];
  const exec = async (cmd, args, opts) => {
    const { stdout } = await promisify(execFile)(cmd, args, {
      env: { ...process.env, TMPDIR: root + path.sep }, timeout: opts.timeout, maxBuffer: 8 * 1024 * 1024,
    }).catch(error => {
      // Do not dump command lines, environment or transcript contents in CI.
      failures.push({ cmd, code: error.code, killed: error.killed });
      throw error;
    });
    return ok(stdout);
  };
  const read = p => fs.readFile(p, "utf8");
  const look = processLook(platform, null, exec);
  const pid = await agentPid(process.pid, ["node"], read, look);
  const parents = [{ pid, address: "t1", program: { key: "pi" } }];
  const rows = await lookProcKids(parents, read, {}, Date.now(), look);
  const kid = rows.find(k => k.pid === child.pid);
  assert.deepEqual(failures, []);
  assert.ok(kid, "expected the Node child in its parent's tree");
  assert.ok(!rows.some(k => k.pid === helper.pid), "not an unrelated Node helper");
  Object.assign(io, { rows, platform, exec, read, home: path.join(root, "home"), wsl: null });
  const result = await loadTranscript(kid);
  assert.deepEqual(failures, []);
  assert.ok(result.path);
  assert.equal(await fs.realpath(result.path), await fs.realpath(file));
  assert.ok(result.truncated);
  assert.ok(result.text.length <= 524288 && result.text.endsWith(end));
  const ambiguous = path.join(dir, "ambiguous.jsonl");
  await fs.writeFile(ambiguous, end);
  assert.equal((await loadTranscript(kid)).path, null);
  assert.deepEqual(failures, []);
  await fs.unlink(ambiguous);
  if (platform !== "windows") {
    // Exercise the real ps args= and directory comparison on both Unix CI hosts.
    const empty = await fs.mkdtemp(path.join(root, "pi-jar-fork-"));
    const sibling = await launch(["--session-dir", empty]);
    io.rows = [...rows, { address: `proc:${sibling.pid}`, root: "t1", pid: sibling.pid }];
    for (io.platform of new Set([platform, "macos"])) {
      assert.equal((await loadTranscript({ pid: sibling.pid })).path, null);
      assert.ok((await loadTranscript(kid)).path);
    }
    assert.deepEqual(failures, []);
    if (platform === "macos") {
      const cwd = await fs.mkdtemp(path.join(root, "worktree-"));
      const hidden = await launch([], cwd);
      const session = await fs.mkdtemp(path.join(root, "pi-jar-scout-"));
      const own = path.join(session, "hidden.jsonl");
      await fs.writeFile(own, JSON.stringify({ type: "session", cwd, timestamp: new Date().toISOString() }));
      io.rows = [{ address: `proc:${hidden.pid}`, root: "t1", pid: hidden.pid }];
      const fallback = await loadTranscript({ pid: hidden.pid });
      assert.equal(fallback.path, own, "lsof fallback when argv is cleared");
      assert.deepEqual(failures, []);
    }
  }
});
