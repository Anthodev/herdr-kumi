// Modified from Herdr's `workspace-status` mod (version 0.1.19, Apache-2.0): see NOTICE at the
// repository root. Changes, each marked "names:": made-up names for the machine and the branch
// while shared `names.hidden` is on (alias.js), the command `hide-names.toggle` that turns it on
// and off, turning it off when the app has started again since it was turned on, and no top
// border: the row sits under the Power Tools layout's rounded sheet, on the window's `chrome`.
// kumi: cloned as `kumi-hide-names` from Herdr Power Tools' `hide-names` (4201bca, Apache-2.0; its
// LICENSE and NOTICE are in this folder), so from Herdr's `workspace-status` 0.1.19 through it:
// mod.json's `cloned_from` names the Power Tools mod. Its command is `kumi-hide-names.toggle`; the
// shared keys (`names.hidden`, `names.boot`, `powertools.features`, `spotify-mini.generation`) keep
// their names, other mods read them.
// kumi: for tsc and pi-lens, theme() and shared state are typed, unused parameters dropped or
// `_`-named, and a nested ternary is an if.
// kumi: the Console look (eva.js): what needs you as a plate that goes there, the number of agents
// in segments, the machine and its branch, the palette's key; row.js says what gives way.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, notify, layout, layoutOptions, spaces, agents, terminals, focused, theme, run, window, keys, shared, setShared, nextCommand, exec, checking } from "herdr";
import { importFeatures, followBlocks } from "./feature-blocks.js";
import { liveKin } from "./kin.js";
import { fitRow, longestWaiting } from "./row.js";
import { hazard, kanji, label, meta, monoFont, seg7, sizes, unzoom } from "./eva.js";
import * as alias from "./alias.js";

// names: the Herdr app's own process (its id and when it started), read through the parent of a
// program it runs. Its executable is called Herdr on macOS.
// kumi: and herdr-app on Linux (APP below), so names hidden before a restart show again there too.
const APP = /(^|\/)(Herdr|herdr-app)$/i;
const BOOT = 'ps -o comm= -p "$PPID"; echo "$PPID $(ps -o lstart= -p "$PPID")"';

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

// kumi-spaces' key (its proc-kids.js): the sub-agents without a terminal. That shared value
// outlives a restart, and kumi-spaces only starts the first time the sidebar shows (then runs
// on while hidden), so rows persisted from before a restart are stale until it has shown in
// this run and had SPACES_START for its first looks (one every 5 s) — the same guard as
// kumi-tabs' keeper.js. Live terminals and agents are never gated by it.
const PROC_KIDS = "kumi-spaces.procKids";
const SPACES_START = 12_000;
const SIDEBAR_ID = "sidebar";

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function waitingHelpers(view, list) {
  const now = Date.now();
  if (view.sidebarAt == null) {
    const sidebar = findNode(layout(), SIDEBAR_ID);
    if (sidebar && !sidebar.hidden) view.sidebarAt = now;
  }
  const proc = view.sidebarAt != null && now - view.sidebarAt >= SPACES_START
    ? /** @type {any[]} */ (shared(PROC_KIDS) ?? [])
    : [];
  const { live, ownerOf } = liveKin([...(terminals() ?? []), ...proc]);
  const listed = new Set(list.map(a => a.address));
  const needs = new Map(list.filter(a => a.status === "blocked").map(a => [a.address, a]));
  for (const t of live.values()) {
    if (listed.has(t.address) || (t.status !== "blocked" && t.status !== "error")) continue;
    const address = ownerOf(t.address, listed);
    if (!address) continue;
    const since = t.status_ms ?? t.since ?? Infinity;
    if (!needs.has(address) || since < (needs.get(address).since ?? Infinity)) {
      needs.set(address, { address, status: "blocked", since });
    }
  }
  return [...needs.values()];
}

