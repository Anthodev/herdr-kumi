import assert from "node:assert/strict";
import { test } from "node:test";
import { kidsDir, lookPiKids, lookSessionKids, parseListing } from "../lib/session-kids.js";

const NOW = 10_000_000;
const claude = { address: "t1", tool: "claude", dir: "/c/p/abc/subagents", program: { name: "Claude" } };
const omp = { address: "t2", tool: "omp", dir: "/o/s/2026_abc", program: { name: "omp" } };
const file = (dir, name, ago = 1000) => ({ dir, name, at: NOW - ago });
const reader = (files, reads = []) => async (path) => {
  reads.push(path);
  return files[path] ?? null;
};

test("finds where each tool's sub-agents write", () => {
  assert.equal(kidsDir("claude", "/c/p/abc.jsonl"), "/c/p/abc/subagents");
  assert.equal(kidsDir("omp", "/o/s/2026_abc.jsonl"), "/o/s/2026_abc");
  assert.equal(kidsDir("codex", "/x/rollout.jsonl"), null);
  assert.equal(kidsDir("omp", null), null);
});

test("reads a listing's mtimes and paths", () => {
  assert.deepEqual(parseListing("1797463211.5 /a b/c/Name One.jsonl\nnoise\n12 /d/x.md\n"), [
    { dir: "/a b/c", name: "Name One.jsonl", at: 1797463211500 },
    { dir: "/d", name: "x.md", at: 12000 },
  ]);
  assert.deepEqual(parseListing("5 /d/A.jsonl\n6 /d/B.jsonl\nexit /d/B.jsonl\n"), [
    { dir: "/d", name: "A.jsonl", at: 5000 },
    { dir: "/d", name: "B.jsonl", at: 6000, exited: true },
  ]);
});

test("lists an omp task until its transcript ends: working, at rest once answered, working again", async () => {
  const files = [
    file(omp.dir, "Scout.jsonl"),
    file(omp.dir, "Rest.jsonl", 5000), file(omp.dir, "Rest.md", 5500),
    file(omp.dir, "Woken.jsonl", 1000), file(omp.dir, "Woken.md", 60_000),
    { ...file(omp.dir, "Gone.jsonl"), exited: true }, file(omp.dir, "Gone.md", 90_000),
    file(omp.dir, "changes.jsonl"), file(omp.dir, "Old.jsonl", 21 * 60_000),
  ];
  const rows = await lookSessionKids([omp], files, reader({}), {}, NOW);
  assert.deepEqual(rows[0], {
    address: "file:/o/s/2026_abc/Scout.jsonl",
    parent: "t2",
    root: "t2",
    file: "/o/s/2026_abc/Scout.jsonl",
    tool: "omp",
    proc: true,
    state: "live",
    name: "Scout",
    program: omp.program,
    status: "working",
  });
  assert.deepEqual(rows.map((r) => [r.name, r.status]), [["Scout", "working"], ["Rest", "idle"], ["Woken", "working"]]);
});

test("lists a Claude sub-agent until its meta says finished, reading it only when it changes", async () => {
  const meta = `${claude.dir}/agent-a1.meta.json`;
  const disk = { [meta]: JSON.stringify({ agentType: "general-purpose", description: "Map the auth flow" }) };
  const reads = [];
  const memo = {};
  const files = [file(claude.dir, "agent-a1.meta.json", 5000), file(claude.dir, "agent-a1.jsonl")];
  const look = () => lookSessionKids([claude], files, reader(disk, reads), memo, NOW);
  assert.deepEqual((await look()).map((r) => [r.address, r.parent, r.root, r.file, r.tool, r.agentType, r.name, r.status]), [
    [`file:${meta}`, "t1", "t1", `${claude.dir}/agent-a1.jsonl`, "claude", "general-purpose", "Map the auth flow", "working"],
  ]);
  await look();
  assert.equal(reads.length, 1);
  disk[meta] = JSON.stringify({ agentType: "general-purpose", description: "Map the auth flow", finished: true });
  files[0] = file(claude.dir, "agent-a1.meta.json", 100);
  assert.deepEqual(await look(), []);
  assert.equal(reads.length, 2);
});

