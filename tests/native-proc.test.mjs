import assert from "node:assert/strict";
import test from "node:test";
import { agentPid, lookProcKids, processLook } from "../lib/proc-kids.js";
import { piSessionDir } from "../lib/native-process.js";

const noProc = () => { throw new Error("unexpected /proc read"); };
const parent = { address: "t1", pid: 2, program: { key: "pi" } };
const ok = (stdout) => ({ code: 0, stdout });
const rows = (look, memo = {}, now = 0) => lookProcKids([parent], noProc, memo, now, look);

test("macOS: one ps per look for launcher, nested children, CPU and pruning", async () => {
  let calls = 0;
  let ps = [
    " 1 0 0:00.01 /bin/zsh",
    " 2 1 0:00.03 pi",
    " 3 2 0:00.00 /a path/node",
    " 4 3 2:03.59 pi",
    " 5 4 125:04.01 pi",
    " 6 1 0:00.00 pi",
    " 7 2 ? pi",
  ].join("\n");
  const scan = () => processLook("macos", null, async (cmd, args, opts) => {
    calls++;
    assert.equal(cmd, "ps");
    assert.ok(args.includes("-A") && args.join().includes("time="));
    assert.ok(opts.timeout > 0);
    return ok(ps);
  });
  const memo = {};
  const look = scan();
  assert.equal(await agentPid(1, ["pi"], noProc, look), 2);
  assert.deepEqual((await rows(look, memo)).map(k => [k.address, k.parent, k.status]), [
    ["proc:4", "t1", "working"], ["proc:5", "proc:4", "working"],
  ]);
  assert.equal(calls, 1);
  ps = ps.replace("2:03.59", "2:03.60");
  assert.deepEqual((await rows(scan(), memo, 12_001)).map(k => k.status), ["working", "idle"]);
  ps = ps.replace("4 3 2:03.60 pi", "4 3 2:03.60 other");
  assert.deepEqual((await rows(scan(), memo, 15_000)).map(k => k.parent), ["t1"]);
  assert.equal(memo[4], undefined);
});

const dir = "C:\\Temp é\\pi-jar-scout-XYZ";
const cmdline = (path) => `"C:\\Program Files\\node.exe" "C:\\app\\cli.js" --session-dir "${path}" --prompt "private"`;

test("Windows: parse argv boundaries and escaped quotes, not a flag inside a prompt", () => {
  const cases = [
    [cmdline(dir), dir],
    ['node.exe cli.js --session-dir C:/tmp/pi-jar-fork-12', "C:/tmp/pi-jar-fork-12"],
    [`node "foo\\"bar" --session-dir "${dir}\\\\"`, `${dir}\\`],
    ['node --prompt "ask --session-dir C:\\tmp\\pi-jar-scout-bad"', null],
    ['node --session-dir C:\\tmp\\pi-jar-scout-a\\other', null],
    ['node --session-dir C:\\tmp\\other', null],
    ['node --session-dir', null],
    ['node -- --session-dir C:\\tmp\\pi-jar-scout-bad', null],
    ['node --session-dir C:\\tmp\\pi-jar-scout-a --session-dir C:\\tmp\\pi-jar-fork-b', null],
  ];
  for (const [command, expected] of cases) assert.equal(piSessionDir(command), expected, command);
});

test("Windows: one CIM snapshot; only pi-jar descendants, no prompt shared or memoized", async () => {
  let calls = 0;
  const entry = (pid, ppid, name = "node.exe", line = null) => ({ pid, ppid, name, line, born: pid, ticks: 20 });
  const data = [
    entry(1, 0, "pwsh.exe"), entry(2, 1, "Node.EXE"), entry(3, 2),
    entry(4, 2, "node.exe", cmdline(dir)), entry(5, 1, "node.exe", cmdline(dir)),
    entry(6, 2, "notpi.exe", cmdline(dir)), { ...entry(7, 2, "node.exe", cmdline(dir)), born: 1 },
  ];
  const scan = () => processLook("windows", null, async (cmd, args, opts) => {
    calls++;
    assert.equal(cmd, "powershell.exe");
    assert.ok(opts.timeout > 0);
    assert.match(Buffer.from(args.at(-1), "base64").toString("utf16le"), /Get-CimInstance.*Win32_Process/);
    return ok(JSON.stringify(data));
  });
  const memo = {};
  const look = scan();
  assert.equal(await agentPid(1, ["pi"], noProc, look), 2);
  const found = await rows(look, memo);
  assert.deepEqual(found.map(k => [k.address, k.sessionDir, k.root]), [["proc:4", dir, "t1"]]);
  assert.doesNotMatch(JSON.stringify({ found, memo }), /private|cli\.js/);
  assert.equal(calls, 1);
  assert.equal((await rows(scan(), memo, 14_000))[0].status, "idle");
  data[3].born++;
  assert.equal((await rows(scan(), memo, 15_000))[0].status, "working");
});

test("Windows launcher: prefer the Pi parent over another Node helper and never select the worker", async () => {
  const node = (pid, ppid, line = null) => ({ pid, ppid, name: "node.exe", line, born: pid, ticks: 2 });
  const shell = { ...node(1, 0), name: "cmd.exe" };
  const worker = node(5, 4, cmdline(dir));
  const select = data => agentPid(1, ["pi"], noProc, processLook("windows", null, async () => ok(JSON.stringify(data))));
  const roots = [shell, node(2, 1), node(4, 1)];
  assert.equal(await select([...roots, worker]), 4);
  assert.equal(await select(roots), null);
  assert.equal(await select([shell, node(2, 1)]), null);
  assert.equal(await select([shell, node(2, 1), { ...node(3, 1), pi: true }]), 3);
  assert.equal(await select([shell, { ...worker, ppid: 1 }]), null);
  assert.equal(await select([shell, node(2, 1), { ...node(3, 1), name: "pi.exe" }]), 3);
  assert.equal(await select([shell]), null);
});

test("missing commands or corrupt snapshots fail closed; Linux and WSL need no snapshot", async () => {
  for (const platform of ["windows", "macos"]) {
    for (const run of [async () => { throw new Error(); }, async () => ok("broken"), async () => ({ code: 1 })]) {
      assert.deepEqual(await rows(processLook(platform, null, run)), []);
    }
  }
  for (const [os, wsl] of [["linux", null], ["windows", "Ubuntu"]]) {
    const look = processLook(os, wsl, noProc);
    const read = async path => path.endsWith("children") ? null : `2 (pi) S${" 0".repeat(12)}`;
    assert.equal(await agentPid(2, ["pi"], read, look), 2);
    assert.deepEqual(await lookProcKids([parent], read, {}, 0, look), []);
  }
});
