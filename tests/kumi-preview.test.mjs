import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { OPEN, MOVED, OPEN_V2, OPENING, FLOAT, floatSpec, openCommand, madePane } from "../mods/kumi-files/open-file.js";
import { remember, keepShown, selectedText, forgetOnRedraw } from "../mods/kumi-preview/selection.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const mods = join(root, "mods");

test("kumi-files and kumi-preview keep identical copies of open-file.js and paths.js", () => {
  for (const file of ["open-file.js", "paths.js"]) {
    assert.equal(readFileSync(join(mods, "kumi-files", file), "utf8"), readFileSync(join(mods, "kumi-preview", file), "utf8"), file);
  }
});

test("the preview's shared keys, window and panes carry kumi-preview's name, never roundup-preview's", () => {
  assert.deepEqual([OPEN, MOVED, OPEN_V2, OPENING, FLOAT],
    ["kumi-preview.open.v3", "kumi-preview.moved.v2", "kumi-preview.open.v2", "kumi-preview.opening", "kumi-preview.float"]);
  const spec = floatSpec({ file: "/tmp/a.md", token: "t" });
  assert.equal(spec.kind, "window");
  assert.equal(spec.key, "kumi-preview");
  assert.equal(spec.mod, "kumi-preview");
  assert.equal(openCommand({ file: "/tmp/a.md" })[1].mod, "kumi-preview");
  assert.equal(openCommand({ file: "/tmp/a.md", mode: "split-right" })[1].mod, "kumi-preview");
  const opening = { t: { since: 1, until: null } };
  assert.deepEqual(madePane(opening, "t", new Set(), [{ pane: "p1", mod: "roundup-preview" }, { pane: "p2", mod: "kumi-preview" }]), { pane: "p2" });
});

test("kumi-preview's code names itself: no roundup-preview string, asset path or overlay left", () => {
  const files = readdirSync(join(mods, "kumi-preview"), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".js") || f.endsWith(".json"));
  for (const file of files) {
    const code = readFileSync(join(mods, "kumi-preview", file), "utf8").split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line)).join("\n");
    if (file === "mod.json") continue; // cloned_from names the origin
    assert.doesNotMatch(code, /roundup-(preview|files)/, file);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(mods, "kumi-preview", "mod.json"), "utf8")).cloned_from, { name: "roundup-preview", version: "0.12.0" });
});

test("the Copy button's icon ships in kumi-preview's folder: a gallery copy has no kumi/icons", () => {
  assert.doesNotMatch(readFileSync(join(mods, "kumi-preview", "preview.js"), "utf8"), /kumi\/icons/);
  assert.equal(readFileSync(join(mods, "kumi-preview", "copy.svg"), "utf8"),
    readFileSync(join(mods, "kumi-side", "icons", "lucide", "copy.svg"), "utf8"), "Lucide's copy icon, as vendored");
});

test("the floating window copies each Markdown view's reported selection, in document order", () => {
  const selected = new Map();
  remember(selected, "v-2", { text: "second" });
  remember(selected, "v-0", { text: "first" });
  remember(selected, "v-1", { text: "" }); // whitespace reports as null, an empty text the same
  assert.equal(selectedText(selected, ["v-0", "v-1", "v-2"]), "first\n\nsecond");
  remember(selected, "v-2", null);
  assert.equal(selectedText(selected, ["v-0", "v-1", "v-2"]), "first");
  assert.equal(selectedText(new Map(), ["v-0"]), null);
});

test("a selection in a view no longer drawn (a jump to a heading) is not copied", () => {
  const selected = new Map([["v-0", "gone"], ["v-3", "kept"]]);
  keepShown(selected, ["v-3", "v-4"]);
  assert.deepEqual([...selected.keys()], ["v-3"]);
  assert.equal(selectedText(selected, ["v-3", "v-4"]), "kept");
});

test("a jump to a heading or a round trip through Raw forgets the reported selections", () => {
  const state = { raw: false, from: null, selected: new Map() };
  forgetOnRedraw(state);
  remember(state.selected, "v-0", { text: "kept" });
  forgetOnRedraw(state);
  assert.equal(state.selected.get("v-0"), "kept");
  state.from = "usage";
  forgetOnRedraw(state);
  assert.equal(state.selected.size, 0);
  remember(state.selected, "v-3", { text: "again" });
  state.raw = true;
  forgetOnRedraw(state);
  state.raw = false;
  forgetOnRedraw(state);
  assert.equal(state.selected.size, 0);
});
