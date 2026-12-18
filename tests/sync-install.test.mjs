import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  INSTALL, KUMI_THEMES, MANIFEST, blobId, ignoreRules, installedLayout, installProblems, isIgnored, layoutText, main,
  manifestText, modFiles, parseManifest, readSources, rootThemeProblem,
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
  write("keys.json", '{ "layout:herdr-kumi": { "alt-shift-k": "kumi-tabs.update-check" } }\n');
  const lines = [];
  const out = { log: line => lines.push(line), error: line => lines.push(line) };
  return {
    root,
    install: join(root, INSTALL),
    lines,
    write(path, text) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      write(path, text);
    },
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
    ...["layouts/herdr-kumi.json", "layouts/herdr-kumi-glass.json", "themes/kumi-dark.json", "themes/kumi-light.json", "VERSION",
      "keys.json", "manifest.txt"].map(path => `missing: ${INSTALL}/${path}`),
    `${INSTALL} is stale: run node scripts/sync-install.mjs`,
  ]);

  assert.equal(f.run(), 0);
  assert.deepEqual(files(f.install), ["VERSION", "keys.json", "layouts/herdr-kumi-glass.json", "layouts/herdr-kumi.json",
    "manifest.txt", "themes/kumi-dark.json", "themes/kumi-light.json"]);
  assert.equal(f.lines.at(-1), `wrote ${MANIFEST}`, "the manifest is written last");
  for (const path of ["themes/kumi-dark.json", "themes/kumi-light.json", "VERSION", "keys.json"]) {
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
    `stale: ${MANIFEST}`,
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
  assert.deepEqual(files(f.install), ["VERSION", "keys.json", "layouts/herdr-kumi-glass.json", "layouts/herdr-kumi.json",
    "manifest.txt", "themes/kumi-dark.json", "themes/kumi-light.json"]);
  assert.equal(f.run("--check"), 0);
});

const ID = /^[0-9a-f]{64}$/;

test("the manifest lists every mod file but itself, the ignored ones and other mods, and goes stale with them", t => {
  const f = fixture(t);
  f.write(".gitignore", "gpui-kit.d.ts\n");
  f.write("mods/kumi-tabs/main.js", "export default 1;\n");
  f.write("mods/kumi-tabs/gpui-kit.d.ts", "// Herdr's\n");
  f.write("mods/kumi-pane/integrations/hook.sh", "#!/bin/sh\n");
  chmodSync(join(f.root, "mods/kumi-pane/integrations/hook.sh"), 0o755);
  f.write("mods/other/main.js", "not Kumi's\n");
  assert.equal(f.run(), 0);
  const manifest = readFileSync(join(f.root, MANIFEST), "utf8");
  const listed = parseManifest(manifest);
  assert.deepEqual([...listed.keys()], [
    "mods/kumi-pane/integrations/hook.sh",
    ...["VERSION", "keys.json", "layouts/herdr-kumi-glass.json", "layouts/herdr-kumi.json", "themes/kumi-dark.json",
      "themes/kumi-light.json"].map(path => `${INSTALL}/${path}`),
    "mods/kumi-tabs/main.js",
  ]);
  assert.deepEqual(listed.get("mods/kumi-pane/integrations/hook.sh"), { mode: "100755", id: blobId(Buffer.from("#!/bin/sh\n")) });
  assert.deepEqual(listed.get(`${INSTALL}/keys.json`), { mode: "100644", id: blobId(readFileSync(join(f.root, "keys.json"))) });
  assert.equal(manifestText(listed), manifest);

  f.write("mods/kumi-tabs/main.js", "export default 2;\n");
  assert.equal(f.run("--check"), 1);
  assert.deepEqual(f.lines, [`stale: ${MANIFEST}`, `${INSTALL} is stale: run node scripts/sync-install.mjs`]);
  f.write("keys.json", "{}\n");
  assert.equal(f.run("--check"), 1);
  assert.deepEqual(f.lines.slice(0, 2), [`stale: ${INSTALL}/keys.json`, `stale: ${MANIFEST}`]);
  assert.equal(f.run(), 0);
  assert.deepEqual(f.lines, [`wrote ${INSTALL}/keys.json`, `wrote ${MANIFEST}`]);
  assert.equal(f.run("--check"), 0);

  // install/ holds data: an executable there is rewritten as a plain file, as the manifest records it.
  chmodSync(join(f.install, "VERSION"), 0o755);
  assert.equal(f.run("--check"), 1);
  assert.equal(f.lines[0], `stale: ${INSTALL}/VERSION`);
  assert.equal(f.run(), 0);
  assert.equal(lstatSync(join(f.install, "VERSION")).mode & 0o111, 0);
  assert.equal(f.run("--check"), 0);
});

test("a link or a nested .gitignore under a mod stops the sync and the check", t => {
  const f = fixture(t);
  f.write("mods/kumi-tabs/main.js", "export default 1;\n");
  symlinkSync("main.js", join(f.root, "mods/kumi-tabs/alias.js"));
  assert.equal(f.run(), 1);
  assert.deepEqual(f.lines, ["mods/kumi-tabs/alias.js: a symbolic link; the manifest records regular files only"]);
  assert.equal(existsSync(f.install), false);
  assert.equal(f.run("--check"), 1);
  assert.match(f.lines.join("\n"), /alias\.js: a symbolic link/);
  rmSync(join(f.root, "mods/kumi-tabs/alias.js"));
  f.write("mods/kumi-tabs/.gitignore", "*.log\n");
  assert.equal(f.run(), 1);
  assert.match(f.lines.join("\n"), /^mods\/kumi-tabs\/\.gitignore: only the root \.gitignore is read/);
});

