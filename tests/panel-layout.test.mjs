import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FEATURES } from "../mods/kumi-tabs/mod-switches.js";
import {
  composePanelLayout, editedLayouts, InvalidPanelLayout, LayoutWriteConflict, reconcile,
} from "../mods/kumi-tabs/panel-layout.js";

const home = "/app";
const variant = "herdr-kumi";
const glass = "herdr-kumi-glass";
const layout = (v = variant) => `${home}/layouts/${v}.json`;
const marker = (v = variant) => `${home}/kumi/managed/${v}.json`;
const last = (v = variant) => `${home}/kumi/managed/${v}.last.json`;
const source = (v = variant) => `/repo/mods/kumi-tabs/install/layouts/${v}.json`;
const ownBase = (v = variant) => `${home}/mods/kumi-tabs/install/layouts/${v}.json`;
const markerV2 = (v = variant, src = source(v)) => JSON.stringify({
  v: 2, layout: `layouts/${v}.json`, base: `mods/kumi-tabs/install/layouts/${v}.json`, source: src,
}) + "\n";
const markerV1 = (v = variant, src = `/repo/layouts/${v}.json`) => JSON.stringify({
  v: 1, layout: `layouts/${v}.json`, base: `kumi/base/${v}.json`, source: src,
});
const modDir = `${home}/mods`;

function baseTree(active = "files") {
  return {
    id: "root", type: "row", custom: { opacity: 0.8 }, children: [{
      id: "column", type: "column", children: [{
        id: "panel-body", type: "stack", active, hidden: false,
        children: [{ id: "files", type: "block", content: { mod: "kumi-files", props: { x: 1 } } }],
      }],
    }],
  };
}

const base = JSON.stringify(baseTree(), null, "\t") + "\n";
const body = tree => tree.children[0].children[0];
const external = name => ({ id: `ext-${name}`, type: "block", hidden: true, content: { mod: name } });
const settings = (...ids) => ({ v: 1, items: ids.map(id => ({ id, enabled: true })) });
const catalog = [{ name: "one", eligible: true }, { name: "two", eligible: true }, { name: "bad", eligible: false }];
const enabled = settings("ext-one");

test("no retained external leaves the original bytes, including whitespace and builtins", () => {
  const withWhitespace = " \n" + base + "\n";
  const raw = settings("ext-bad", "ext-gone");
  raw.items.push({ id: "files", enabled: false }, { id: "ext-one", enabled: false });
  assert.equal(composePanelLayout(withWhitespace, raw, catalog), withWhitespace);
});

test("appends only eligible installed externals, in settings order, with hidden:true", () => {
  const actual = composePanelLayout(base, settings("ext-two", "ext-gone", "ext-bad", "ext-one"), catalog);
  const expected = baseTree();
  body(expected).children.push(external("two"), external("one"));
  assert.equal(actual, JSON.stringify(expected, null, "\t") + "\n");
  assert.equal(composePanelLayout(base, settings("ext-two", "ext-gone", "ext-bad", "ext-one"), catalog), actual);
});

test("an applet has no block; back in the side panel it has one again", () => {
  const raw = settings("ext-one", "ext-two"), opens = value => { raw.items[0].opens = value; return composePanelLayout(base, raw, catalog); };
  const ids = text => body(JSON.parse(text)).children.map(({ id }) => id);
  assert.deepEqual(ids(opens("applet")), ["files", "ext-two"]);
  assert.deepEqual(ids(opens("sidebar")), ["files", "ext-one", "ext-two"]);
  raw.items[1].opens = "applet";
  assert.equal(opens("applet"), base, "with only applets, the base as it is");
});

