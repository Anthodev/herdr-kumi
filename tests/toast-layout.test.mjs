// Record the actual toast view's GPUI tree, including the synced EVA and pane helpers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const stub = (source) => "data:text/javascript," + encodeURIComponent(source);
const kit = stub(`
  export const node = (kind, arg) => new Proxy({kind, arg, props: {}, children: []}, {
    get(target, key, self) {
      if (key in target) return target[key];
      return (value, fn) => {
        if (key === "child") target.children.push(value);
        else if (key === "when") { if (value) fn(self); }
        else target.props[key] = value ?? true;
        return self;
      };
    }
  });
  export class View {}
  export const Background = {}, PathBuilder = { fill: () => node("path") };
  export const div = () => node("div"), svg = src => node("svg", src), image = src => node("image", src);
`);
const herdr = stub(`
  export const state = {};
  export const shared = key => state[key], layoutOptions = () => state, settings = () => ({});
  export const props = () => state.toast, theme = () => state.theme, spaces = () => state.spaces;
  export const panes = () => state.panes, agents = () => [], terminals = () => [], machines = () => [];
  export const openOverlay = () => {}, window = () => {}, closeOverlay = () => {}, run = () => {}, home = () => "";
`);
const modules = { herdr, "gpui-kit": kit, "gpui-base": stub(`
  import { node } from "gpui-kit";
  export const h_flex = () => node("row"), v_flex = () => node("column");
`) };
const hooks = registerHooks({
  resolve(id, context, next) {
    return modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context);
  },
});
const { default: Toast } = await import("../mods/kumi-toast-names/main.js").finally(() => hooks.deregister());
const { state } = await import(herdr);
const theme = { ansi6: "cyan", accent: "gold", muted: "muted", dim: "dim", raised: "raised", foreground: "ink" };
const pi = { name: "Pi", icon: "icons/pi.svg", tint: true, agent: true };

function render({ program = pi, mark, color, mode, density, fitHeight, hidden } = {}) {
  Object.assign(state, {
    theme, density, space_marks: mode, "space.marks": { dest: mark }, "space.colors": { dest: color }, "names.hidden": hidden,
    spaces: [
      { id: "other", name: "Other", active: true, tabs: [] },
      { id: "dest", name: "Atelier", tabs: [{ id: "tab", name: "Revue", named: true, index: 2 }] },
    ],
    panes: [{ pane: "pane", terminal: "term", tab: "tab", focused: true, program }],
    toast: { title: "Message", body: "Atelier / Revue", fitHeight, action: { name: "agent.focus", args: { terminal: "term" } } },
  });
  const root = new Toast().render();
  const [rail, card] = root.children;
  const [row, rule, message] = card.children;
  const [badges, pipe, title, marker] = row.children;
  return { root, rail, badges, pipe, title, marker, rule, message };
}

test("fixed card: two square badges, short pipe, shrinking title and reserved marker over a strong message", () => {
  const { root, rail, badges, pipe, title, marker, rule, message } = render();
  assert.equal(root.props.size_full, true);
  assert.equal(root.props.pl, 18);
  assert.equal(root.props.pr, 18);
  assert.equal(root.props.tooltip, "Atelier\n02 Revue\nMessage");
  assert.equal(rail.props.w, 2);
  assert.equal(badges.props.gap, 6);
  assert.deepEqual(badges.children.map(b => [b.props.size, b.props.border]), [[20, 1], [20, 1]]);
  assert.equal(badges.children[0].children[0], "02");
  assert.equal(badges.children[1].children[0].arg, pi.icon);
  assert.deepEqual([pipe.props.w, pipe.props.h, pipe.props.bg], [1, 13, theme.dim]);
  assert.deepEqual([pipe.props.ml, pipe.props.mr, title.props.mr], [8, 7, 12]);
  // GPUI treats a numeric line height as a multiplier, not pixels.
  assert.equal(message.props.line_height, "20px");
  assert.deepEqual([rule.props.mt, rule.props.mb], [4, 5]);
  assert.deepEqual([title.props.text_size, title.props.text_color, title.props.truncate], [12, theme.muted, true]);
  assert.deepEqual([marker.props.size, marker.props.bg, marker.props.flex_none], [7, theme.ansi6, true]);
  assert.deepEqual([rule.props.h, rule.props.bg], [1, theme.raised]);
  assert.deepEqual([message.props.text_size, message.props.font_semibold, message.children[0]], [14, true, "Message"]);
});