test("leaves out a Claude sub-agent cut short, and waits for a meta being written", async () => {
  const stale = [file(claude.dir, "agent-a1.meta.json", 30 * 60_000), file(claude.dir, "agent-a1.jsonl", 21 * 60_000)];
  assert.deepEqual(await lookSessionKids([claude], stale, reader({ [`${claude.dir}/agent-a1.meta.json`]: "{}" }), {}, NOW), []);
  const half = [file(claude.dir, "agent-a2.meta.json")];
  const memo = {};
  assert.deepEqual(await lookSessionKids([claude], half, reader({ [`${claude.dir}/agent-a2.meta.json`]: '{"agentT' }), memo, NOW), []);
  const rows = await lookSessionKids([claude], half, reader({ [`${claude.dir}/agent-a2.meta.json`]: '{"agentType":"Explore"}' }), memo, NOW);
  assert.deepEqual(rows.map((r) => r.name), ["Explore"]);
});

test("keeps each session's files apart and forgets sessions that are gone", async () => {
  const meta = `${claude.dir}/agent-a1.meta.json`;
  const files = [file(claude.dir, "agent-a1.meta.json"), file(omp.dir, "Scout.jsonl")];
  const memo = {};
  const rows = await lookSessionKids([claude, omp], files, reader({ [meta]: "{}" }), memo, NOW);
  assert.deepEqual(rows.map((r) => r.parent), ["t1", "t2"]);
  assert.ok(memo[meta]);
  await lookSessionKids([omp], files, reader({}), memo, NOW);
  assert.deepEqual(Object.keys(memo), []);
});

test("lists in-process pi sub-agents from the terminal context file, nesting children under their parent", async () => {
  const pi = { address: "t5", pid: 42, program: { name: "pi" } };
  const other = { address: "t6", pid: 99, program: { name: "pi" } };
  const disk = {
    "/ctx/t5.json": JSON.stringify({
      v: 1,
      terminal: "t5",
      pid: 42,
      subagents: [
        { id: "a", name: "Map auth", type: "scout", file: "/pi/s/a.jsonl", output: "/tmp/a.output", status: "working" },
        { id: "b", name: "Read docs", status: "idle", parent: "a" },
        { id: "c", name: "Orphan", status: "working", parent: "missing" },
        { id: "d", name: "Self", status: "working", parent: "d" },
      ],
    }),
    "/ctx/t6.json": JSON.stringify({ v: 1, terminal: "t6", pid: 100, subagents: [{ id: "stale", status: "working" }] }),
  };
  const rows = await lookPiKids(pi, "/ctx", reader(disk));
  assert.deepEqual(await lookPiKids(other, "/ctx", reader(disk)), [], "reject stale PID snapshots");
  assert.deepEqual(rows.map((r) => [r.address, r.parent, r.root, r.name, r.status, r.tool, r.agentType ?? null, r.file ?? null, r.output ?? null]), [
    ["pi:t5:a", "t5", "t5", "Map auth", "working", "pi", "scout", "/pi/s/a.jsonl", "/tmp/a.output"],
    ["pi:t5:b", "pi:t5:a", "t5", "Read docs", "idle", "pi", null, null, null],
    ["pi:t5:c", "t5", "t5", "Orphan", "working", "pi", null, null, null],
    ["pi:t5:d", "t5", "t5", "Self", "working", "pi", null, null, null],
  ]);
});

const piRows = subagents => lookPiKids({ address: "t5", pid: 42 }, "/ctx", async () =>
  JSON.stringify({ v: 1, terminal: "t5", pid: 42, subagents }));

test("Pi merges identities, not roles or ambiguous runners, keeping the workflow lane and all descendants", async () => {
  const rows = await piRows([
    { id: "solo", file: "/s/a.jsonl", name: "Scout", status: "idle", runnerPid: 51 },
    { id: "leaf", parent: "solo", name: "Scout" },
    { id: "flow", name: "Workflow" },
    { id: "v1:task%2F1/step:0", parent: "flow", file: "/s/a.jsonl", status: "working" },
    { id: "v1:task%2F1/step:0", status: "blocked", output: "/tmp/tasks/a.output" },
    { id: "alias", output: "/tmp/tasks/a.output" },
    { id: "same", parent: "flow", runnerPid: 72, file: "/s/b.jsonl" },
    { id: "other", runnerPid: 72, file: "/s/c.jsonl" },
    { id: "job", runnerPid: 84 },
    { id: "lane", parent: "flow", runnerPid: 84 },
  ]);
  const lane = "pi:t5:v1:task%2F1/step:0";
  const get = id => rows.find(r => r.address === "pi:t5:" + id);
  assert.equal(rows.length, 6);
  assert.equal(get("leaf").parent, lane);
  const a = rows.find(r => r.address === lane);
  assert.deepEqual([a.parent, a.status, a.name, a.runnerPid, a.file, a.output],
    ["pi:t5:flow", "blocked", "Scout", 51, "/s/a.jsonl", "/tmp/tasks/a.output"]);
  assert.ok(get("same") && get("other") && get("lane"));
});

