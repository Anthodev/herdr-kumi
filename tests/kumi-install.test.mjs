import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { bootstrap, kumiMods, missingModsNotice, matchesBase } from "../mods/kumi-tabs/install.js";
import { LayoutWriteConflict, reconcile } from "../mods/kumi-tabs/panel-layout.js";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const home = "/home/me/.config/herdr-app";
const kumi = "herdr-kumi";
const glass = "herdr-kumi-glass";
const date = "2026-12-17";
const install = `${home}/mods/kumi-tabs/install`;
const layout = v => `${home}/layouts/${v}.json`;
const marker = v => `${home}/kumi/managed/${v}.json`;
const last = v => `${home}/kumi/managed/${v}.last.json`;
const pending = v => `${home}/kumi/managed/${v}.pending.json`;
const ownBase = v => `${install}/layouts/${v}.json`;
const theme = name => `${home}/themes/${name}.json`;
const record = `${home}/kumi/managed/themes.json`;
const BUILTIN = { light: "paper", dark: "graphite" };
const KUMI = { light: "kumi-light", dark: "kumi-dark" };
const GLASS = { light: "kumi-glass-light", dark: "kumi-glass-dark" };
const PRESETS = ["paper", "graphite"];
const ALL_THEMES = [...PRESETS, "kumi-light", "kumi-dark", "kumi-glass-light", "kumi-glass-dark"];
const MODS = ["kumi-files", "kumi-tabs", "kumi-editor-links", "kumi-pane-menu", "kumi-toast-names"];

function tree(themePair, opacity = 0.8) {
  return {
    id: "root", type: "row", custom: { opacity },
    children: [
      { id: "side", type: "column", children: [{
        id: "panel-body", type: "stack", active: "files",
        children: [{ id: "files", type: "block", content: { mod: "kumi-files", props: { x: 1 } } }],
      }] },
      { id: "tabs", type: "block", content: { mod: "kumi-tabs" } },
      { id: "stats", type: "block", hidden: true, content: { mod: "machine-stats" } },
    ],
    theme: themePair,
    terminal_menu: "kumi-pane-menu",
    link_handlers: ["kumi-editor-links"],
    toast: "kumi-toast-names",
  };
}

const text = value => `${JSON.stringify(value, null, 2)}\n`;
const kumiBase = text(tree(KUMI));
const glassBase = text(tree(GLASS, 0.5));
const galleryCopy = text(tree(BUILTIN));
const themeText = name => text({ name, colors: { accent: "#8c6814" } });
const markerV2 = (v, source = null) => `${JSON.stringify({
  v: 2, layout: `layouts/${v}.json`, base: `mods/kumi-tabs/install/layouts/${v}.json`, source,
})}\n`;

/** A gallery copy: layouts/herdr-kumi.json (built-in themes) and the mods; no themes/, no kumi/. */
function gallery({ glassLayout = false, mods = MODS } = {}) {
  const files = new Map([
    [layout(kumi), galleryCopy],
    [ownBase(kumi), kumiBase],
    [ownBase(glass), glassBase],
    [`${install}/VERSION`, "1.3.0\n"],
  ]);
  for (const name of ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light", "catppuccin-mocha"]) {
    files.set(`${install}/themes/${name}.json`, themeText(name));
  }
  if (glassLayout) files.set(layout(glass), text(tree(BUILTIN, 0.5)));
  for (const name of mods) {
    files.set(`${home}/mods/${name}/mod.json`, '{"place":"none"}');
    files.set(`${home}/mods/${name}/main.js`, "export default class {}");
  }
  return makeFs(files);
}

