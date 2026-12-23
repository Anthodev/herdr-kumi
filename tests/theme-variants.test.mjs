// lib/theme-variants.js: an accent and an opacity make a theme of its own name out of a shipped
// one. Names say what they hold, a shipped file is never written, and every accent stays readable.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { contrast, flat, mix, veil } from "../lib/color.js";
import {
  FAMILIES, LATTE, LIGHT_SURFACE, MOCHA, OWN, accentChoice, accentColor, parseTheme, prepareVariant, refreshVariants, themeBase,
  variantColors, variantName,
} from "../lib/theme-variants.js";

const read = name => JSON.parse(readFileSync(new URL(`../themes/${name}.json`, import.meta.url), "utf8"));
const SHIPPED = ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light", "catppuccin-mocha"];
const BASES = ["kumi-dark", "kumi-catppuccin", "kumi-light", "kumi-glass-dark", "kumi-glass-catppuccin", "kumi-glass-light"];
const ACCENTS = Object.keys(MOCHA);

test("both flavors have the same fourteen accents", () => {
  assert.equal(ACCENTS.length, 14);
  assert.deepEqual(Object.keys(LATTE), ACCENTS);
});

test("a name says its base, accent and opacity, and reads back", () => {
  for (const base of BASES) {
    const { family, glass } = parseTheme(base);
    for (const accent of [OWN, "mauve"]) {
      for (const opacity of [null, 0, 7, 57, 100]) {
        if (accent === OWN && !FAMILIES[family].own) continue;
        const v = parseTheme(variantName(base, accent, opacity));
        assert.equal(v.base, base);
        assert.equal(v.family, family);
        assert.equal(v.accent, FAMILIES[family].own && accent !== OWN);
        assert.equal(v.opacity, glass ? opacity : null);
      }
    }
  }
  assert.equal(variantName("kumi-dark", "mauve", 40), "kumi-dark-accent");
  assert.equal(variantName("kumi-glass-dark", "mauve", 40), "kumi-glass-dark-accent-40");
  assert.equal(variantName("kumi-glass-catppuccin", "mauve", 40), "kumi-glass-catppuccin-40");
  assert.equal(variantName("kumi-light", OWN, null), "kumi-light");
});

test("names from before the accents still read, and nothing else does", () => {
  for (const [name, base] of [["kumi-glass-dark-40", "kumi-glass-dark"], ["kumi-glass-catppuccin-0", "kumi-glass-catppuccin"],
    ["kumi-catppuccin", "kumi-catppuccin"], ["catppuccin-mocha", "kumi-catppuccin"]]) assert.equal(themeBase(name), base);
  for (const name of ["noctalia", "", null, undefined, "kumi-dark-40", "kumi-glass-dark-040", "kumi-glass-dark-101", "kumi-glass-dark-40-accent",
    "kumi-catppuccin-accent", "kumi-glass-catppuccin-accent-4", "kumi-dark-mauve", "kumi-dark-accent-accent", "my-kumi-dark"]) {
    assert.equal(parseTheme(name), null, String(name));
  }
});

test("the remembered accent: Catppuccin keeps its key and its lavender, Dark and Light start on their own", () => {
  assert.equal(FAMILIES.catppuccin.key, "kumi.accent");
  assert.equal(new Set(Object.values(FAMILIES).map(f => f.key)).size, 3);
  for (const junk of [undefined, null, "", "orange", 3, {}, "constructor"]) {
    assert.equal(accentChoice("catppuccin", junk), "lavender");
    assert.equal(accentChoice("dark", junk), OWN);
    assert.equal(accentChoice("light", junk), OWN);
  }
  assert.equal(accentChoice("catppuccin", OWN), "lavender");
  assert.equal(accentChoice("light", "teal"), "teal");
});

test("on Light, an accent is Latte's, darkened no further than it takes to read", () => {
  const { colors } = read("kumi-light");
  const surfaces = [colors.canvas, colors.chrome, colors.background];
  assert.ok(surfaces.every(s => contrast("#000000", s) >= contrast("#000000", LIGHT_SURFACE)), "LIGHT_SURFACE is the darkest");
  for (const name of ACCENTS) {
    const color = accentColor("light", name);
    for (const surface of surfaces) assert.ok(contrast(color, surface) >= 4.5, `${name} ${color} on ${surface}`);
    if (color !== LATTE[name].toLowerCase()) assert.ok(contrast(color, LIGHT_SURFACE) < 4.75, `${name}: ${color} is darker than needed`);
  }
});

