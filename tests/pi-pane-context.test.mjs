import assert from "node:assert/strict";
import { test } from "node:test";
import { ContextReader } from "../mods/kumi-pane/context/reader.js";

const TERMINAL = "t2b";
const FILE = "/home/user/.cache/herdr-roundup/context/pi/t2b.json";
const FOOTER = "/home/user/proj\n12.3%/66k (auto)  model-x\n";

// The kernel fields after comm include state (3), ppid (4), pgrp (5), session (6),
// tty_nr (7), tpgid (8), and starttime (22).
function statLine(pid, comm, { parent = 1, group = pid, session = 100, foreground = group, start = pid * 10 } = {}) {
  return `${pid} (${comm}) S ${parent} ${group} ${session} 34817 ${foreground} 4194304 10 0 0 0 5 0 0 0 20 0 1 0 ${start}\n`;
}

const extFile = (pid) => ({
  v: 1, terminal: TERMINAL, pid, at: 4000, session: "sess-1", model: "m", used: 1000, window: 10000, percent: 10,
});

const child = (pid = 101) => statLine(pid, "pi", { parent: 100, group: 100 });
const launched = () => ({
  "/proc/100/stat": statLine(100, "fish"),
  "/proc/100/task/100/children": "101 ",
  "/proc/101/stat": child(),
});

function makeReader({ fgPid = 100, proc = launched(), file = extFile(101), screen = FOOTER, env = {} } = {}) {
  const procReads = [];
  const state = { fgPid, proc, file, screen, env, mtime: 42, afterRead: null };
  const io = {
    home: "/home/user",
    now: () => 5000,
    terminal: async () => ({ pid: state.fgPid }),
    env: async (pid) => (Object.hasOwn(state.env, pid) ? state.env[pid] : { HC_TERMINAL_ID: TERMINAL }),
    readText: async (path) => {
      if (path.startsWith("/proc/")) {
        procReads.push(path);
        return state.proc[path] ?? null;
      }
      if (path !== FILE || !state.file) return null;
      const snapshot = JSON.stringify(state.file);
      state.afterRead?.();
      return snapshot;
    },
    stat: async (path) => (path === FILE && state.file ? { size: 100, mtime: state.mtime } : null),
    screen: async () => {
      const snapshot = state.screen;
      state.afterRead?.();
      return snapshot;
    },
  };
  const reader = new ContextReader(io);
  reader.see({ terminal: TERMINAL, program: { key: "pi" } }, true, {
    timer: { after: () => ({ cancel() {} }) },
  });
  return { reader, look: () => reader.look(reader.gen), state, procReads };
}

test("publishes the extension reading of Pi under foreground fish in the same process group", async () => {
  const { reader, look } = makeReader();
  await look();
  assert.equal(reader.reading?.source, "extension");
  assert.equal(reader.reading?.used, 1000);
});

test("keeps a same-group Pi when its environment cannot be read", async () => {
  const { reader, look } = makeReader({ env: { 101: null } });
  await look();
  assert.equal(reader.reading?.source, "extension");
});

test("publishes a Pi footer under foreground fish without an extension file", async () => {
  const { reader, look } = makeReader({ file: null });
  await look();
  assert.equal(reader.reading?.source, "screen");
  assert.equal(reader.reading?.percent, 12.3);
});

test("publishes the extension reading through one same-group launcher wrapper", async () => {
  const proc = launched();
  proc["/proc/101/stat"] = statLine(101, "sh ) wrapper", { parent: 100, group: 100 });
  proc["/proc/101/task/101/children"] = "102";
  proc["/proc/102/stat"] = statLine(102, "pi", { parent: 101, group: 100 });
  const { reader, look } = makeReader({ proc, file: extFile(102) });
  await look();
  assert.equal(reader.reading?.source, "extension");
});

