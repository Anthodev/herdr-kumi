// lib/words.js: a Japanese word is the translation of the label beside it. One table says so; a
// word written anywhere else, or one without its drawing, fails here.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { BRAND, WORDS, wordFile, wordFor } from "../lib/words.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const JAPANESE = /[぀-ヿ一-鿿]/;

test("a label finds its word whatever its case; an acronym, a proper noun or an unknown one has none", () => {
  assert.equal(wordFor("Needs you"), "要応答");
  assert.equal(wordFor(" SPACES "), "空間");
  for (const label of ["CPU", "RAM", "Disk", "Temp", "GPU", "Power", "Git line", "Catppuccin", "Sidebar button", "", null, undefined, "constructor", "__proto__"]) {
    assert.equal(wordFor(label), "", String(label));
  }
  assert.ok(Object.keys(WORDS).every(label => label === label.toLowerCase()), "labels are looked up in lower case");
});

test("every word has its drawing in kumi-side, and every drawing its word", () => {
  const files = new Set([BRAND, ...Object.values(WORDS)].map(wordFile));
  assert.deepEqual([...files].filter(file => !existsSync(`${root}/${file}`)), [], "run uv run scripts/kanji.py");
  assert.deepEqual(readdirSync(`${root}/mods/kumi-side/kanji`).filter(name => name !== "LICENSE" && !files.has(`mods/kumi-side/kanji/${name}`)), []);
});

test("no mod writes a Japanese word: it names a label, and words.js translates it", () => {
  const mods = readdirSync(`${root}/mods`).filter(name => name.startsWith("kumi-"));
  const found = mods.flatMap(mod => readdirSync(`${root}/mods/${mod}`, { recursive: true })
    .map(String).filter(file => /\.m?js$/.test(file) && !/(^|\/)(words\.js|install\/|icons\/)/.test(file))
    .filter(file => JAPANESE.test(readFileSync(`${root}/mods/${mod}/${file}`, "utf8"))).map(file => `${mod}/${file}`));
  assert.deepEqual(found, []);
});
