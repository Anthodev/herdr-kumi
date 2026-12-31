import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  BUILTIN_PANELS, BUILTIN_PANEL_IDS, PANEL_SETTINGS_KEY,
  discoverPanelMods, extId, extName, normalizePanelSettings, panelEntries, panelIconChoices, withPanelHalves,
  withPanelOpens, withPanelShown, waitsForMod,
} from "../lib/panel-settings.js";

const builtinItems = (enabled = true) => BUILTIN_PANEL_IDS.map((id) => ({ id, enabled }));

test("builtin panels keep the panel-body order and the shared key", () => {
  assert.equal(PANEL_SETTINGS_KEY, "kumi.panelSettings");
  assert.deepEqual(BUILTIN_PANEL_IDS, ["files", "search", "sessions", "gitlab"]);
  assert.deepEqual(BUILTIN_PANELS.map((panel) => [panel.id, panel.mod, panel.title]), [
    ["files", "kumi-files", "Files"],
    ["search", "kumi-project-search", "Search"],
    ["sessions", "kumi-sessions", "Sessions"],
    ["gitlab", "gitlab-reviews", "GitLab"],
  ]);
});

test("ext ids round-trip a folder name and reject anything else", () => {
  assert.equal(extId("my-mod"), "ext-my-mod");
  assert.equal(extId("my_mod.2"), "ext-my_mod.2");
  assert.equal(extName("ext-my-mod"), "my-mod");
  for (const bad of ["", "../x", "a/b", "-x", ".x", "x y", null, 42, undefined]) {
    assert.equal(extId(bad), null);
  }
  for (const bad of ["", "ext-", "files", "ext-../x", null, 42, undefined]) {
    assert.equal(extName(bad), null);
  }
  assert.equal(extName("ext-../x"), null);
  assert.equal(extName("ext-a/b"), null);
});

test("an absent or invalid setting defaults to the enabled builtins", () => {
  const expected = { v: 1, items: builtinItems() };
  const invalid = [undefined, null, 42, "x", [], {}, { v: 2, items: [] }, { v: 1 },
    { v: 1, items: "x" }, { items: [] }];
  for (const raw of invalid) assert.deepEqual(normalizePanelSettings(raw), expected, String(raw));
});

test("normalization keeps order, first duplicate wins, missing builtins join enabled", () => {
  const raw = { v: 1, items: [
    { id: "sessions", enabled: false },
    { id: "ext-zeta", enabled: true },
    { id: "sessions", enabled: true },
    { id: "ext-zeta", enabled: false },
  ] };
  // A missing builtin joins right after the last present builtin before it, so
  // gitlab lands after sessions and before the external that followed it.
  assert.deepEqual(normalizePanelSettings(raw), { v: 1, items: [
    { id: "files", enabled: true },
    { id: "search", enabled: true },
    { id: "sessions", enabled: false },
    { id: "gitlab", enabled: true },
    { id: "ext-zeta", enabled: true },
  ] });
});

test("a full custom order is preserved as-is", () => {
  const items = [
    { id: "gitlab", enabled: false },
    { id: "ext-foo", enabled: true },
    { id: "sessions", enabled: true },
    { id: "files", enabled: false },
    { id: "search", enabled: true },
  ];
  assert.deepEqual(normalizePanelSettings({ v: 1, items }), { v: 1, items });
});

test("invalid entries are dropped, a missing enabled means true", () => {
  const raw = { v: 1, items: [
    null, "files", 42, [], { enabled: true }, { id: 42, enabled: true },
    { id: "editor", enabled: true }, { id: "ext-", enabled: true },
    { id: "ext-a/b", enabled: true }, { id: "ext-../x", enabled: true },
    { id: "ext-bad", enabled: "yes" }, { id: "ext-ok" },
    { id: "files", enabled: false },
  ] };
  assert.deepEqual(normalizePanelSettings(raw).items, [
    { id: "ext-ok", enabled: true },
    { id: "files", enabled: false },
    { id: "search", enabled: true },
    { id: "sessions", enabled: true },
    { id: "gitlab", enabled: true },
  ]);
});

test("someone who updates gets GitLab at its place, their own order and choices kept", () => {
  const items = [
    { id: "sessions", enabled: false, half: "lower" }, { id: "ext-foo", enabled: true },
    { id: "search", enabled: true }, { id: "files", enabled: true, icon: "mods/kumi-files/search.svg" },
  ];
  const { items: after } = normalizePanelSettings({ v: 1, items });
  assert.deepEqual(after.filter(({ id }) => id !== "gitlab"), items);
  assert.deepEqual(after.find(({ id }) => id === "gitlab"), { id: "gitlab", enabled: true });
  assert.equal(after.findIndex(({ id }) => id === "gitlab"), after.findIndex(({ id }) => id === "sessions") + 1,
    "right after Sessions, before the external that followed it");
  const first = normalizePanelSettings({ v: 1, items: ["files", "search", "sessions"].map(id => ({ id, enabled: true })) });
  assert.deepEqual(first.items.map(({ id }) => id), BUILTIN_PANEL_IDS, "after Sessions for who changed nothing");
});

