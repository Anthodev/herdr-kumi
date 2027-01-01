import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Load the actual views. The host records button clicks, helper argv and opened URLs.
const mods = ["kumi-files", "kumi-preview", "kumi-file-editor"];
const sources = mods.flatMap(mod => {
  const dir = new URL(`../mods/${mod}/`, import.meta.url);
  return readdirSync(dir, { recursive: true }).filter(name => /\.m?js$/.test(name))
    .map(name => readFileSync(new URL(name, dir), "utf8"));
}).join("\n");
function stub(from, body) {
  const names = new Set();
  for (const [, list, module] of sources.matchAll(/import \{([^}]*)\} from "([^"]+)"/g)) {
    if (module !== from) continue;
    for (const entry of list.split(",")) if (entry.trim()) names.add(entry.trim().split(" as ")[0]);
  }
  return "data:text/javascript," + encodeURIComponent(body + [...names].map(name =>
    `export const ${name} = call("${name}");`).join("\n"));
}
const herdr = stub("herdr", "export const io = {}; const call = key => (...args) => io[key]?.(...args);");
const kit = `export const clicks = new Map();
function element() {
  let id;
  const el = new Proxy({}, { get: (_, method) => (...args) => {
    if (method === "id") id = args[0];
    if (method === "on_click") clicks.set(id, args[0]);
    if (method === "when" && args[0]) args[1](el);
    return el;
  } });
  return el;
}
const call = key => key === "View" ? class {} : Object.assign(element, { new: element });`;
const modules = { herdr, "gpui-kit": stub("gpui-kit", kit), "gpui-base": stub("gpui-base", kit) };
const hooks = registerHooks({
  resolve: (name, ctx, next) => modules[name] ? { url: modules[name], shortCircuit: true } : next(name, ctx),
});
const [{ default: Files }, { Preview }, { default: Editor }, { io }, { clicks }, { clicks: menuClicks }] = await Promise.all([
  import("../mods/kumi-files/main.js"), import("../mods/kumi-preview/preview.js"),
  import("../mods/kumi-file-editor/main.js"), import(herdr), import(modules["gpui-base"]), import(modules["gpui-kit"]),
]).finally(() => hooks.deregister());

const url = "http://127.0.0.1:53123/docs/a%20%23%3F.HtM?__herdr_preview=ABCDEFGHIJKLMNOPQRSTUVWXabcdef-_";
const rel = "docs/a #?.HtM", file = "/r/" + rel;
const helper = "/app/mods/kumi-file-editor/html-preview.py";
function host() {
  clicks.clear();
  menuClicks.clear();
  const data = new Map(), tasks = [], opened = [], launches = [], notices = [];
  const screen = { tab: "t", space: "s", cwd: "/r" }, app = { visible: true };
  const stack = { type: "stack", active: "files", children: [
    { id: "search" }, { id: "files", content: { mod: "kumi-files" } },
  ] };
  const cx = { notify() {}, spawn: fn => tasks.push(fn(cx)), open_url: u => opened.push(u) };
  Object.assign(io, {
    appHome: () => "/app", keys: () => [], theme: () => ({}), layoutOptions: () => ({}), settings: () => ({}),
    layout: () => stack, focused: () => screen, props: () => ({ overlay: "popup" }), window: () => app,
    shared: key => data.get(key),
    setShared: (key, value) => data.set(key, value), notify: n => notices.push(n),
    exec: async (...args) => { launches.push(args); return { code: 0, stdout: url + "\n" }; },
  });
  return { app, screen, stack, data, cx, opened, launches, notices, settle: () => Promise.all(tasks) };
}

function panel(row) {
  return Object.assign(new Files(), {
    root: "/r", on: "remote", ctx: {}, uid: "u", shown: [row], entries: new Map(), git: { gone: new Set() },
    scroll: { scroll_to_item() {} }, handle: { focus() {} },
  });
}

