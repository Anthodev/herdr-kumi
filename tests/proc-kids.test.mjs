import assert from "node:assert/strict";
import { test } from "node:test";
import { agentPid, lookProcKids, nameIn, parseStat, processLook } from "../lib/proc-kids.js";

// A /proc/<pid>/stat line: utime and stime are its 14th and 15th fields.
const stat = (pid, comm, utime, stime = 0, born = 100) => `${pid} (${comm}) S 1 ${pid} ${pid} 0 -1 4194304 10 0 0 0 ${utime} ${stime} 0 0 20 0 11 0 ${born}`;

function proc(files) {
  const reads = [];
  const read = async (path) => {
    reads.push(path);
    return files[path] ?? null;
  };
  return { read, reads };
}

const agent = { address: "t1", pid: 100, program: { name: "pi" } };

test("reads the process name and CPU ticks of a stat line", () => {
  assert.deepEqual(parseStat(stat(7, "pi", 35, 6)), { comm: "pi", ticks: 41, born: "100" });
  assert.deepEqual(parseStat(stat(7, "a (b) c", 1, 2)), { comm: "a (b) c", ticks: 3, born: "100" });
  assert.equal(parseStat(null), null);
  assert.equal(parseStat("garbage"), null);
  assert.equal(parseStat(stat(8, "pi", 1).replace(" S ", " Z ")), null);
});

test("finds a label in a NUL-separated environment", () => {
  assert.equal(nameIn("HOME=/h\u0000PI_JAR_SUBAGENT_NAME=auth scout\u0000X=1"), "auth scout");
  assert.equal(nameIn("HOME=/h\u0000PI_JAR_SUBAGENT_NAME="), null);
  assert.equal(nameIn(null), null);
});

test("lists only the children running the agent's own program", async () => {
  const { read } = proc({
    "/proc/100/task/100/children": "201 202 ",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/201/stat": stat(201, "node", 5),
    "/proc/202/stat": stat(202, "pi", 5),
    "/proc/202/environ": "PI_JAR_SUBAGENT_NAME=auth scout\u0000PI_JAR_WORKTREE_ROOT=/tmp/wt-1\u0000",
  });
  const rows = await lookProcKids([agent], read, {}, 1000);
  assert.deepEqual(rows, [{
    address: "proc:202",
    parent: "t1",
    root: "t1",
    pid: 202,
    proc: true,
    state: "live",
    name: "auth scout",
    program: agent.program,
    tool: null,
    worktree: "/tmp/wt-1",
    status: "working",
  }]);
});

test("nests a sub-agent's own sub-agents under it", async () => {
  const { read } = proc({
    "/proc/100/task/100/children": "202",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/202/stat": stat(202, "pi", 5),
    "/proc/202/task/202/children": "303",
    "/proc/303/stat": stat(303, "pi", 5),
  });
  const rows = await lookProcKids([agent], read, {}, 1000);
  assert.deepEqual(rows.map((r) => [r.address, r.parent]), [["proc:202", "t1"], ["proc:303", "proc:202"]]);
});

test("looks through another program between an agent and its sub-agent", async () => {
  const { read, reads } = proc({
    "/proc/100/task/100/children": "201",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/201/stat": stat(201, "sh", 0),
    "/proc/201/task/201/children": "202",
    "/proc/202/stat": stat(202, "pi", 5),
  });
  const memo = {};
  assert.deepEqual((await lookProcKids([agent], read, memo, 0)).map((r) => [r.address, r.parent]), [["proc:202", "t1"]]);
  reads.length = 0;
  assert.equal((await lookProcKids([agent], read, memo, 5_000)).length, 1);
  assert.ok(reads.includes("/proc/201/stat"), "an intermediary PID may have been reused");
});

test("rests once its CPU time stops moving, and works again when it moves", async () => {
  const files = {
    "/proc/100/task/100/children": "202",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/202/stat": stat(202, "pi", 5),
  };
  const { read } = proc(files);
  const memo = {};
  const status = async (now) => (await lookProcKids([agent], read, memo, now))[0].status;
  assert.equal(await status(0), "working");
  assert.equal(await status(5_000), "working");
  assert.equal(await status(15_000), "idle");
  files["/proc/202/stat"] = stat(202, "pi", 9);
  assert.equal(await status(20_000), "working");
});

test("an agent without children costs one read; unrelated programs need no environment", async () => {
  const alone = proc({ "/proc/100/task/100/children": "" });
  assert.deepEqual(await lookProcKids([agent], alone.read, {}, 0), []);
  assert.deepEqual(alone.reads, ["/proc/100/task/100/children"]);

  const busy = proc({
    "/proc/100/task/100/children": "201",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/201/stat": stat(201, "node", 5),
    "/proc/201/cmdline": "node\0mcp.js\0",
  });
  const memo = {};
  await lookProcKids([agent], busy.read, memo, 0);
  busy.reads.length = 0;
  await lookProcKids([agent], busy.read, memo, 5_000);
  assert.ok(!busy.reads.includes("/proc/201/environ"));
});