test("a saved Notes choice from before is dropped, and no entry comes back", () => {
  const raw = { v: 1, items: [
    { id: "notes", enabled: false, half: "lower", icon: "mods/kumi-notes/list-todo.svg" },
    { id: "files", enabled: true },
  ] };
  const { items } = normalizePanelSettings(raw);
  assert.ok(!items.some(({ id }) => id === "notes"));
  assert.deepEqual(items.find(({ id }) => id === "files"), { id: "files", enabled: true }, "the other choices are kept");
  assert.deepEqual(new Set(items.map(({ id }) => id)), new Set(BUILTIN_PANEL_IDS));
  const entries = panelEntries(raw, [{ name: "kumi-notes", title: "Notes", icon: null, eligible: false, overlay: false }]);
  assert.ok(!entries.some((entry) => entry.id === "notes" || entry.name === "kumi-notes" && entry.enabled));
});

test("normalization does not mutate its input", () => {
  const raw = { v: 1, items: [{ id: "ext-foo", enabled: false }] };
  const copy = structuredClone(raw);
  const result = normalizePanelSettings(raw);
  result.items[0].enabled = true;
  result.items.push({ id: "ext-bar", enabled: true });
  assert.deepEqual(raw, copy);
});

test("absent externals are unlisted without catalog, appended disabled with one", () => {
  const catalog = [
    { name: "zeta", eligible: true },
    { name: "kumi-thing", eligible: true },
    { name: "alpha", eligible: false },
    "solo",
    { name: "gitlab-reviews", eligible: true },
    { id: "ext-beta", eligible: true },
  ];
  const withCatalog = normalizePanelSettings(undefined, catalog);
  assert.deepEqual(withCatalog.items, [
    ...builtinItems(),
    { id: "ext-zeta", enabled: false },
    { id: "ext-solo", enabled: false },
    { id: "ext-beta", enabled: false },
  ]);
  assert.deepEqual(normalizePanelSettings(undefined).items, builtinItems());
  assert.deepEqual(normalizePanelSettings(undefined, "nope").items, builtinItems());
});

test("a choice for an uninstalled mod is kept and reappears with the mod", () => {
  const kept = normalizePanelSettings({ v: 1, items: [{ id: "ext-back", enabled: true }] },
    [{ name: "other", eligible: true }]);
  assert.deepEqual(kept.items.find((item) => item.id === "ext-back"), { id: "ext-back", enabled: true });

  const gone = panelEntries(kept, [{ name: "other", title: "Other", icon: null, eligible: true, overlay: false }]);
  assert.deepEqual(gone.find((entry) => entry.id === "ext-back"), {
    id: "ext-back", kind: "external", name: "back", title: "back", icon: null, iconSource: null,
    enabled: true, installed: false, eligible: false, overlay: false, overlaySize: null, half: "upper", opens: "sidebar",
  });

  const back = panelEntries(kept, [{
    name: "back", title: "Back", icon: "mods/back/icon.svg", eligible: true, overlay: true,
  }]);
  assert.deepEqual(back.find((entry) => entry.id === "ext-back"), {
    id: "ext-back", kind: "external", name: "back", title: "Back", icon: "mods/back/icon.svg",
    iconSource: "mod", enabled: true, installed: true, eligible: true, overlay: true, overlaySize: null, half: "upper", opens: "sidebar",
  });
});

test("a panel keeps a well-formed icon choice; anything else is dropped", () => {
  const raw = { v: 1, items: [
    { id: "ext-git", enabled: true, icon: "mods/kumi-files/branch.svg" },
    { id: "ext-gone", enabled: false, icon: "mods/gone/icon.svg" },
    { id: "files", enabled: true, icon: "mods/kumi-files/search.svg" },
    { id: "gitlab", enabled: false, icon: "mods/kumi-side/icons/lucide/gitlab.svg" },
    { id: "search", enabled: true, icon: "mods/../x.svg" },
    { id: "ext-null", enabled: true, icon: null },
    { id: "ext-lucide", enabled: true, icon: "mods/kumi-side/icons/lucide/git-branch-plus.svg" },
  ] };
  const lucide = "mods/kumi-side/icons/lucide";
  const bad = ["", "x", 42, {}, "/mods/a/b.svg", "mods/a/b.png", "mods/a/b/c.svg",
    "mods/../b.svg", "mods/a/../b.svg", "mods/a..b/c.svg", "mods/a/..svg", "mods/a/.svg",
    "mods//b.svg", "mods/a/b.svg/", "mods/a/b c.svg", "mods/a\\b/c.svg", "./mods/a/b.svg",
    "mods/a/b.SVG", `mods/a/${"x".repeat(200)}.svg`,
    `${lucide}/Git.svg`, `${lucide}/git_branch.svg`, `${lucide}/../x.svg`, `${lucide}/.svg`, `${lucide}/a/b.svg`,
    `${lucide}/x.png`, "mods/kumi-side/icons/other/x.svg", "mods/kumi-files/icons/lucide/x.svg", `/${lucide}/x.svg`,
    "icons/lucide/x.svg", `${lucide}/x.svg/`, `${lucide}/a.b.svg`, `${lucide}/${"x".repeat(200)}.svg`,
    "kumi/icons/lucide/Git.svg", "kumi/icons/lucide/../x.svg", "kumi/icons/other/x.svg", "/kumi/icons/lucide/x.svg",
    "kumi/icons/lucide/x.svg/", `kumi/icons/lucide/${"x".repeat(200)}.svg`, "mods/project-search/../x.svg",
    "mods/go-to/a/b.svg"];
  bad.forEach((icon, i) => raw.items.push({ id: `ext-bad${i}`, enabled: true, icon }));

  const { items } = normalizePanelSettings(raw, [{ name: "git", eligible: true }]);
  const byId = new Map(items.map((item) => [item.id, item]));
  assert.deepEqual(byId.get("ext-git"), { id: "ext-git", enabled: true, icon: "mods/kumi-files/branch.svg" });
  assert.deepEqual(byId.get("ext-gone"), { id: "ext-gone", enabled: false, icon: "mods/gone/icon.svg" });
  assert.deepEqual(byId.get("files"), { id: "files", enabled: true, icon: "mods/kumi-files/search.svg" });
  assert.deepEqual(byId.get("gitlab"), { id: "gitlab", enabled: false, icon: "mods/kumi-side/icons/lucide/gitlab.svg" });
  assert.deepEqual(byId.get("search"), { id: "search", enabled: true });
  assert.deepEqual(byId.get("sessions"), { id: "sessions", enabled: true });
  assert.deepEqual(byId.get("ext-null"), { id: "ext-null", enabled: true });
  assert.deepEqual(byId.get("ext-lucide"), { id: "ext-lucide", enabled: true, icon: "mods/kumi-side/icons/lucide/git-branch-plus.svg" });
  bad.forEach((icon, i) => {
    assert.deepEqual(items.find((item) => item.id === `ext-bad${i}`), { id: `ext-bad${i}`, enabled: true },
      String(icon));
  });
  const again = normalizePanelSettings({ v: 1, items }, [{ name: "git", eligible: true }]);
  assert.deepEqual(again.items, items);
});