test("Pi drops finished rows, not their live descendants, and breaks cycles without losing agents", async () => {
  const rows = await piRows([
    { id: "a", parent: "b", status: "idle" }, { id: "b", parent: "a", status: "error" },
    { id: "quiet", parent: "b", status: "done" }, { id: "live", parent: "quiet", status: "running" },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.address === "pi:t5:b").status, "blocked");
  assert.equal(rows.find(r => r.address === "pi:t5:live").parent, "pi:t5:b");
  const reachable = new Set(["t5"]);
  for (const r of rows) {
    assert.ok(reachable.has(r.parent), "rows are reachable, parents first");
    reachable.add(r.address);
  }
});

test("Pi accepts native session paths and output streams, never traversal, controls, or unrelated files", async () => {
  const rows = await piRows([
    { id: "a", file: "C:\\Pi Files\\S.jsonl", output: "D:\\tmp\\a.output" },
    { id: "b", file: "/s/../x.jsonl", output: "relative.output" },
    { id: "c", file: "/s/a\nb.jsonl", output: "/etc/passwd" },
    { id: "d", file: "/tmp/secret.txt", output: "C:\\tmp\\..\\x.output" },
    { id: "e", file: "/" + "a".repeat(4096) + ".jsonl", output: "/tmp/embedded\0nul.output" },
    { id: "f", name: " Learn\nthis ", type: "scout", output: "/private/tmp/pi-subagents-1/project/session/tasks/f.output" },
  ]);
  assert.deepEqual(rows.map(r => [r.file, r.output]), [
    ["C:\\Pi Files\\S.jsonl", "D:\\tmp\\a.output"],
    ...Array.from({ length: 4 }, () => [undefined, undefined]),
    [undefined, "/private/tmp/pi-subagents-1/project/session/tasks/f.output"],
  ]);
  assert.equal(rows.at(-1).name, "Learn this");
});

test("Pi accepts Windows UNC paths with a server, share and file, never namespace, device or malformed UNC", async () => {
  const rows = await piRows([
    { id: "a", file: "\\\\server\\share\\demo.jsonl", output: "\\\\server\\share\\tasks\\a.output" },
    { id: "b", file: "\\\\192.168.1.10\\Shared Docs\\demo.jsonl", output: "//server/share/tasks/b.output" },
    { id: "c", file: "//server/share/demo.jsonl", output: "\\\\server\\share\\tasks\\c.output" },
    { id: "d", file: "\\\\?\\C:\\demo.jsonl", output: "\\\\?\\UNC\\server\\share\\a.output" },
    { id: "e", file: "\\\\.\\C:\\demo.jsonl", output: "\\\\.\\pipe\\a.output" },
    { id: "f", file: "\\\\server\\demo.jsonl", output: "\\\\server\\a.output" },
    { id: "g", file: "\\\\server\\\\share\\demo.jsonl", output: "\\\\server\\share\\\\a.output" },
    { id: "h", file: "\\\\\\server\\share\\demo.jsonl", output: "\\\\server\\share\\..\\a.output" },
    { id: "i", file: "\\\\server\\share\\a\nb.jsonl", output: "\\\\..\\share\\a.output" },
    { id: "j", file: "\\server\\share\\demo.jsonl", output: "\\\\server\\share\\a.txt" },
    { id: "k", file: "\\\\server\\share\\.\\demo.jsonl", output: "\\\\server\\share\\" + "a".repeat(4096) + ".output" },
  ]);
  assert.deepEqual(rows.map(r => [r.file, r.output]), [
    ["\\\\server\\share\\demo.jsonl", "\\\\server\\share\\tasks\\a.output"],
    ["\\\\192.168.1.10\\Shared Docs\\demo.jsonl", "//server/share/tasks/b.output"],
    ["//server/share/demo.jsonl", "\\\\server\\share\\tasks\\c.output"],
    ...Array.from({ length: 8 }, () => [undefined, undefined]),
  ]);
});

test("Pi bounds malformed snapshots and invalid identities before rendering", async () => {
  assert.deepEqual(await piRows([null, {}, { id: "\n" }, { id: "  " }, { id: "a".repeat(1025) }]), []);
  assert.equal((await piRows(Array.from({ length: 500 }, (_, i) => ({ id: String(i) })))).length, 400);
  assert.equal(await piRows([{ id: "a", name: "a".repeat(1 << 20) }]), null);
  const noRead = () => assert.fail("not a local terminal id");
  assert.deepEqual(await lookPiKids({ address: "../bad", pid: 5 }, "/ctx", noRead), []);
});