export default class WorkspaceStatus extends View {
  // names: the toggle, and the start check.
  init(_props, cx) {
    if (checking()) return;
    // names: only the Power Tools layout delegates its optional blocks to this row.
    this.manageFeatures = props()?.manageFeatures === true;
    if (this.manageFeatures && shared("powertools.features") == null) cx.spawn(async () => {
      try { await importFeatures(); }
      catch { notify({ title: "Could not import Power Tools preferences", body: "Check settings.json and reopen the layout.", level: "warning" }); }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") setShared("names.hidden", shared("names.hidden") !== true);
        cx.notify();
      }
    });
    // Names hidden in an earlier run of the app are shown again: the mode is for a screenshot.
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", BOOT], { timeout: 5000 });
        const [comm, id] = r.stdout.trim().split("\n").map((l) => l.trim());
        if (r.code !== 0 || !APP.test(comm ?? "") || !id) return;
        const boot = id.replace(/\s+/g, " ");
        if (shared("names.boot") === boot) return;
        if (shared("names.hidden") === true) setShared("names.hidden", false);
        setShared("names.boot", boot);
      } catch { /* no ps: the flag stays as it is */ }
    });
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint() {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    return formatShortcut(b?.keys, window()?.platform === "macos");
  }

  // kumi: the bar's loudest element, and quiet when nobody waits. A click goes to the agent that
  // has waited longest, then to the next one.
  annunciator(t, s, needs, words) {
    const height = s.compact ? 12 : 15;
    if (!needs) {
      return this.cell(t, s).px(12).children([kanji("All clear", t.dim, s.compact ? 11 : 15)].filter(Boolean))
        .child(label("All clear", t.muted, s.label));
    }
    const ink = t.solid_foreground;
    return h_flex().id("needs-you").flex_none().h_full().gap(8).pr(12).items_center().bg(t.blocked).cursor_pointer()
      .tooltip("Go to the agent waiting longest")
      .on_click(() => {
        const next = longestWaiting(waitingHelpers(this, agents()), focused()?.terminal);
        if (next) run("agent.focus", { terminal: next.address });
      })
      .child(div().relative().w(16).h_full().child(hazard(ink)))
      .children([kanji("Needs you", ink, height)].filter(Boolean))
      // The count apart: the interface's font leaves next to nothing between a figure and a word.
      .child(h_flex().flex_none().gap(5).children(words.split(/ (.*)/).filter(Boolean).map(text => label(text, ink, s.label))));
  }

  // kumi: one plate of the bar.
  cell(t, s) {
    return h_flex().h_full().flex_none().gap(s.compact ? 6 : 7).px(s.compact ? 8 : 9).items_center().bg(t.chrome)
      .text_size(s.label + 0.5).text_color(t.muted);
  }

  // names: this part of the status row stays visible when Spotify Mini is hidden.
  // Remember each switch-off even if it happens entirely within a Spotify command.
  noteSpotifySwitch() {
    const on = /** @type {any} */ (shared("powertools.features") ?? layoutOptions()).spotify_mini !== false;
    const turnedOff = this.spotifyOn === true && on === false;
    this.spotifyOn = on;
    if (turnedOff) {
      const key = "spotify-mini.generation";
      setShared(key, (Number(shared(key)) || 0) + 1);
    }
  }

  render(cx) {
    this.noteSpotifySwitch();
    if (this.manageFeatures) followBlocks(this, cx);
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const space = spaces().find(s => s.active);
    const list = agents();
    const s = sizes();
    const needs = waitingHelpers(this, list).length;
    // names: a label gives way with an ellipsis, so the row never runs under the blocks to its right (zoom 2 and more).
    const item = (icon, text) => h_flex().min_w(0).gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13).flex_none())
      .children(text ? [text.min_w(0).truncate()] : []);
    // names: made up while hidden.
    const hidden = shared("names.hidden") === true;
    let machine = "This computer";
    if (space?.machine) machine = hidden ? alias.machine(space.machine) : space.machine;
    const branch = hidden ? alias.branch(space?.branch) : space?.branch;
    const key = this.hint();
    const show = fitRow(unzoom(this.width), { s, needs, key, branch: branch ?? "", machine, remote: Boolean(space?.machine) });
    const count = String(list.length).padStart(2, "0");
    // names: no top border, which would cut straight under the sheet's rounded corners.
    // kumi: plates with the canvas between them, as the layout's own blocks.
    return h_flex().id("status").size_full().min_w(0).overflow_hidden().gap(2).items_center()
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); })
      .child(this.annunciator(t, s, needs, show.words))
      .when(show.count, el => el.child(this.cell(t, s).id("agents").tooltip(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)
        .child(label("Agents", t.muted, s.label)).child(seg7(count, s.compact ? 10 : 12, t.foreground))))
      .child(this.cell(t, s).id("place").min_w(0).flex_shrink(1).gap(12).tooltip([machine, branch].filter(Boolean).join(" · "))
        .child(item(space?.machine ? "server" : "monitor", show.machine ? div().child(machine) : null))
        .when(Boolean(space?.branch) && show.branch, el => el.child(item("branch", div().font_family(monoFont()).text_size(s.mono).text_color(meta(t)).child(branch)))))
      .child(this.cell(t, s).id("palette").flex_grow(1).justify_center().text_color(t.dim)
        .when(show.key || show.commands, el => el.cursor_pointer().hover(st => st.text_color(t.foreground)).tooltip("Commands").on_click(() => run("app.palette")))
        .when(show.key, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono).child(key)))
        .when(show.commands, el => el.child(div().flex_none().text_size(s.label).font_semibold().child("COMMANDS"))));
  }
}