function makeFs(files) {
  const dirs = new Set();
  const writes = [];
  const exists = dir => dirs.has(dir) || [...files.keys()].some(path => path.startsWith(`${dir}/`));
  const ioFor = (Conflict = LayoutWriteConflict) => ({
    readDir: async dir => {
      if (!exists(dir)) throw new Error(`ENOENT: ${dir}`);
      const names = [...files.keys(), ...dirs].filter(path => path.startsWith(`${dir}/`))
        .map(path => path.slice(dir.length + 1).split("/")[0]);
      return [...new Set(names)];
    },
    readText: async path => files.get(path) ?? null,
    mkdir: async path => {
      for (let dir = path; dir.length > 1; dir = dir.slice(0, dir.lastIndexOf("/"))) dirs.add(dir);
    },
    writeText: async (path, value, expected) => {
      if (!exists(path.slice(0, path.lastIndexOf("/")))) throw new Error("File needs a parent directory");
      if ((files.get(path) ?? null) !== expected) throw new Conflict("The file changed outside Herdr");
      writes.push(path);
      files.set(path, value);
    },
  });
  return { files, writes, io: ioFor(), ioFor };
}

const boot = (f, themeNames = ALL_THEMES, options = {}) =>
  bootstrap(f.io, { appHome: home, themeNames, date, ...options });
const sync = (f, themeNames = ALL_THEMES) =>
  reconcile(f.io, { appHome: home, settingsRaw: null, themeNames });
const byVariant = report => Object.fromEntries(report.variants.map(({ variant, status }) => [variant, status]));
const statuses = results => Object.fromEntries(results.map(({ variant, status }) => [variant, status]));

test("a fresh gallery copy gets its themes, waits for themes() to list them, then adopts and creates", async () => {
  const f = gallery();
  const first = await boot(f, PRESETS);
  assert.deepEqual(first.themes, ["catppuccin-mocha", "kumi-dark", "kumi-glass-dark", "kumi-glass-light", "kumi-light"]);
  assert.deepEqual(byVariant(first), { [kumi]: "waiting", [glass]: "waiting" });
  assert.equal(first.retry, true);
  assert.equal(f.files.get(theme("kumi-dark")), themeText("kumi-dark"));
  assert.equal(JSON.parse(f.files.get(record)).themes["kumi-light"], themeText("kumi-light"));
  // The theme gate: no layout, marker or last copy before the themes show.
  assert.equal(f.writes.some(path => path.includes("/layouts/") || path.includes(".last.") || path.endsWith(`${kumi}.json`)), false);
  assert.equal(f.files.get(layout(kumi)), galleryCopy);
  assert.deepEqual(statuses(await sync(f, PRESETS)), { [kumi]: "unmanaged", [glass]: "unmanaged" });

  const second = await boot(f);
  assert.deepEqual(second.themes, []);
  assert.deepEqual(byVariant(second), { [kumi]: "adopted", [glass]: "created" });
  assert.equal(second.retry, false);
  assert.equal(f.files.get(marker(kumi)), markerV2(kumi));
  assert.equal(f.files.get(marker(glass)), markerV2(glass));
  assert.equal(f.files.get(last(kumi)), galleryCopy);
  assert.equal(f.files.get(layout(glass)), glassBase);
  assert.equal(f.files.get(last(glass)), glassBase);

  // reconcile() then writes herdr-kumi from its base: the Kumi themes apply live.
  assert.deepEqual(statuses(await sync(f)), { [kumi]: "written", [glass]: "unchanged" });
  assert.equal(f.files.get(layout(kumi)), kumiBase);
  assert.equal(f.files.get(last(kumi)), kumiBase);

  f.writes.length = 0;
  assert.deepEqual(byVariant(await boot(f)), { [kumi]: "managed", [glass]: "managed" });
  assert.deepEqual(statuses(await sync(f)), { [kumi]: "unchanged", [glass]: "unchanged" });
  assert.deepEqual(f.writes, []);
});

test("a gallery copy that already holds the Glass layout adopts it too", async () => {
  const f = gallery({ glassLayout: true });
  assert.deepEqual(byVariant(await boot(f)), { [kumi]: "adopted", [glass]: "adopted" });
  assert.deepEqual(statuses(await sync(f)), { [kumi]: "written", [glass]: "written" });
  assert.equal(f.files.get(layout(glass)), glassBase);
});

test("a variant is gated on its own themes only", async () => {
  const f = gallery();
  const report = await boot(f, [...PRESETS, "kumi-light", "kumi-dark"]);
  assert.deepEqual(byVariant(report), { [kumi]: "adopted", [glass]: "waiting" });
  assert.equal(f.files.has(layout(glass)), false);
  assert.equal(report.retry, true);
});