test("repairs an invalid base active even if it matches a newly appended child", () => {
  const actual = composePanelLayout(JSON.stringify(baseTree("ext-one")), enabled, catalog);
  assert.equal(body(JSON.parse(actual)).active, "files");
  assert.equal(actual.endsWith("\n"), false);
  assert.match(actual, /^\{\n  "id"/);
});

test("invalid JSON and an absent or malformed stack are typed errors even with no externals", () => {
  for (const invalid of ["{", "null", '{"children":[]}', '{"id":"panel-body","type":"stack"}']) {
    assert.throws(() => composePanelLayout(invalid, null, catalog), InvalidPanelLayout);
  }
});

function fixture(...variants) {
  const files = new Map([
    [`${modDir}/one/mod.json`, '{"title":"One","place":"none"}'],
    [`${modDir}/one/main.js`, 'export default class {}'],
  ]);
  const writes = [];
  const reads = [];
  const io = {
    readDir: async dir => [...new Set([...files.keys()]
      .filter(path => path.startsWith(dir + "/"))
      .map(path => path.slice(dir.length + 1).split("/")[0]))],
    readText: async path => {
      reads.push(path);
      return files.get(path) ?? null;
    },
    writeText: async (path, text, expected) => {
      writes.push({ path, text, expected });
      if ((files.get(path) ?? null) !== expected) throw new LayoutWriteConflict();
      files.set(path, text);
    },
  };
  for (const v of variants) {
    files.set(marker(v), markerV2(v));
    files.set(source(v), base);
    files.set(layout(v), base);
    files.set(last(v), base);
  }
  return { files, writes, reads, io };
}

const pass = (f, settingsRaw = enabled, modsRaw = undefined) => reconcile(f.io, { appHome: home, settingsRaw, modsRaw });
const statuses = results => Object.fromEntries(results.map(({ variant, status }) => [variant, status]));

test("regenerates both managed variants, then does not write again for the same input", async () => {
  const f = fixture(variant, glass);
  f.files.set(source(glass), base.replace("0.8", "0.5"));
  assert.deepEqual(statuses(await pass(f)), { [variant]: "written", [glass]: "written" });
  for (const v of [variant, glass]) {
    const expected = composePanelLayout(f.files.get(source(v)), enabled, catalog);
    assert.equal(f.files.get(layout(v)), expected);
    assert.equal(f.files.get(last(v)), expected);
    assert.equal(f.writes.find(write => write.path === layout(v)).expected, base);
    assert.equal(f.writes.find(write => write.path === last(v)).expected, base);
  }
  f.writes.length = 0;
  assert.deepEqual(statuses(await pass(f)), { [variant]: "unchanged", [glass]: "unchanged" });
  assert.deepEqual(f.writes, []);
});

test("gallery composition retains managed link-handler precedence; checkout bases still control theirs", async () => {
  for (const checkout of [false, true]) {
    const fs = fixture(variant);
    const previous = JSON.stringify({ ...baseTree(), link_handlers: ["kumi-links", "third-party"] });
    const updated = JSON.stringify({ ...baseTree(), link_handlers: ["new-base-handler", "kumi-links"] });
    fs.files.set(last(), previous);
    fs.files.set(layout(), previous);
    fs.files.set(marker(), markerV2(variant, checkout ? source() : null));
    fs.files.set(source(), updated);
    fs.files.set(ownBase(), updated);

    assert.equal((await pass(fs, settings("ext-one")))[0].status, "written");
    const tree = JSON.parse(fs.files.get(layout()));
    assert.deepEqual(tree.link_handlers, checkout
      ? ["new-base-handler", "kumi-links"]
      : ["kumi-links", "third-party", "new-base-handler"]);
    assert.deepEqual(body(tree).children.at(-1), external("one"));
    assert.deepEqual(fs.files.get(last()), fs.files.get(layout()));
  }
});

test("uses the mod's own base when the source path is unavailable", async () => {
  const f = fixture(variant);
  f.files.delete(source());
  f.files.set(ownBase(), base.replace("0.8", "0.4"));
  assert.equal(statuses(await pass(f))[variant], "written");
  assert.equal(JSON.parse(f.files.get(layout())).custom.opacity, 0.4);
});

test("a v1 marker becomes v2, its source moved to the checkout's mod copy when that is readable", async () => {
  const f = fixture(variant, glass);
  f.files.set(marker(), markerV1());
  f.files.set(marker(glass), markerV1(glass, "/gone/layouts/herdr-kumi-glass.json"));
  f.files.set(source(), base.replace("0.8", "0.3"));
  f.files.set(ownBase(glass), base.replace("0.8", "0.6"));
  const results = await pass(f);
  assert.deepEqual(statuses(results), { [variant]: "written", [glass]: "written" });
  assert.equal(f.files.get(marker()), markerV2(variant, source()));
  assert.equal(f.files.get(marker(glass)), markerV2(glass, null));
  assert.equal(JSON.parse(f.files.get(layout())).custom.opacity, 0.3);
  assert.equal(JSON.parse(f.files.get(layout(glass))).custom.opacity, 0.6);
  assert.deepEqual(results.map(result => result.basePath), [source(), ownBase(glass)]);
  assert.equal(f.writes.find(write => write.path === marker()).expected, markerV1());
  f.writes.length = 0;
  assert.deepEqual(statuses(await pass(f)), { [variant]: "unchanged", [glass]: "unchanged" });
  assert.deepEqual(f.writes, []);
});

test("a v1 marker migrated meanwhile by another runtime is read again, not overwritten", async () => {
  const f = fixture(variant);
  f.files.set(marker(), markerV1());
  const write = f.io.writeText;
  f.io.writeText = async (path, text, expected) => {
    if (path === marker() && expected === markerV1()) f.files.set(marker(), markerV2());
    return write(path, text, expected);
  };
  assert.equal(statuses(await pass(f, null))[variant], "unchanged");
  assert.equal(f.files.get(marker()), markerV2());
  assert.equal(f.writes.filter(entry => entry.path === marker()).length, 1);
});

test("a layout naming a theme themes() doesn't list waits, then is written once it shows", async () => {
  const f = fixture(variant);
  const themed = JSON.stringify({ ...baseTree(), theme: { light: "kumi-light", dark: "kumi-dark" } });
  f.files.set(source(), themed);
  const run = themeNames => reconcile(f.io, { appHome: home, settingsRaw: null, themeNames });
  assert.equal(statuses(await run(["paper", "graphite", "kumi-dark"]))[variant], "waiting");
  assert.equal(f.files.get(layout()), base);
  assert.deepEqual(f.writes, []);
  assert.equal(statuses(await run(["kumi-dark", "kumi-light"]))[variant], "written");
  assert.equal(f.files.get(layout()), themed);
  assert.equal(statuses(await run([]))[variant], "unchanged");
});

test("no marker or an invalid marker leaves an installed layout untouched, and still tells which mods are there", async () => {
  const f = fixture();
  f.files.set(layout(), base);
  f.files.set(marker(glass), '{"v":1,"layout":"layouts/herdr-kumi-glass.json","base":"../../elsewhere"}');
  let found = null;
  const results = await reconcile(f.io, { appHome: home, settingsRaw: enabled, onCatalog: mods => { found = mods; } });
  assert.deepEqual(statuses(results), { [variant]: "unmanaged", [glass]: "unmanaged" });
  assert.deepEqual(found.map(({ name, eligible }) => [name, eligible]), [["one", true]], "an applet's button needs it");
  assert.equal(f.reads.includes(layout()), false);
  assert.deepEqual(f.writes, []);
});

test("malformed bases keep the last valid install without any write", async () => {
  const f = fixture(variant);
  for (const broken of [
    "{broken",
    '{"id":"panel-body","type":"stack","children":[null]}',
    '{"id":"panel-body","type":"stack","children":[{"type":"mystery"}]}',
    '{"id":"panel-body","type":"stack","children":[{"id":42,"type":"block"}]}',
    '{"id":"panel-body","type":"stack","children":[{"id":"panel-body","type":"block"}]}',
    '{"id":"panel-body","type":"stack","children":[{"type":"row","children":{}}]}',
    '{"id":"panel-body","type":"stack","children":[{"type":"column"}]}',
  ]) {
    f.files.set(source(), broken);
    assert.equal(statuses(await pass(f))[variant], "invalid-base", broken);
    assert.equal(f.files.get(layout()), base);
    assert.deepEqual(f.writes, []);
  }
});

test("a failed mods listing leaves generated panels intact; a confirmed empty listing removes them", async () => {
  const f = fixture(variant);
  await pass(f);
  const old = f.files.get(layout());
  const readDir = f.io.readDir;
  f.writes.length = 0;
  f.io.readDir = async dir => {
    if (dir === modDir) throw new Error("temporarily unreadable");
    return readDir(dir);
  };
  await assert.rejects(reconcile(f.io, {
    appHome: home, settingsRaw: enabled, onCatalog: () => assert.fail("published a partial catalog"),
  }), /temporarily unreadable/);
  assert.deepEqual(f.writes, []);
  assert.equal(f.files.get(layout()), old);
  f.io.readDir = async () => [];
  assert.equal(statuses(await pass(f))[variant], "written");
  assert.equal(f.files.get(layout()), base);
});

test("a competing writer cannot erase an intent before the interrupted layout is recorded", async () => {
  const f = fixture(variant);
  const secondRuntime = await import("../mods/kumi-tabs/panel-layout.js?second-runtime");
  const alternate = base.replace("0.8", "0.5");
  const write = f.io.writeText;
  let letFirstWrite;
  let firstReady;
  let letSecondWrite;
  let secondReady;
  const firstGate = new Promise(resolve => { letFirstWrite = resolve; });
  const firstPaused = new Promise(resolve => { firstReady = resolve; });
  const secondGate = new Promise(resolve => { letSecondWrite = resolve; });
  const secondPaused = new Promise(resolve => { secondReady = resolve; });
  f.io.writeText = async (path, text, expected) => {
    if (path === layout()) {
      firstReady();
      await firstGate;
    }
    if (path === last()) throw new Error("first writer interrupted");
    return write(path, text, expected);
  };
  const first = assert.rejects(pass(f), /first writer interrupted/);
  await firstPaused;
  f.files.set(source(), alternate);
  const competingIO = { ...f.io, writeText: async (path, text, expected) => {
    if (path === layout()) {
      secondReady();
      await secondGate;
    }
    try {
      return await write(path, text, expected);
    } catch (error) {
      if (error instanceof LayoutWriteConflict) throw new secondRuntime.LayoutWriteConflict();
      throw error;
    }
  } };
  const second = secondRuntime.reconcile(competingIO, { appHome: home, settingsRaw: null });
  await secondPaused;
  letFirstWrite();
  await first;
  letSecondWrite();
  assert.equal(statuses(await second)[variant], "written");
  assert.equal(f.files.get(layout()), alternate);
  assert.equal(f.files.get(last()), alternate);
});

test("a missing or edited installed file is foreign, even if the edit matches the desired text", async () => {
  const f = fixture(variant, glass);
  f.files.delete(layout());
  f.files.set(layout(glass), composePanelLayout(base, enabled, catalog));
  assert.deepEqual(statuses(await pass(f)), { [variant]: "foreign", [glass]: "foreign" });
  assert.deepEqual(f.writes, []);
});

/** What a script that parses and rewrites a layout may leave: every object's keys in another order. */
function reordered(value) {
  if (Array.isArray(value)) return value.map(reordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reordered(child)]));
}
const rewrite = (text, indent) => JSON.stringify(reordered(JSON.parse(text)), null, indent);