test("Files offers Open in Browser only for available HTML, including remote files", () => {
  const { data } = host();
  const files = panel({ rel });
  const labels = r => files.items(files.menuOf(r)).flat().map(([, label]) => label);
  assert.ok(labels({ rel }).includes("Open in Browser"));
  assert.ok(labels({ rel: "a.HTML" }).includes("Open in Browser"));
  for (const r of [{ dir: true }, { gone: true }, { blocked: true }, { broken: true }, { rel: "a.html.js" }]) {
    assert.ok(!labels({ rel, ...r }).includes("Open in Browser"));
  }
  data.set("names.hidden", true);
  assert.ok(!labels({ rel }).includes("Open in Browser"));
});

for (const menu of ["keyboard", "popup"]) {
  test(`Files: ${menu} menu uses the saved remote path and a single local launch`, async () => {
    const h = host(), row = { rel }, files = panel(row);
    if (menu === "keyboard") {
      files.openKeyMenu(row);
      files.runKeyMenu("browser", h.cx);
    } else {
      Object.assign(new Files(), { menu: files.menuOf(row) }).renderMenu();
      menuClicks.get("rf-menu-browser")({}, h.cx);
      files.takeRequest(h.cx);
    }
    await h.settle();
    files.takeRequest(h.cx);
    await h.settle();
    assert.deepEqual(h.launches, [["python3", [helper, "browser", file, "remote"], { timeout: 12000 }]]);
    assert.deepEqual(h.opened, [url]);
  });
}

test("Files: a popup is bound to the space that opened it, even at the same path", async () => {
  const h = host(), row = { rel }, files = panel(row), menu = files.menuOf(row);
  h.screen.space = "other";
  h.data.set("kumi-files.request", { ...menu, n: 1, action: "browser" });
  files.takeRequest(h.cx);
  await h.settle();
  assert.deepEqual(h.launches, []);
});

test("Files: no stale popup, deleted row, switched panel or hidden window launches", async () => {
  for (const invalidate of [
    (f, h) => { h.stack.active = "search"; }, (f, h) => { h.stack.hidden = true; },
    (f, h) => { h.screen.space = "other"; }, (f, h) => { h.app.visible = false; },
    f => { f.shown[0].dir = true; }, f => { f.shown = []; }, f => { f.ctx = {}; },
    f => { f.git.gone.add(rel); }, f => { f.close(); },
    f => { f.entries.set("docs", []); }, f => { f.entries.set("docs", [{ name: "a #?.HtM", broken: true }]); },
  ]) {
    const h = host(), files = panel({ rel });
    files.request({ action: "browser", space: "s", rel: "gone.html" }, h.cx);
    assert.deepEqual(h.launches, []);
    files.request({ action: "browser", space: "s", rel }, h.cx);
    assert.equal(h.launches.length, 1);
    invalidate(files, h);
    await h.settle();
    assert.deepEqual(h.opened, []);
  }
});

function editor() {
  const cur = { k: 1, active: "a", find: {} };
  const doc = { id: "a", side: cur, path: file, on: null, kind: "html", state: {}, text: "draft", dirty: true,
    base: "saved", notice: "changed", diff: { marks: [] } };
  return Object.assign(new Editor(), { cur, sides: [cur], docs: [doc], tab: "t" });
}

test("editor: open the saved document once, never flush the draft or replace its warning", async () => {
  const h = host(), view = editor(), before = structuredClone(view.doc());
  view.acts({}, view.cur, view.doc());
  const click = clicks.get("fe-browser-1");
  click({}, h.cx);
  view.command("open-browser", h.cx);
  await h.settle();
  click({ click_count: 2 }, h.cx);
  await h.settle();
  assert.deepEqual(h.launches, [["python3", [helper, "browser", file, ""], { timeout: 12000 }]]);
  assert.deepEqual(h.opened, [url]);
  assert.deepEqual(view.doc(), before);
});

test("editor: the wrong document, a hidden tab or Hide names suppresses late replies", async () => {
  for (const invalidate of [(view, h) => { h.screen.tab = "other"; }, view => { view.docs = []; },
    (view, h) => { h.data.set("names.hidden", true); }, view => { view.doc().notice = "gone"; }]) {
    const h = host(), view = editor();
    view.command("open-browser", h.cx);
    invalidate(view, h);
    await h.settle();
    assert.deepEqual(h.opened, []);
  }
});

