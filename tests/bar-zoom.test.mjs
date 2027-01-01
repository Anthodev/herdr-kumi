// The status bar's three parts decide what fits from the width on_size_change reports, which is in
// the window's pixels: Herdr's zoom makes them larger than the ones a mod draws in.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const stub = source => `data:text/javascript,${encodeURIComponent(source)}`;
const HERDR = ("agents focused appHome checking exec hc keys layout layoutOptions nextCommand notify openOverlay props readTextFile run setShared settings "
  + "shared spaces terminals theme watchFolder window").split(" ");
const modules = {
  "gpui-kit": stub(`
    export const node = (kind, arg) => new Proxy({ kind, arg, props: {}, kids: [] }, { get(target, key, self) {
      if (typeof key === "symbol") return undefined;
      if (key in target || key === "toJSON") return target[key];
      return (value, fn) => {
        if (key === "child") target.kids.push(value);
        else if (key === "children") target.kids.push(...value);
        else if (key === "when") { if (value) fn(self); } else target.props[key] = value ?? true;
        return self;
      };
    } });
    export class View {}
    export const div = () => node("div"), svg = path => node("svg", path), image = path => node("image", path);
    const path = new Proxy({}, { get: () => () => path });
    export const Background = path, PathBuilder = path;
    globalThis.window = { paint_path: () => node("path") };
  `),
  "gpui-base": stub(`import { node } from "gpui-kit"; export const h_flex = () => node("div"), v_flex = h_flex, HoverCard = { new: id => node("card", id) }, Popover = HoverCard;`),
  herdr: stub(`export const io = { settings: () => ({}) }; ${HERDR.map(n => `export const ${n} = (...a) => io.${n}?.(...a);`).join(" ")}`),
};
const hooks = registerHooks({ resolve: (id, context, next) => (modules[id] ? { url: modules[id], shortCircuit: true } : next(id, context)) });
const [{ io }, { unzoom }, ...mods] = await Promise.all([import("herdr"), import("../lib/eva.js"),
  import("../mods/kumi-hide-names/main.js"), import("../mods/kumi-stats/main.js"), import("../mods/kumi-quota/main.js")])
  .finally(() => hooks.deregister());

const NOW = 1_800_000_000;
const quota = { installed: true, lastGood: null, report: { status: "ok", observedAt: NOW, windows: ["5h", "wk", "Opus"]
  .map((short, i) => ({ id: short, short, long: short, percent: 40 + i, resetsAt: NOW + 7200, durationSec: 18000 })) } };
let zoom = 1;
Object.assign(io, {
  settings: () => ({ zoom, font_family: "mono" }), layoutOptions: () => ({}), checking: () => true, props: () => ({}),
  theme: () => new Proxy({}, { get: () => "#808080" }), terminals: () => [], agents: () => [{ address: "a", status: "blocked", since: 1 }],
  spaces: () => [{ id: "s", active: true, branch: "feat/session-timeouts" }], window: () => ({ platform: "linux" }),
  keys: () => [{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }], appHome: () => "/h",
  shared: key => ({ "usage-limits.state": { claude: quota, codex: quota },
    "machine-stats": { machines: { "": { at: Date.now(), cpu: 10, gpu: 20, ram: 30, disk: 40, temp: 50, watts: 60, more: {} } } } })[key],
});

const PARTS = { "kumi-hide-names": mods[0], "kumi-stats": mods[1], "kumi-quota": mods[2] };
/** What a part draws, once told it is `px` of the window wide, at this zoom. */
function drawn(Mod, px, at) {
  zoom = at;
  const view = new Mod.default(), cx = { notify() {} };
  view.init?.({}, cx);
  const root = view.renderBar ? view.renderBar() : view.render();
  root.props.on_size_change({ width: px, height: 28 }, cx);
  const draw = () => JSON.stringify(view.renderBar ? view.renderBar() : view.render());
  return { now: draw(), after: next => { zoom = next; return draw(); } };
}

for (const [name, Mod] of Object.entries(PARTS)) {
  test(`${name}: the same content for the same room, whatever the zoom`, () => {
    const looks = new Set();
    for (let own = 40; own <= 900; own += 20) {
      const plain = drawn(Mod, own, 1).now;
      looks.add(plain);
      for (const at of [1.5, 0.8, 2]) assert.equal(drawn(Mod, own * at, at).now, plain, `${own} px at ${at}`);
    }
    assert.ok(looks.size > 3, `the width decides something: ${looks.size}`);
  });

  test(`${name}: a zoom changed at the same width counts, an unusable one doesn't`, () => {
    for (const own of [200, 400, 600]) {
      const view = drawn(Mod, own, 1);
      assert.equal(view.after(1.5), drawn(Mod, own / 1.5, 1).now);
      assert.equal(view.after(0.8), drawn(Mod, own / 0.8, 1).now);
      for (const bad of [undefined, null, 0, -1, NaN, Infinity, "big"]) assert.equal(view.after(bad), view.now, String(bad));
    }
  });
}

test("unzoom()", () => {
  zoom = 1.5;
  assert.equal(unzoom(300), 200);
  zoom = 0.8;
  assert.equal(unzoom(400), 500);
  assert.equal(unzoom(undefined), undefined);
  for (zoom of [undefined, 0, -2, NaN, Infinity, "x"]) assert.equal(unzoom(300), 300);
});