test("themes linked by link.sh or edited by the user stay; Kumi's own unedited ones follow updates", async () => {
  const f = gallery();
  f.files.set(theme("kumi-dark"), "linked checkout copy\n");
  await boot(f);
  assert.equal(f.files.get(theme("kumi-dark")), "linked checkout copy\n");
  assert.equal(JSON.parse(f.files.get(record)).themes["kumi-dark"], undefined);

  f.files.set(theme("kumi-light"), "edited by hand\n");
  for (const name of ["kumi-light", "kumi-glass-dark", "kumi-dark"]) {
    f.files.set(`${install}/themes/${name}.json`, themeText(`${name} v2`));
  }
  f.writes.length = 0;
  const report = await boot(f);
  assert.deepEqual(report.themes, ["kumi-glass-dark"]);
  assert.equal(f.files.get(theme("kumi-light")), "edited by hand\n");
  assert.equal(f.files.get(theme("kumi-dark")), "linked checkout copy\n");
  assert.equal(f.files.get(theme("kumi-glass-dark")), themeText("kumi-glass-dark v2"));
  assert.equal(JSON.parse(f.files.get(record)).themes["kumi-glass-dark"], themeText("kumi-glass-dark v2"));
  assert.deepEqual(f.writes.filter(path => path.startsWith(`${home}/themes/`)), [theme("kumi-glass-dark")]);
});

test("a theme Kumi owns that someone else updated keeps its record in step", async () => {
  const f = gallery();
  await boot(f);
  f.files.set(`${install}/themes/kumi-dark.json`, themeText("kumi-dark v2"));
  f.files.set(theme("kumi-dark"), themeText("kumi-dark v2"));
  await boot(f);
  assert.equal(JSON.parse(f.files.get(record)).themes["kumi-dark"], themeText("kumi-dark v2"));
  f.files.set(`${install}/themes/kumi-dark.json`, themeText("kumi-dark v3"));
  await boot(f);
  assert.equal(f.files.get(theme("kumi-dark")), themeText("kumi-dark v3"));
});

test("an edited unmarked layout is never adopted", async () => {
  const f = gallery();
  const edited = text({ ...tree(BUILTIN), title: "mine" });
  f.files.set(layout(kumi), edited);
  assert.equal(byVariant(await boot(f))[kumi], "unmanaged");
  assert.equal(statuses(await sync(f))[kumi], "unmanaged");
  assert.equal(f.files.get(layout(kumi)), edited);
  assert.equal(f.files.has(marker(kumi)), false);
  assert.equal(f.files.has(last(kumi)), false);
});

test("an unknown marker is left alone", async () => {
  const f = gallery();
  f.files.set(marker(kumi), '{"v":3}');
  assert.equal(byVariant(await boot(f))[kumi], "unmanaged");
  assert.equal(f.files.get(marker(kumi)), '{"v":3}');
  assert.equal(f.files.has(last(kumi)), false);
});

test("a managed layout a gallery update replaced with the new base is taken back, not reported foreign", async () => {
  const f = gallery();
  await boot(f);
  await sync(f);
  const updated = text(tree(BUILTIN, 0.7));
  f.files.set(layout(kumi), updated);
  f.files.set(ownBase(kumi), text(tree(KUMI, 0.7)));
  assert.equal(byVariant(await boot(f))[kumi], "adopted");
  assert.equal(f.files.get(marker(kumi)), markerV2(kumi));
  assert.equal(statuses(await sync(f))[kumi], "written");
  assert.equal(f.files.get(layout(kumi)), text(tree(KUMI, 0.7)));
});

test("a managed layout rewritten with other key order and whitespace still follows a new base", async () => {
  for (const source of [null, "/repo/mods/kumi-tabs/install/layouts/herdr-kumi.json"]) {
    const f = gallery();
    await boot(f);
    await sync(f);
    f.files.set(marker(kumi), markerV2(kumi, source));
    f.files.set(layout(kumi), JSON.stringify(Object.fromEntries(Object.entries(tree(KUMI)).reverse())));
    f.files.set(source ?? ownBase(kumi), text(tree(KUMI, 0.7)));
    assert.equal(byVariant(await boot(f))[kumi], "managed");
    assert.equal(statuses(await sync(f))[kumi], "written");
    assert.equal(f.files.get(layout(kumi)), text(tree(KUMI, 0.7)));
    assert.equal(f.files.get(last(kumi)), text(tree(KUMI, 0.7)));
  }
});

