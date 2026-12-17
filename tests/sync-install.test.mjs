import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  INSTALL, KUMI_THEMES, installedLayout, installProblems, layoutText, main, readSources, rootThemeProblem,
} from "../scripts/sync-install.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const builtinPair = { light: "paper", dark: "graphite" };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "kumi sync-install "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["layouts", "themes", "mods/kumi-tabs"]) mkdirSync(join(root, dir), { recursive: true });
  const write = (path, text) => writeFileSync(join(root, path), text);
  write("layouts/herdr-kumi.json", layoutText({ id: "root", type: "row", title: "kumi", theme: builtinPair, children: [] }));
  write("layouts/herdr-kumi-glass.json", layoutText({ id: "root", title: "kumi Glass", theme: builtinPair, window_blur: true }));
  write("themes/kumi-dark.json", '{ "background": "#09090b" }\n');
  write("themes/kumi-light.json", '{ "background": "#fafafa" }\n');
  write("VERSION", "9.9.9\n");
  const lines = [];
  const out = { log: line => lines.push(line), error: line => lines.push(line) };
  return {
    root,
    install: join(root, INSTALL),
    lines,
    write,
    run(...argv) {
      lines.length = 0;
      return main(argv, root, out);
    },
  };
}

const files = dir => readdirSync(dir, { recursive: true }).filter(path => !lstatSync(join(dir, path)).isDirectory()).sort();

test("each installed base names its layout's Kumi themes and keeps the rest of the root layout", () => {
  for (const [name, theme] of Object.entries(KUMI_THEMES)) {
    const text = readFileSync(join(repo, "layouts", `${name}.json`), "utf8");
    const base = installedLayout(JSON.parse(text), theme);
    const [rootLayout, installed] = [JSON.parse(text), JSON.parse(base)];
    assert.deepEqual(installed.theme, theme, name);
    assert.deepEqual(Object.keys(installed), Object.keys(rootLayout), `${name}: the theme keeps its place`);
    delete rootLayout.theme;
    delete installed.theme;
    assert.deepEqual(installed, rootLayout, name);
    const rootLines = layoutText(JSON.parse(text)).split("\n");
    const changed = base.split("\n").filter((line, i) => line !== rootLines[i]).map(line => line.trim());
    assert.deepEqual(changed, [`"light": "${theme.light}",`, `"dark": "${theme.dark}"`], `${name}: only the theme differs`);
  }
  const layout = { id: "root", theme: "ink", children: [] };
  assert.equal(installedLayout(layout, KUMI_THEMES["herdr-kumi"]),
    '{\n  "id": "root",\n  "theme": {\n    "light": "kumi-light",\n    "dark": "kumi-dark"\n  },\n  "children": []\n}\n');
  assert.equal(layout.theme, "ink", "the root layout is left as is");
});