test("an icon saved at an old place moves: link.sh's Lucide link, and the Power Tools mods Kumi now clones", () => {
  const cloned = ["hide-names", "project-search", "machine-stats", "pane-menu", "editor-links", "toast-names",
    "go-to", "go-to-file", "file-editor"];
  const raw = { v: 1, items: [
    // As the live install stores Files' icon.
    { id: "files", enabled: true, icon: "kumi/icons/lucide/file-stack.svg" },
    { id: "search", enabled: true, icon: "mods/project-search/refresh.svg" },
    { id: "gitlab", enabled: false, icon: "mods/gitlab-reviews/gitlab-color.svg" },
    { id: "ext-near", enabled: true, icon: "mods/go-to-files/icon.svg" },
    { id: "ext-kumi", enabled: true, icon: "mods/kumi-go-to/icon.svg" },
    { id: "ext-new", enabled: true, icon: "mods/kumi-side/icons/lucide/box.svg" },
    ...cloned.map((name) => ({ id: `ext-was-${name}`, enabled: false, icon: `mods/${name}/icon.svg` })),
  ] };
  const { items } = normalizePanelSettings(raw);
  const icon = (id) => items.find((item) => item.id === id).icon;
  assert.equal(icon("files"), "mods/kumi-side/icons/lucide/file-stack.svg");
  assert.equal(icon("search"), "mods/kumi-project-search/refresh.svg");
  assert.equal(icon("gitlab"), "mods/gitlab-reviews/gitlab-color.svg", "a companion keeps its folder");
  assert.equal(icon("ext-near"), "mods/go-to-files/icon.svg", "a whole folder name, not a prefix");
  assert.equal(icon("ext-kumi"), "mods/kumi-go-to/icon.svg");
  assert.equal(icon("ext-new"), "mods/kumi-side/icons/lucide/box.svg");
  for (const name of cloned) assert.equal(icon(`ext-was-${name}`), `mods/kumi-${name}/icon.svg`, name);
  assert.deepEqual(normalizePanelSettings({ v: 1, items }).items, items);

  const files = panelEntries(raw).find((entry) => entry.id === "files");
  assert.deepEqual([files.icon, files.iconSource], ["mods/kumi-side/icons/lucide/file-stack.svg", "user"]);
  assert.deepEqual(raw.items[0], { id: "files", enabled: true, icon: "kumi/icons/lucide/file-stack.svg" });
});

