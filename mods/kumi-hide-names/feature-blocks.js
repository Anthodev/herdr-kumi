// The status row stays mounted when the sidebar or an optional feature is hidden.
// Keep the layout file's hidden defaults so Herdr can load it without these packages.
// kumi: Herdr's runtime has `os`, no `node:os`.
// pi-lens-ignore: enforce-node-protocol-js
import { platform } from "os";
import { appHome, layout, readTextFile, run, shared, setShared, watchFolder } from "herdr";

const KEY = "powertools.features";
const blocks = [
  ["spotify_mini", "spotify-status", "spotify-mini"],
  // kumi: the `machine-stats` block now shows Kumi's clone, `kumi-machine-stats`.
  ["machine_stats", "machine-stats", "kumi-machine-stats"],
  ["agent_usage", "usage-side", "agent-usage"],
  // kumi: no choice of its own: a layout has it while Notes is on. Hidden in the file, it can't keep Herdr
  // from starting on this layout where kumi-notes isn't installed yet (a checkout updated before link.sh).
  ["notes", "notes-reminder", "kumi-notes"],
];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
}

// Only import the former options once, from the layout the person actually uses.
// Never write settings.json or overwrite a choice made during the read.
export async function importFeatures() {
  if (shared(KEY) != null) return;
  // kumi: typed for tsc. A settings.json that isn't JSON throws to main.js, which says so.
  const name = /** @type {string} */ (shared("layout"));
  const text = await readTextFile(appHome() + "/settings.json");
  // pi-lens-ignore: unchecked-throwing-call-js
  const old = JSON.parse(text ?? "{}")?.layouts?.[name] ?? {};
  const prefs = {};
  for (const key of ["spotify_mini", "machine_stats", "agent_usage", "container_discovery"]) {
    if (typeof old[key] === "boolean") prefs[key] = old[key];
  }
  if (["10", "30", "60"].includes(old.stats_interval)) prefs.stats_interval = old.stats_interval;
  if (shared(KEY) == null && shared("layout") === name) setShared(KEY, prefs);
}

// Only check a manifest for a block whose visibility needs to change. Missing
// blocks reject both show and hide, even when a saved Show click exists.
export async function syncBlocks() {
  const mac = ["darwin", "macos"].includes(platform());
  const name = shared("layout");
  const prefs = shared(KEY);
  if (!prefs) return false;
  const tree = layout();
  const missing = await Promise.all(blocks.map(async ([key, id, mod]) => {
    const block = find(tree, id);
    const supported = key !== "spotify_mini" || mac;
    const on = supported && prefs[key] !== false;
    if (block?.content?.mod !== mod || Boolean(block.hidden) !== on) return;
    const manifest = await readTextFile(appHome() + "/mods/" + mod + "/mod.json").catch(() => null);
    if (shared("layout") !== name || (supported && shared(KEY)?.[key] !== false) !== on) return;
    if (manifest == null) return on;
    run(on ? "layout.show" : "layout.hide", { id });
  }));
  return missing.some(Boolean);
}

// A first installation has no saved Show click for Herdr to restore. Wait for
// a filesystem event only while a requested package is absent. No polling.
export function followBlocks(owner, cx) {
  const prefs = shared(KEY);
  if (!prefs) return;
  // kumi: and whether the layout has each block: one that comes back (Machine stats switched on again,
  // kumi-tabs' panel-layout.js) starts hidden, its last Show click gone with it.
  const tree = layout();
  const signature = JSON.stringify(blocks.map(([key, id, mod]) => [prefs[key] !== false, find(tree, id)?.content?.mod === mod]));
  if (signature === owner.featureSignature) return;
  owner.featureSignature = signature;
  const request = owner.featureRequest = {};
  cx.spawn(async cx => {
    await cx.sleep(0);
    if (request !== owner.featureRequest) return;
    owner.installWatch?.cancel();
    while (await syncBlocks()) {
      if (request !== owner.featureRequest) return;
      try {
        const watch = owner.installWatch = watchFolder(appHome() + "/mods");
        await watch;
        if (request !== owner.featureRequest) return;
        owner.installWatch = null;
        await cx.sleep(500); // Let Herdr finish discovering the new mod.
        if (request !== owner.featureRequest) return;
      } catch { return; } // A new layout activation also checks the manifests.
    }
  });
}
