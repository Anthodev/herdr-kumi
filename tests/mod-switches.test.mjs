import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { FEATURES, featureOf, modLive, modSwitches, MOD_SWITCHES_KEY, withModSwitch } from "../lib/mod-switches.js";
import { PANEL_SETTINGS_KEY } from "../lib/panel-settings.js";

const ids = list => list.map(({ id }) => id);
const off = (...list) => ({ v: 1, off: list });
const panels = items => ({ v: 1, items });
const CORE = ["kumi-side", "kumi-tabs", "kumi-spaces", "kumi-pane", "kumi-hide-names", "kumi-new"];

test("every mod of the repo is a feature's or a core one", () => {
  const shipped = readdirSync(new URL("../mods", import.meta.url)).filter(name => name.startsWith("kumi-")).sort();
  assert.deepEqual([...FEATURES.flatMap(({ mods }) => mods), ...CORE].sort(), shipped);
});

test("everything is on by default, and with a value that isn't ours", () => {
  for (const raw of [undefined, null, 3, "x", [], { v: 2, off: ["editor"] }, { v: 1, off: "editor" }, off("nope", 4)]) {
    const mods = modSwitches(raw, raw);
    assert.ok(FEATURES.every(({ id }) => mods.live(id)), JSON.stringify(raw));
  }
});

test("a feature without what it needs is off, its own choice kept", () => {
  const mods = modSwitches(off("editor"), undefined);
  assert.equal(mods.live("search"), false);
  assert.equal(mods.isOff("search"), false);
  assert.deepEqual(ids(mods.missing("search")), ["editor"]);
  assert.equal(mods.live("files"), true, "Preview is enough for Files");
  assert.deepEqual(ids(modSwitches(off("editor", "preview"), undefined).missing("files")), ["editor", "preview"]);
});

test("what falls with a feature, what comes back with it", () => {
  const on = modSwitches(undefined, undefined);
  assert.deepEqual(ids(on.falls("editor")), ["search", "links", "gotofile"]);
  assert.deepEqual(on.falls("preview"), []);
  assert.deepEqual(on.falls("quota"), []);
  assert.deepEqual(ids(modSwitches(off("links"), undefined).falls("editor")), ["search", "gotofile"]);
  assert.deepEqual(ids(modSwitches(off("editor"), undefined).falls("preview")), ["files"]);
  assert.deepEqual(modSwitches(off("editor"), undefined).falls("editor"), []);
  assert.deepEqual(ids(modSwitches(off("editor", "links"), undefined).neededBy("editor")), ["search", "gotofile"]);
  assert.deepEqual(ids(modSwitches(off("editor", "preview"), undefined).neededBy("editor")), ["files", "search", "links", "gotofile"]);
});

test("Files and Sessions follow their panel's checkbox only", () => {
  const hidden = panels([{ id: "files", enabled: false }, { id: "files", enabled: true }, { id: "sessions" }, { id: "search", enabled: false }]);
  const mods = modSwitches(off("sessions"), hidden);
  assert.equal(mods.live("files"), false);
  assert.equal(mods.live("sessions"), true);
  assert.equal(mods.live("search"), true, "a hidden Search button keeps the shortcut");
  assert.deepEqual(withModSwitch(off("quota"), "files", false), off("quota"));
});

test("a saved Notes switch from before is no feature and switches nothing", () => {
  assert.equal(featureOf("notes"), null);
  assert.ok(!FEATURES.some(({ id, mods }) => id === "notes" || mods.includes("kumi-notes")));
  const mods = modSwitches(off("notes"), panels([{ id: "notes", enabled: false }]));
  assert.equal(mods.isOff("notes"), false);
  assert.equal(mods.live("notes"), true, "an id that isn't a feature is always on");
  assert.ok(FEATURES.every(({ id }) => mods.live(id)));
});

test("withModSwitch writes ids once, in the list's order, and keeps those of a newer Kumi", () => {
  assert.deepEqual(withModSwitch(undefined, "toast", false), off("toast"));
  assert.deepEqual(withModSwitch(off("toast", "future", 4, "toast", "future"), "quota", false), off("quota", "toast", "future"));
  assert.deepEqual(withModSwitch(off("quota", "toast"), "toast", true), off("quota"));
});

test("modLive reads the two shared keys", () => {
  const state = { [MOD_SWITCHES_KEY]: off("editor"), [PANEL_SETTINGS_KEY]: panels([{ id: "sessions", enabled: false }]) };
  const shared = key => state[key];
  assert.deepEqual(["editor", "search", "sessions", "files"].map(id => modLive(shared, id)), [false, false, false, true]);
  assert.equal(modLive(shared, "kumi-side"), true);
  assert.equal(featureOf("kumi-side"), null);
});