test("publishes the extension reading when Pi is directly in the foreground", async () => {
  const { reader, look, procReads } = makeReader({
    fgPid: 200, proc: { "/proc/200/stat": statLine(200, "pi") }, file: extFile(200),
  });
  await look();
  assert.equal(reader.reading?.source, "extension");
  assert.ok(procReads.length > 0);
  assert.ok(procReads.every((path) => path === "/proc/200/stat"), "direct Pi does not search for children");
});

test("keeps the direct foreground extension reading when /proc is unavailable", async () => {
  const { reader, look } = makeReader({ fgPid: 200, proc: {}, file: extFile(200) });
  await look();
  assert.equal(reader.reading?.source, "extension");
});

test("does not adopt an unrelated Pi's extension file, but uses the valid child's footer", async () => {
  const { reader, look } = makeReader({ file: extFile(999) });
  await look();
  assert.equal(reader.reading?.source, "screen");
  assert.equal(reader.reading?.percent, 12.3);
});

test("does not publish an extension file claiming a different terminal ID", async () => {
  const { reader, look } = makeReader({ file: { ...extFile(101), terminal: "other" }, screen: "" });
  await look();
  assert.equal(reader.reading, null);
});

for (const [label, invalid] of [
  ["outside the foreground group", { stat: statLine(99, "pi", { parent: 100, group: 99, foreground: 100 }) }],
  ["with a contradictory terminal ID", { stat: child(99), env: { 99: { HC_TERMINAL_ID: "other" } } }],
]) {
  test(`skips a Pi child ${label} before the valid child`, async () => {
    const proc = launched();
    proc["/proc/100/task/100/children"] = "99 101";
    proc["/proc/99/stat"] = invalid.stat;
    const { reader, look } = makeReader({ proc, env: invalid.env });
    await look();
    assert.equal(reader.reading?.source, "extension");
  });

  test(`rejects the only Pi child ${label}, including the footer`, async () => {
    const proc = launched();
    proc["/proc/100/task/100/children"] = "99";
    proc["/proc/99/stat"] = invalid.stat;
    const { reader, look } = makeReader({ proc, env: invalid.env, file: extFile(99) });
    await look();
    assert.equal(reader.reading, null);
  });
}

for (const [label, change] of [
  ["the terminal changes foreground", (s) => { s.fgPid = 200; }],
  ["the kernel reports a different foreground group", (s) => {
    s.proc["/proc/100/stat"] = statLine(100, "fish", { foreground: 200 });
    s.proc["/proc/101/stat"] = statLine(101, "pi", { parent: 100, group: 100, foreground: 200 });
  }],
  ["Pi is replaced under the same foreground", (s) => {
    delete s.proc["/proc/101/stat"];
    s.proc["/proc/100/task/100/children"] = "102";
    s.proc["/proc/102/stat"] = child(102);
  }],
  ["the Pi pid is reused", (s) => {
    s.proc["/proc/101/stat"] = statLine(101, "pi", { parent: 100, group: 100, start: 2000 });
  }],
]) {
  test(`drops an extension reading if ${label} after capturing its data`, async () => {
    const { reader, look, state } = makeReader();
    await look();
    assert.equal(reader.reading?.source, "extension");
    state.mtime++;
    state.afterRead = () => change(state);
    await look();
    assert.equal(reader.reading, null);
  });
}

test("drops a footer reading if Pi is replaced after the screen was captured", async () => {
  const { reader, look, state } = makeReader({ file: null });
  state.afterRead = () => { delete state.proc["/proc/101/stat"]; };
  await look();
  assert.equal(reader.reading, null);
});

test("bounds /proc I/O under an unusually wide launcher", async () => {
  const proc = launched();
  const pids = Array.from({ length: 150 }, (_, i) => 200 + i);
  proc["/proc/100/task/100/children"] = pids.join(" ");
  for (const pid of pids) proc[`/proc/${pid}/stat`] = statLine(pid, "sh", { parent: 100, group: 100 });
  const { reader, look, procReads } = makeReader({ proc });
  await look();
  assert.equal(reader.reading, null);
  assert.ok(procReads.length <= 16, `did ${procReads.length} proc reads`);
});