test("compact growing shell card uses the same masked hover and the shell badge", () => {
  const { root, badges, message } = render({ program: { shell: true }, density: "compact", fitHeight: true, hidden: true });
  assert.doesNotMatch(root.props.tooltip, /Atelier|Revue/);
  assert.equal(badges.children[1].props.size, 14);
  assert.equal(badges.children[1].children[0], "$");
  assert.equal(message.props.truncate, undefined);
});

test("a chosen marker wins over the square in the color mode, as in the Spaces sidebar", () => {
  for (const mode of [undefined, "color", "letter", "inherit", "unknown"]) {
    const { marker } = render({ mode, mark: { emoji: "🔨" }, color: "#112233" });
    assert.equal(marker.kind, "div", String(mode));
    assert.equal(marker.props.bg, undefined, String(mode));
    assert.equal(marker.children[0], "🔨", String(mode));
  }
  const icon = "mods/kumi-side/icons/lucide/hammer.svg";
  const glyph = render({ mode: "color", mark: { icon }, color: "#112233" }).marker;
  assert.deepEqual([glyph.kind, glyph.arg, glyph.props.size, glyph.props.text_color], ["svg", icon, 14.5, "#112233"]);
  // An emoji still wins over an icon, in color mode too (normalizeMark's rule, as in Spaces).
  assert.equal(render({ mode: "color", mark: { emoji: "🔨", icon }, color: "#112233" }).marker.children[0], "🔨");
});

test("without a usable chosen marker the color mode keeps its square, in color and in the default", () => {
  for (const mode of [undefined, "color", "unknown"]) {
    const { marker } = render({ mode, color: "#112233" });
    assert.deepEqual([marker.props.size, marker.props.bg], [7, "#112233"], String(mode));
    const invalid = render({ mode, mark: { emoji: "Secret", icon: "../other.svg" }, color: "#112233" }).marker;
    assert.deepEqual([invalid.props.size, invalid.props.bg], [7, "#112233"], String(mode));
  }
});

test("a chosen marker in color mode stays drawn while Hide Names masks the space name", () => {
  const { root, marker } = render({ mode: "color", mark: { emoji: "🔨" }, hidden: true });
  assert.equal(marker.children[0], "🔨");
  assert.doesNotMatch(root.props.tooltip, /Atelier/);
});

test("off frees the whole marker slot without moving the badges, pipe or rule", () => {
  const { marker, title, pipe, badges, rule } = render({ mode: "off", mark: { emoji: "🔨" } });
  assert.equal(marker, undefined);
  assert.equal(title.props.mr, 0);
  assert.equal(title.props.flex_1, true);
  assert.deepEqual([badges.props.gap, pipe.props.ml, pipe.props.mr], [6, 8, 7]);
  assert.equal(rule.props.w_full, true);
});

test("letter prefers a chosen marker, otherwise using only the displayed space name", () => {
  const mode = "letter";
  assert.equal(render({ mode, mark: { emoji: "🔨" } }).marker.children[0], "🔨");
  assert.equal(render({ mode }).marker.children[0], "A");
  const { root, marker } = render({ mode, hidden: true });
  assert.equal(marker.children[0], root.props.tooltip[0].toUpperCase());
  assert.doesNotMatch(root.props.tooltip, /Atelier/);
});

test("inherit uses the space's emoji, tinted Lucide icon or color square", () => {
  const mode = "inherit";
  assert.equal(render({ mode }).marker.props.bg, theme.ansi6);
  const icon = "mods/kumi-side/icons/lucide/hammer.svg";
  assert.equal(render({ mode, mark: { emoji: "🔨", icon } }).marker.children[0], "🔨");
  const glyph = render({ mode, mark: { icon }, color: "accent" }).marker;
  assert.deepEqual([glyph.kind, glyph.arg, glyph.props.text_color], ["svg", icon, theme.accent]);
  const invalid = render({ mode, mark: { icon: "../other.svg", emoji: "Secret" }, color: "#112233" }).marker;
  assert.equal(invalid.props.bg, "#112233");
  assert.equal(render({ color: "missing" }).marker.props.bg, theme.accent);
});

test("the mod-local marker reader stays in sync with Spaces", () => {
  const read = path => readFileSync(new URL("../mods/" + path, import.meta.url), "utf8");
  const source = read("kumi-spaces/space-mark.js");
  const copy = read("kumi-toast-names/space-mark.js");
  assert.ok(copy.includes(read("kumi-spaces/space-text.js").match(/export const EMOJI = .+/)[0]));
  for (const chunk of [source.slice(source.indexOf("/**\n * @typedef"), source.indexOf("/** Every usable")),
    source.slice(source.indexOf("/** A space's marker from"), source.indexOf("/** A new stored"))]) {
    assert.ok(chunk.trim() && copy.includes(chunk.trim()));
  }
});