test("a rewrite that keeps the content (key order, whitespace) follows a new base like an untouched layout", async () => {
  for (const rewritten of [rewrite(base, "\t") + "\n", rewrite(base, 4)]) {
    const f = fixture(variant);
    f.files.set(layout(), rewritten);
    f.files.set(source(), base.replace("0.8", "0.5"));
    assert.equal(statuses(await pass(f))[variant], "written");
    const expected = composePanelLayout(f.files.get(source()), enabled, catalog);
    assert.equal(f.files.get(layout()), expected);
    assert.equal(f.files.get(last()), expected);
    // .last goes first, so a stale read of it fails before the layout is touched.
    assert.deepEqual(f.writes[0], { path: last(), text: rewritten, expected: base });
    assert.equal(f.writes.find(write => write.path === layout()).expected, rewritten);
    f.writes.length = 0;
    assert.equal(statuses(await pass(f))[variant], "unchanged");
    assert.deepEqual(f.writes, []);
  }
});

test("a changed value, key or array order is an edit: foreign, with no write", async () => {
  const tree = baseTree();
  body(tree).children.push({ id: "changes", type: "block", content: { mod: "git-panel" } });
  const managed = JSON.stringify(tree);
  const cases = [
    edited => { body(edited).children.reverse(); },
    edited => { edited.custom.opacity = 0.7; },
    edited => { edited.title = "mine"; },
    edited => { delete edited.custom; },
  ].map(edit => {
    const edited = JSON.parse(managed);
    edit(edited);
    return [managed, JSON.stringify(edited)];
  });
  cases.push(["{broken", "{broken too"]);
  for (const [written, installed] of cases) {
    const f = fixture(variant);
    f.files.set(last(), written);
    f.files.set(layout(), installed);
    f.files.set(source(), managed.replace("0.8", "0.5"));
    assert.equal(statuses(await pass(f))[variant], "foreign", installed);
    assert.equal(f.files.get(layout()), installed);
    assert.deepEqual(f.writes, []);
  }
});