test("the root layouts name only Herdr's built-in themes, which a gallery copy needs", () => {
  for (const name of Object.keys(KUMI_THEMES)) {
    const layout = JSON.parse(readFileSync(join(repo, "layouts", `${name}.json`), "utf8"));
    assert.equal(rootThemeProblem(layout), null, name);
  }
  for (const theme of ["ink", { light: "paper", dark: "moss" }]) assert.equal(rootThemeProblem({ theme }), null);
  assert.match(rootThemeProblem({ theme: KUMI_THEMES["herdr-kumi"] }), /names kumi-light, kumi-dark, not one of Herdr's built-ins/);
  assert.match(rootThemeProblem({ theme: { light: "paper", dark: "kumi-glass-dark" } }), /names kumi-glass-dark,/);
  assert.match(rootThemeProblem({ theme: "catppuccin-mocha" }), /names catppuccin-mocha,/);
  assert.match(rootThemeProblem({ theme: { light: "paper", dark: 3 } }), /names 3,/);
  for (const layout of [{}, { theme: {} }, { theme: null }, null]) assert.match(rootThemeProblem(layout), /^no root theme/);
});

test("every theme an installed base names is one install/ carries", () => {
  const themes = Object.keys(readSources(repo).themes);
  for (const theme of Object.values(KUMI_THEMES)) {
    for (const name of [theme.light, theme.dark]) assert.ok(themes.includes(`${name}.json`), name);
  }
});

test("--check names each missing, stale and unknown file, and a sync leaves exactly the generated ones", t => {
  const f = fixture(t);
  assert.equal(f.run("--check"), 1);
  assert.deepEqual(f.lines, [
    ...["layouts/herdr-kumi.json", "layouts/herdr-kumi-glass.json", "themes/kumi-dark.json", "themes/kumi-light.json", "VERSION"]
      .map(path => `missing: ${INSTALL}/${path}`),
    `${INSTALL} is stale: run node scripts/sync-install.mjs`,
  ]);

  assert.equal(f.run(), 0);
  assert.deepEqual(files(f.install), ["VERSION", "layouts/herdr-kumi-glass.json", "layouts/herdr-kumi.json",
    "themes/kumi-dark.json", "themes/kumi-light.json"]);
  for (const path of ["themes/kumi-dark.json", "themes/kumi-light.json", "VERSION"]) {
    assert.deepEqual(readFileSync(join(f.install, path)), readFileSync(join(f.root, path)), path);
  }
  assert.deepEqual(JSON.parse(readFileSync(join(f.install, "layouts/herdr-kumi-glass.json"), "utf8")),
    { id: "root", title: "kumi Glass", theme: KUMI_THEMES["herdr-kumi-glass"], window_blur: true });
  assert.equal(f.run("--check"), 0);
  assert.deepEqual(f.lines, [`${INSTALL}: up to date`]);
  assert.equal(f.run(), 0);
  assert.deepEqual(f.lines, [`${INSTALL}: up to date`]);

  f.write(`${INSTALL}/themes/kumi-dark.json`, "edited");
  f.write("themes/kumi-light.json", '{ "background": "#ffffff" }\n');
  rmSync(join(f.install, "VERSION"));
  f.write(`${INSTALL}/themes/old.json`, "{}");
  mkdirSync(join(f.install, "extra", "deep"), { recursive: true });
  f.write(`${INSTALL}/extra/deep/notes.txt`, "x");
  // A link where a base belongs: a gallery copy may not keep it, and a sync must not write through it.
  rmSync(join(f.install, "layouts/herdr-kumi.json"));
  symlinkSync(join(f.root, "layouts/herdr-kumi.json"), join(f.install, "layouts/herdr-kumi.json"));
  const rootLayout = readFileSync(join(f.root, "layouts/herdr-kumi.json"), "utf8");

  assert.deepEqual(installProblems(f.root), [
    `stale: ${INSTALL}/layouts/herdr-kumi.json`,
    `stale: ${INSTALL}/themes/kumi-dark.json`,
    `stale: ${INSTALL}/themes/kumi-light.json`,
    `missing: ${INSTALL}/VERSION`,
    `stale: ${INSTALL}/extra/deep/notes.txt (not generated)`,
    `stale: ${INSTALL}/themes/old.json (not generated)`,
  ]);
  assert.equal(f.run("--check"), 1);
  assert.equal(f.lines.at(-1), `${INSTALL} is stale: run node scripts/sync-install.mjs`);

  assert.equal(f.run(), 0);
  assert.equal(readFileSync(join(f.root, "layouts/herdr-kumi.json"), "utf8"), rootLayout);
  assert.ok(lstatSync(join(f.install, "layouts/herdr-kumi.json")).isFile());
  assert.deepEqual(JSON.parse(readFileSync(join(f.install, "layouts/herdr-kumi.json"), "utf8")).theme, KUMI_THEMES["herdr-kumi"]);
  assert.equal(existsSync(join(f.install, "extra")), false);
  assert.deepEqual(files(f.install), ["VERSION", "layouts/herdr-kumi-glass.json", "layouts/herdr-kumi.json",
    "themes/kumi-dark.json", "themes/kumi-light.json"]);
  assert.equal(f.run("--check"), 0);
});

test("a root layout naming Kumi's themes fails the check and the sync, which still writes its base", t => {
  const f = fixture(t);
  f.write("layouts/herdr-kumi.json", layoutText({ id: "root", theme: KUMI_THEMES["herdr-kumi"] }));
  assert.equal(f.run(), 1);
  assert.match(f.lines.join("\n"), /^layouts\/herdr-kumi\.json: its root theme names kumi-light, kumi-dark, not one of/m);
  assert.deepEqual(JSON.parse(readFileSync(join(f.install, "layouts/herdr-kumi.json"), "utf8")).theme, KUMI_THEMES["herdr-kumi"]);
  assert.equal(f.run("--check"), 1);
  assert.equal(f.lines.length, 1);
  assert.match(f.lines[0], /^layouts\/herdr-kumi\.json: its root theme names kumi-light, kumi-dark,/);
});

test("bad input is refused before anything is written", t => {
  const f = fixture(t);
  assert.equal(f.run("--force"), 2);
  assert.deepEqual(f.lines, ["usage: node scripts/sync-install.mjs [--check]"]);
  f.write("layouts/herdr-kumi-glass.json", "{ not json");
  assert.equal(f.run(), 1);
  assert.match(f.lines.join("\n"), /^layouts\/herdr-kumi-glass\.json: /);
  assert.equal(existsSync(f.install), false);

  const g = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), "kumi outside "));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, g.install);
  assert.equal(g.run("--check"), 1);
  assert.ok(g.lines.includes(`stale: ${INSTALL} (not a directory)`));
  assert.equal(g.run(), 1);
  assert.match(g.lines.join("\n"), /not a directory; remove it, then run again/);
  assert.deepEqual(readdirSync(outside), []);

  const h = fixture(t);
  mkdirSync(h.install);
  symlinkSync(join(h.root, "themes"), join(h.install, "themes"));
  assert.ok(installProblems(h.root).includes(`stale: ${INSTALL}/themes (not generated)`));
  assert.equal(h.run(), 0);
  assert.ok(lstatSync(join(h.install, "themes")).isDirectory());
  assert.deepEqual(readdirSync(join(h.root, "themes")).sort(), ["kumi-dark.json", "kumi-light.json"]);
  assert.equal(h.run("--check"), 0);
});
