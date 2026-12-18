import assert from "node:assert/strict";
import { test } from "node:test";
import { kidStatus, effectiveStatus as agentsEffective, rankStatus } from "../mods/kumi-agents/agent-state.js";
import { badge, badgeStatus, effectiveStatus as spacesEffective, subStatus } from "../mods/kumi-spaces/space-text.js";

// Terminal rows as terminals() / proc-kids give them: `parent` is the starter's address.
const row = (address, parent, status) => ({ address, parent, state: "live", status });

// Descendants, depth first: what tree() (kumi-agents) and subTree() (kumi-spaces) flatten.
const desc = (all, addr) => all.flatMap((k) => (k.parent === addr ? [k, ...desc(all, k.address)] : []));

const listed = new Map([["t-kept", "working"], ["t-kept-done", "done"]]);
const all = [
  row("parent", null, "idle"),
  row("child", "parent", "idle"),
  row("grandchild", "child", "working"),
  row("t-kept", "parent", "working"),
  row("t-kept-done", "parent", "done"),
  row("err-kid", "parent", "error"),
  row("done-kid", "parent", "done"),
];

test("a working sub-agent makes its parent Working in the agents list and in Spaces", () => {
  const kids = [row("sub", "parent", "working")];
  const agentsKids = desc(kids, "parent").map((k) => kidStatus(k, listed));
  const spacesKids = desc(kids, "parent").map((k) => subStatus(k, listed));
  assert.equal(agentsEffective("idle", agentsKids), "working"); // kumi-agents row code
  assert.equal(spacesEffective("idle", spacesKids), "working"); // kumi-spaces pane row
});

test("a working grandchild makes its child and its parent Working", () => {
  const agentsKids = (addr) => desc(all, addr).map((k) => kidStatus(k, listed));
  const spacesKids = (addr) => desc(all, addr).map((k) => subStatus(k, listed));
  assert.equal(agentsEffective("idle", agentsKids("child")), "working");
  assert.equal(spacesEffective("idle", spacesKids("child")), "working");
  // The parent also sees the kept, error and done helpers of all; on its unfolded row the
  // working one counts, the blocked one does not (it counts for rank and badge below).
  assert.equal(agentsEffective("idle", agentsKids("parent")), "working");
  assert.equal(spacesEffective("idle", spacesKids("parent")), "working");
});

test("without an active helper the parent keeps its own state", () => {
  assert.equal(agentsEffective("idle", []), "idle");
  assert.equal(spacesEffective("idle", []), "idle");
  assert.equal(agentsEffective("working", [kidStatus(row("k", "p", "idle"), listed)]), "working");
  assert.equal(spacesEffective("working", [subStatus(row("k", "p", "idle"), listed)]), "working");
  assert.equal(agentsEffective("idle", [kidStatus(row("k", "p", "idle"), listed)]), "idle");
  assert.equal(spacesEffective("idle", [subStatus(row("k", "p", "idle"), listed)]), "idle");
});

test("a helper's done never pulls its parent out of its own state", () => {
  // Raw (no pane): the helper's done is downgraded before it counts.
  assert.equal(kidStatus(row("k", "p", "done"), listed), "idle");
  assert.equal(subStatus(row("k", "p", "done"), listed), "idle");
  assert.equal(agentsEffective("idle", [kidStatus(row("k", "p", "done"), listed)]), "idle");
  assert.equal(spacesEffective("idle", [subStatus(row("k", "p", "done"), listed)]), "idle");
  // Kept (in agents()): its done is its own row's news, downgraded for the parent too.
  assert.equal(kidStatus(row("t-kept-done", "p", "done"), listed), "done");
  assert.equal(agentsEffective("working", [kidStatus(row("t-kept-done", "p", "done"), listed)]), "working");
  assert.equal(spacesEffective("working", [subStatus(row("t-kept-done", "p", "done"), listed)]), "working");
});

test("blocked still outranks a working helper, but done does not", () => {
  assert.equal(agentsEffective("blocked", ["working"]), "blocked");
  assert.equal(spacesEffective("blocked", ["working"]), "blocked");
  // A Pi agent can signal done while its detached child still works: the parent shows working.
  assert.equal(agentsEffective("done", ["working"]), "working");
  assert.equal(spacesEffective("done", ["working"]), "working");
  assert.equal(rankStatus("done", ["working"]), "working");
  assert.equal(badgeStatus("done", ["working"]), "working");
  assert.equal(rankStatus("blocked", ["working"]), "blocked");
  assert.equal(badgeStatus("blocked", ["working"]), "blocked");
});

test("a kept child agent gets its own effective state from its grandchild in both views", () => {
  const gcAgents = [kidStatus(row("gc", "child", "working"), listed)];
  const gcSpaces = [subStatus(row("gc", "child", "working"), listed)];
  assert.equal(agentsEffective("done", gcAgents), "working");
  assert.equal(spacesEffective("done", gcSpaces), "working");
  assert.equal(agentsEffective("idle", gcAgents), "working");
  assert.equal(spacesEffective("idle", gcSpaces), "working");
  assert.equal(agentsEffective("blocked", gcAgents), "blocked");
  assert.equal(spacesEffective("blocked", gcSpaces), "blocked");
});

test("the folded space badge reacts to a working helper under a done parent", () => {
  const one = (/** @type {any} */ own, /** @type {any} */ subs) => badge([badgeStatus(own, subs)], subs);
  assert.equal(one("done", ["working"]).top, "working");
  assert.equal(one("done", ["working"]).calm, false);
  assert.equal(one("done", ["working", "blocked"]).top, "blocked");
  // Across agents the badge rank is unchanged: another agent's done still outranks working.
  assert.equal(badge([badgeStatus("done", ["working"]), "done"], []).top, "done");
  // As before, a kept done helper counts for the badge, and a blocked one beats all.
  assert.equal(badgeStatus("idle", ["done"]), "done");
  assert.equal(one("idle", ["done"]).top, "done");
  assert.equal(badgeStatus("idle", ["blocked"]), "blocked");
});

test("a helper in error is blocked for rank and badge, not for the unfolded row", () => {
  assert.equal(kidStatus(row("k", "p", "error"), listed), "blocked");
  assert.equal(subStatus(row("k", "p", "error"), listed), "blocked");
  const errAgents = [kidStatus(row("k", "p", "error"), listed)];
  const errSpaces = [subStatus(row("k", "p", "error"), listed)];
  assert.equal(agentsEffective("idle", errAgents), "idle");
  assert.equal(spacesEffective("idle", errSpaces), "idle");
  assert.equal(rankStatus("idle", errAgents), "blocked");
  assert.equal(badgeStatus("idle", errSpaces), "blocked");
  assert.equal(rankStatus("idle", ["done"]), "idle"); // a helper's done is downgraded for rank too
});

test("a kept working helper counts for its parent in both views", () => {
  assert.equal(agentsEffective("idle", [kidStatus(row("t-kept", "p", "working"), listed)]), "working");
  assert.equal(spacesEffective("idle", [subStatus(row("t-kept", "p", "working"), listed)]), "working");
});