test("every accent reads as text, and its own ink reads on it, in every theme", () => {
  for (const base of BASES) {
    const { source, family } = parseTheme(base);
    for (const accent of FAMILIES[family].own ? [OWN, ...ACCENTS] : ACCENTS) {
      const c = variantColors(base, read(source).colors, accent, null);
      for (const role of ["background", "chrome", "popover"]) {
        assert.ok(contrast(c.accent, c[role]) >= 4.5, `${base} ${accent} on ${role}`);
      }
      assert.ok(contrast(c.accent_foreground, c.accent) >= 4.5, `${base} ${accent}: ${c.accent_foreground} on ${c.accent}`);
    }
  }
});

test("an accent changes the accent alone: states and the terminal keep their colors", () => {
  for (const base of ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light"]) {
    const { colors } = read(base);
    const { accent, accent_foreground, ...rest } = variantColors(base, colors, "teal", null);
    const { accent: _a, accent_foreground: _f, ...before } = colors;
    assert.deepEqual(rest, before);
    assert.notEqual(accent, colors.accent);
    assert.ok(accent_foreground);
    assert.deepEqual(variantColors(base, colors, OWN, null), colors);
  }
});

test("Glass Catppuccin tints its selection with the accent, and an opacity comes last", () => {
  const { colors } = read("catppuccin-mocha");
  const c = variantColors("kumi-glass-catppuccin", colors, "peach", 40);
  assert.equal(c.selected, `${MOCHA.peach}24`);
  assert.equal(c.chrome, `${colors.chrome}66`);
  assert.equal(c.canvas, "#00000000", "transparent: eva.js's floatingBackground() knows Glass by it");
});

const RECORD = "/h/kumi/managed/variants.json";
/**
 * A home with the shipped themes. `writes`: the themes written, in order. As Herdr's, a write whose
 * `expected` is stale is refused; so is one to a path in `locked`.
 */
