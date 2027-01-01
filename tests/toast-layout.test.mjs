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
  export const Background = { linear_gradient() {}, pattern_slash() {} }, PathBuilder = { fill: () => node("path") };
  globalThis.window = { paint_path: () => node("path") };
  export const div = () => node("div"), svg = src => node("svg", src), image = src => node("image", src);
`);
const herdr = stub(`
  export const state = {};
  export const shared = key => state[key], layoutOptions = () => state, settings = () => ({});
  export const props = () => state.toast, theme = () => state.theme, spaces = () => state.spaces;
  export const panes = () => state.panes, agents = () => [], terminals = () => state.terminals ?? [], machines = () => [];
  export const openOverlay = () => {}, window = () => {}, closeOverlay = id => { (state.closed ??= []).push(id); }, run = () => {}, home = () => "";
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
const theme = { ansi6: "#00ffff", accent: "#ffd700", muted: "#999999", dim: "#777777", raised: "#333333", foreground: "#eeeeee",
  solid: "#fafafa", solid_foreground: "#111111", blocked: "#ff0000", done: "#8888ff", working: "#ffaa00", popover: "#222222", chrome: "#1a1a1a" };
const pi = { name: "Pi", icon: "icons/pi.svg", tint: true, agent: true };

const agentAlert = { name: "agent.focus", args: { terminal: "term" } };

function render({ program = pi, mark, color, mode, density, fitHeight, hidden, kanji, toast, level } = {}) {
  Object.assign(state, {
    theme, density, kanji, space_marks: mode, "space.marks": { dest: mark }, "space.colors": { dest: color }, "names.hidden": hidden,
    spaces: [
      { id: "other", name: "Other", active: true, tabs: [] },
      { id: "dest", name: "Atelier", tabs: [{ id: "tab", name: "Revue", named: true, index: 2 }] },
    ],
    panes: [{ pane: "pane", terminal: "term", tab: "tab", focused: true, program }],
    toast: { title: "Message", body: "Atelier / Revue", level, fitHeight, action: agentAlert, ...toast },
  });
  const root = new Toast().render();
  const [plate, card, close] = root.children.slice(-3);
  const [where, body] = card.children;
  // An agent alert's first line opens with its state; the number always ends it, after its place.
  const [place, number] = where.children.slice(-2), marker = where.children.length > 2 ? where.children.at(-3) : undefined;
  const message = body?.children.at(-1), logo = body?.children.length > 1 ? body.children[0] : undefined;
  return { root, plate, card, close, where, place, number, marker, logo, message };
}

test("a tab's card: its space marker, title and number over the message beside the tab's logo", () => {
  const { root, plate, place, number, marker, logo, message } = render();
  assert.equal(root.props.size_full, true);
  assert.equal(root.props.pl, 62 + 12, "the text starts after the plate");
  assert.equal(root.props.tooltip, "Atelier\n02 Revue\nMessage");
  assert.deepEqual([plate.props.left, plate.props.w, plate.props.bg], [0, 62, theme.accent + "1f"]);
  assert.deepEqual([place.children[0], place.props.truncate], ["Revue", true]);
  assert.equal(number.children[0], "02");
  assert.deepEqual([marker.props.size, marker.props.bg, marker.props.flex_none], [7, theme.ansi6, true]);
  assert.deepEqual([logo.props.size, logo.props.border, logo.props.bg, logo.children[0].arg], [20, undefined, theme.raised, pi.icon]);
  // GPUI treats a numeric line height as a multiplier, not pixels.
  assert.equal(message.props.line_height, "20px");
  assert.deepEqual([message.props.truncate, message.props.font_semibold, message.children[0]], [true, true, "Message"]);
});

test("only an agent's own alert fills the plate: red and hatched when it needs you, its state said once", () => {
  const texts = node => [node, ...(node?.children ?? []).flatMap(texts)].filter(n => typeof n === "string");
  for (const [title, status, label] of [["Pi needs you", "blocked", "NEEDS YOU"], ["Pi finished", "done", "DONE"]]) {
    const { root, plate, where, logo, message } = render({ toast: { title }, level: "warning" });
    assert.equal(plate.props.bg, theme[status], title);
    assert.equal(root.children.length, status === "blocked" ? 4 : 3, "hazard stripes only for a need");
    assert.ok(texts(where).includes(label) && texts(where).includes("Atelier"), title);
    assert.equal(logo.props.bg, theme.solid);
    assert.equal(message.children[0], "Revue");
    assert.equal(root.props.tooltip, `Atelier\n02 Revue\n${title}`);
  }
  // A terminal's own name says which agent; an error that points at a tab isn't an agent's need.
  assert.equal(render({ toast: { title: "auth needs you" } }).message.children[0], "auth: Revue");
  const error = render({ level: "error", toast: { title: "Pi needs you soon" } });
  assert.equal(error.plate.props.bg, theme.blocked + "1f");
  assert.equal(error.root.children.length, 3);
});

test("the plate says its level in words when kanji are off", () => {
  const texts = node => [node, ...(node?.children ?? []).flatMap(texts)].filter(n => typeof n === "string");
  assert.deepEqual(texts(render({ kanji: false, toast: { title: "Pi needs you" } }).plate), ["NEED"]);
  assert.deepEqual(texts(render({ kanji: false, level: "error" }).plate), ["ERROR"]);
  assert.deepEqual(texts(render({ level: "error" }).plate), ["ERROR"], "and beside the kanji too");
});