test("panelEntries shows the user's icon, else the mod's, else none (the initial)", () => {
  const catalog = [
    { name: "own", title: "Own", icon: "mods/own/icon.svg", eligible: true },
    { name: "bare", title: "Bare", icon: null, eligible: true },
  ];
  const entries = panelEntries({ v: 1, items: [
    { id: "ext-own", enabled: true, icon: "mods/kumi-files/branch.svg" },
    { id: "ext-bare", enabled: true, icon: "mods/kumi-side/icons/lucide/box.svg" },
    { id: "ext-away", enabled: true, icon: "mods/kumi-sessions/clock.svg" },
    { id: "search", enabled: true, icon: "mods/kumi-files/branch.svg" },
  ] }, catalog);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const icons = (id) => [byId.get(id).icon, byId.get(id).iconSource];
  assert.deepEqual(icons("ext-own"), ["mods/kumi-files/branch.svg", "user"]);
  assert.deepEqual(icons("ext-bare"), ["mods/kumi-side/icons/lucide/box.svg", "user"]);
  assert.deepEqual(icons("ext-away"), ["mods/kumi-sessions/clock.svg", "user"]);
  assert.deepEqual(icons("search"), ["mods/kumi-files/branch.svg", "user"]);
  assert.deepEqual(icons("sessions"), ["mods/kumi-sessions/clock.svg", "mod"]);
  assert.deepEqual(icons("files"), ["mods/kumi-side/icons/lucide/folder.svg", "mod"]);
  const bare = panelEntries({ v: 1, items: [{ id: "ext-bare", enabled: true }] }, catalog).find((entry) => entry.id === "ext-bare");
  assert.deepEqual([bare.icon, bare.iconSource], [null, null]);

  const own = (items) => panelEntries({ v: 1, items }, catalog).find((entry) => entry.id === "ext-own");
  const cleared = own([{ id: "ext-own", enabled: true }]);
  assert.deepEqual([cleared.icon, cleared.iconSource], ["mods/own/icon.svg", "mod"]);
  const invalid = own([{ id: "ext-own", enabled: true, icon: "mods/../x.svg" }]);
  assert.deepEqual([invalid.icon, invalid.iconSource], ["mods/own/icon.svg", "mod"]);
});

test("the icon picker offers the mod's svgs and Kumi's, one per file name, bounded", () => {
  const many = Array.from({ length: 60 }, (_, i) => `mods/kumi-zz/m${String(i).padStart(2, "0")}.svg`);
  const catalog = [
    { name: "git", icon: "mods/git/icon.svg", svgs: ["mods/git/claude.svg", "mods/git/commit.svg",
      "mods/git/icon.svg", "mods/../evil.svg"] },
    { name: "kumi-files", icon: null, svgs: ["mods/kumi-files/branch.svg", "mods/kumi-files/search.svg"] },
    { name: "kumi-sessions", icon: null, svgs: ["mods/kumi-sessions/clock.svg", "mods/kumi-sessions/search.svg"] },
    { name: "other", icon: null, svgs: ["mods/other/x.svg"] },
    { name: "kumi-lucide", icon: null, svgs: ["kumi/icons/lucide/box.svg"] },
    { name: "kumi-zz", icon: null, svgs: many },
    { name: "kumi-odd", icon: null },
  ];
  const choices = panelIconChoices("git", catalog);
  assert.equal(choices.modIcon, "mods/git/icon.svg");
  assert.deepEqual(choices.own, ["mods/git/claude.svg", "mods/git/commit.svg"]);
  assert.deepEqual(choices.kumi.slice(0, 4), ["mods/kumi-files/branch.svg", "mods/kumi-files/search.svg",
    "mods/kumi-sessions/clock.svg", "mods/kumi-zz/m00.svg"]);
  assert.equal(choices.kumi.length, 48);
  assert.equal(new Set(choices.kumi).size, 48);

  assert.deepEqual(panelIconChoices("absent", catalog).own, []);
  assert.equal(panelIconChoices("absent", catalog).modIcon, null);
  assert.deepEqual(panelIconChoices("git", undefined), { modIcon: null, own: [], kumi: [] });
});

test("a builtin's picker offers its predefined icon, its mod's svgs, then Kumi's not yet offered", () => {
  const catalog = [
    { name: "gitlab-reviews", icon: "mods/gitlab-reviews/icon.svg", eligible: false,
      svgs: ["mods/gitlab-reviews/gitlab-color.svg", "mods/gitlab-reviews/gitlab.svg", "mods/gitlab-reviews/icon.svg"] },
    { name: "kumi-files", icon: null, eligible: false, svgs: ["mods/kumi-files/branch.svg", "mods/kumi-files/search.svg"] },
    { name: "kumi-sessions", icon: null, eligible: false,
      svgs: ["mods/kumi-sessions/clock.svg", "mods/kumi-sessions/search.svg"] },
  ];
  assert.deepEqual(panelIconChoices("gitlab-reviews", catalog), {
    modIcon: "mods/gitlab-reviews/gitlab.svg",
    own: ["mods/gitlab-reviews/gitlab-color.svg", "mods/gitlab-reviews/icon.svg"],
    kumi: ["mods/kumi-files/branch.svg", "mods/kumi-files/search.svg", "mods/kumi-sessions/clock.svg"],
  });
  assert.deepEqual(panelIconChoices("kumi-files", catalog), {
    modIcon: "mods/kumi-side/icons/lucide/folder.svg", own: ["mods/kumi-files/branch.svg", "mods/kumi-files/search.svg"],
    kumi: ["mods/kumi-sessions/clock.svg"],
  });
  assert.deepEqual(panelIconChoices("kumi-project-search", catalog), {
    modIcon: "mods/kumi-files/search.svg", own: [],
    kumi: ["mods/kumi-files/branch.svg", "mods/kumi-sessions/clock.svg"],
  });
});

