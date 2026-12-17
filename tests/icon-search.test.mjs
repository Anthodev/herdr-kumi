import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import {
  columnAt, fileChoice, filterGroups, gridColumns, gridLines, iconFileName, lucideChoices, queryWords, resetChoice,
} from "../mods/kumi-side/icon-search.js";

const index = readFileSync(new URL("../mods/kumi-side/icons/lucide/index.json", import.meta.url), "utf8");
const lucide = lucideChoices(index);
const names = cells => cells.map(cell => cell.name);
const group = (key, cells) => ({ key, title: key.toUpperCase(), cells });

test("the vendored Lucide index becomes choices under mods/kumi-side/icons/lucide, each one a shipped svg", () => {
  assert.ok(lucide.length > 2000);
  const branch = lucide.find(choice => choice.name === "git-branch");
  const path = "mods/kumi-side/icons/lucide/git-branch.svg";
  assert.deepEqual([branch.path, branch.shown], [path, path]);
  assert.ok(lucide.every(choice => /^mods\/kumi-side\/icons\/lucide\/[a-z0-9-]+\.svg$/.test(choice.path)));
  // svg() resolves a choice against appHome: each file ships in kumi-side's folder.
  const shipped = new Set(readdirSync(new URL("../mods/kumi-side/icons/lucide/", import.meta.url)));
  assert.deepEqual(lucide.filter(choice => !shipped.has(`${choice.name}.svg`)).map(choice => choice.name), []);
});

test("a damaged index gives null, and unsafe names are left out", () => {
  assert.equal(lucideChoices("{not json"), null);
  assert.equal(lucideChoices('{"n":"x"}'), null);
  const choices = lucideChoices(JSON.stringify([{ n: "ok-1", t: "Tag" }, { n: "../x" }, { n: "Up" }, { n: 3 }, null, { n: "bare" }]));
  assert.deepEqual(names(choices), ["ok-1", "bare"]);
  assert.match(choices[0].hay, / tag /);
});

test("mod svgs are named by their file, and the reset cell by what it brings back", () => {
  assert.equal(iconFileName("mods/kumi-files/branch.svg"), "branch");
  assert.deepEqual(fileChoice("mods/git/icon.svg"), { path: "mods/git/icon.svg", shown: "mods/git/icon.svg", name: "icon", hay: " icon icon  " });
  assert.deepEqual([resetChoice("mods/git/icon.svg").name, resetChoice("mods/git/icon.svg").path], ["Default", ""]);
  assert.deepEqual([resetChoice(null).name, resetChoice(null).shown], ["Initial", null]);
});

test("the search matches the start of a name's or a tag's words, every word, in any case", () => {
  const lucideOnly = query => names(filterGroups([group("lucide", lucide)], query)[0]?.cells ?? []);
  const git = lucideOnly("git");
  assert.ok(git.includes("git-branch") && git.includes("folder-git") && git.includes("git-pull-request"));
  assert.deepEqual(lucideOnly("GIT"), git);
  const words = lucideChoices(JSON.stringify([{ n: "calc", t: "digital" }, { n: "repo", t: "git" }]));
  assert.deepEqual(names(filterGroups([group("x", words)], "git")[0].cells), ["repo"], "a word's start, not any substring");
  assert.ok(lucideOnly("git branch").every(n => n.startsWith("git-branch")));
  assert.ok(lucideOnly("vcs").includes("git-branch"), "Lucide's tags are searched");
  assert.ok(lucideOnly("alert-triangle").includes("triangle-exclamation-point"), "old names are searched");
  assert.ok(lucideOnly("bran").includes("git-branch"), "a word's start is enough");
  assert.deepEqual(lucideOnly("zzzz-nothing"), []);
  assert.deepEqual(queryWords("  Git   BRANCH "), ["git", "branch"]);
});

test("the filter keeps the groups' order and hides the empty ones", () => {
  const groups = [
    group("mod", [resetChoice("mods/git/icon.svg"), fileChoice("mods/git/commit.svg")]),
    group("kumi", [fileChoice("mods/kumi-files/branch.svg"), fileChoice("mods/kumi-sessions/clock.svg")]),
    group("lucide", lucide),
  ];
  assert.deepEqual(filterGroups(groups, "").map(g => g.cells.length), [2, 2, lucide.length]);
  const clock = filterGroups(groups, "clock");
  assert.deepEqual(clock.map(g => g.key), ["kumi", "lucide"]);
  assert.deepEqual(names(clock[0].cells), ["clock"]);
  assert.deepEqual(filterGroups(groups, "default").map(g => [g.key, names(g.cells)]), [["mod", ["Default"]]]);
  assert.deepEqual(filterGroups(groups, "qqqq"), []);
});

test("grid lines put each head before its rows of N cells, with keys that name them", () => {
  const groups = [group("mod", [resetChoice(null)]), group("lucide", lucide.slice(0, 7))];
  const lines = gridLines(groups, 3);
  assert.deepEqual(lines.map(line => line.head ?? line.cells.length), ["MOD", 1, "LUCIDE", 3, 3, 1]);
  assert.deepEqual(lines.map(line => line.key).slice(0, 4), ["mod:head", "mod:", "lucide:head", `lucide:${lucide[0].path}`]);
  assert.equal(lines[2].count, 7);
  assert.equal(new Set(gridLines([group("lucide", lucide)], 12).map(line => line.key)).size, Math.ceil(lucide.length / 12) + 1);
});

test("columns fit the width and a press finds its column, not a gap", () => {
  assert.equal(gridColumns(358 - 10, 26, 2), 12);
  assert.equal(gridColumns(10, 26, 2), 1);
  assert.equal(columnAt(0, 26, 2, 12), 0);
  assert.equal(columnAt(25.9, 26, 2, 12), 0);
  assert.equal(columnAt(27, 26, 2, 12), -1);
  assert.equal(columnAt(28, 26, 2, 12), 1);
  assert.equal(columnAt(12 * 28, 26, 2, 12), -1);
  assert.equal(columnAt(-1, 26, 2, 12), -1);
  assert.equal(columnAt(Number.NaN, 26, 2, 12), -1);
});

test("filtering and laying out the whole set stays well under a frame", () => {
  const groups = [group("lucide", lucide)];
  const typed = "arrow down";
  const queries = [...typed].map((_, i) => typed.slice(0, i + 1));
  const start = performance.now();
  for (const query of queries) gridLines(filterGroups(groups, query), 12);
  const perQuery = (performance.now() - start) / queries.length;
  assert.ok(perQuery < 50, `${perQuery.toFixed(2)} ms per keystroke`);
});
