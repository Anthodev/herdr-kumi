import assert from "node:assert/strict";
import { test } from "node:test";
import { lookProcKids, nameIn, parseStat } from "../lib/proc-kids.js";

// A /proc/<pid>/stat line: utime and stime are its 14th and 15th fields.
const stat = (pid, comm, utime, stime = 0) => `${pid} (${comm}) S 1 ${pid} ${pid} 0 -1 4194304 10 0 0 0 ${utime} ${stime} 0 0 20 0 11 0 100`;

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
  assert.deepEqual(parseStat(stat(7, "pi", 35, 6)), { comm: "pi", ticks: 41 });
  assert.deepEqual(parseStat(stat(7, "a (b) c", 1, 2)), { comm: "a (b) c", ticks: 3 });
  assert.equal(parseStat(null), null);
  assert.equal(parseStat("garbage"), null);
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
  assert.ok(!reads.includes("/proc/201/stat"));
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

test("an agent without children costs one read, and another program's name is read once", async () => {
  const alone = proc({ "/proc/100/task/100/children": "" });
  assert.deepEqual(await lookProcKids([agent], alone.read, {}, 0), []);
  assert.deepEqual(alone.reads, ["/proc/100/task/100/children"]);

  const busy = proc({
    "/proc/100/task/100/children": "201",
    "/proc/100/stat": stat(100, "pi", 50),
    "/proc/201/stat": stat(201, "node", 5),
  });
  const memo = {};
  await lookProcKids([agent], busy.read, memo, 0);
  busy.reads.length = 0;
  await lookProcKids([agent], busy.read, memo, 5_000);
  assert.deepEqual(busy.reads, ["/proc/100/task/100/children", "/proc/201/task/201/children"]);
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