test("a managed layout with an edit stays foreign until the repair backs it up and rewrites it", async () => {
  const f = gallery();
  await boot(f);
  await sync(f);
  const edited = text({ ...tree(KUMI), title: "mine" });
  f.files.set(layout(kumi), edited);
  assert.equal(byVariant(await boot(f))[kumi], "managed");
  assert.equal(statuses(await sync(f))[kumi], "foreign");
  assert.equal(f.files.get(layout(kumi)), edited);

  const report = await boot(f, ALL_THEMES, { repair: true });
  const backup = `${home}/kumi/backups/${date}/${kumi}.json`;
  assert.deepEqual(report.variants, [
    { variant: kumi, status: "repaired", backup },
    { variant: glass, status: "unchanged", backup: undefined },
  ]);
  assert.equal(f.files.get(backup), edited);
  assert.equal(statuses(await sync(f))[kumi], "written");
  assert.equal(f.files.get(layout(kumi)), kumiBase);
  assert.equal(f.files.get(last(kumi)), kumiBase);

  // A second edit, a second repair: the first backup is kept.
  f.files.set(layout(kumi), edited.replace("mine", "again"));
  const again = await boot(f, ALL_THEMES, { repair: true });
  assert.equal(again.variants[0].backup, `${home}/kumi/backups/${date}/${kumi}.1.json`);
  assert.equal(f.files.get(backup), edited);
  await sync(f);
  f.writes.length = 0;
  assert.deepEqual(byVariant(await boot(f, ALL_THEMES, { repair: true })), { [kumi]: "unchanged", [glass]: "unchanged" });
  assert.deepEqual(statuses(await sync(f)), { [kumi]: "unchanged", [glass]: "unchanged" });
  assert.deepEqual(f.writes, []);
});

test("the repair takes over an unmarked edited layout and recreates a missing one", async () => {
  const f = gallery();
  const edited = text({ ...tree(BUILTIN), title: "mine" });
  f.files.set(layout(kumi), edited);
  f.files.set(marker(glass), '{"broken":');
  const report = await boot(f, ALL_THEMES, { repair: true });
  assert.deepEqual(byVariant(report), { [kumi]: "repaired", [glass]: "repaired" });
  assert.equal(f.files.get(`${home}/kumi/backups/${date}/${kumi}.json`), edited);
  assert.equal(f.files.get(marker(kumi)), markerV2(kumi));
  assert.equal(f.files.get(marker(glass)), markerV2(glass));
  assert.equal(f.files.get(layout(glass)), glassBase);
  assert.deepEqual(statuses(await sync(f)), { [kumi]: "written", [glass]: "unchanged" });
  assert.equal(f.files.get(layout(kumi)), kumiBase);
});

test("the repair waits for the themes like the bootstrap", async () => {
  const f = gallery();
  const report = await boot(f, PRESETS, { repair: true });
  assert.deepEqual(byVariant(report), { [kumi]: "waiting", [glass]: "waiting" });
  assert.equal(report.retry, true);
  assert.equal(f.files.get(layout(kumi)), galleryCopy);
});

test("missing kumi-* mods come from block and root references, one notice per set", async () => {
  assert.deepEqual(kumiMods(kumiBase), ["kumi-editor-links", "kumi-files", "kumi-pane-menu", "kumi-tabs", "kumi-toast-names"]);
  const f = gallery({ mods: MODS.filter(name => name !== "kumi-toast-names" && name !== "kumi-files") });
  const report = await boot(f);
  assert.deepEqual(report.missingMods, ["kumi-files", "kumi-toast-names"]);
  const first = missingModsNotice(report.missingMods, "");
  assert.match(first.notice.body, /kumi-files, kumi-toast-names/);
  assert.equal(missingModsNotice((await boot(f)).missingMods, first.key).notice, null);
  assert.equal(missingModsNotice(["kumi-files"], first.key).notice.level, "warning");
  assert.deepEqual(missingModsNotice([], first.key), { key: "", notice: null });
  assert.deepEqual((await boot(gallery())).missingMods, []);
});