function fakeFs(mods, rootExtra = []) {
  const files = new Map();
  const dirs = new Map([["/mods", [...Object.keys(mods), ...rootExtra]]]);
  for (const [name, mod] of Object.entries(mods)) {
    const dir = `/mods/${name}`;
    const entries = [...(mod.main ? ["main.js"] : []), ...(mod.files ?? [])];
    if (mod.manifest !== undefined || mod.manifestText !== undefined) entries.push("mod.json");
    dirs.set(dir, mod.entries ?? entries);
    if (mod.manifestText !== undefined) files.set(`${dir}/mod.json`, mod.manifestText);
    if (mod.manifest !== undefined) files.set(`${dir}/mod.json`, JSON.stringify(mod.manifest));
    if (mod.main) files.set(`${dir}/main.js`, "// view");
    for (const file of mod.files ?? []) files.set(`${dir}/${file}`, "<svg/>");
  }
  return {
    modsDir: "/mods",
    readDir: async (path) => {
      if (!dirs.has(path)) throw new Error(`no dir ${path}`);
      return [...dirs.get(path)];
    },
    readText: async (path) => files.get(path) ?? null,
  };
}

test("discovery classifies mods, sorts by name and takes only an identity icon", async () => {
  const io = fakeFs({
    "zeta-mod": { manifest: { title: "Zeta" }, main: true, files: ["b.svg", "a.svg"] },
    "alpha-mod": { manifest: { title: "Alpha", place: "right", overlay: { kind: "popup" } },
      main: true, files: ["zebra.svg", "icon.svg", "alpha-mod.svg"] },
    "beta-mod": { manifest: {}, main: true, files: ["aaa.svg", "zzz.svg", "beta-mod.svg"] },
    "delta-overlay": { manifest: { overlay: true }, main: true },
    "epsilon-none": { manifest: { place: "none" }, main: true },
    "gamma-no-view": { manifest: { title: "Gamma" } },
    "kumi-thing": { manifest: { title: "Thing" }, main: true, files: ["icon.svg"] },
    "kumi-files": { manifest: { title: "Files" }, main: true },
    "kumi-sessions": { manifest: { title: "Sessions" }, main: true },
    "kumi-project-search": { manifest: { title: "Search" }, main: true },
    // Power Tools' own Search, which Kumi no longer uses: an ordinary external.
    "project-search": { manifest: { title: "Search" }, main: true },
    "gitlab-reviews": { manifest: { title: "GitLab" }, main: true },
    "broken": { manifestText: "{not json", main: true, files: ["icon.svg"] },
    "broken-array": { manifestText: "[1,2]", main: true },
    "not-a-mod": { main: true },
    ".secret": { manifest: { title: "Secret" }, main: true },
  }, ["README.md"]);
  const catalog = await discoverPanelMods(io);
  assert.deepEqual(catalog.map((entry) => entry.name), [
    "alpha-mod", "beta-mod", "broken", "broken-array", "delta-overlay", "epsilon-none",
    "gamma-no-view", "gitlab-reviews", "kumi-files", "kumi-project-search", "kumi-sessions", "kumi-thing",
    "project-search", "zeta-mod",
  ]);
  const byName = new Map(catalog.map((entry) => [entry.name, entry]));
  assert.deepEqual(byName.get("alpha-mod"), {
    name: "alpha-mod", title: "Alpha", place: "right", overlay: true, overlaySize: { width: null, height: null },
    icon: "mods/alpha-mod/icon.svg",
    svgs: ["mods/alpha-mod/alpha-mod.svg", "mods/alpha-mod/icon.svg", "mods/alpha-mod/zebra.svg"],
    eligible: true, reason: null,
  });
  assert.deepEqual(byName.get("beta-mod"), {
    name: "beta-mod", title: "beta-mod", place: null, overlay: false, overlaySize: null,
    icon: "mods/beta-mod/beta-mod.svg",
    svgs: ["mods/beta-mod/aaa.svg", "mods/beta-mod/beta-mod.svg", "mods/beta-mod/zzz.svg"],
    eligible: true, reason: null,
  });
  assert.equal(byName.get("zeta-mod").icon, null);
  assert.deepEqual(byName.get("zeta-mod").svgs, ["mods/zeta-mod/a.svg", "mods/zeta-mod/b.svg"]);
  assert.deepEqual(byName.get("kumi-thing").svgs, ["mods/kumi-thing/icon.svg"]);
  assert.equal(byName.get("delta-overlay").eligible, true);
  assert.equal(byName.get("delta-overlay").overlay, true);
  assert.equal(byName.get("epsilon-none").eligible, true);
  assert.equal(byName.get("epsilon-none").place, "none");
  assert.deepEqual(byName.get("gamma-no-view"), {
    name: "gamma-no-view", title: "Gamma", place: null, overlay: false, overlaySize: null,
    icon: null, svgs: [], eligible: false, reason: "no-view",
  });
  for (const name of ["kumi-files", "kumi-sessions", "kumi-project-search", "gitlab-reviews"]) {
    assert.equal(byName.get(name).eligible, false, name);
    assert.equal(byName.get(name).reason, "builtin", name);
  }
  assert.equal(byName.get("project-search").reason, null);
  assert.equal(byName.get("kumi-thing").reason, "kumi");
  assert.deepEqual(byName.get("broken"), {
    name: "broken", title: "broken", place: null, overlay: false, overlaySize: null,
    icon: "mods/broken/icon.svg", svgs: ["mods/broken/icon.svg"], eligible: false, reason: "invalid",
  });
  assert.equal(byName.get("broken-array").reason, "invalid");
});