function home() {
  const files = new Map(SHIPPED.map(name => [`/h/mods/kumi-tabs/install/themes/${name}.json`, JSON.stringify(read(name))]));
  const writes = [], locked = new Set();
  const themePath = name => `/h/themes/${name}.json`;
  return { files, writes, locked, io: {
    readTextFile: async path => files.get(path) ?? null,
    writeTextFile: async (path, text, expected) => {
      if ([...locked].some(start => path.startsWith(start))) throw new Error(`${path}: permission denied`);
      if (expected !== (files.get(path) ?? null)) throw new Error(`${path}: stale`);
      files.set(path, text);
      if (path.startsWith("/h/themes/")) writes.push(path.slice("/h/themes/".length));
    },
    mkdir: async () => undefined,
  },
  text: name => files.get(themePath(name)) ?? null,
  put: (name, text) => files.set(themePath(name), text),
  theme: name => JSON.parse(files.get(themePath(name))),
  /** Another release's palette. */
  repaint: (source, color) => {
    const path = `/h/mods/kumi-tabs/install/themes/${source}.json`, data = JSON.parse(files.get(path));
    data.colors.background = color;
    files.set(path, JSON.stringify(data));
  },
  recorded: () => JSON.parse(files.get(RECORD) ?? '{"variants":{}}').variants,
  backups: () => [...files].filter(([path]) => path.startsWith("/h/kumi/backups/")).map(([path, text]) => [path.replace(/^.*\d{4}-\d\d-\d\d\//, ""), text]) };
}
const nothing = () => undefined;
const refresh = (h, names, shared = nothing) => refreshVariants(h.io, "/h", names, shared);
const EDITED = '{"name": "mine", "colors": {"background": "#123456"}}';

test("a shipped theme is used as it is and never written; a variant is written once", async () => {
  const h = home();
  for (const base of ["kumi-dark", "kumi-light", "kumi-glass-dark", "kumi-glass-light"]) {
    assert.equal(await prepareVariant(h.io, "/h", base, OWN, null), base);
  }
  assert.deepEqual(h.writes, []);
  assert.equal(await prepareVariant(h.io, "/h", "kumi-dark", "teal", null), "kumi-dark-accent");
  assert.equal(await prepareVariant(h.io, "/h", "kumi-dark", "teal", null), "kumi-dark-accent");
  assert.equal(await prepareVariant(h.io, "/h", "kumi-dark", "red", null), "kumi-dark-accent");
  assert.deepEqual(h.writes, ["kumi-dark-accent.json", "kumi-dark-accent.json"], "one file whatever the accent");
  assert.deepEqual(h.theme("kumi-dark-accent").ansi, read("kumi-dark").ansi);
  h.files.delete("/h/mods/kumi-tabs/install/themes/kumi-light.json");
  assert.equal(await prepareVariant(h.io, "/h", "kumi-light", "red", null), null);
});

test("after an update, the variants in use follow the new palette; other themes are left alone", async () => {
  const h = home();
  const shared = { "kumi.accent.dark": "teal", "kumi.accent": "green", "kumi.accent.light": null };
  const used = ["kumi-glass-dark-accent-40", "kumi-glass-light-40", "kumi-catppuccin", "kumi-dark", "catppuccin-mocha", "noctalia", undefined];
  for (const name of used.slice(0, 3)) h.files.set(`/h/themes/${name}.json`, '{"from": "the version before"}');
  await refreshVariants(h.io, "/h", used, key => shared[key]);
  assert.deepEqual(h.writes, ["kumi-glass-dark-accent-40.json", "kumi-glass-light-40.json", "kumi-catppuccin.json"]);
  assert.equal(h.theme("kumi-glass-dark-accent-40").colors.accent, MOCHA.teal);
  assert.equal(h.theme("kumi-glass-light-40").colors.accent, read("kumi-glass-light").colors.accent);
  assert.equal(h.theme("kumi-catppuccin").colors.accent, MOCHA.green);
  await refreshVariants(h.io, "/h", used, key => shared[key]);
  assert.equal(h.writes.length, 3, "up to date: nothing written");
  // The accent was given up while the other layout still names the variant.
  shared["kumi.accent.dark"] = OWN;
  await refreshVariants(h.io, "/h", used, key => shared[key]);
  assert.equal(h.theme("kumi-glass-dark-accent-40").colors.accent, read("kumi-glass-dark").colors.accent);
});

test("the palettes hold the design's contrasts", () => {
  const weak = [];
  for (const base of BASES) {
    const { source } = parseTheme(base);
    const c = variantColors(base, read(source).colors, accentChoice(parseTheme(base).family, null), null);
    // Glass is translucent: judge it over its own chrome, as if the desktop were of the same tone.
    const on = role => flat(c[role], mix(c.chrome, c.chrome, 0));
    const reads = (ink, surface, least, what) => {
      const ratio = contrast(ink, surface);
      if (ratio < least) weak.push(`${base}: ${what} ${ratio.toFixed(2)}`);
    };
    for (const role of ["background", "chrome", "popover"]) reads(c.dim, on(role), 4.5, `dim on ${role}`);
    // Never `dim` on the selection; under the pointer it may fade a little.
    for (const role of ["background", "chrome", "popover", "hover", "selected"]) {
      for (const ink of ["foreground", "muted"]) reads(c[ink], on(role), 4.5, `${ink} on ${role}`);
    }
    for (const state of ["working", "blocked", "done"]) reads(c[state], on("chrome"), 4.5, `${state} on chrome`);
    for (const state of ["blocked", "done"]) reads(c.solid_foreground, c[state], 4.5, `ink on a ${state} plate`);
    reads(c.solid_foreground, c.solid, 4.5, "a logo on its plate");
    reads(c.foreground, on("raised"), 4.5, "a quiet logo on its plate");
    // Titles and codes over a Spaces row's wash at its strongest, the right edge, selected or not.
    for (const [state, alpha] of [["blocked", 0.3], ["done", 0.18], ["working", 0.11]]) {
      for (const under of ["chrome", "selected"]) reads(c.muted, mix(on(under), c[state], alpha), 3.4, `muted on a ${state} wash over ${under}`);
    }
    if (!base.includes("light")) reads(flat(veil(c.working, "ad"), on("chrome")), on("chrome"), 4.5, "the warm ink");
    if (base.includes("glass")) assert.match(c.canvas, /00$/);
    else assert.equal(c.canvas.length, 7);
  }
  assert.deepEqual(weak, []);
});

test("start: a variant as Kumi left it follows the new palette, without a backup", async () => {
  const h = home();
  await prepareVariant(h.io, "/h", "kumi-catppuccin", "lavender", null);
  assert.deepEqual(h.recorded(), { "kumi-catppuccin": h.text("kumi-catppuccin") });
  h.repaint("catppuccin-mocha", "#010203");
  assert.deepEqual(await refresh(h, ["kumi-catppuccin"]), []);
  assert.equal(h.theme("kumi-catppuccin").colors.background, "#010203");
  assert.deepEqual(h.recorded(), { "kumi-catppuccin": h.text("kumi-catppuccin") });
  assert.deepEqual(h.backups(), []);
});

test("start: a variant edited since is left alone, at every start and through every palette", async () => {
  const h = home();
  await prepareVariant(h.io, "/h", "kumi-glass-dark", OWN, 57);
  h.put("kumi-glass-dark-57", EDITED);
  for (const color of ["#010203ff", "#020304ff"]) {
    h.repaint("kumi-glass-dark", color);
    assert.deepEqual(await refresh(h, ["kumi-glass-dark-57"]), []);
    assert.equal(h.text("kumi-glass-dark-57"), EDITED);
  }
  assert.deepEqual(h.backups(), []);
});

test("start: a variant from before the record is backed up once, then follows; an edit after that stays", async () => {
  const h = home();
  h.put("kumi-catppuccin", EDITED);
  assert.deepEqual(await refresh(h, ["kumi-catppuccin"]), []);
  assert.deepEqual(h.backups(), [["kumi-catppuccin.json", EDITED]]);
  assert.equal(h.theme("kumi-catppuccin").colors.accent, MOCHA.lavender);
  h.repaint("catppuccin-mocha", "#010203");
  await refresh(h, ["kumi-catppuccin"]);
  assert.equal(h.theme("kumi-catppuccin").colors.background, "#010203");
  assert.equal(h.backups().length, 1, "Kumi's own file needs none");
  h.put("kumi-catppuccin", EDITED);
  await refresh(h, ["kumi-catppuccin"]);
  assert.equal(h.text("kumi-catppuccin"), EDITED);
});

test("start: a file that already holds the new text is only recorded", async () => {
  const h = home();
  await prepareVariant(h.io, "/h", "kumi-dark", "teal", null);
  h.files.delete(RECORD);
  h.writes.length = 0;
  await refresh(h, ["kumi-dark-accent"], () => "teal");
  assert.deepEqual([h.writes, h.backups()], [[], []]);
  assert.deepEqual(h.recorded(), { "kumi-dark-accent": h.text("kumi-dark-accent") });
});

test("an unreadable record counts as none: nothing throws, nothing is lost, and it heals", async () => {
  for (const junk of ["", "{", "[]", "null", "3", '{"v":1}', '{"variants":[]}', '{"variants":{"kumi-catppuccin":7}}', '{"variants":{"__proto__":"x"}}']) {
    const h = home();
    h.files.set(RECORD, junk);
    h.put("kumi-catppuccin", EDITED);
    assert.deepEqual(await refresh(h, ["kumi-catppuccin"]), [], junk);
    assert.deepEqual(h.backups(), [["kumi-catppuccin.json", EDITED]], junk);
    assert.deepEqual(h.recorded(), { "kumi-catppuccin": h.text("kumi-catppuccin") }, junk);
  }
});

test("start: what can't be backed up, recorded or written stays as it is, and doesn't stop the others", async () => {
  // Without a record to say the next edit apart, a file that may be a person's isn't taken over.
  for (const path of ["/h/kumi/backups/", RECORD, "/h/themes/kumi-catppuccin.json"]) {
    const h = home();
    h.locked.add(path);
    h.put("kumi-catppuccin", EDITED);
    const problems = await refresh(h, ["kumi-catppuccin", "kumi-glass-light-40"]);
    assert.equal(problems.length, 1, path);
    assert.match(problems[0], /^kumi-catppuccin: /);
    assert.equal(h.text("kumi-catppuccin"), EDITED, path);
    assert.ok(h.text("kumi-glass-light-40"), path);
    h.locked.clear();
    assert.deepEqual(await refresh(h, ["kumi-catppuccin"]), []);
    assert.equal(h.theme("kumi-catppuccin").colors.accent, MOCHA.lavender, `${path}: and the next start catches up`);
    assert.deepEqual(h.backups(), [["kumi-catppuccin.json", EDITED]]);
  }
});

test("a file that can't be read is a problem to tell, not an error", async () => {
  const h = home(), read = h.io.readTextFile;
  h.io.readTextFile = async path => { if (path === RECORD || path === "/h/themes/kumi-catppuccin.json") throw new Error("not UTF-8"); return read(path); };
  const problems = await refresh(h, ["kumi-catppuccin", "kumi-glass-light-40"]);
  assert.deepEqual(problems, ["kumi-catppuccin: not UTF-8"]);
  assert.ok(h.text("kumi-glass-light-40"));
});

test("a click rewrites an edited variant, backed up first, and never over another backup", async () => {
  const h = home();
  await prepareVariant(h.io, "/h", "kumi-dark", "teal", null);
  h.put("kumi-dark-accent", EDITED);
  assert.equal(await prepareVariant(h.io, "/h", "kumi-dark", "red", null), "kumi-dark-accent");
  assert.equal(h.theme("kumi-dark-accent").colors.accent, MOCHA.red);
  h.put("kumi-dark-accent", `${EDITED}\n`);
  await prepareVariant(h.io, "/h", "kumi-dark", "red", null);
  h.put("kumi-dark-accent", EDITED);
  await prepareVariant(h.io, "/h", "kumi-dark", "red", null);
  assert.deepEqual(h.backups(), [["kumi-dark-accent.json", EDITED], ["kumi-dark-accent.1.json", `${EDITED}\n`]], "the same text is kept once");
  assert.deepEqual(await refresh(h, ["kumi-dark-accent"], () => "blue"), []);
  assert.equal(h.theme("kumi-dark-accent").colors.accent, MOCHA.blue, "Kumi's again");
});

test("a click whose backup fails changes nothing and says so; a record that fails doesn't stop it", async () => {
  const h = home();
  h.put("kumi-dark-accent", EDITED);
  h.locked.add("/h/kumi/backups/");
  await assert.rejects(prepareVariant(h.io, "/h", "kumi-dark", "red", null), /backup/);
  assert.equal(h.text("kumi-dark-accent"), EDITED);
  h.locked.clear();
  h.locked.add(RECORD);
  assert.equal(await prepareVariant(h.io, "/h", "kumi-dark", "red", null), "kumi-dark-accent");
  assert.equal(h.theme("kumi-dark-accent").colors.accent, MOCHA.red);
});

test("the record keeps the variants that have a file, those written last, and two writers at once", async () => {
  const h = home();
  await Promise.all([prepareVariant(h.io, "/h", "kumi-glass-dark", OWN, 40), prepareVariant(h.io, "/h", "kumi-glass-light", OWN, 40)]);
  assert.deepEqual(Object.keys(h.recorded()).sort(), ["kumi-glass-dark-40", "kumi-glass-light-40"]);
  h.files.delete("/h/themes/kumi-glass-dark-40.json");
  await prepareVariant(h.io, "/h", "kumi-glass-light", OWN, 41);
  assert.deepEqual(Object.keys(h.recorded()), ["kumi-glass-light-40", "kumi-glass-light-41"]);
  for (let opacity = 0; opacity <= 100; opacity++) await prepareVariant(h.io, "/h", "kumi-glass-dark", OWN, opacity);
  const names = Object.keys(h.recorded());
  assert.equal(names.length, 40);
  assert.equal(names.at(-1), "kumi-glass-dark-100");
});
