import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { KEEP_DONE, MOST_TASKS, keepDone } from "../lib/notes-keep.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
const readJson = path => JSON.parse(readFileSync(join(repo, path), "utf8"));

const CLONES = [
  "hide-names", "project-search", "machine-stats", "pane-menu", "editor-links",
  "toast-names", "go-to", "go-to-file", "file-editor",
];
const REMOVED_COMPANIONS = {
  back_and_forward: "back-forward",
  quick_actions: "quick-actions-status",
  copy_indicator: "copy-indicator",
  gitlab_reviews: "gitlab-probe",
};

function allIds(node, out = new Set()) {
  if (!node || typeof node !== "object") return out;
  if (node.id) out.add(node.id);
  for (const child of node.children ?? []) allIds(child, out);
  return out;
}

function findById(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function blocks(node, out = new Map(), shown = true) {
  if (!node || typeof node !== "object") return out;
  if (node.type === "block") out.set(node.id, { node, shown: shown && node.hidden !== true });
  const isStack = node.type === "stack";
  for (const child of node.children ?? []) {
    blocks(child, out, shown && (!isStack || child.id === node.active));
  }
  return out;
}

const layout = readJson("layouts/herdr-kumi.json");
const glass = readJson("layouts/herdr-kumi-glass.json");
const keys = readJson("keys.json");
const byId = blocks(layout);

test("the nine clones are referenced by their kumi- name, their block ids kept", () => {
  assert.equal(byId.get("status").node.content.mod, "kumi-hide-names");
  assert.deepEqual(byId.get("status").node.content.props, { manageFeatures: true });
  assert.equal(byId.get("search").node.content.mod, "kumi-project-search");
  assert.equal(byId.get("search-keys").node.content.mod, "kumi-project-search");
  const stats = byId.get("machine-stats").node;
  assert.equal(stats.content.mod, "kumi-machine-stats");
  assert.equal(stats.hidden, true);
  assert.deepEqual(stats.size, { px: 0 });
  assert.equal(stats.content.props.headless, true);
  assert.equal(layout.terminal_menu, "kumi-pane-menu");
  assert.equal(layout.toast, "kumi-toast-names");
  assert.deepEqual(layout.link_handlers, ["kumi-editor-links"]);
  for (const name of CLONES) assert.ok(existsSync(join(repo, "mods", `kumi-${name}`)), `mods/kumi-${name}`);
  const refs = [
    ...[...byId.values()].map(({ node }) => node.content?.mod).filter(Boolean),
    layout.terminal_menu, layout.toast, ...layout.link_handlers,
  ];
  for (const name of CLONES) assert.ok(!refs.includes(name), `${name} is no longer referenced`);
});

test("the invisible collector and reminder are in no part that hides with the sidebar: they would never start there", () => {
  // INSETS of kumi-side/sidebar.js, which only Herdr can load.
  const withSidebar = ["sidebar", "tabs-inset", "status-inset"];
  const pathTo = (node, id) => {
    if (node.id === id) return [id];
    for (const child of node.children ?? []) {
      const path = pathTo(child, id);
      if (path) return [node.id, ...path];
    }
    return null;
  };
  for (const base of [layout, glass]) {
    for (const id of ["machine-stats", "notes-reminder"]) {
      const path = pathTo(base, id);
      assert.ok(path && !path.some(id => withSidebar.includes(id)), String(path));
    }
  }
});

test("the reminder is hidden in the file: Herdr starts where kumi-notes isn't installed yet, and kumi-hide-names shows it", async () => {
  const reminder = byId.get("notes-reminder").node;
  assert.deepEqual([reminder.content, reminder.size, reminder.hidden], [{ mod: "kumi-notes", props: { headless: true } }, { px: 0 }, true]);
  assert.match(readFileSync(join(repo, "mods/kumi-hide-names/feature-blocks.js"), "utf8"), /\["notes", "notes-reminder", "kumi-notes"\]/);
  assert.equal(byId.get("notes").shown, false, "an inactive child of the stack may lack its mod");
});

test("Notes' options, within the six choices Herdr takes, and as its mod and the settings window know them", () => {
  for (const { options } of [layout, glass]) {
    assert.deepEqual(options.notes_keep_done.choices.map(({ value, label }) => [value, label]), KEEP_DONE);
    assert.equal(options.notes_keep_done.default, KEEP_DONE[0][0]);
    assert.ok(options.notes_keep_done.description.includes(`${MOST_TASKS} tasks at most`));
    assert.equal(options.notes_time.default, false);
    assert.equal(options.notes_reminder.default, "off");
    assert.deepEqual(options.notes_reminder.choices.map(({ value }) => value), ["off", "5", "15", "30", "60", "1440"]);
  }
});

test("every block shown on a cold start has its mod in the repo; hidden ones and the inactive stack child may not", () => {
  for (const { node, shown } of byId.values()) {
    const mod = node.content?.mod;
    if (!mod || !shown) continue;
    assert.ok(existsSync(join(repo, "mods", mod)), `${node.id}: mods/${mod}`);
  }
  assert.equal(byId.get("gitlab").shown, false, "the gitlab stack child starts inactive");
});

test("the companion options and blocks are gone from both variants", () => {
  for (const [variant, variantLayout] of [["root", layout], ["glass", glass]]) {
    const variantById = blocks(variantLayout);
    for (const [option, id] of Object.entries(REMOVED_COMPANIONS)) {
      assert.ok(!(option in variantLayout.options), `${variant}: ${option} option removed`);
      assert.ok(!variantById.has(id), `${variant}: ${id} block removed`);
      assert.ok(!allIds(variantLayout).has(id), `${variant}: ${id} id removed`);
    }
  }
});

test("no option points at a block that is not in the layout", () => {
  for (const [variant, variantLayout] of [["root", layout], ["glass", glass]]) {
    const ids = allIds(variantLayout);
    for (const [option, declared] of Object.entries(variantLayout.options)) {
      for (const targets of Object.values(declared.set ?? {})) {
        for (const id of Object.keys(targets)) assert.ok(ids.has(id), `${variant}: ${option} sets missing ${id}`);
      }
    }
  }
});

test("the GitLab panel stays configured in the stack, shown by the Panels choice alone", () => {
  for (const [variant, variantLayout] of [["root", layout], ["glass", glass]]) {
    const variantById = blocks(variantLayout);
    const gitlab = variantById.get("gitlab");
    assert.ok(gitlab, `${variant}: gitlab stack child kept`);
    assert.equal(gitlab.node.content.mod, "gitlab-reviews", `${variant}: gitlab panel mod`);
    assert.notEqual(gitlab.node.hidden, true, `${variant}: gitlab starts unhidden`);
    assert.equal(gitlab.shown, false, `${variant}: gitlab starts inactive in the stack`);
    const stack = findById(variantLayout, "panel-body");
    assert.deepEqual(stack.children.map(child => child.id), ["files", "search", "sessions", "notes", "gitlab"], `${variant}: panel-body children`);
    for (const [option, declared] of Object.entries(variantLayout.options)) {
      for (const targets of Object.values(declared.set ?? {})) {
        assert.ok(!("gitlab" in targets), `${variant}: ${option} must not set the gitlab stack child`);
      }
    }
  }
});

test("kumi-tabs draws every panel button through one pipeline, with no probe flag left", () => {
  const main = readFileSync(join(repo, "mods/kumi-tabs/main.js"), "utf8");
  assert.ok(!main.includes("gitlab-reviews.here"), "no probe shared key");
  assert.ok(!main.includes("GITLAB_HERE"), "no probe constant");
  assert.ok(!main.includes("gitlabTip"), "no probe-dependent tooltip");
  assert.ok(!main.includes("gitlab-color"), "no probe-coloured icon");
  assert.ok(!main.includes("gitlabIcon"), "no GitLab-specific icon");
  assert.ok(!main.includes("gitlabButton"), "no GitLab-specific button");
  assert.match(main, /panelButtonKey\(/, "the published look is read at <mod>.button");
  assert.match(main, /resolvePanelButtonIcon\(/, "user choice, publication, then default");
  assert.match(main, /svg\(look\.icon\)/, "a tinted look is drawn as an svg");
  assert.match(main, /image\(look\.icon\)/, "an untinted look is drawn as a picture");
});

test("the layout preview is Kumi's own image, shipped inside a mod folder", () => {
  assert.ok(layout.preview.startsWith("mods/kumi-side/"), layout.preview);
  assert.ok(existsSync(join(repo, layout.preview)), layout.preview);
  assert.equal(glass.preview, layout.preview);
});

test("the glass layout carries the same blocks and options as the root layout", () => {
  const glassById = blocks(glass);
  assert.deepEqual([...glassById.keys()].sort(), [...byId.keys()].sort());
  for (const [id, { node }] of byId) {
    assert.deepEqual(glassById.get(id).node.content, node.content, id);
    assert.equal(glassById.get(id).node.hidden ?? null, node.hidden ?? null, id);
  }
  // glass-layout.mjs repaints sheet/main as canvas, pane_gaps' sets included.
  const glassOptions = structuredClone(glass.options), rootOptions = structuredClone(layout.options);
  for (const options of [glassOptions, rootOptions]) {
    for (const patch of Object.values(options.pane_gaps?.set ?? {})) {
      delete patch.sheet?.background;
      delete patch.main?.background;
    }
  }
  assert.deepEqual(glassOptions, rootOptions);
  assert.equal(glass.terminal_menu, layout.terminal_menu);
  assert.equal(glass.toast, layout.toast);
  assert.deepEqual(glass.link_handlers, layout.link_handlers);
});

test("the glass layout lets the themed pane surface show through its terminals", () => {
  // Transparent cells: the pane frame's `background` surface is what shows, so the
  // Glass themes' alpha (and the custom Glass opacity, which rewrites that alpha)
  // governs the central panel instead of an opaque repaint over it.
  assert.equal(glass.terminal_opacity, 0);
  assert.equal(layout.terminal_opacity, undefined, "the non-Glass layout stays opaque");
  assert.equal(findById(glass, "main").content.pane.background, "background");
  for (const mode of ["dark", "light"]) {
    const { colors } = readJson(`themes/kumi-glass-${mode}.json`);
    assert.match(colors.background, /^#[0-9a-f]{6}([0-9a-f]{2})$/i, `${mode}: background carries an alpha`);
    assert.ok(Number.parseInt(colors.background.slice(7), 16) < 255, `${mode}: background is translucent`);
  }
});

test("keys name the clones by their kumi- name, and the companions keep theirs", () => {
  const main = keys["layout:herdr-kumi"];
  assert.equal(main["alt-shift-g"], "mod.open:kumi-go-to");
  assert.equal(main["alt-shift-o"], "mod.open:kumi-go-to-file");
  assert.equal(main["alt-shift-f"], "kumi-project-search.toggle");
  assert.equal(main["f4"], "kumi-project-search.next");
  assert.equal(main["shift-f4"], "kumi-project-search.prev");
  assert.equal(main["ctrl-shift-h"], "kumi-hide-names.toggle");
  assert.equal(main["alt-shift-q"], "mod.open:quick-actions");
  assert.equal(main["alt-shift-left"], "back-and-forward.back");
  assert.equal(main["alt-shift-right"], "back-and-forward.forward");
  assert.deepEqual(keys["layout:herdr-kumi-glass"], main);
  // agent-usage is neither cloned nor a companion: no orphan shortcut to it.
  assert.ok(!("alt-shift-u" in main), "no alt-shift-u in layout:herdr-kumi");
  assert.ok(!("alt-shift-u" in keys["layout:herdr-kumi-glass"]), "no alt-shift-u in Glass");
  assert.deepEqual(keys["mod:kumi-project-search"], {
    "alt-up": "kumi-project-search.older",
    "alt-down": "kumi-project-search.newer",
  });
  assert.deepEqual(keys["mod:kumi-project-search > Input"], {
    "alt-shift-f": "kumi-project-search.toggle",
    "down": "kumi-project-search.list",
    "tab": "kumi-project-search.tab",
    "shift-tab": "kumi-project-search.back-tab",
  });
  assert.deepEqual(keys["mod:kumi-go-to > Input"], { up: "kumi-go-to.up", down: "kumi-go-to.down" });
  assert.deepEqual(keys["mod:kumi-go-to-file > Input"], { up: "kumi-go-to-file.up", down: "kumi-go-to-file.down" });
  // No action or section still names a clone upstream.
  for (const [section, bindings] of Object.entries(keys)) {
    for (const name of CLONES) assert.ok(!section.startsWith(`mod:${name}`), section);
    if (typeof bindings !== "object" || bindings === null) continue;
    for (const action of Object.values(bindings)) {
      if (typeof action !== "string") continue;
      const target = action.startsWith("mod.open:") ? action.slice("mod.open:".length) : action.split(/[:.]/)[0];
      assert.ok(!CLONES.includes(target), `${section}: ${action}`);
    }
  }
});

test("the editor contexts are upstream's file-editor sections, renamed", () => {
  const prefix = "kumi-file-editor.";
  const renamed = actions => Object.fromEntries(
    Object.entries(actions).map(([chord, action]) => [chord, `${prefix}${action}`]));
  assert.deepEqual(keys["mod:kumi-file-editor"], renamed({
    "cmd-s": "save", "ctrl-w": "close", "cmd-w": "close", "cmd-f": "find",
    "cmd-alt-f": "replace", "cmd-g": "find-next", "cmd-shift-g": "find-prev",
    "escape": "escape", "cmd-shift-v": "preview", "ctrl-shift-v": "preview",
    "cmd-b": "bold", "cmd-i": "italic", "cmd-e": "code", "cmd-k": "link",
    "cmd-shift-x": "strike", "cmd-shift-8": "bullets", "cmd-shift-7": "numbers",
    "cmd-shift-9": "tasks", "cmd-/": "comment", "alt-up": "line-up",
    "alt-down": "line-down", "cmd-shift-d": "duplicate", "cmd-d": "next-same",
    "alt-f3": "next-change", "alt-shift-f3": "prev-change",
    "cmd-\\": "split-right", "cmd-alt-\\": "other-side", "cmd-shift-f": "search-project",
  }));
  assert.deepEqual(keys["mod:kumi-file-editor > Input"], renamed({
    "cmd-f": "find", "cmd-shift-f": "search-project", "ctrl-w": "close",
    "cmd-w": "close", "cmd-shift-v": "preview", "cmd-\\": "split-right",
    "cmd-alt-\\": "other-side", "ctrl-shift-v": "preview",
  }));
});

test("kumi-files opens kumi-file-editor but keeps writing the shared file-editor.open", () => {
  const main = readFileSync(join(repo, "mods/kumi-files/main.js"), "utf8");
  assert.match(main, /const EDITOR = "kumi-file-editor";/);
  assert.match(main, /setShared\("file-editor\.open",/);
  assert.ok(!main.includes("setShared(`${EDITOR}.open`"), "the shared key keeps its original name");
});

test("kumi-stats' comment names the kumi-machine-stats collector, the shared key unchanged", () => {
  const main = readFileSync(join(repo, "mods/kumi-stats/main.js"), "utf8");
  assert.match(main, /kumi-machine-stats collector/);
  assert.match(main, /shared state\n\/\/ \("machine-stats"\)/);
});

test("any other value of the option for done tasks is a week", () => {
  for (const value of [undefined, null, "", "0", "6", "never", true, "365"]) assert.equal(keepDone(value)[0], "7", String(value));
  assert.deepEqual(["7", "14", "21", "30", 30].map(value => keepDone(value)[1]), ["1 week", "2 weeks", "3 weeks", "1 month", "1 month"]);
});