test("discovery never takes a mod's UI svg as its icon, and bounds its svgs", async () => {
  const ui = Array.from({ length: 60 }, (_, i) => `u${String(i).padStart(2, "0")}.svg`);
  const catalog = await discoverPanelMods(fakeFs({
    "git-panel": { manifest: { title: "Git Panel" }, main: true,
      files: ["trash.svg", "claude.svg", "commit.svg", "bad name.svg", "notes.md"] },
    "busy": { manifest: {}, main: true, files: ui },
  }));
  const byName = new Map(catalog.map((entry) => [entry.name, entry]));
  assert.equal(byName.get("git-panel").icon, null);
  assert.deepEqual(byName.get("git-panel").svgs,
    ["mods/git-panel/claude.svg", "mods/git-panel/commit.svg", "mods/git-panel/trash.svg"]);
  assert.equal(byName.get("busy").icon, null);
  assert.deepEqual(byName.get("busy").svgs, ui.slice(0, 48).map((file) => `mods/busy/${file}`));
});

test("discovery falls back to readText probes without a directory listing", async () => {
  const texts = new Map([
    ["/mods/fallback/mod.json", JSON.stringify({ title: "Fallback" })],
    ["/mods/fallback/main.js", "// view"],
    ["/mods/fallback/icon.svg", "<svg/>"],
  ]);
  const catalog = await discoverPanelMods({
    modsDir: "/mods",
    readDir: async (path) => {
      if (path === "/mods") return ["fallback"];
      throw new Error("no listing");
    },
    readText: async (path) => texts.get(path) ?? null,
  });
  assert.deepEqual(catalog, [{
    name: "fallback", title: "Fallback", place: null, overlay: false, overlaySize: null,
    icon: "mods/fallback/icon.svg", svgs: [], eligible: true, reason: null,
  }]);
});

test("discovery distinguishes a failed root listing from a confirmed empty listing", async () => {
  const readText = async () => null;
  await assert.rejects(discoverPanelMods({
    readDir: async () => { throw new Error("gone"); },
    readText,
  }), /gone/);
  await assert.rejects(discoverPanelMods({ readDir: async () => null, readText }), TypeError);
  await assert.rejects(discoverPanelMods({}), TypeError);
  assert.deepEqual(await discoverPanelMods({ readDir: async () => [], readText }), []);
});

test("an fs-based discovery follows a symlinked mod folder", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kumi-panel-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = join(root, "target");
  mkdirSync(target);
  writeFileSync(join(target, "mod.json"), JSON.stringify({ title: "Linked", place: "right" }));
  writeFileSync(join(target, "main.js"), "// view");
  writeFileSync(join(target, "icon.svg"), "<svg/>");
  writeFileSync(join(target, "other.svg"), "<svg/>");
  const modsDir = join(root, "mods");
  mkdirSync(modsDir);
  symlinkSync(target, join(modsDir, "linked"), "dir");
  const plain = join(modsDir, "plain");
  mkdirSync(plain);
  writeFileSync(join(plain, "mod.json"), "{}");
  writeFileSync(join(plain, "main.js"), "// view");

  const catalog = await discoverPanelMods({
    modsDir,
    readDir: async (path) => readdirSync(path),
    readText: async (path) => {
      try { return readFileSync(path, "utf8"); } catch { return null; }
    },
  });
  assert.deepEqual(catalog.map((entry) => entry.name), ["linked", "plain"]);
  assert.deepEqual(catalog[0], {
    name: "linked", title: "Linked", place: "right", overlay: false, overlaySize: null,
    icon: "mods/linked/icon.svg", svgs: ["mods/linked/icon.svg", "mods/linked/other.svg"],
    eligible: true, reason: null,
  });
});

test("panelEntries describes builtins and appends catalog externals disabled", () => {
  const catalog = [
    { name: "alpha", title: "Alpha", icon: "mods/alpha/icon.svg", eligible: true, overlay: false },
    { name: "kumi-files", title: "Files", icon: null, eligible: false, overlay: false },
    { name: "kumi-thing", title: "Thing", icon: null, eligible: false, overlay: false },
    { name: "no-view", title: "No View", icon: null, eligible: false, overlay: false },
  ];
  const entries = panelEntries({ v: 1, items: [{ id: "files", enabled: false }] }, catalog);
  assert.deepEqual(entries.map((entry) => entry.id),
    ["files", "search", "sessions", "gitlab", "ext-alpha"]);
  assert.deepEqual(entries[0], {
    id: "files", kind: "builtin", name: "kumi-files", title: "Files",
    icon: "mods/kumi-side/icons/lucide/folder.svg", iconSource: "mod", enabled: false, installed: true, eligible: true, overlay: false, overlaySize: null, half: "upper", opens: "sidebar",
  });
  assert.deepEqual(entries.at(-1), {
    id: "ext-alpha", kind: "external", name: "alpha", title: "Alpha", icon: "mods/alpha/icon.svg",
    iconSource: "mod", enabled: false, installed: true, eligible: true, overlay: false, overlaySize: null, half: "upper", opens: "sidebar",
  });
});

test("panelEntries keeps a stored ineligible external flagged, not dropped", () => {
  const entries = panelEntries(
    { v: 1, items: [{ id: "ext-kumi-thing", enabled: true }] },
    [{ name: "kumi-thing", title: "Thing", icon: null, eligible: false, overlay: false }],
  );
  const entry = entries.find((item) => item.id === "ext-kumi-thing");
  assert.equal(entry.installed, true);
  assert.equal(entry.eligible, false);
  assert.equal(entry.enabled, true);
});