test("an edit made between taking a rewrite in and writing the layout is never overwritten", async () => {
  const f = fixture(variant);
  const rewritten = rewrite(base);
  const manual = base.replace("0.8", "0.1");
  f.files.set(layout(), rewritten);
  const write = f.io.writeText;
  f.io.writeText = async (path, text, expected) => {
    await write(path, text, expected);
    if (path === last() && text === rewritten) f.files.set(layout(), manual);
  };
  assert.equal(statuses(await pass(f))[variant], "foreign");
  assert.equal(f.files.get(layout()), manual);
  assert.equal(f.files.get(last()), rewritten);
});

test("editedLayouts names the real edits only, without a write or a throw", async () => {
  const f = fixture(variant, glass);
  const edited = (readText = f.io.readText) => editedLayouts({ readText }, home);
  assert.deepEqual(await edited(), []);
  const manual = base.replace("0.8", "0.1");
  f.files.set(layout(), rewrite(base));
  f.files.set(layout(glass), manual);
  f.files.set(marker(glass), markerV1(glass));
  assert.deepEqual(await edited(), [glass]);
  assert.equal(f.files.get(marker(glass)), markerV1(glass), "reconcile() migrates a v1 marker, not this look");

  const pending = `${home}/kumi/managed/${glass}.pending.json`;
  f.files.set(pending, JSON.stringify([{ before: base, after: manual, writer: "other" }]));
  assert.deepEqual(await edited(), [], "another writer's change");
  f.files.delete(pending);
  assert.deepEqual(await edited(async path => {
    const text = await f.io.readText(path);
    if (path === last(glass)) f.files.set(path, manual);
    return text;
  }), [], "a writer that ended between the reads");
  f.files.set(last(glass), base);

  for (const path of [marker(glass), last(glass), layout(glass)]) {
    assert.deepEqual(await edited(async read => {
      if (read === path) throw new Error("unreadable");
      return f.io.readText(read);
    }), [], path);
    assert.deepEqual(await edited(async read => (read === path ? null : f.io.readText(read))), [], path);
  }
  assert.deepEqual(f.writes, []);
});