test("Linux: a reused PID cannot keep a label, CPU history, or exclusion as an intermediary", async () => {
  const files = {
    "/proc/100/task/100/children": "201 202",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/201/stat": stat(201, "sh", 1),
    "/proc/202/stat": stat(202, "pi", 5),
    "/proc/202/environ": "PI_JAR_SUBAGENT_NAME=old\0PI_JAR_WORKTREE_ROOT=/old",
  };
  const { read } = proc(files), memo = {};
  await lookProcKids([agent], read, memo, 0);
  files["/proc/201/stat"] = stat(201, "pi", 2, 0, 200);
  files["/proc/202/stat"] = stat(202, "pi", 5, 0, 201);
  files["/proc/202/environ"] = "PI_JAR_SUBAGENT_NAME=new";
  const rows = await lookProcKids([agent], read, memo, 20_000);
  assert.deepEqual(rows.map(k => [k.pid, k.name, k.status, k.worktree]), [
    [201, null, "working", undefined], [202, "new", "working", undefined],
  ]);
  files["/proc/100/stat"] = stat(100, "other", 1, 0, 300);
  assert.deepEqual(await lookProcKids([agent], read, memo), []);
});

test("Linux: Node needs Pi evidence; MCPs can inherit a worker's environment", async () => {
  const files = {
    "/proc/100/task/100/children": "201 202 203 204",
    "/proc/202/task/202/children": "205",
    "/proc/201/cmdline": "node\0mcp.js\0--prompt\0--session-dir /tmp/pi-jar-fork-1\0",
    "/proc/202/cmdline": "node\0cli.js\0--session-dir\0/tmp/with spaces/pi-jar-fork-1\0",
    "/proc/203/environ": "PI_JAR_CHILD=1\0PI_JAR_SUBAGENT_NAME=real",
    "/proc/205/cmdline": "node\0mcp.js\0",
    "/proc/205/environ": "PI_JAR_CHILD=1\0PI_JAR_SUBAGENT_NAME=real",
  };
  for (const pid of [100, 201, 202, 203, 204, 205]) files["/proc/" + pid + "/stat"] = stat(pid, "node", 1);
  const memo = {};
  const rows = await lookProcKids([agent], proc(files).read, memo);
  assert.deepEqual(rows.map(k => k.pid), [202, 203]);
  assert.doesNotMatch(JSON.stringify({ rows, memo }), /prompt|mcp\.js|cli\.js/);
  files["/proc/100/stat"] = stat(100, "pi", 1);
  assert.deepEqual((await lookProcKids([agent], proc(files).read, {})).map(k => k.pid), [202, 203]);
});

test("Linux: resolve a Pi CLI under a launcher, not a Node helper or a pi-jar child", async () => {
  const files = {
    "/proc/100/stat": stat(100, "fish", 5),
    "/proc/100/task/100/children": "201 202 203",
    "/proc/201/cmdline": "node\0mcp.js\0",
    "/proc/202/cmdline": "node\0/pkg/pi-coding-agent/dist/cli.js\0--session-dir\0/tmp/pi-jar-scout-1\0",
    "/proc/203/cmdline": "node\0/pkg/pi-coding-agent/dist/cli.js\0",
  };
  for (const pid of [201, 202, 203]) files["/proc/" + pid + "/stat"] = stat(pid, "node", 1);
  const { read } = proc(files);
  assert.equal(await agentPid(100, ["pi"], read), 203);
  files["/proc/201/cmdline"] = files["/proc/203/cmdline"];
  assert.equal(await agentPid(100, ["pi"], read), 100);
});

test("macOS: shared Node workers need positive argv; birth time invalidates idle state", async () => {
  let born = "Mon Dec  1 11:00:00 2025", probes = 0;
  const scan = () => processLook("macos", null, async (cmd, args) => {
    assert.equal(cmd, "ps");
    if (args.includes("-A")) {
      assert.match(args.join(" "), /lstart=/);
      return { code: 0, stdout: [
        "1 0 0:00.01 " + born + " /bin/fish",
        "2 1 0:00.02 " + born + " /a path/node",
        "3 2 0:00.03 " + born + " /a path/node",
        "4 2 0:00.04 " + born + " /a path/node",
      ].join("\n") };
    }
    probes++;
    const pid = args[args.indexOf("-p") + 1];
    const argv = { 2: "node /pkg/pi-coding-agent/dist/cli.js", 3: "node mcp.js", 4: "node cli.js --session-dir /tmp/a b/pi-jar-scout-1" };
    return { code: 0, stdout: argv[pid] };
  });
  const memo = {}, look = scan(), read = async () => null;
  assert.equal(await agentPid(1, ["pi"], read, look), 2);
  const rows = async (now, next) => (await lookProcKids([{ ...agent, pid: 2 }], read, memo, now, next)).map(k => [k.pid, k.status]);
  assert.deepEqual(await rows(0, look), [[4, "working"]]);
  assert.deepEqual(await rows(15_000, scan()), [[4, "idle"]]);
  assert.equal(probes, 3, "don't launch ps per Node on every poll");
  born = "Mon Dec  1 11:00:30 2025";
  assert.deepEqual(await rows(30_000, scan()), [[4, "working"]]);
  assert.equal(probes, 5);
});

test("forgets processes that are gone, and lists nothing without /proc", async () => {
  const files = {
    "/proc/100/task/100/children": "202",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/202/stat": stat(202, "pi", 5),
  };
  const memo = {};
  await lookProcKids([agent], proc(files).read, memo, 0);
  assert.ok(memo[202]);
  files["/proc/100/task/100/children"] = "";
  assert.deepEqual(await lookProcKids([agent], proc(files).read, memo, 5_000), []);
  assert.equal(memo[202], undefined);
  assert.deepEqual(await lookProcKids([agent], async () => { throw new Error("no /proc"); }, {}, 0), []);
});
