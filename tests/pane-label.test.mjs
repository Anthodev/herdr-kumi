import assert from "node:assert/strict";
import { test } from "node:test";
import { paneLabel, tabLabel, tabLead } from "../lib/pane-label.js";

const home = "/home/test";
const shell = { tab: "tab", terminal: "shell", cwd: home + "/dev/kumi", program: { name: "Shell", shell: true } };
const agent = { tab: "tab", terminal: "agent", title: "✳ Live title", program: { name: "Claude", agent: true } };
const titles = { agent: "Session title" };
const tab = { id: "tab", name: "Kumi", named: true };

test("a tab repeating its space name uses the same label as the pane row", () => {
  for (const pane of [shell, agent, { ...agent, name: "Named pane" }, { mod: "file-editor" }]) {
    assert.equal(tabLabel(tab, "Kumi", pane, titles, home), paneLabel(pane, titles, home));
  }
  assert.equal(tabLabel(tab, "Kumi", shell, titles, home), "~/dev/kumi");
  assert.equal(tabLabel({ ...tab, name: "2 · Kumi" }, "Kumi", agent, titles, home), "Session title");
  assert.equal(tabLabel(tab, "Kumi", agent, titles, home), "Session title");
  assert.equal(tabLabel(tab, "Kumi", agent, {}, home), "Live title");
  assert.equal(tabLabel({ ...tab, name: "2 · 3d27dad" }, "Kumi", agent, titles, home), "Session title");
});

test("a distinct tab name survives, with a fallback if there is no pane", () => {
  assert.equal(tabLabel({ ...tab, name: "Review" }, "Kumi", agent, titles, home), "Review");
  assert.equal(tabLabel(tab, "Kumi", undefined, titles, home), "Kumi");
});

test("the focused pane leads a split tab, otherwise its first agent or pane", () => {
  const focused = { ...shell, focused: true };
  assert.equal(tabLead("tab", [agent, focused]), focused);
  assert.equal(tabLead("tab", [shell, agent]), agent);
  assert.equal(tabLead("tab", [{ ...agent, tab: "other" }, shell]), shell);
});