test("a missing or broken base in the mod leaves everything as it is", async () => {
  const f = gallery();
  f.files.delete(ownBase(kumi));
  f.files.set(ownBase(glass), "{");
  assert.deepEqual(byVariant(await boot(f)), { [kumi]: "invalid-base", [glass]: "invalid-base" });
  assert.equal(f.files.get(layout(kumi)), galleryCopy);
  assert.equal(f.files.has(layout(glass)), false);
  assert.equal(f.files.has(marker(kumi)), false);
});

test("adoption requires the exact gallery theme and ignores only JSON formatting", () => {
  assert.equal(matchesBase(galleryCopy, kumiBase), true);
  assert.equal(matchesBase(JSON.stringify(Object.fromEntries(Object.entries(tree(BUILTIN)).reverse())), kumiBase), true);
  const { theme: _theme, ...rest } = tree(BUILTIN);
  assert.equal(matchesBase(text(rest), kumiBase), false);
  assert.equal(matchesBase(text(tree(KUMI)), kumiBase), false);
  assert.equal(matchesBase(text(tree("paper")), kumiBase), false);
  const handlers = list => text({ ...tree(BUILTIN), link_handlers: list });
  assert.equal(matchesBase(handlers(["kumi-editor-links", "editor-links"]), kumiBase), false);
  assert.equal(matchesBase(handlers(["editor-links", "kumi-editor-links"]), kumiBase), false);
  assert.equal(matchesBase(handlers([]), kumiBase), false);
  assert.equal(matchesBase(text({ ...tree(BUILTIN), extra: 1 }), kumiBase), false);
  assert.equal(matchesBase(text(tree(BUILTIN, 0.1)), kumiBase), false);
  assert.equal(matchesBase("{", kumiBase), false);
  assert.equal(matchesBase(null, kumiBase), false);
});

function addHandler(f, name, { seen = true, manifest = true } = {}) {
  if (seen) {
    const path = `${home}/seen.json`;
    const entries = JSON.parse(f.files.get(path) ?? "[]");
    f.files.set(path, text([...entries, `links:${name}`]));
  }
  if (manifest) {
    f.files.set(`${home}/mods/${name}/mod.json`, '{"place":"none","link_handlers":[{"kind":"file","pattern":"."}]}');
    f.files.set(`${home}/mods/${name}/link.js`, 'export function handleLink() {}');
  }
}

test("adopts a gallery copy with verified Herdr additions and carries the list across reconciles", async () => {
  const f = gallery();
  addHandler(f, "editor-links");
  addHandler(f, "another-handler");
  const link_handlers = ["kumi-editor-links", "editor-links", "another-handler"];
  f.files.set(layout(kumi), text({ ...tree(BUILTIN), link_handlers }));
  assert.equal(byVariant(await boot(f))[kumi], "adopted");
  assert.equal(statuses(await sync(f))[kumi], "written");
  assert.deepEqual(JSON.parse(f.files.get(layout(kumi))), { ...tree(KUMI), link_handlers });

  f.files.delete(`${home}/mods/editor-links/mod.json`);
  f.files.set(ownBase(kumi), text(tree(KUMI, 0.7)));
  assert.equal(statuses(await sync(f))[kumi], "written");
  assert.deepEqual(JSON.parse(f.files.get(layout(kumi))), { ...tree(KUMI, 0.7), link_handlers });
  assert.equal(statuses(await sync(f))[kumi], "unchanged");
});

test("a verified Herdr append after the first reconcile becomes part of the gallery snapshot", async () => {
  const f = gallery();
  await boot(f);
  await sync(f);
  addHandler(f, "editor-links");
  const link_handlers = ["kumi-editor-links", "editor-links"];
  const withHandler = text({ ...tree(KUMI), link_handlers });
  f.files.set(layout(kumi), withHandler);
  assert.equal(byVariant(await boot(f))[kumi], "adopted");
  assert.equal(f.files.get(last(kumi)), withHandler);
  f.files.set(ownBase(kumi), text(tree(KUMI, 0.7)));
  assert.equal(statuses(await sync(f))[kumi], "written");
  assert.deepEqual(JSON.parse(f.files.get(layout(kumi))), { ...tree(KUMI, 0.7), link_handlers });
});

