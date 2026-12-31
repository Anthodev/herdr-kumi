// The Mods page and the menu's panel lines as text and values: no drawing here.
import assert from "node:assert/strict";
import test from "node:test";
import { FEATURES, modSwitches } from "../lib/mod-switches.js";
import { CORE_MODS, MOD_GROUPS, modCount, modQuestion, modRow, withAllOn, withTurns } from "../mods/kumi-side/mods-list.js";
import { panelBlocked, panelLines } from "../mods/kumi-side/panel-lines.js";
import { withPanelShown } from "../mods/kumi-side/panel-settings.js";

const choices = (off = [], items = undefined) => ({ mods: { v: 1, off }, panels: items && { v: 1, items } });
const textOf = id => MOD_GROUPS.flatMap(({ mods }) => mods).find(mod => mod.id === id);
const row = (id, now, asked) => modRow(textOf(id), now, asked);
const said = q => q.text + q.strong + q.end;
const labels = q => q.answers.map(({ text }) => text);
const NO_FILES = [{ id: "files", enabled: false }];

test("every feature has its row, once, and no core mod has one", () => {
  const ids = MOD_GROUPS.flatMap(({ mods }) => mods.map(({ id }) => id));
  assert.deepEqual([...ids].sort(), FEATURES.map(({ id }) => id).sort());
  assert.deepEqual(FEATURES.flatMap(({ mods }) => mods).filter(name => CORE_MODS.includes(name)), []);
});

test("a row says what it does, what there is without it, and why it waits", () => {
  assert.equal(row("quota", choices()).text, "What is left of your agents' limits");
  assert.equal(row("quota", choices(["quota"])).text, "No quota in the status bar, nothing fetched");
  assert.equal(row("stats", choices()).folders, "kumi-machine-stats + kumi-stats");
  const waiting = row("search", choices(["editor"]));
  assert.deepEqual([waiting.on, waiting.waits, waiting.text, waiting.link], [false, true, "Off for now, your choice is kept", "Needs Editor"]);
  const both = row("search", choices(["editor", "search"]));
  assert.deepEqual([both.waits, both.lacks, both.text], [false, true, "No Search button, no shortcut"]);
  assert.equal(row("search", choices([], [{ id: "search", enabled: false }])).text, "Its button is hidden in Panels; the shortcut opens it");
  assert.equal(row("files", choices()).link, "Needs Editor or Preview");
});

test("Editor and Preview say who needs them, and what is left without either", () => {
  assert.equal(row("editor", choices()).link, "Needed by Search, Editor links and Go to file");
  assert.equal(row("preview", choices()).link, "", "Files has Editor too");
  assert.equal(row("preview", choices(["editor"])).link, "Needed by Files");
  assert.equal(row("editor", choices(["editor"])).link, "Brings back Search, Editor links and Go to file");
  assert.equal(row("editor", choices(["editor"])).text, "Files open in Preview, to read only");
  for (const id of ["editor", "preview"]) assert.equal(row(id, choices(["editor", "preview"])).text, "No file opens in Kumi with both off");
});

test("turning off what others need names them, and marks their rows", () => {
  const q = modQuestion("editor", choices());
  assert.equal(said(q), "This also turns off Search, Editor links and Go to file.");
  assert.equal(q.note, "They come back when you turn Editor on again.");
  assert.deepEqual(labels(q), ["Turn off all 4"]);
  const one = modQuestion("preview", choices(["editor"]));
  assert.equal(said(one), "This also turns off Files.");
  assert.equal(one.note, "It comes back when you turn Preview on again.");
  assert.deepEqual(labels(one), ["Turn both off"]);
  assert.deepEqual([row("search", choices(), "editor").goes, row("search", choices(), "editor").text], [true, "Turns off with Editor"]);
  assert.equal(row("files", choices(), "editor").goes, false);
  const after = withTurns(choices(), q.answers[0].turns);
  assert.deepEqual(after.mods.off, ["editor"], "the others keep their own choice");
});

