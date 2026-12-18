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