test("a linked layout's missing provenance is not repaired through gallery adoption", async () => {
  const f = gallery();
  const linked = markerV2(kumi, "/some/checkout/base.json");
  f.files.set(marker(kumi), linked);
  f.files.set(last(kumi), kumiBase);
  assert.equal(byVariant(await boot(f))[kumi], "managed");
  assert.equal(statuses(await sync(f))[kumi], "foreign");
  assert.equal(f.files.get(marker(kumi)), linked);
  assert.equal(f.files.get(layout(kumi)), galleryCopy);
});

test("a variant created before a marker write failure uses its staged baseline on retry", async () => {
  const f = gallery();
  const write = f.io.writeText;
  f.io.writeText = async (path, value, expected) => {
    if (path === marker(glass)) throw new Error("marker unavailable");
    return write(path, value, expected);
  };
  await assert.rejects(boot(f), /marker unavailable/);
  assert.equal(f.files.get(layout(glass)), glassBase);
  assert.equal(f.files.get(last(glass)), glassBase);
  assert.equal(f.files.has(marker(glass)), false);
  f.io.writeText = write;
  assert.equal(byVariant(await boot(f))[glass], "adopted");
  assert.equal(statuses(await sync(f))[glass], "unchanged");
  assert.equal(f.files.get(marker(glass)), markerV2(glass));
});

test("a gallery-shaped file with unverified, duplicate, or reordered handlers is not taken over", async () => {
  const scenarios = [
    [["kumi-editor-links", "manifest-only"], { seen: false }],
    [["kumi-editor-links", "seen-only"], { manifest: false }],
    [["kumi-editor-links", "known", "known"], {}],
    [["known", "kumi-editor-links"], {}],
  ];
  for (const [link_handlers, evidence] of scenarios) {
    const f = gallery();
    addHandler(f, link_handlers.find(name => name !== "kumi-editor-links"), evidence);
    const edited = text({ ...tree(BUILTIN), link_handlers });
    f.files.set(layout(kumi), edited);
    assert.equal(byVariant(await boot(f))[kumi], "unmanaged", edited);
    assert.equal(statuses(await sync(f))[kumi], "unmanaged");
    assert.equal(f.files.get(layout(kumi)), edited);
    assert.equal(f.files.has(marker(kumi)), false);
  }
});

test("a custom theme with verified handlers is not an implicit re-adoption", async () => {
  const f = gallery();
  await boot(f);
  await sync(f);
  addHandler(f, "editor-links");
  const edit = text({ ...tree("my-theme"), link_handlers: ["kumi-editor-links", "editor-links"] });
  f.files.set(layout(kumi), edit);
  assert.equal(byVariant(await boot(f))[kumi], "managed");
  assert.equal(statuses(await sync(f))[kumi], "foreign");
  assert.equal(f.files.get(layout(kumi)), edit);
  assert.equal(f.files.get(last(kumi)), kumiBase);
});

test("a gallery re-copy does not silently forget the last adopted handlers", async () => {
  const f = gallery();
  addHandler(f, "editor-links");
  f.files.set(layout(kumi), text({ ...tree(BUILTIN), link_handlers: ["kumi-editor-links", "editor-links"] }));
  await boot(f);
  await sync(f);
  const previous = f.files.get(last(kumi));
  f.files.set(layout(kumi), galleryCopy);
  assert.equal(byVariant(await boot(f))[kumi], "managed");
  assert.equal(statuses(await sync(f))[kumi], "foreign");
  assert.equal(f.files.get(layout(kumi)), galleryCopy);
  assert.equal(f.files.get(last(kumi)), previous);
});

