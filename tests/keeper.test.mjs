// mods/kumi-tabs/keeper.js: which sub-agents it believes. The rows kumi-spaces shares outlive a
// restart, so they count only once the sidebar, where kumi-spaces runs, has shown.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const NAMES = ["agents", "appHome", "layout", "layoutOptions", "readTextFile", "run", "setShared", "settings", "shared", "terminals", "window", "writeTextFile"];
const herdr = `data:text/javascript,${encodeURIComponent(`export const io = {};
${NAMES.map(name => `export const ${name} = (...args) => io.${name}?.(...args);`).join("\n")}`)}`;
const hooks = registerHooks({ resolve: (id, context, next) => (id === "herdr" ? { url: herdr, shortCircuit: true } : next(id, context)) });
const [{ io }, { Keeper }, { HISTORY_KEY, hourOf }] = await Promise.all([
  import("herdr"), import("../mods/kumi-tabs/keeper.js"), import("../lib/state-history.js"),
]).finally(() => hooks.deregister());

const T0 = 1_800_000_000_000;

/** A Keeper on a clock of its own; `run(ms)` lets the time pass, one timed look after the other. */
function start(t, sidebar) {
  const values = {
    "kumi-spaces.procKids": [{ address: "pi:t1:a", parent: "t1", proc: true, state: "live", status: "working" }],
  };
  Object.assign(io, {
    agents: () => [{ address: "t1", status: "idle", since: T0 }], terminals: () => [],
    layout: () => ({ id: "root", children: [sidebar] }),
    shared: key => values[key], setShared: (key, value) => { values[key] = value; },
  });
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  let look = () => {}, every = 0;
  const keeper = new Keeper({ timer: { every: (ms, fn) => { every = ms; look = fn; return { cancel() {} }; } }, spawn() {} });
  return {
    run(ms) { for (let at = 0; at < ms; at += every) { t.mock.timers.tick(every); look(); } },
    states: () => [...new Set(hourOf(values[HISTORY_KEY], "t1", Date.now()).map(s => s.status))],
    keeper,
  };
}

test("rows left from before a start don't count while the sidebar has not shown", t => {
  const sidebar = { id: "sidebar", hidden: true };
  const app = start(t, sidebar);
  app.run(600_000);
  assert.deepEqual(app.states(), ["idle"]);
  sidebar.hidden = false;
  app.run(120_000);
  assert.deepEqual(app.states(), ["idle", "working"]);
  // Hidden again: kumi-spaces runs on.
  sidebar.hidden = true;
  app.run(3_600_000);
  assert.deepEqual(app.states(), ["working"]);
  app.keeper.close();
});