test("a layout CAS conflict retries from a fresh read and never overwrites a concurrent manual edit", async () => {
  const f = fixture(variant);
  const write = f.io.writeText;
  const manual = base.replace("0.8", "0.1");
  f.io.writeText = async (path, text, expected) => {
    if (path === layout()) f.files.set(path, manual);
    return write(path, text, expected);
  };
  assert.equal(statuses(await pass(f))[variant], "foreign");
  assert.equal(f.files.get(layout()), manual);
  assert.equal(f.files.get(last()), base);
  assert.equal(f.reads.filter(path => path === layout()).length, 2);
});

test("conflicts that leave an intact install get at most three write attempts", async () => {
  const f = fixture(variant);
  const write = f.io.writeText;
  let attempts = 0;
  f.io.writeText = async (path, text, expected) => {
    if (path === layout()) {
      attempts += 1;
      throw new LayoutWriteConflict();
    }
    return write(path, text, expected);
  };
  await assert.rejects(pass(f), LayoutWriteConflict);
  assert.equal(attempts, 3);
  assert.equal(f.files.get(layout()), base);
});

test("recovers a .last CAS conflict without writing the installed layout twice", async () => {
  const f = fixture(variant);
  const write = f.io.writeText;
  let failed = false;
  f.io.writeText = async (path, text, expected) => {
    if (path === last() && !failed) {
      failed = true;
      throw new LayoutWriteConflict();
    }
    return write(path, text, expected);
  };
  await pass(f);
  assert.equal(f.files.get(last()), f.files.get(layout()));
  assert.equal(f.writes.filter(write => write.path === layout()).length, 1);
});

test("a fresh pass recovers a failed .last write, even if the desired composition changed", async () => {
  const f = fixture(variant);
  const write = f.io.writeText;
  f.io.writeText = async (path, text, expected) => {
    if (path === last()) throw new Error("temporary I/O failure");
    return write(path, text, expected);
  };
  await assert.rejects(pass(f), /temporary I\/O failure/);
  const installed = f.files.get(layout());
  assert.equal(installed, composePanelLayout(base, enabled, catalog));
  assert.equal(f.files.get(last()), base);
  f.io = { ...f.io, writeText: write };
  assert.equal(statuses(await pass(f, null))[variant], "written");
  assert.equal(f.files.get(layout()), base);
  assert.equal(f.files.get(last()), base);
  f.writes.length = 0;
  assert.equal(statuses(await pass(f, null))[variant], "unchanged");
  assert.deepEqual(f.writes, []);
});

test("an edit before recovery is foreign and a removed mod drops its generated block", async () => {
  const f = fixture(variant, glass);
  const write = f.io.writeText;
  f.io.writeText = async (path, text, expected) => {
    if (path === last(glass)) throw new Error("unavailable");
    return write(path, text, expected);
  };
  await assert.rejects(pass(f), /unavailable/);
  const manual = f.files.get(layout(glass)).replace("0.8", "0.9");
  f.files.set(layout(glass), manual);
  f.files.delete(`${modDir}/one/mod.json`);
  f.files.delete(`${modDir}/one/main.js`);
  f.io.writeText = write;
  assert.deepEqual(statuses(await pass(f)), { [variant]: "written", [glass]: "foreign" });
  assert.equal(f.files.get(layout()), base);
  assert.equal(f.files.get(layout(glass)), manual);
});