test("a stale CAS intent does not veto an exact gallery re-copy but a matching one can finish", async () => {
  for (const matching of [false, true]) {
    const f = gallery();
    await boot(f);
    await sync(f);
    f.files.set(layout(kumi), galleryCopy);
    const stale = { before: "older generation", after: galleryCopy, writer: "stale" };
    const active = { before: kumiBase, after: matching ? galleryCopy : "never installed", writer: "other" };
    f.files.set(pending(kumi), text([stale, active]));
    assert.equal(byVariant(await boot(f))[kumi], matching ? "managed" : "adopted");
    assert.equal(statuses(await sync(f))[kumi], "written");
    assert.equal(f.files.get(layout(kumi)), kumiBase);
    assert.deepEqual(JSON.parse(f.files.get(pending(kumi))), [stale, active]);
  }
});

test("a lost registry write leaves an ambiguous first copy unowned, but not previously recorded copies", async () => {
  const f = gallery();
  const write = f.io.writeText;
  const first = "catppuccin-mocha";
  const interrupted = "kumi-dark";
  // A file identical to the asset that was not installed by Kumi must stay unclaimed as well.
  f.files.set(theme("kumi-light"), themeText("kumi-light"));
  f.io.writeText = async (path, value, expected) => {
    if (path === record && f.files.has(theme(interrupted))) throw new Error("registry unavailable");
    return write(path, value, expected);
  };
  await assert.rejects(boot(f), /registry unavailable/);
  assert.equal(f.files.get(theme(interrupted)), themeText(interrupted));
  f.io.writeText = write;
  await boot(f);
  for (const name of [first, interrupted, "kumi-light"]) {
    f.files.set(`${install}/themes/${name}.json`, themeText(`${name} v2`));
  }
  await boot(f);
  assert.equal(f.files.get(theme(first)), themeText(`${first} v2`));
  for (const name of [interrupted, "kumi-light"]) {
    assert.equal(f.files.get(theme(name)), themeText(name));
    assert.equal(JSON.parse(f.files.get(record)).themes[name], undefined);
  }
});

test("two runtimes bootstrapping at once adopt the copy once and never leave it foreign", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kumi-install-runtime-"));
  try {
    for (const file of ["install.js", "mod-switches.js", "panel-layout.js", "panel-settings.js"]) {
      copyFileSync(join(repo, "mods/kumi-tabs", file), join(folder, file));
    }
    const other = await import(pathToFileURL(join(folder, "install.js")).href);
    const otherLayout = await import(pathToFileURL(join(folder, "panel-layout.js")).href);
    const f = gallery();
    const otherIO = f.ioFor(otherLayout.LayoutWriteConflict);
    const [mine, theirs] = await Promise.all([
      boot(f),
      other.bootstrap(otherIO, { appHome: home, themeNames: ALL_THEMES, date }),
    ]);
    const outcomes = [...mine.variants, ...theirs.variants].map(({ status }) => status);
    assert.ok(outcomes.every(status => ["adopted", "created", "busy", "managed"].includes(status)), outcomes.join());
    for (let pass = 0; pass < 3 && (mine.retry || theirs.retry); pass++) await boot(f);
    await Promise.all([
      sync(f),
      otherLayout.reconcile(otherIO, { appHome: home, settingsRaw: null, themeNames: ALL_THEMES }),
    ]).catch(() => undefined);
    assert.deepEqual(statuses(await sync(f)), { [kumi]: "unchanged", [glass]: "unchanged" });
    assert.equal(f.files.get(layout(kumi)), kumiBase);
    assert.equal(f.files.get(layout(glass)), glassBase);
    assert.equal(f.files.get(marker(kumi)), markerV2(kumi));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the shipped gallery layouts are adoptable: their bases differ only by the theme", () => {
  for (const v of [kumi, glass]) {
    const root = readFileSync(join(repo, "layouts", `${v}.json`), "utf8");
    const base = readFileSync(join(repo, "mods/kumi-tabs/install/layouts", `${v}.json`), "utf8");
    assert.equal(matchesBase(root, base), true, v);
    for (const name of Object.values(JSON.parse(base).theme)) {
      assert.ok(readFileSync(join(repo, "mods/kumi-tabs/install/themes", `${name}.json`), "utf8"), name);
    }
  }
});