test("a builtin counts installed once a discovered catalog lists its mod folder", () => {
  const discovered = [
    { name: "kumi-files", title: "Files", icon: null, eligible: false, reason: "builtin" },
    { name: "kumi-project-search", title: "Search", icon: null, eligible: false, reason: "builtin" },
    { name: "kumi-sessions", title: "Sessions", icon: null, eligible: false, reason: "builtin" },
    { name: "kumi-tabs", title: "Tabs", icon: null, eligible: false, reason: "kumi" },
    { name: "project-search", title: "Search", icon: null, eligible: true, reason: null },
  ];
  const installed = (catalog) => Object.fromEntries(panelEntries(undefined, catalog)
    .filter((entry) => entry.kind === "builtin").map((entry) => [entry.id, entry.installed]));
  const all = { files: true, search: true, sessions: true, gitlab: true };
  assert.deepEqual(installed(discovered), { ...all, gitlab: false }, "GitLab without gitlab-reviews");
  assert.deepEqual(installed(discovered.filter((entry) => entry.name !== "kumi-project-search")),
    { ...all, search: false, gitlab: false }, "Power Tools' project-search is not Kumi's Search");
  assert.deepEqual(installed([...discovered, { name: "gitlab-reviews", eligible: false, reason: "builtin" }]), all);
  // Nothing discovered yet (kumi-tabs before its first run): every builtin keeps its button.
  for (const catalog of [undefined, null, [], "nope"]) assert.deepEqual(installed(catalog), all, String(catalog));

  const gitlab = panelEntries({ v: 1, items: [{ id: "gitlab", enabled: true }] }, discovered)
    .find((entry) => entry.id === "gitlab");
  assert.deepEqual([gitlab.enabled, gitlab.installed, gitlab.eligible], [true, false, true], "the choice is kept");
  assert.deepEqual(panelEntries(undefined, discovered).at(-1), {
    id: "ext-project-search", kind: "external", name: "project-search", title: "Search", icon: null,
    iconSource: null, enabled: false, installed: true, eligible: true, overlay: false, overlaySize: null, half: "upper", opens: "sidebar",
  });
});

test("panelEntries accepts raw invalid settings and the builtin defaults", () => {
  const entries = panelEntries(undefined, []);
  assert.deepEqual(entries.map((entry) => [entry.id, entry.kind, entry.enabled]),
    BUILTIN_PANEL_IDS.map((id) => [id, "builtin", true]));
});

test("a panel keeps its home half; anything but \"lower\" is the upper one", () => {
  const raw = { v: 1, items: [
    { id: "files", enabled: true, half: "upper" }, { id: "search", enabled: true, half: "lower" },
    { id: "sessions", enabled: false, half: "left" }, { id: "gitlab", enabled: true },
    { id: "ext-one", enabled: true, icon: "mods/one/icon.svg", half: "lower" },
  ] };
  const { items } = normalizePanelSettings(raw);
  assert.deepEqual(items.map((item) => item.half), [undefined, "lower", undefined, undefined, "lower"]);
  assert.deepEqual(items[4], raw.items[4]);
  assert.deepEqual(normalizePanelSettings({ v: 1, items }), { v: 1, items });
  assert.deepEqual(panelEntries(raw).map((entry) => entry.half), ["upper", "lower", "upper", "upper", "lower"]);
  assert.ok(panelEntries(undefined).every((entry) => entry.half === "upper"));
});

test("moving panels changes their home and nothing else", () => {
  const raw = { v: 1, items: [
    { id: "sessions", enabled: false, icon: "mods/kumi-sessions/clock.svg" }, { id: "files", enabled: true, half: "lower" },
    { id: "search", enabled: true }, { id: "gitlab", enabled: true },
  ] };
  assert.deepEqual(withPanelHalves(raw, undefined, { sessions: "lower", files: "upper", gone: "lower" }).items, [
    { ...raw.items[0], half: "lower" }, { id: "files", enabled: true }, raw.items[2], raw.items[3]]);
});

const OPENS_CATALOG = [
  { name: "wide", eligible: true, overlay: true, overlaySize: { width: 980, height: 0.86 } },
  { name: "slim", eligible: true, overlay: false },
];
const opensOf = (raw, catalog = OPENS_CATALOG) =>
  Object.fromEntries(panelEntries(raw, catalog).filter((entry) => entry.kind === "external").map((entry) => [entry.name, entry.opens]));
const item = (raw, id) => raw.items.find((entry) => entry.id === id);

test("without a choice, an enabled external stays in the side panel and a new overlay mod is an applet", () => {
  assert.deepEqual(opensOf(undefined), { wide: "applet", slim: "sidebar" });
  assert.deepEqual(opensOf({ v: 1, items: [{ id: "ext-wide" }, { id: "ext-slim", enabled: true }] }), { wide: "sidebar", slim: "sidebar" });
  assert.deepEqual(opensOf({ v: 1, items: [{ id: "ext-wide", enabled: false }] }), { wide: "applet", slim: "sidebar" });
  assert.deepEqual(opensOf({ v: 1, items: [{ id: "ext-wide", enabled: false }] }, []), { wide: "sidebar" }, "nothing says it has an overlay");
});