/** The shipped base, or one from before the split. */
function shipped({ split = true, of = variant } = {}) {
  const tree = JSON.parse(readFileSync(new URL(`../mods/kumi-tabs/install/layouts/${of}.json`, import.meta.url), "utf8"));
  if (!split) nodeOf(tree, "panel-frame").children.length = 1;
  return JSON.stringify(tree, null, 2) + "\n";
}
const nodeOf = (node, id) => (node.id === id ? node : (node.children ?? []).map(child => nodeOf(child, id)).find(Boolean));
const childIds = (tree, id) => nodeOf(tree, id).children.map(child => child.id);
const lowered = (...ids) => ({ v: 1, items: ids.map(id => ({ id, enabled: true, half: "lower" })) });
const mods = ["kumi-files", "kumi-project-search", "kumi-sessions", "one", "two"].map(name => ({ name, eligible: !name.startsWith("kumi-") }));

test("with every panel in the upper half, the base is written as it is", () => {
  assert.equal(composePanelLayout(shipped(), undefined, mods), shipped());
  assert.equal(composePanelLayout(shipped(), { v: 1, items: [{ id: "files", enabled: true, half: "middle" }] }, mods), shipped());
});

test("a builtin and an external go to their half, and Search's stacks follow it", () => {
  const tree = JSON.parse(composePanelLayout(shipped(), lowered("search", "sessions", "ext-one"), mods));
  assert.deepEqual(childIds(tree, "panel-body"), ["files", "gitlab"]);
  assert.deepEqual(childIds(tree, "panel-body-2"), ["search", "sessions", "ext-one"]);
  assert.deepEqual([nodeOf(tree, "panel-body").active, nodeOf(tree, "panel-body-2").active], ["files", "search"]);
  assert.equal(nodeOf(tree, "panel-body-2").hidden, true, "closed until kumi-tabs opens it");
  assert.equal(nodeOf(tree, "ext-one").hidden, true);
  assert.deepEqual(nodeOf(tree, "search").content.props.back, { stack: "panel-body-2", child: "files" });
  assert.deepEqual(nodeOf(tree, "search-keys").content.props.show, { stack: "panel-body-2", child: "search", panel: "panel" });
});

test("only Files below: Search stays above with its own stack, and the upper half's active is repaired", () => {
  const tree = JSON.parse(composePanelLayout(shipped(), lowered("files"), mods));
  assert.equal(nodeOf(tree, "panel-body").active, "search");
  assert.equal(nodeOf(tree, "panel-body-2").active, "files");
  assert.equal(nodeOf(tree, "search").content.props.back.stack, "panel-body");
  assert.equal(nodeOf(tree, "search-keys").content.props.show.stack, "panel-body");
});

test("an unchecked panel keeps its half; one whose mod is missing stays above", () => {
  const raw = lowered("sessions", "gitlab");
  raw.items[0].enabled = false;
  const tree = JSON.parse(composePanelLayout(shipped(), raw, mods));
  assert.deepEqual(childIds(tree, "panel-body-2"), ["sessions"]);
  assert.ok(childIds(tree, "panel-body").includes("gitlab"));
});

test("every panel below leaves an upper half that is hidden and names no active", () => {
  const all = [...mods, { name: "gitlab-reviews", eligible: false }];
  const tree = JSON.parse(composePanelLayout(shipped(), lowered("files", "search", "sessions", "gitlab"), all)), upper = nodeOf(tree, "panel-body");
  assert.deepEqual([upper.children, nodeOf(tree, "panel-upper").hidden, "active" in upper], [[], true, false]);
});

test("with nothing above but a panel whose mod is missing, the upper half is hidden with it", () => {
  const tree = JSON.parse(composePanelLayout(shipped(), lowered("files", "search", "sessions"), mods)), upper = nodeOf(tree, "panel-body");
  assert.deepEqual([nodeOf(tree, "panel-upper").hidden, "active" in upper, upper.children.map(({ id, hidden }) => [id, hidden])], [true, false, [["gitlab", true]]]);
  const mixed = lowered("files", "search", "sessions");
  mixed.items.push({ id: "ext-one", enabled: true });
  const above = JSON.parse(composePanelLayout(shipped(), mixed, mods));
  assert.deepEqual([nodeOf(above, "panel-upper").hidden, nodeOf(above, "panel-body").active], [undefined, "ext-one"], "never the missing one");
});