test("turning on what lacks something turns both on, and says what else comes back", () => {
  const q = modQuestion("search", choices(["editor", "search"]));
  assert.equal(said(q), "Search needs Editor, which is off.");
  assert.equal(q.note, "Editor also brings back Editor links and Go to file.");
  assert.deepEqual(labels(q), ["Turn both on"]);
  assert.deepEqual(withTurns(choices(["editor", "search"]), q.answers[0].turns).mods.off, []);
  const off = choices(["editor", "preview"], NO_FILES), files = modQuestion("files", off);
  assert.equal(said(files), "Files needs Editor or Preview, which are both off.");
  assert.deepEqual(labels(files), ["Turn on with Editor", "Turn on with Preview"]);
  const after = withTurns(off, files.answers[1].turns);
  assert.deepEqual(after.mods.off, ["editor"]);
  assert.equal(modSwitches(after.mods, after.panels).live("files"), true);
});

test("nothing is asked when no other mod is touched", () => {
  assert.equal(modQuestion("quota", choices()), null);
  assert.equal(modQuestion("quota", choices(["quota"])), null);
  assert.equal(modQuestion("editor", choices(["editor"])), null, "bringing others back needs no question");
  assert.equal(modQuestion("nope", choices()), null);
});

test("Files and Sessions are their panel's checkbox, its order, icon and half kept", () => {
  const items = [{ id: "sessions", enabled: true, icon: "mods/kumi-side/icons/lucide/star.svg", half: "lower" }, { id: "ext-foo", enabled: true }, { id: "files", enabled: true }];
  const now = choices(["quota"], items), after = withTurns(now, [["sessions", false]]);
  assert.equal(after.mods, now.mods, "the other value isn't written");
  const find = id => after.panels.items.find(item => item.id === id);
  assert.deepEqual(find("sessions"), { ...items[0], enabled: false });
  assert.deepEqual(after.panels.items.map(({ id }) => id).filter(id => items.some(item => item.id === id)), ["sessions", "ext-foo", "files"]);
  assert.equal(withTurns(now, [["files", true]]), now, "already on");
});

test("the count, and Turn all on, which leaves Search's hidden button hidden", () => {
  assert.deepEqual(modCount(choices()), { on: FEATURES.length, total: FEATURES.length, chosen: false });
  // Editor off also waits Search, Editor links and Go to file.
  assert.deepEqual(modCount(choices(["editor"])), { on: FEATURES.length - 4, total: FEATURES.length, chosen: true });
  const all = withAllOn(choices(["editor", "quota"], [...NO_FILES, { id: "search", enabled: false }]));
  assert.equal(modCount(all).on, FEATURES.length);
  assert.equal(all.panels.items.find(({ id }) => id === "search").enabled, false);
});

const CATALOG = [{ name: "kumi-files" }, { name: "kumi-project-search" }, { name: "kumi-sessions" },
  { name: "foo", title: "Foo", eligible: true }, { name: "bar", eligible: true }];

test("the menu lists the panels with a button now, in the bar's order, externals too", () => {
  const items = [{ id: "ext-foo", enabled: true }, { id: "sessions", enabled: false }, { id: "ext-gone", enabled: true }];
  const lines = (mods, panels) => panelLines(panels, mods, CATALOG);
  const shown = lines(undefined, { v: 1, items });
  assert.deepEqual(shown.lines.map(({ title }) => title).sort(), ["Files", "Foo", "Search"], "GitLab and gone aren't installed");
  assert.equal(shown.total, 4, "Bar, never added, is one of the other installed mods");
  assert.deepEqual(lines({ v: 1, off: ["editor"] }, undefined).lines.map(({ id }) => id), ["files", "sessions"], "Search waits for Editor");
  const hidden = withPanelShown({ v: 1, items }, CATALOG, "ext-foo", false);
  assert.ok(!lines(undefined, hidden).lines.some(({ id }) => id === "ext-foo"));
});

test("the Panels dialog says what keeps a panel away, and nothing when its checkbox is enough", () => {
  const why = (id, now) => panelBlocked(id, modSwitches(now.mods, now.panels));
  assert.equal(why("search", choices(["editor"])), "Needs Editor");
  assert.equal(why("search", choices(["search"])), "Off in Mods");
  assert.equal(why("files", choices(["editor", "preview"], NO_FILES)), "Needs Editor or Preview");
  assert.equal(why("files", choices([], NO_FILES)), "");
  assert.equal(why("ext-foo", choices(["editor"])), "");
  assert.equal(why("gitlab", choices(["editor"])), "");
});