for (const [field, value] of [["path", "/r/renamed.html"], ["on", "other"], ["kind", "markdown"]]) {
  test(`editor: ignore a pending browser reply after the same document changes ${field}`, async () => {
    const h = host(), view = editor();
    view.command("open-browser", h.cx);
    assert.equal(h.launches.length, 1);
    view.doc()[field] = value;
    await h.settle();
    assert.deepEqual(h.opened, []);
  });
}

test("browser: reject failed or malformed helper answers, allow retry, never echo stdout", async () => {
  const h = host(), view = editor(), before = structuredClone(view.doc());
  for (const stdout of ["", "file:///tmp/a.htm", url.replace("127.0.0.1", "localhost"), url.replace("53123", "65536"),
    url.replace("53123", "0"), url.replace("53123", "1@example.org"), url.split("?")[0], url + "#x", url + "&x",
    url + "\n" + url, url.replace("docs", ".."), url.replace("docs", "%2e%2e")]) {
    io.exec = async () => ({ code: 0, stdout });
    view.command("open-browser", h.cx);
    await h.settle();
  }
  io.exec = async () => ({ code: 1, stdout: url });
  view.command("open-browser", h.cx);
  await h.settle();
  assert.deepEqual(h.opened, []);
  assert.ok(h.notices.length > 0);
  assert.ok(!JSON.stringify(h.notices).includes("__herdr_preview"));
  assert.deepEqual(view.doc(), before);
  io.exec = async () => ({ code: 0, stdout: url });
  view.command("open-browser", h.cx);
  await h.settle();
  assert.deepEqual(h.opened, [url]);
});

for (const machine of ["", "remote"]) {
  test(`browser helper: no URL for unavailable saved HTML (${machine || "local"})`, t => {
    const dir = mkdtempSync(join(tmpdir(), "kumi-browser-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, "page.html");
    if (machine) {
      writeFileSync(path, "exists only locally");
      writeFileSync(join(dir, "hc"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    }
    const script = fileURLToPath(new URL("../mods/kumi-file-editor/html-preview.py", import.meta.url));
    // Run serve directly so even a regression cannot leave a detached server behind.
    const result = spawnSync("python3", [script, "serve", path, machine], {
      encoding: "utf8", timeout: 3000, env: { ...process.env, PATH: dir + ":" + process.env.PATH },
    });
    assert.equal(result.stdout, "");
    assert.ifError(result.error);
    assert.equal(result.status, 1);
  });
}

function preview(h) {
  const float = "f", copy = "c", on = "remote";
  h.data.set("kumi-preview.float", { token: float, copy, file, on });
  return Object.assign(new Preview(), { file, on, float, copy, viewer: { render: () => null }, history: [],
    state: { editor: {} }, size: { width: 900, height: 700 } });
}

test("Quick look and editor: no button for non-HTML or with Hide names on", () => {
  for (const hidden of [true, false]) {
    const h = host(), look = preview(h), view = editor();
    if (hidden) h.data.set("names.hidden", true);
    else {
      look.file = "/r/readme.txt";
      view.doc().path = look.file;
      view.doc().kind = null;
    }
    look.render();
    view.acts({}, view.cur, view.doc());
    assert.ok(!clicks.has("fe-browser-1"));
    assert.ok(!clicks.has("kumi-preview-browser"));
  }
});

test("Quick look: open saved HTML without dismissing or replacing the preview", async () => {
  const h = host(), view = preview(h), state = view.state;
  view.render();
  const click = clicks.get("kumi-preview-browser");
  click({}, h.cx);
  click({}, h.cx);
  await h.settle();
  assert.deepEqual(h.launches, [["python3", [helper, "browser", file, "remote"], { timeout: 12000 }]]);
  assert.deepEqual(h.opened, [url]);
  assert.equal(view.state, state);
  assert.ok(h.data.get("kumi-preview.float"));
});

test("Quick look: a stale click or late answer cannot open a replaced window or file", async () => {
  for (const invalidate of [v => v.close(), v => { v.file = "/r/other.html"; }, (v, h) => h.data.clear()]) {
    const h = host(), view = preview(h);
    view.render();
    const click = clicks.get("kumi-preview-browser");
    click({}, h.cx);
    invalidate(view, h);
    await h.settle();
    click({}, h.cx);
    await h.settle();
    assert.deepEqual(h.opened, []);
    assert.equal(h.launches.length, 1);
  }
});
