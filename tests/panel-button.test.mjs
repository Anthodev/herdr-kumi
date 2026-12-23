import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILTIN_PANELS, panelButtonKey, panelEntries, publishedPanelButton, resolvePanelButtonIcon,
} from "../lib/panel-settings.js";

const entry = (over = {}) => ({ icon: "mods/foo/icon.svg", iconSource: "mod", ...over });
const published = { icon: "mods/foo/state.svg", tint: false };

test("panelButtonKey names the shared key of the real mod folder", () => {
  assert.equal(panelButtonKey("gitlab-reviews"), "gitlab-reviews.button");
  assert.equal(panelButtonKey("foo"), "foo.button");
  for (const bad of ["", "../x", "a/b", "-x", ".x", "x y", null, 42, undefined]) {
    assert.equal(panelButtonKey(bad), null, String(bad));
  }
});

test("publishedPanelButton keeps a well-formed {icon, tint} and ignores every extra key", () => {
  assert.deepEqual(publishedPanelButton({ icon: "mods/foo/state.svg", tint: true }),
    { icon: "mods/foo/state.svg", tint: true });
  const withExtras = publishedPanelButton({ icon: "mods/foo/state.svg", tint: false, tip: "On GitLab", other: 1 });
  assert.deepEqual(withExtras, { icon: "mods/foo/state.svg", tint: false });
  assert.ok(!("tip" in withExtras), "a published tip is never kept");
});

test("publishedPanelButton rejects null and malformed values", () => {
  const tinted = "mods/foo/state.svg";
  const bad = [
    null, undefined, 42, tinted, [], {},
    { icon: tinted }, { tint: true }, { icon: tinted, tint: undefined },
    { icon: tinted, tint: "true" }, { icon: tinted, tint: "false" },
    { icon: tinted, tint: 1 }, { icon: tinted, tint: 0 }, { icon: tinted, tint: null },
    { icon: "mods/foo/state.png", tint: false },
    { icon: "https://example.com/state.svg", tint: false },
    { icon: "/mods/foo/state.svg", tint: false },
    { icon: "mods/foo/sub/state.svg", tint: false },
    { icon: "mods/../foo/state.svg", tint: false },
    { icon: "mods/foo/../state.svg", tint: false },
    { icon: "mods/foo..bar/state.svg", tint: false },
    { icon: "mods/foo/a..svg", tint: false },
    { icon: "mods/kumi-side/icons/lucide/box.svg", tint: true },
    { icon: "mods/foo/state.SVG", tint: true },
    { icon: "mods/foo/state.svg/", tint: true },
    { icon: "", tint: true }, { icon: 42, tint: true }, { icon: null, tint: false },
    { icon: `mods/foo/${"x".repeat(200)}.svg`, tint: true },
  ];
  for (const value of bad) assert.equal(publishedPanelButton(value), null, JSON.stringify(value));
});

test("resolvePanelButtonIcon: the user's choice wins, tinted, Lucide included", () => {
  assert.deepEqual(
    resolvePanelButtonIcon(entry({ icon: "mods/kumi-side/icons/lucide/gitlab.svg", iconSource: "user" }), published),
    { icon: "mods/kumi-side/icons/lucide/gitlab.svg", tint: true });
  assert.deepEqual(
    resolvePanelButtonIcon(entry({ icon: "mods/kumi-files/branch.svg", iconSource: "user" }), published),
    { icon: "mods/kumi-files/branch.svg", tint: true });
});

test("resolvePanelButtonIcon: a publication wins over the default, as a glyph or a picture", () => {
  assert.deepEqual(resolvePanelButtonIcon(entry(), published), { icon: "mods/foo/state.svg", tint: false });
  assert.deepEqual(resolvePanelButtonIcon(entry(), { icon: "mods/foo/state.svg", tint: true }),
    { icon: "mods/foo/state.svg", tint: true });
  assert.deepEqual(resolvePanelButtonIcon(entry({ icon: null, iconSource: null }), published), published);
});

test("resolvePanelButtonIcon: absent or malformed publication falls back to the default, then the initial", () => {
  const fallback = { icon: "mods/foo/icon.svg", tint: true };
  assert.deepEqual(resolvePanelButtonIcon(entry(), null), fallback);
  assert.deepEqual(resolvePanelButtonIcon(entry(), undefined), fallback);
  assert.deepEqual(resolvePanelButtonIcon(entry(), { icon: "mods/foo/state.png", tint: false }), fallback);
  assert.deepEqual(resolvePanelButtonIcon(entry(), { icon: "mods/foo/state.svg", tint: "no" }), fallback);
  assert.deepEqual(resolvePanelButtonIcon({ icon: "mods/changes/changes.svg" }, null),
    { icon: "mods/changes/changes.svg", tint: true }, "a panel without a choice or a source keeps its default");
  assert.equal(resolvePanelButtonIcon(entry({ icon: null, iconSource: null }), null), null);
  assert.equal(resolvePanelButtonIcon(entry({ icon: null, iconSource: null }), { tip: "x" }), null);
  assert.equal(resolvePanelButtonIcon(null, null), null);
});

test("a catalog default is not subject to the published icon length limit", () => {
  const name = "a".repeat(98);
  const icon = `mods/${name}/${name}.svg`;
  assert.equal(publishedPanelButton({ icon, tint: false }), null);
  assert.deepEqual(resolvePanelButtonIcon(entry({ name, icon }), null), { icon, tint: true });
});

test("a published tip never reaches the button", () => {
  const look = resolvePanelButtonIcon(entry(), { ...published, tip: "On GitLab" });
  assert.deepEqual(look, published);
  assert.ok(!("tip" in look));
});

test("panelEntries feed the same pipeline: GitLab is an ordinary panel", () => {
  const catalog = [{
    name: "gitlab-reviews", title: "GitLab", icon: "mods/gitlab-reviews/gitlab.svg", eligible: true,
  }];
  const entries = panelEntries({ v: 1, items: [{ id: "gitlab", enabled: true }] }, catalog);
  const gitlab = entries.find((item) => item.id === "gitlab");
  assert.equal(panelButtonKey(gitlab.name), "gitlab-reviews.button");
  const colored = { icon: "mods/gitlab-reviews/gitlab-color.svg", tint: false };
  assert.deepEqual(resolvePanelButtonIcon(gitlab, colored), colored);
  assert.deepEqual(resolvePanelButtonIcon(gitlab, null),
    { icon: "mods/gitlab-reviews/gitlab.svg", tint: true });

  const chosen = panelEntries({ v: 1, items: [
    { id: "gitlab", enabled: true, icon: "mods/kumi-side/icons/lucide/gitlab.svg" },
  ] }, catalog).find((item) => item.id === "gitlab");
  assert.deepEqual(resolvePanelButtonIcon(chosen, colored),
    { icon: "mods/kumi-side/icons/lucide/gitlab.svg", tint: true }, "the person's choice still wins");
});

test("every builtin panel's own icon is drawn, a Lucide one too", () => {
  for (const { id, icon } of BUILTIN_PANELS) {
    const own = panelEntries(null).find((panel) => panel.id === id);
    assert.deepEqual(resolvePanelButtonIcon(own, undefined), { icon, tint: true }, id);
  }
});