test("an explicit choice wins, whatever the mod declares; an invalid one or a builtin's is dropped", () => {
  const items = [{ id: "ext-wide", enabled: true, opens: "applet" }, { id: "ext-slim", enabled: false, opens: "applet" },
    { id: "files", enabled: true, opens: "applet" }];
  assert.deepEqual(opensOf({ v: 1, items }), { wide: "applet", slim: "applet" });
  assert.equal(panelEntries({ v: 1, items }, OPENS_CATALOG).find(({ id }) => id === "files").opens, "sidebar");
  assert.equal("opens" in item(normalizePanelSettings({ v: 1, items }), "files"), false);
  for (const opens of ["window", "", null, true, 1]) {
    assert.equal("opens" in item(normalizePanelSettings({ v: 1, items: [{ id: "ext-wide", enabled: true, opens }] }), "ext-wide"), false);
  }
});

test("checking a panel writes how it opens, so an applet stays one; unchecking doesn't move it either", () => {
  const added = withPanelShown(undefined, OPENS_CATALOG, "ext-wide", true);
  assert.deepEqual(item(added, "ext-wide"), { id: "ext-wide", enabled: true, opens: "applet" });
  assert.equal(opensOf(added).wide, "applet");
  // Placed before there was a choice, unchecked then checked again: back where it was.
  const old = { v: 1, items: [{ id: "ext-wide", enabled: true, half: "lower" }] };
  const back = withPanelShown(withPanelShown(old, OPENS_CATALOG, "ext-wide", false), OPENS_CATALOG, "ext-wide", true);
  assert.deepEqual(item(back, "ext-wide"), { id: "ext-wide", enabled: true, half: "lower", opens: "sidebar" });
  assert.deepEqual(item(withPanelShown(undefined, [], "files", false), "files"), { id: "files", enabled: false });
});

test("a mod that isn't installed can't be checked on a guess of how it opens", () => {
  const raw = { v: 1, items: [{ id: "ext-wide", enabled: false }] };
  assert.equal(waitsForMod(raw, [], "ext-wide"), true);
  assert.deepEqual(item(withPanelShown(raw, [], "ext-wide", true), "ext-wide"), { id: "ext-wide", enabled: false });
  assert.equal(waitsForMod(raw, OPENS_CATALOG, "ext-wide"), false, "back, it can");
  assert.equal(item(withPanelShown(raw, OPENS_CATALOG, "ext-wide", true), "ext-wide").opens, "applet");
  // With its choice known, off and on again, mod or not.
  const known = withPanelOpens(raw, [], "ext-wide", "applet");
  assert.deepEqual(item(withPanelShown(known, [], "ext-wide", true), "ext-wide"), { id: "ext-wide", enabled: true, opens: "applet" });
  const off = withPanelShown({ v: 1, items: [{ id: "ext-wide", enabled: true }] }, [], "ext-wide", false);
  assert.equal(item(off, "ext-wide").enabled, false, "unchecking is always possible");
  assert.equal(waitsForMod(off, [], "ext-wide"), false, "and can be taken back");
  assert.equal(waitsForMod(raw, [], "gitlab"), false);
  assert.equal(waitsForMod(raw, [], "ext-never-seen"), false);
});

test("choosing how a panel opens keeps the rest, and other rewrites keep the choice", () => {
  const icon = "mods/kumi-side/icons/lucide/box.svg";
  const raw = { v: 1, items: [{ id: "ext-wide", enabled: true, icon, half: "lower" }] };
  const applet = withPanelOpens(raw, OPENS_CATALOG, "ext-wide", "applet");
  assert.deepEqual(item(applet, "ext-wide"), { id: "ext-wide", enabled: true, icon, half: "lower", opens: "applet" });
  assert.equal(item(withPanelHalves(applet, OPENS_CATALOG, { "ext-wide": "upper" }), "ext-wide").opens, "applet");
  assert.equal(item(normalizePanelSettings(applet), "ext-wide").opens, "applet", "even with its mod gone");
  assert.equal("opens" in item(withPanelOpens(raw, OPENS_CATALOG, "files", "applet"), "files"), false);
  assert.equal("opens" in raw.items[0], false, "the input is left alone");
});

test("discovery returns the size an overlay declares, valid lengths only", async () => {
  const overlays = {
    a: { kind: "dialog", width: 1280, height: 0.93 }, b: { width: 0, height: -2 }, c: { width: "80%", height: 300 }, d: true, e: undefined,
  };
  const catalog = await discoverPanelMods({
    readDir: async (path) => (path === "mods" ? Object.keys(overlays) : ["mod.json", "main.js"]),
    readText: async (path) => JSON.stringify({ overlay: overlays[path.split("/")[1]] }),
  });
  assert.deepEqual(catalog.map(({ overlay, overlaySize }) => [overlay, overlaySize]), [
    [true, { width: 1280, height: 0.93 }], [true, { width: null, height: null }], [true, { width: null, height: 300 }],
    [true, { width: null, height: null }], [false, null],
  ]);
  assert.deepEqual(panelEntries(undefined, catalog).find(({ name }) => name === "a").overlaySize, { width: 1280, height: 0.93 });
});