test(".gitignore patterns follow git's rules", () => {
  const ignored = (text, path, isDir = false) => isIgnored(ignoreRules(text), path, isDir);
  assert.equal(ignored("gpui-kit.d.ts\n", "mods/kumi-tabs/gpui-kit.d.ts"), true, "a name matches at any depth");
  assert.equal(ignored("gpui-kit.d.ts\n", "mods/kumi-tabs/gpui-kit.d.tsx"), false);
  assert.equal(ignored("docs/prototypes\n", "mods/docs/prototypes", true), false, "a slash ties a pattern to the root");
  assert.equal(ignored("/mods/kumi-x\n", "mods/kumi-x", true), true);
  assert.equal(ignored("*.js\n", "mods/kumi-x/main.js"), true);
  assert.equal(ignored("mods/*.js\n", "mods/kumi-x/main.js"), false, "`*` stays in one folder");
  assert.equal(ignored("mods/**/main.js\n", "mods/main.js"), true);
  assert.equal(ignored("mods/**/main.js\n", "mods/kumi-x/a/main.js"), true);
  assert.equal(ignored("**/cache\n", "mods/kumi-x/cache", true), true);
  assert.equal(ignored("mods/**\n", "mods/kumi-x", true), true);
  assert.equal(ignored("cache/\n", "mods/kumi-x/cache", false), false, "a trailing slash matches folders only");
  assert.equal(ignored("cache/\n", "mods/kumi-x/cache", true), true);
  assert.equal(ignored("*.sw[op]\n", "mods/kumi-x/.main.js.swp"), true);
  assert.equal(ignored("*.sw[!op]\n", "mods/kumi-x/.main.js.swp"), false);
  assert.equal(ignored("?.js\n", "mods/kumi-x/a.js"), true);
  assert.equal(ignored("*.d.ts\n!keep.d.ts\n", "mods/kumi-x/keep.d.ts"), false, "the last match wins");
  assert.equal(ignored("# a comment\n\\#x\n", "mods/#x"), true);
  assert.equal(ignored("a.js  \n", "mods/a.js"), true, "trailing spaces are cut");
  assert.equal(ignored("a.js\\ \n", "mods/a.js "), true, "unless escaped");
  assert.equal(ignored("a.js\r\n", "mods/a.js"), true);
  assert.throws(() => ignoreRules("[[:alpha:]].js\n"), /not supported/);
  assert.throws(() => ignoreRules("[ab.js\n"), /never closed/);

  const f = mkdtempSync(join(tmpdir(), "kumi ignore "));
  try {
    for (const path of ["mods/kumi-x/keep.js", "mods/kumi-x/cache/a.js", "mods/kumi-x/b.log"]) {
      mkdirSync(dirname(join(f, path)), { recursive: true });
      writeFileSync(join(f, path), path);
    }
    writeFileSync(join(f, ".gitignore"), "cache/\n*.log\n!cache/a.js\n");
    assert.deepEqual([...modFiles(f).keys()], ["mods/kumi-x/keep.js"], "an ignored folder's files stay out");
  } finally {
    rmSync(f, { recursive: true, force: true });
  }
});

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

test("the manifest is what `git ls-files -s` says of a SHA-256 repository, the stage left out", t => {
  const f = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: f.root, env: GIT_ENV, encoding: "utf8" });
  try {
    git("init", "-q", "--object-format=sha256");
  } catch (e) {
    t.skip(`no git with SHA-256 repositories: ${e.message}`);
    return;
  }
  f.write(".gitignore", "gpui-kit.d.ts\n");
  // Byte order, as git's index: '-' < '/' < 'A' < 'a'.
  for (const path of ["mods/kumi-a/Z.js", "mods/kumi-a/a.js", "mods/kumi-a-b/x.js", "mods/kumi-a/sub dir/é.txt",
    "mods/kumi-a/gpui-kit.d.ts", "mods/kumi-tabs/main.js", "mods/other/x.js"]) f.write(path, `${path}\n`);
  writeFileSync(join(f.root, "mods/kumi-a/font.bin"), Buffer.from([0, 1, 2, 255, 0, 10, 13]));
  writeFileSync(join(f.root, "mods/kumi-a/empty"), "");
  f.write("mods/kumi-a/run.sh", "#!/bin/sh\nexit 0\n");
  chmodSync(join(f.root, "mods/kumi-a/run.sh"), 0o744);
  assert.equal(f.run(), 0);
  git("add", "-A");
  const indexed = git("-c", "core.quotePath=false", "ls-files", "-s", "--", "mods/kumi-*", `:!:${MANIFEST}`)
    .replace(/^(\d{6}) ([0-9a-f]+) [0-3]\t/gm, "$1 $2 ");
  assert.equal(readFileSync(join(f.root, MANIFEST), "utf8"), indexed);
  assert.match(indexed, /^100755 [0-9a-f]{64} mods\/kumi-a\/run\.sh$/m);
  for (const line of indexed.trim().split("\n")) assert.match(line.split(" ")[1], ID);
});

test("a malformed manifest is refused", () => {
  const id = "a".repeat(64);
  assert.deepEqual(parseManifest(""), new Map());
  assert.deepEqual([...parseManifest(`100644 ${id} mods/kumi-a/a b.js\n`)], [["mods/kumi-a/a b.js", { mode: "100644", id }]]);
  assert.throws(() => parseManifest(`100644 ${id} a`), /no newline/);
  assert.throws(() => parseManifest(`100664 ${id} a\n`), /:1: not/);
  assert.throws(() => parseManifest(`100644 ${id.slice(1)} a\n`), /:1: not/);
  assert.throws(() => parseManifest(`100644 ${id} a\n100755 ${id} a\n`), /:2: a is listed twice/);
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
