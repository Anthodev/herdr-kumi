// lib/pane-glyph.js: one function draws every agent's logo. Its plate and ink say the state, a
// shell never has a plate, and a logo that keeps its own colors stays legible on every theme.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { contrast, flat } from "../lib/color.js";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const modules = {
  "gpui-kit": stub(`
    export const node = (kind, arg) => new Proxy({ kind, arg, props: {}, kids: [] }, { get(target, key, self) {
      if (key in target) return target[key];
      return (value, fn) => {
        if (key === "child") target.kids.push(value);
        else if (key === "when") { if (value) fn(self); } else target.props[key] = value ?? true;
        return self;
      };
    } });
    export const div = () => node("div"), svg = path => node("svg", path), image = path => node("image", path);
    export const Background = {}, PathBuilder = {};
  `),
  "gpui-base": stub(`import { node } from "gpui-kit"; export const h_flex = () => node("div"), v_flex = h_flex;`),
  herdr: stub(`
    export const state = { density: "normal" };
    export const layoutOptions = () => state, settings = () => ({ font_family: "mono" }), openOverlay = () => {}, shared = () => undefined, window = () => null;
  `),
};
const hooks = registerHooks({ resolve: (id, context, next) => (modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context)) });
const [{ paneGlyph }, { agentVariant }, { state }] = await Promise.all([import("../lib/pane-glyph.js"), import("../lib/eva.js"), import("herdr")])
  .finally(() => hooks.deregister());

const theme = name => JSON.parse(readFileSync(new URL(`../themes/${name}.json`, import.meta.url), "utf8")).colors;
const t = theme("kumi-dark");
const agent = (key, tint) => ({ key, name: key, icon: `icons/${key}.svg`, tint, agent: true, tile: "#1c1d21" });
const look = (...args) => {
  const box = paneGlyph(...args), pic = box.kids[0];
  return { size: box.props.size, plate: box.props.bg ?? null, kind: pic.kind ?? "text", ink: pic.props?.text_color ?? box.props.text_color, logo: pic.props?.size ?? pic.props?.w ?? pic };
};

test("the state picks the plate and the ink", () => {
  assert.deepEqual(["working", "done", "blocked", "idle", null].map(s => agentVariant(s)), ["active", "active", "active", "rest", "rest"]);
  assert.equal(agentVariant("idle", { focused: true }), "active");
  assert.equal(agentVariant("blocked", { onNeed: true }), "need");
  const pi = agent("pi", true);
  assert.deepEqual(look(t, pi, "active"), { size: 20, plate: t.solid, kind: "svg", ink: t.solid_foreground, logo: 16 });
  assert.deepEqual(look(t, pi, "rest"), { size: 20, plate: t.raised, kind: "svg", ink: t.foreground, logo: 16 });
  assert.deepEqual(look(t, pi, "need"), { size: 20, plate: t.solid_foreground, kind: "svg", ink: t.blocked, logo: 16 });
  for (const [status, ink] of [["working", t.working], ["done", t.done], ["blocked", t.blocked], ["idle", t.muted], [null, t.muted]]) {
    assert.deepEqual(look(t, pi, "bare", { status }), { size: 20, plate: null, kind: "svg", ink, logo: 16 }, String(status));
  }
  state.density = "compact";
  assert.deepEqual([look(t, pi, "active").size, look(t, pi, "active").logo], [16, 12]);
  state.density = "normal";
});

test("a shell or another program is plain whatever is asked, in a box of the same width", () => {
  for (const variant of ["active", "rest", "need", "bare", "plain"]) {
    assert.deepEqual(look(t, { shell: true, name: "zsh", icon: "icons/shell.svg", tint: true }, variant), { size: 20, plate: null, kind: "text", ink: t.dim, logo: "$" });
    const vim = look(t, { key: "nvim", name: "Neovim", icon: "icons/nvim.svg", tint: true }, variant);
    assert.deepEqual([vim.size, vim.plate, vim.ink], [20, null, t.dim]);
  }
  assert.equal(look(t, undefined, "active").logo, "·");
});

test("one-color logos take the state's ink though Herdr's table leaves them theirs; the others keep their colors", () => {
  for (const key of ["claude", "amp"]) assert.equal(look(t, agent(key, false), "bare", { status: "done" }).ink, t.done);
  for (const key of ["codex", "kiro", "crush", "kimi", "antigravity", "pig", "someone-new"]) assert.equal(look(t, agent(key, false), "active").kind, "image");
});

test("a logo with its own colors stays legible on its plate, or without one, in every theme", () => {
  const inks = { crush: "#ff6daa", kimi: "#ffffff", antigravity: "#749bff" };
  for (const name of ["kumi-dark", "kumi-light", "catppuccin-mocha", "kumi-glass-dark", "kumi-glass-light"]) {
    const c = theme(name);
    for (const [key, ink] of Object.entries(inks)) {
      for (const variant of ["active", "rest", "need"]) {
        const { plate } = look(c, agent(key, false), variant);
        assert.ok(contrast(ink, flat(plate, c.chrome)) >= 3, `${name}: ${key} ${variant} on ${plate}`);
      }
      const { plate } = look(c, agent(key, false), "bare", { status: "idle" });
      assert.ok(contrast(ink, plate ?? c.chrome) >= 1.5, `${name}: ${key} bare`);
    }
    // Nothing is known of a logo Herdr adds later: the tile it was drawn for.
    assert.equal(look(c, agent("someone-new", false), "rest").plate, "#1c1d21");
  }
});