test("a base from before the split keeps every panel in its one stack", () => {
  const old = shipped({ split: false });
  assert.equal(composePanelLayout(old, lowered("files", "sessions"), mods), old);
  const tree = JSON.parse(composePanelLayout(old, lowered("files", "ext-one"), mods));
  assert.deepEqual(childIds(tree, "panel-body"), ["files", "search", "sessions", "gitlab", "ext-one"]);
  assert.equal(nodeOf(tree, "search").content.props.back.stack, "panel-body");
});

test("a panel-body-2 that is no stack, or a generated ID used twice, is a typed error", () => {
  const wrong = JSON.parse(shipped());
  nodeOf(wrong, "panel-body-2").type = "column";
  assert.throws(() => composePanelLayout(JSON.stringify(wrong), undefined, mods), InvalidPanelLayout);
  const taken = JSON.parse(shipped());
  nodeOf(taken, "panel-body-2").children.push({ id: "ext-one", type: "block" });
  assert.throws(() => composePanelLayout(JSON.stringify(taken), lowered("ext-one"), mods), InvalidPanelLayout);
});

const off = (...ids) => ({ v: 1, off: ids });
const composed = (ids, { settingsRaw = undefined, of = variant, text = shipped({ of }), catalog: list = mods } = {}) =>
  composePanelLayout(text, settingsRaw, list, off(...ids));
/** The base without these blocks and root fields, everything else as it is. */
function without(text, blocks, fields = []) {
  const tree = JSON.parse(text);
  const visit = node => {
    if (!node.children) return;
    node.children = node.children.filter(child => !blocks.includes(child.id));
    node.children.forEach(visit);
  };
  visit(tree);
  for (const field of fields) delete tree[field];
  return tree;
}
const LEFT_OUT = {
  agents: [["agents"]], quota: [["usage-limits"]], stats: [["machine-stats", "status-stats"]], quick: [["quick-terminal"]],
  search: [["search", "search-keys"]], editor: [["search", "search-keys"]], panemenu: [[], ["terminal_menu"]], toast: [[], ["toast"]],
};

for (const of of [variant, glass]) {
  test(`${of}: with nothing off, or only what the layout doesn't hold, the base keeps its bytes`, () => {
    const text = shipped({ of });
    for (const raw of [undefined, null, {}, off(), off("nope"), off("preview", "links", "goto", "gotofile", "subagent")]) {
      assert.equal(composePanelLayout(text, undefined, mods, raw), text, JSON.stringify(raw));
    }
    const settingsRaw = lowered("sessions", "ext-one");
    assert.equal(composePanelLayout(text, settingsRaw, mods, off()), composePanelLayout(text, settingsRaw, mods));
  });

  test(`${of}: a feature that is off leaves out its blocks and root fields, nothing else`, () => {
    const text = shipped({ of });
    for (const [id, [blocks, fields]] of Object.entries(LEFT_OUT)) {
      for (const block of blocks) assert.ok(nodeOf(JSON.parse(text), block), `${block} is in the base`);
      for (const field of fields ?? []) assert.ok(JSON.parse(text)[field], `${field} is in the base`);
      assert.deepEqual(JSON.parse(composed([id], { of })), without(text, blocks, fields), id);
    }
    const all = Object.values(LEFT_OUT);
    assert.deepEqual(JSON.parse(composed(Object.keys(LEFT_OUT), { of })),
      without(text, all.flatMap(([blocks]) => blocks), all.flatMap(([, fields = []]) => fields)));
  });

  test(`${of}: no feature that is off keeps its mod in the layout, but side panels and the link handler`, () => {
    for (const { id, mods: names, panel } of FEATURES) {
      if (panel || id === "links") continue;
      const text = composed([id], { of });
      for (const name of names) assert.ok(!text.includes(`"${name}"`), name);
    }
  });

  test(`${of}: no option of the layout sets a block that can be left out`, () => {
    const set = Object.values(JSON.parse(shipped({ of })).options).flatMap(option => Object.values(option.set ?? {}).flatMap(Object.keys));
    assert.ok(set.length > 0);
    for (const [blocks] of Object.values(LEFT_OUT)) for (const block of blocks) assert.ok(!set.includes(block), block);
  });
}

test("Files and Sessions keep their block, unchecked or without what they need", () => {
  const settingsRaw = { v: 1, items: [{ id: "files", enabled: false }, { id: "sessions", enabled: false }] };
  assert.deepEqual(childIds(JSON.parse(composed(["editor", "preview"], { settingsRaw })), "panel-body"), ["files", "sessions", "gitlab"]);
});