test("the cross dismisses without running the notification's action", () => {
  const { close } = render();
  let stopped = 0;
  close.children[0].props.on_click(null, { stop_propagation: () => stopped++ });
  assert.equal(stopped, 1);
  assert.equal(close.children[0].props.tooltip, "Dismiss");
});

test("compact growing shell card uses the same masked hover and the shell mark", () => {
  const { root, logo, message } = render({ program: { shell: true }, density: "compact", fitHeight: true, hidden: true });
  assert.doesNotMatch(root.props.tooltip, /Atelier|Revue/);
  assert.equal(logo.props.size, 16);
  assert.equal(logo.children[0], "$");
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

test("off drops the marker and keeps the rest of the line", () => {
  const { marker, place, number } = render({ mode: "off", mark: { emoji: "🔨" } });
  assert.equal(marker, undefined);
  assert.deepEqual([place.children[0], number.children[0]], ["Revue", "02"]);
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

test("Pi finished between pi-subagents closes the overlay at once and draws no banner; its true finish, its need and ordinary toasts stay", () => {
  const texts = node => [node, ...(node?.children ?? []).flatMap(texts)].filter(n => typeof n === "string");
  const rec = (state) => ({ app: "pi-subagents", state });
  const piTerminal = (records) => ({ address: "term", program: { key: "pi", name: "Pi", agent: true }, report: { app: "pi", state: "idle" }, records });
  render();
  state.closed = [];
  const draw = (toast, terminals) => { state.toast = toast; state.terminals = terminals; return new Toast().render(); };
  const alert = (title, overlay) => ({ title, body: "Atelier / Revue", level: "warning", action: agentAlert, overlay });
  // Done stays behind and the second still works: Pi is at rest between sub-agents, not finished.
  const shut = draw(alert("Pi finished", "o-between"), [piTerminal({ run1: rec("done"), run2: rec("working") })]);
  assert.deepEqual(state.closed, ["o-between"], "closed in the same render, no delay");
  assert.deepEqual(texts(shut), [], "no banner");
  assert.equal(shut.props.id, undefined);
  // The true finish: both records done, so the banner stays.
  const end = draw(alert("Pi finished", "o-end"), [piTerminal({ run1: rec("done"), run2: rec("done") })]);
  assert.equal(end.props.id, "toast");
  assert.equal(end.props.tooltip, "Atelier\n02 Revue\nPi finished");
  // A need stays even while a record waits blocked.
  const need = draw(alert("Pi needs you", "o-need"), [piTerminal({ run2: rec("blocked") })]);
  assert.equal(need.props.tooltip, "Atelier\n02 Revue\nPi needs you");
  // Ordinary and error toasts stay.
  for (const toast of [{ title: "Saved", level: "success", overlay: "o-ok" }, { title: "Build failed", level: "error", overlay: "o-err" }]) {
    assert.equal(draw(toast, [piTerminal({ run: rec("working") })]).props.id, "toast", toast.title);
  }
  assert.deepEqual(state.closed, ["o-between"], "nothing else is closed");
  state.terminals = []; state.closed = [];
});

test("a toast with no card glyphs its source: a tool's logo, a plain terminal's $, else the posted icon", () => {
  const make = { name: "Make", icon: "icons/make.svg", tint: true, agent: false, shell: false };
  const all = (root) => [root, ...(root?.children ?? []).flatMap(all)];
  const draw = (toast, panes, terminals = []) => {
    Object.assign(state, {
      theme, density: undefined, kanji: undefined, space_marks: undefined, "names.hidden": false,
      spaces: [{ id: "dest", name: "Atelier", active: true, tabs: [{ id: "tab", name: "Revue", named: true, index: 2 }] }],
      panes, terminals, toast,
    });
    return new Toast().render();
  };
  const peek = (terminal, extra = {}) => ({ title: "Build finished", level: "success", action: { name: "terminal.peek", args: { terminal } }, overlay: "o-tool", ...extra });
  // A tool in a terminal: its logo stands where the card's would, before the untouched words.
  let root = draw(peek("t-make"), [{ pane: "p-make", terminal: "t-make", tab: "tab", focused: false, program: make, title: null }], [{ address: "t-make", program: make }]);
  let nodes = all(root);
  assert.ok(nodes.some(n => n.kind === "svg" && n.arg === make.icon), "the tool's own logo");
  assert.ok(nodes.some(n => n === "Build finished"), "the poster's words stay whole");
  assert.equal(root.children.length, 4, "plate, source glyph, words, dismiss");
  // The known source wins over a posted icon.
  root = draw(peek("t-make", { icon: "icons/bell.svg" }), [{ pane: "p-make", terminal: "t-make", tab: "tab", focused: false, program: make, title: null }]);
  nodes = all(root);
  assert.ok(nodes.some(n => n.kind === "svg" && n.arg === make.icon));
  assert.ok(!nodes.some(n => n.kind === "image" && n.arg === "icons/bell.svg"), "no posted bell beside the tool's logo");
  // A plain shell terminal: Kumi's `$` box, no shell name drawn.
  root = draw(peek("t-shell"), [{ pane: "p-shell", terminal: "t-shell", tab: "tab", focused: false, program: { name: "zsh", shell: true }, title: null }]);
  nodes = all(root);
  assert.ok(nodes.some(n => typeof n === "string" && n === "$"), "a plain terminal's mark");
  assert.ok(!nodes.some(n => n === "zsh"), "the shell's name never stands in");
  // No source known: the posted icon stands, as before.
  root = draw({ title: "Saved", level: "success", icon: "icons/bell.svg", overlay: "o-plain" }, []);
  assert.ok(all(root).some(n => n.kind === "image" && n.arg === "icons/bell.svg"));
  state.terminals = [];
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
