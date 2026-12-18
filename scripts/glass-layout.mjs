#!/usr/bin/env node
// Use transparent canvas under translucent surfaces to avoid tinting them twice.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "layouts/herdr-kumi.json");
const target = join(root, "layouts/herdr-kumi-glass.json");

let layout;
try {
  layout = JSON.parse(readFileSync(source, "utf8"));
} catch (e) {
  console.error(`layouts/herdr-kumi.json: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

layout.title = "kumi Glass";
layout.window_blur = true;
// Paint no terminal background: the pane frame's `background` surface shows instead,
// so the Glass themes' alpha (and the custom Glass opacity, which rewrites it) governs
// the central panel rather than an opaque repaint covering that surface.
layout.terminal_opacity = 0;
// Herdr's built-ins, like layouts/herdr-kumi.json: a gallery copy holds no theme file. The base kumi-tabs installs
// (scripts/sync-install.mjs) names kumi-glass-light and kumi-glass-dark again.
layout.theme = { light: "paper", dark: "graphite" };
layout.background = "canvas";
for (const id of ["sheet", "main"]) {
  const node = find(layout, id);
  if (node) node.background = "canvas";
}
for (const patch of Object.values(layout.options?.pane_gaps?.set ?? {})) {
  if (patch.sheet) patch.sheet.background = "canvas";
  if (patch.main) patch.main.background = "canvas";
}

const text = `${JSON.stringify(layout, null, 2)}\n`;
if (process.argv.includes("--check")) {
  let old = null;
  try { old = readFileSync(target, "utf8"); } catch { /* missing: stale */ }
  if (old !== text) {
    console.error("layouts/herdr-kumi-glass.json is stale: run node scripts/glass-layout.mjs");
    process.exit(1);
  }
} else {
  writeFileSync(target, text);
  console.log("wrote layouts/herdr-kumi-glass.json (then run node scripts/sync-install.mjs)");
}