test("the generated bases carry no Notes panel or reminder", () => {
  for (const of of [variant, glass]) {
    const text = shipped({ of });
    assert.doesNotMatch(text, /kumi-notes/, of);
    assert.doesNotMatch(text, /notes-reminder/, of);
    const tree = JSON.parse(text);
    assert.deepEqual(childIds(tree, "panel-body"), ["files", "search", "sessions", "gitlab"], of);
    assert.equal(nodeOf(tree, "notes"), undefined, of);
    assert.equal(nodeOf(tree, "notes-reminder"), undefined, of);
  }
});

test("a saved Notes choice from before changes nothing and brings nothing back", () => {
  for (const settingsRaw of [
    { v: 1, items: [{ id: "notes", enabled: false, half: "lower" }] },
    lowered("notes"),
    { v: 1, items: [{ id: "notes", enabled: true, icon: "mods/kumi-notes/list-todo.svg" }] },
  ]) {
    const composedText = composed([], { settingsRaw });
    assert.equal(composedText, shipped(), JSON.stringify(settingsRaw));
    assert.doesNotMatch(composedText, /kumi-notes|notes-reminder/);
  }
});

test("Search alone below: once it is off the lower half is empty and names no active", () => {
  const settingsRaw = lowered("search");
  const tree = JSON.parse(composed(["search"], { settingsRaw })), lower = nodeOf(tree, "panel-body-2");
  assert.deepEqual([lower.children, lower.hidden, "active" in lower], [[], true, false]);
  assert.equal(nodeOf(tree, "panel-body").active, "files");
  assert.equal(composed(["search"], { settingsRaw }), composed(["search"]));
});

test("Search off beside another panel below: that one is the active one", () => {
  const tree = JSON.parse(composed(["search"], { settingsRaw: lowered("search", "sessions") }));
  assert.deepEqual([childIds(tree, "panel-body-2"), nodeOf(tree, "panel-body-2").active], [["sessions"], "sessions"]);
});

test("an active that names the panel left out goes to the next one, never one whose mod is missing", () => {
  const base = JSON.parse(shipped()), body = nodeOf(base, "panel-body");
  body.active = "search";
  assert.equal(nodeOf(JSON.parse(composed(["search"], { text: JSON.stringify(base) })), "panel-body").active, "files");
  const gitlab = body.children.find(({ id }) => id === "gitlab");
  body.children = [gitlab, ...body.children.filter(child => child !== gitlab)];
  assert.equal(nodeOf(JSON.parse(composed(["search"], { text: JSON.stringify(base) })), "panel-body").active, "files");
});

test("Search off with only GitLab left above, without its mod: the upper half is hidden", () => {
  const tree = JSON.parse(composed(["search"], { settingsRaw: lowered("files", "sessions") })), upper = nodeOf(tree, "panel-body");
  assert.deepEqual([nodeOf(tree, "panel-upper").hidden, "active" in upper, upper.children.map(({ id, hidden }) => [id, hidden])], [true, false, [["gitlab", true]]]);
});

test("a base without a block, or with another mod in its place, stays as it is", () => {
  const old = JSON.stringify(without(shipped({ split: false }), ["quick-terminal", "search-keys", "status-stats"], ["toast"]));
  assert.equal(composed(["quick", "toast"], { text: old }), old);
  assert.deepEqual(JSON.parse(composed(["editor", "stats"], { text: old })), without(old, ["search", "machine-stats"]));
  const other = JSON.parse(shipped());
  nodeOf(other, "agents").content.mod = "agents";
  other.toast = "my-toast";
  assert.equal(composed(["agents", "toast"], { text: JSON.stringify(other) }), JSON.stringify(other));
});

test("switching a mod off and on again writes both layouts, back to the base's bytes; an edited one is left alone", async () => {
  const f = fixture(variant, glass);
  for (const v of [variant, glass]) for (const path of [source(v), layout(v), last(v)]) f.files.set(path, shipped({ of: v }));
  assert.deepEqual(statuses(await pass(f, null, off("agents"))), { [variant]: "written", [glass]: "written" });
  assert.equal(nodeOf(JSON.parse(f.files.get(layout(glass))), "agents"), undefined);
  assert.deepEqual(statuses(await pass(f, null, off("agents"))), { [variant]: "unchanged", [glass]: "unchanged" });
  const edited = f.files.get(layout(glass)).replace('"kumi Glass"', '"mine"');
  f.files.set(layout(glass), edited);
  assert.deepEqual(statuses(await pass(f, null, off())), { [variant]: "written", [glass]: "foreign" });
  assert.equal(f.files.get(layout()), shipped());
  assert.equal(f.files.get(layout(glass)), edited);
});
