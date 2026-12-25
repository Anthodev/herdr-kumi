// Modified from Herdr's `sheet-tabs` mod (version 0.1.21, Apache-2.0): see NOTICE at the repository root.
// kumi: Console tab cells and Power Tools panels; "names:" marks alias and drag changes.

import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { Button, h_flex, ScrollHandle } from "gpui-base";
// names: appHome, readTextFile, focused, nextCommand and notify serve the Editor button and the key commands.
import { appHome, readTextFile, focused, nextCommand, notify, spaces, panes, checking, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, layoutOptions, settings, home } from "herdr";
import { paneGlyph } from "./pane-glyph.js";
import { SESSION_TITLES, tabLabel, tabLead } from "./pane-label.js";
import { INSETS, SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, railWidth, sidebarMode, sidebarWidthKey, resizeSidebar, rememberWidth, toggleSidebar, hideSidebar, showSidebar } from "./sidebar.js";
// names: made-up tab names while shared `names.hidden` is on.
import * as alias from "./alias.js";
import { agentVariant, glyph, hazard, minimap, mix, monoFont, openLayoutPanel, plate, sizes, triangle, veil } from "./eva.js";
import { BUILTIN_PANELS, PANEL_SETTINGS_KEY, panelButtonKey, panelEntries, resolvePanelButtonIcon } from "./panel-settings.js";
import { Keeper } from "./keeper.js";
import { modLive, offNotice } from "./mod-switches.js";
import { resumeSettings } from "./settings-resume.js";
import { panelCatalog, requestLayoutRepair, startPanelSync } from "./panel-sync.js";
import { CELL_GAP, morePanelWidth, moreTabsWidth, panelHasButton, panelToolbar, shownTabWidth, TOOL_ICON_WIDTH } from "./panel-toolbar.js";
import { TabMaps } from "./tab-map.js";
// kumi: the side panel's two halves, and the popups of its buttons.
import { panelHomes, panelNodes, panelTip, shownPair, togglePair } from "./panel-halves.js";
import { HalfMenu, menuFrame, menuRow, openHalfMenu, openMenu } from "./panel-menu.js";
import { SplitPanel, followSettings, shownNow } from "./split-panel.js";
// kumi: the panels that open in a window above the space.
import { appletTip, isApplet } from "./applet-state.js";
import { AppletBar, appletChange, appletLook, appletMark, appletOpen, closeStrayApplets, toggleApplet } from "./applets.js";
// kumi: Kumi's self-updater (update/updater.js); kumi-tabs hosts it as it shows in both layouts.
import { startUpdater, updateCommand } from "./update/host.js";

// kumi: Kumi's clone of File Editor; a builtin panel's mod comes from panel-settings.js.
const EDITOR_MOD = "kumi-file-editor";
const builtinMod = (id) => BUILTIN_PANELS.find(panel => panel.id === id)?.mod;

// kumi: the canvas kept between the tabs and the tools, to drag the window by, and between the
// tools and the window's own buttons.
const DRAG_ROOM = 24;
const CAPTION_GAP = 6;
const tabIndex = (/** @type {number} */ i) => div().flex_none().font_family(monoFont()).text_size(sizes().mono).font_normal().child(String(i + 1).padStart(2, "0"));

function tabName(tab, spaceName, lead, titles, hidden) {
  const title = tabLabel(tab, spaceName, lead, titles, home());
  return hidden ? alias.label(title, lead?.program?.name) : title;
}

// Black or white text, whichever reads better on a program's background.
/** @param {string} hex @returns {import("gpui-kit").Color} kumi: typed */
function inkOn(hex) {
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

// names: the labels show only with Toolbar labels on in Power Tools Settings (shared
// `tabs-names.toolbarLabels`, off unless true).
const TOOLBAR_LABELS = "tabs-names.toolbarLabels";
// names: how far (px at zoom 1) the pointer moves with a tab held before it is a drag, so a plain
// click draws nothing new; and how a dragged tab and the place it would land look.
const DRAG_FROM = 4;
const DRAG_DIM = 0.4;

const stop = (_e, cx) => cx.stop_propagation();
// The accent line where a dragged tab would land.
const marker = (t) => div().absolute().top(0).w(2).h_full().bg(t.accent);
// kumi: the ground of a tab whose agent needs you; Glass keeps the desktop showing through.
const needGround = (t) => (t.chrome.length === 9 ? veil(t.blocked, "57") : mix(t.chrome, t.blocked, 0.2));
const named = (status) => status === "working" || status === "blocked" || status === "done";

// kumi: what the shown tab gives up as its room shrinks, its name last.
function tabFit(room) {
  return { tight: room < 145, index: room >= 200, map: room >= 230 };
}
const WHOLE = tabFit(Infinity);
const FADE = 28;
const NO_EDGES = Object.freeze({ left: [], right: [], cutLeft: 0, cutRight: 0 });

// A full-screen program that paints its own background (black, say) fills the sheet under the
// active tab: the tab takes that color too, so it still reads as part of the sheet.
function sheetOf(allPanes, selected) {
  const onSheet = allPanes.filter(p => p.tab === selected);
  const alone = onSheet.length === 1 ? onSheet[0] : null;
  // kumi: typed as Color, and null rather than "" without a background (the ink then falls back).
  const sheetColor = /** @type {import("gpui-kit").Color | null} */ ((onSheet.find(p => p.zoomed) ?? alone)?.program_background || null);
  const sheetInk = sheetColor ? inkOn(sheetColor) : null;
  const closeInk = sheetColor ? mix(sheetColor, sheetInk, 0.78) : null;
  return { sheetColor, sheetInk, closeInk };
}

export default class Tabs extends View {
  init(_props, cx) {
    // kumi: the popups below open, move and close panels too.
    this.split = new SplitPanel();
    // Opened as the popup listing tabs scrolled out of view.
    if (props()?.hidden) {
      this.menu = { ids: props().hidden, at: 0, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.menu.focus.focus();
      return;
    }
    // kumi: the popup of panels scrolled out of the toolbar (see morePanels()).
    if (props()?.panels) {
      this.panelMenu = { panels: props().panels, at: 0, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.panelMenu.focus.focus();
      return;
    }
    // kumi: a panel button's own menu (its right click).
    if (props()?.panelHalf) { this.halfMenu = new HalfMenu(props().panelHalf, cx); return; }
    // kumi: the title bar of an applet's window.
    if (props()?.applet) {
      this.appletBar = new AppletBar(props().applet, props().overlay, cx);
      this.close = () => this.appletBar.closed();
      return;
    }
    this.pressed = null;
    // names: the tab held, for the drag's feedback: { id, x, y } where it was pressed (window px);
    // `moving` once the pointer left that spot; `gap`, where it would land (0: before the first
    // tab, the tab count: after the last; null: nowhere, a release there moves nothing); `pane`,
    // the pane that had the keyboard, given it back at the end. `keys` holds the keyboard while it
    // moves, for Escape: the row itself never does, or a click on it would take it from the pane.
    this.drag = null;
    this.keys = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.shown = [];
    this.widths = new Map();
    this.edges = NO_EDGES;
    // kumi: where each tab's panes stand, for its mini-map.
    this.maps = new TabMaps();
    if (!checking()) {
      const stopSync = startPanelSync(cx, cx => { followSettings(cx); closeStrayApplets(); });
      cx.spawn(async cx => { for (;;) { await appletChange(); cx.notify(); } });
      const stopUpdater = startUpdater(cx);
      this.keeper = new Keeper(cx);
      // kumi: what the settings window left to do when Glass switched the layout; a hidden sidebar starts no mod for it.
      resumeSettings(cx);
      this.close = () => {
        stopSync();
        stopUpdater();
        this.keeper.close();
      };
    }
    // names: Hide Names can also be installed without File Editor.
    // kumi: File Editor and Project Search are Kumi's clones, kumi-file-editor and kumi-project-search.
    if (!checking()) cx.spawn(async cx => {
      this.hasEditor = await readTextFile(`${appHome()}/mods/${EDITOR_MOD}/mod.json`).then(text => text != null, () => false);
      if (this.hasEditor) cx.notify();
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  command(name, cx) {
    // kumi: the palette's "Kumi: Repair layouts" (mod.json), also a foreign-edit notice's action.
    if (name === "repair-layouts") return requestLayoutRepair();
    // kumi: update-check, update-apply, update-undo, update-notes, update-replace-edits, update-ask-agent.
    if (updateCommand(cx, name)) return;
    if (name === "toggle-git") this.togglePanel("git", cx);
    else if (this.hasEditor && (name === "toggle-editor" || name === "open-editor")) this.editorAction(focused()?.tab, name);
  }

  // The scroll position only settles after layout: look once things have moved.
  measure(cx) {
    if (!this.shown.length || this.measuring) return;
    this.measuring = cx.timer.after(30, cx => {
      this.measuring = null;
      // Size observers schedule a fresh measurement when the strip gets space.
      const next = this.hidden(), key = e => `${e.left}|${e.right}|${e.cutLeft}|${e.cutRight}`;
      if (key(next) !== key(this.edges)) { this.edges = next; cx.notify(); }
    });
  }

  // Tabs at least partly scrolled out of view on each side, nearest first.
  hidden() {
    const off = this.scroll.offset().x, view = this.scroll.viewport_size().width;
    const left = [], right = [];
    if (view <= 0) return NO_EDGES;
    // kumi: how much still shows of the tab cut on each side: the fade covers that only, never
    // the whole tab beside it.
    let x = 0, cutLeft = 0, cutRight = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) {
        left.unshift(id);
        cutLeft = Math.max(0, Math.round(x + w - off));
      } else if (x + w > off + view + 1) {
        if (!right.length) cutRight = Math.max(0, Math.round(off + view - x));
        right.push(id);
      }
      x += w + CELL_GAP;
    }
    return { left, right, cutLeft, cutRight };
  }

  // names: the editor restores its files from localStorage keyed by { tab }.
  editorAction(tab, command) {
    const here = panes().filter(p => p.tab === tab);
    const editor = here.find(p => p.mod === EDITOR_MOD);
    if (editor) {
      if (command === "open-editor") return run("pane.focus", { pane: editor.pane });
      // Herdr closes the tab when its last pane closes. Keep its editor session reachable.
      if (here.length === 1) return notify({ title: "File Editor is the only pane", body: "Split the tab to keep it open when closing the editor." });
      return run("pane.close", { pane: editor.pane });
    }
    const beside = here.find(p => p.focused) ?? here[0];
    if (!beside) return;
    if (!modLive(shared, "editor")) return notify(offNotice(shared, "editor"));
    run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR_MOD, props: { tab } });
  }

  // names: the toolbar and the Git shortcut use the same panel switch. Search opens
  // through `kumi-project-search`, which takes the keyboard; Git is the Changes slot's `git-panel`.
  // kumi: a panel with no button (unchecked in Layout settings, or absent from the layout) does
  // not open here; Search is the exception — its shortcut and command stay live, only its button
  // goes, unless Search itself is off. Closing the shown panel always works.
  // kumi: in the half the panel lives in; the other half stays as it is.
  togglePanel(id, cx) {
    const nodes = panelNodes(layout()), { body } = nodes;
    if (!body) return;
    const enabled = /** @type {string[]} kumi: typed */ (shared("workspace.panels") ?? ["files", "changes"]);
    if (id === "git") {
      if (!enabled.includes("changes") || findNode(body, "changes")?.content?.mod !== "git-panel") return;
      id = "changes";
    }
    const space = spaces().find(p => p.active);
    const homes = panelHomes(nodes), now = shownNow(nodes), next = togglePair(now, homes, id);
    const closing = now[homes.get(id)] === id;
    if (!closing && !modLive(shared, id)) return;
    if (!closing && id === "search") { run(`${builtinMod("search")}.open`); return; }
    if (!closing && !this.panelDescriptors(body, homes, enabled, this.panelFlags(body)).some(p => p.id === id)) return;
    this.split.choose(space, next, cx);
  }

  // kumi: a click on a panel's button or row; with Shift, it opens in the other half, its home from then on.
  // An applet's button opens its window, whatever is held.
  pressPanel(panel, e, cx) {
    if (panel.kind === "applet") { toggleApplet(panel); return; }
    if (e?.modifiers?.shift && panel.movable) this.split.openInOther(spaces().find(p => p.active), panel.id, cx);
    else this.togglePanel(panel.id, cx);
  }

  syncSidebar(sidebar) {
    const previous = this.sidebarMode;
    const mode = this.sidebarMode = sidebarMode();
    if (!sidebar) return;

    const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    // Only on a switch from rail, or while hidden: a visible sidebar being dragged narrow is the user's.
    if (mode === "hide" && !expanded(width) && (previous === "rail" || sidebar.hidden)) {
      if (previous === "rail" && !sidebar.hidden) hideSidebar();
      const remembered = shared(sidebarWidthKey());
      resizeSidebar(expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH);
    } else if (mode === "rail" && previous === "hide" && sidebar.hidden) {
      if (expanded(width)) setShared(sidebarWidthKey(), width);
      resizeSidebar(railWidth());
      showSidebar();
    }
  }

  // names: the drag's feedback, from here to release(). A press on a tab only arms a drag; it
  // starts once the pointer has moved DRAG_FROM px with the button held (stir()), and only then
  // is anything drawn differently. It ends with a release over a tab (release()), and with no
  // move on a release anywhere else (ended()), Escape, a press elsewhere, or a move with the
  // button no longer held (a release outside the window, never seen).
  stir(e, cx) {
    const d = this.drag;
    if (!d || d.moving) return;
    const zoom = Number(settings()?.zoom) || 1;
    if (Math.hypot(e.position.x - d.x, e.position.y - d.y) <= DRAG_FROM * zoom) return;
    d.moving = true;
    d.pane = focused()?.pane ?? null;
    this.keys.focus();
    cx.notify();
  }

  aim(gap, cx) {
    const d = this.drag;
    if (!d?.moving || d.gap === gap) return;
    d.gap = gap;
    cx.notify();
  }

  // The pointer is over the tab at `i`: the gap on the side of its middle it is on, unless the
  // dragged tab would stay where it is.
  over(e, i, shown, cx) {
    const d = this.drag;
    if (!d?.moving) return;
    d.hit = true;
    const from = shown.findIndex(tab => tab.id === d.id);
    let gap = i + (e.local_position.x >= e.bounds.width / 2 ? 1 : 0);
    if (from < 0 || gap === from || gap === from + 1) gap = null;
    this.aim(gap, cx);
  }

  // Ends the drag with no move, and gives the keyboard back to the pane that had it.
  still(cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.moving) return;
    if (this.keys.is_focused() && d.pane) {
      run("pane.focus", { pane: d.pane });
      if (panes().some(p => p.pane === d.pane && p.mod === EDITOR_MOD)) run(`${EDITOR_MOD}.focus`);
    }
    cx.notify();
  }

  // A release over a tab: a drag lands at its gap ("1 = first" for tab.move: the gap counts the
  // tab itself while it is still before it). Without a drag it is a click, which selects the tab
  // pressed (or this one, when no tab was), as before.
  release(c, shown, cx) {
    const from = this.pressed; this.pressed = null;
    const d = this.drag;
    if (d?.moving) {
      const at = shown.findIndex(tab => tab.id === d.id);
      this.still(cx);
      if (at >= 0 && d.gap !== null) run("tab.move", { id: d.id, index: d.gap > at ? d.gap : d.gap + 1 });
      return;
    }
    this.drag = null;
    if (!from || from === c.id) run("tab.select", { id: c.id });
  }

  // The left button went up anywhere in the window. Herdr's window observers run before the
  // bubble handlers of the same release, so this ends the drag a step later, once a tab's
  // release() has had it (as file-explorer's ended()).
  ended(cx) {
    const d = this.drag;
    if (d) cx.timer.after(0, cx => { if (this.drag === d) { this.pressed = null; this.still(cx); } });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  renderMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const allPanes = panes();
    const hidden = shared("names.hidden") === true; // names:
    const space = spaces().find(s => s.active);
    const titles = shared(SESSION_TITLES) ?? {};
    const tabs = (space?.tabs ?? []).filter(tab => this.menu.ids.includes(tab.id));
    const pick = tab => { close(); run("tab.select", { id: tab.id }); };
    return menuFrame(t, "hidden-tabs", this.menu, tabs.length)
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && tabs.length) {
          this.menu.at = (this.menu.at + (e.key === "down" ? 1 : tabs.length - 1)) % tabs.length;
          if (tabs.length > 9) this.menu.scroll.scroll_to_item(this.menu.at);
        }
        else if (e.key === "enter") { if (tabs[this.menu.at]) pick(tabs[this.menu.at]); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(tabs.map((tab, i) => {
        const lead = tabLead(tab.id, allPanes);
        const name = tabName(tab, space?.name, lead, titles, hidden);
        return menuRow(t, `hidden-tab-${tab.id}`, i === this.menu.at)
          .text_color(t.foreground).on_click(() => pick(tab))
          // kumi: numbered as its cell in the row is: several shells often share one name.
          .child(tabIndex((space?.tabs ?? []).indexOf(tab)).text_color(t.dim))
          .when(Boolean(lead), el => el.child(paneGlyph(t, lead?.program, agentVariant(lead?.status))))
          .child(div().flex_1().min_w(0).truncate().child(name))
          .when(named(tab.status), el => el.child(plate(t, tab.status)));
      }));
  }

  // kumi: the overflow popup: the panels that did not fit the toolbar, in toolbar order.
  // Clicking one switches it like its button would (and closes this).
  renderPanelMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const panels = this.panelMenu.panels ?? [];
    const pair = shownPair(panelNodes(layout()));
    const lit = p => (p.kind === "applet" ? appletOpen(p.id) : pair[p.half] === p.id);
    const pick = (p, e, cx) => { close(); this.pressPanel(p, e, cx); };
    return menuFrame(t, "hidden-panels", this.panelMenu, panels.length)
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && panels.length) {
          this.panelMenu.at = (this.panelMenu.at + (e.key === "down" ? 1 : panels.length - 1)) % panels.length;
          if (panels.length > 9) this.panelMenu.scroll.scroll_to_item(this.panelMenu.at);
        }
        else if (e.key === "enter") { if (panels[this.panelMenu.at]) pick(panels[this.panelMenu.at], e, cx); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(panels.map((p, i) => menuRow(t, `panel-menu-${p.id}`, i === this.panelMenu.at)
        .text_color(lit(p) ? t.foreground : t.muted)
        .on_click((e, cx) => pick(p, e, cx))
        .when(p.movable, el => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); close(); openHalfMenu(p); }))
        .child(this.panelIconEl(t, p, lit(p) ? t.foreground : t.muted))
        .child(div().flex_1().min_w(0).truncate().child(p.label))
        .when(p.kind === "applet", el => el.child(appletMark(lit(p) ? t.accent : t.dim)))
        .when(lit(p) && p.kind !== "applet", el => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(t.accent)))));
  }

  // kumi: a panel button's icon as an element, through the one pipeline the toolbar and this
  // overflow share: the icon chosen in the Panels dialog, tinted; else the look the panel's mod
  // publishes at `<mod>.button` (panelButtonKey), a tinted svg or a picture as is; else the
  // panel's default svg, tinted. Null when the panel has no icon: the caller draws its initial.
  panelButtonGlyph(panel) {
    const key = panelButtonKey(panel.mod);
    const look = resolvePanelButtonIcon(panel, key ? shared(key) : null);
    if (!look) return null;
    return look.tint ? svg(look.icon).size(14) : image(look.icon).size(14);
  }

  // kumi: a panel's icon in the overflow popup: its button glyph, or, without one, its initial
  // in a glyph box, as tall as the icons beside it.
  panelIconEl(t, p, ink) {
    return this.panelButtonGlyph(p) ?? this.initialIcon(t, p.label, ink);
  }

  initialIcon(t, label, ink) {
    let mark = "?";
    const first = [...String(label ?? "").trim()][0];
    if (first) mark = first.toUpperCase();
    return glyph(t, mark, 16, { variant: "rest", ink });
  }

  render(cx) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (this.menu) return this.renderMenu(t);
    if (this.panelMenu) return this.renderPanelMenu(t);
    if (this.halfMenu) return this.halfMenu.render(t);
    if (this.appletBar) return this.appletBar.render(t, panel => this.panelIconEl(t, panel, t.foreground));
    // kumi: the agents' state history, for every mod that shows it.
    this.keeper?.watch(cx);
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    const allPanes = panes();
    const root = /** @type {any} kumi: the layout tree, untyped */ (layout()), sidebar = findNode(root, SIDEBAR.id), w = window();
    this.syncLayout(root, sidebar);
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const tools = this.toolsOf(root, selected, allPanes);
    const byTab = new Map(shown.map(tab => [tab.id, allPanes.filter(p => p.tab === tab.id)]));
    this.maps.watch(space, byTab, cx);
    const moving = Boolean(this.drag?.moving);
    const v = {
      t, space, shown, active, selected, allPanes, byTab, sidebar, w, moving,
      titles: shared(SESSION_TITLES) ?? {},
      namesHidden: shared("names.hidden") === true, // names:
      // names: the drag's feedback (see stir()).
      dragged: moving ? this.drag.id : null,
      landing: moving ? this.drag.gap : null,
      ...tools,
      ...this.geometry(w, sidebar, root, tools, active, shown.length),
      ...sheetOf(allPanes, selected),
      ...this.trackShown(shown, selected, cx),
    };
    // kumi: a space remembers its panels, one per half, among the buttoned ones (Files, Jujutsu, Sessions,
    // GitLab, and any external the settings show).
    this.split.sync(space, tools.nodes, tools.panelIds, cx);
    return this.tabRow(v);
  }

  // kumi: the sidebar's width remembered and followed; the tabs' and the status row's space beside it
  // goes when it does.
  syncLayout(root, sidebar) {
    rememberWidth(root, sidebar);
    this.syncSidebar(sidebar);
    const inset = findNode(root, INSETS[0].id);
    if (inset && Boolean(inset.hidden) !== Boolean(sidebar?.hidden))
      for (const node of INSETS) run(sidebar?.hidden ? "layout.hide" : "layout.show", node);
  }

  // kumi: what this layout's side panel actually holds, by slot.
  panelFlags(body) {
    return {
      search: findNode(body, "search")?.content?.mod === builtinMod("search"),
      git: findNode(body, "changes")?.content?.mod === "git-panel",
      changes: Boolean(findNode(body, "changes")),
      jj: Boolean(findNode(body, "jj")),
      sessions: Boolean(findNode(body, "sessions")),
      notes: findNode(body, "notes")?.content?.mod === builtinMod("notes"),
      gitlab: findNode(body, "gitlab")?.content?.mod === builtinMod("gitlab"),
    };
  }

  // kumi: one ordered descriptor per buttoned panel: the settings' choice (`kumi.panelSettings`)
  // in its order, kept only when the layout has the block — Files also needs `workspace.panels`,
  // Search and GitLab their mod in the slot. Changes/Git and Jujutsu are not in the settings:
  // they keep their place beside Sessions (else after Search, else Files, else first). An external
  // shows only once its generated block is in the layout, an applet at once: it has none. The catalog comes from panel-sync.
  // `half`: where its block is; `movable`: the settings know it, and the layout has two halves.
  panelDescriptors(body, homes, workspace, flags) {
    const entries = panelEntries(shared(PANEL_SETTINGS_KEY), panelCatalog());
    const panels = [];
    for (const entry of entries) {
      const panel = this.descriptorOf(entry, body, workspace, flags);
      if (panel) panels.push(panel);
    }
    const fixed = [];
    if (workspace.includes("changes") && flags.changes) fixed.push({ id: "changes", kind: "changes", label: flags.git ? "Git" : "Changes", icon: "mods/changes/changes.svg" });
    if (flags.jj) fixed.push({ id: "jj", kind: "jj", label: "Jujutsu", icon: "mods/changes/changes.svg" });
    const split = body?.children.length > 1;
    return this.withFixedPanels(panels, fixed)
      .map(panel => (panel.kind === "applet" ? { ...panel, half: "upper", movable: false }
        : { ...panel, half: homes.get(panel.id) ?? "upper", movable: split && !fixed.includes(panel) }));
  }

  descriptorOf(entry, body, workspace, flags) {
    // kumi: chosen, installed and on: a builtin whose mod folder is missing gets no button, nor does
    // Files or Search without the Editor (mod-switches.js).
    if (!panelHasButton(entry) || !modLive(shared, entry.id)) return null;
    if (isApplet(entry)) return { id: entry.id, kind: "applet", mod: entry.name, label: entry.title, icon: entry.icon, iconSource: entry.iconSource };
    if (entry.kind === "external") {
      return findNode(body, entry.id) ? { id: entry.id, kind: "external", mod: entry.name, label: entry.title, icon: entry.icon, iconSource: entry.iconSource } : null;
    }
    const builtin = { id: entry.id, kind: "builtin", mod: entry.name, label: entry.title, icon: entry.icon, iconSource: entry.iconSource };
    if (entry.id === "files") return workspace.includes("files") && findNode(body, "files") ? builtin : null;
    return flags[entry.id] ? builtin : null;
  }

  withFixedPanels(panels, fixed) {
    if (!fixed.length) return panels;
    let at = panels.findIndex(p => p.id === "sessions");
    if (at < 0) at = panels.findIndex(p => p.id === "search");
    if (at < 0) at = panels.findIndex(p => p.id === "files");
    if (at < 0) panels.unshift(...fixed);
    else if (panels[at].id === "sessions") panels.splice(at, 0, ...fixed);
    else panels.splice(at + 1, 0, ...fixed);
    return panels;
  }

  // kumi: the side panel's tools this layout has. names: the Power Tools panel has a Search child
  // and Git in the Changes slot, and Editor (with File Editor installed and a tab selected) toggles
  // a pane left of Files.
  toolsOf(root, selected, allPanes) {
    const enabled = /** @type {string[]} kumi: typed */ (shared("workspace.panels") ?? ["files", "changes"]);
    const nodes = panelNodes(root), { panel, body } = nodes;
    const flags = this.panelFlags(body);
    const changes = enabled.includes("changes") && flags.changes;
    const panels = this.panelDescriptors(body, panelHomes(nodes), enabled, flags);
    const editorThere = allPanes.some(p => p.tab === selected && p.mod === EDITOR_MOD);
    // kumi: with the Editor off, the button stays while the tab has one, to close it.
    const editor = Boolean(this.hasEditor && selected && (editorThere || modLive(shared, "editor")));
    const editorOpen = editor && editorThere;
    const tools = [editor && "editor", ...panels.map(p => p.id === "changes" && flags.git ? "git" : p.id)].filter(Boolean);
    return { enabled, nodes, panel, body, ...flags, changes, editor, editorOpen, tools, panels, panelIds: panels.filter(p => p.kind !== "applet").map(p => p.id),
      pair: shownPair(nodes), spread: panels.some(p => p.half === "lower") };
  }

  // kumi: a labelled button's cell: its padding, icon and gap, then its label in upper case.
  toolWidth(label) {
    const text = String(label ?? "").length;
    return Math.round(sizes().compact ? 35 + text * 7 : 43 + text * 7.7);
  }

  // kumi: how the row's width is shared out: the cells every row has, the tools that fit, and what
  // is left to the shown tab (`tabWidth`). `cell`: an icon's cell, narrower when the tabs are out of room.
  geometry(w, sidebar, root, { panels, panel, editor }, active, count) {
    const zoom = Number(settings().zoom) || 1;
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const sidebarPx = sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0;
    const lights = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(0, (root.traffic_lights[0] + 64) / zoom - sidebarPx)
      : 0;
    const rowWidth = (this.rowWidth ?? Infinity) / zoom;
    const captions = (/** @type {number} */ cell) => (w?.buttons ? CAPTION_GAP + 3 * (cell + CELL_GAP) : 0);
    const kept = (/** @type {number} */ cell) => lights + (sidebar?.hidden ? 3 : 1) * (cell + CELL_GAP) + DRAG_ROOM + CELL_GAP + captions(cell);
    const full = sizes().compact ? 26 : TOOL_ICON_WIDTH;
    const cell = rowWidth - kept(full) < 110 ? 20 : full;
    const tabRoom = rowWidth - kept(cell);
    const tools = panelToolbar(panels, tabRoom, editor ? this.toolWidth("Editor") : 0,
      shared(TOOLBAR_LABELS) === true, p => this.toolWidth(p.label), cell);
    const tabWidth = shownTabWidth(tabRoom - tools.width - (tools.width ? CELL_GAP : 0), active, count);
    // Over an open side panel the tools span it, while the tabs leave them the room.
    const outer = Math.max(0, (Number(layoutOptions().pane_gaps) || 0) - 3); // sheet-right-margin's
    const over = panel && !panel.hidden ? (panel.size?.px ?? 0) + outer - captions(cell) : 0;
    return { lights, cell, panelLabels: tools.labels, toolsWidth: tools.width, toolsOver: Math.max(over, tools.width), tabWidth,
      fit: tabFit(tabWidth), visiblePanels: tools.visible, overflowPanels: tools.overflow };
  }

  // kumi: the tabs drawn now, and which ones are off each side (measure()).
  trackShown(shown, selected, cx) {
    this.shown = shown;
    const ids = new Set(shown.map(tab => tab.id));
    for (const id of this.widths.keys()) if (!ids.has(id)) this.widths.delete(id);
    if (!shown.length) {
      this.measuring?.cancel();
      this.measuring = null;
      this.edges = NO_EDGES;
    }
    const shape = `${[...ids]}|${selected}|${this.rowWidth}`;
    if (shape !== this.shape) { this.shape = shape; this.measure(cx); }
    return { hiddenLeft: this.edges.left.filter(id => ids.has(id)), hiddenRight: this.edges.right.filter(id => ids.has(id)) };
  }

  // kumi: an icon's cell, a filled plate as the tabs are.
  cell(v, id, icon, label, action) {
    const { t } = v;
    return h_flex().id(id).w(v.cell).h_full().flex_none().items_center().justify_center().bg(t.chrome).text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .accessibility_label(label).tooltip(label).on_mouse_down("left", stop).on_click(action).child(icon);
  }

  // kumi: a tab's colors. A program's background extends into its active tab; an agent that needs
  // you comes first, whatever the program paints.
  tabInk(v, c) {
    const { t, sheetColor, sheetInk } = v;
    if (c.status === "blocked") return { ground: needGround(t), ink: t.foreground, index: t.foreground, mark: t.accent, edge: t.blocked, map: t.foreground };
    if (!c.active) return { ground: t.chrome, ink: t.muted, index: t.dim, mark: t.accent, edge: t.accent, map: t.muted };
    const own = sheetColor ? sheetInk : null;
    return { ground: sheetColor ?? t.background, ink: own ?? t.foreground, index: own ?? t.accent, mark: own ?? t.accent, edge: t.accent, map: own ?? t.muted };
  }

  // kumi: a tab is a cell: its triangle when shown, its number, the plan of its panes, its name
  // and its state; hazard stripes lead one whose agent needs you.
  tabChip(v, c, i, name) {
    const { t, closeInk, tabWidth, dragged } = v;
    const s = sizes();
    const need = c.status === "blocked";
    const programSheet = c.active && !need && v.sheetColor;
    const fit = c.active ? v.fit : WHOLE;
    const { ground, ink, index, mark, edge, map } = this.tabInk(v, c);
    const stripes = fit.tight ? 6 : 14;
    const pad = fit.tight ? 5 : s.pad, from = pad + (need ? stripes - 2 : 0);
    return h_flex().id(`tab-${c.id}`).relative().h_full().pl(from).pr(pad).gap(fit.tight ? 5 : 8).items_center().flex_none()
      .bg(ground).text_size(s.text).font_medium().text_color(ink).cursor_pointer()
      .when(need, el => el.child(div().absolute().left(0).top(0).w(stripes).h_full().child(hazard(t.blocked))))
      .when(c.active, el => el.child(div().absolute().left(0).right(0).top(0).h(2).bg(edge))
        .when(Number.isFinite(tabWidth), tab => tab.max_w(tabWidth).tooltip(name)))
      .when(!c.active && !need, el => el.hover(h => h.bg(t.hover).text_color(t.foreground)))
      // names: a dragged tab that isn't the sheet's keeps a slab under it, so it reads as held.
      .when(!c.active && dragged === c.id, el => el.bg(t.selected))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation(); this.pressed = c.id;
        // names: arms the drag (stir() starts it); a drag left behind ends first.
        this.still(cx);
        this.drag = { id: c.id, x: e.position.x, y: e.position.y, moving: false, gap: null, hit: false, pane: null };
        if (e.click_count === 2) run("tab.rename", { id: c.id });
      })
      // names: the drop lands at the gap drawn (release()), not on the tab released over.
      .on_mouse_up("left", (_e, cx) => this.release(c, v.shown, cx))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: v.space.id } } }); })
      // kumi: a middle click closes the tab, on release over the tab it was pressed on.
      .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.middle = c.id; })
      .on_mouse_up("middle", (_e, cx) => { cx.stop_propagation(); if (this.middle === c.id) run("tab.close", { id: c.id }); this.middle = null; })
      .when(c.active, el => el.child(triangle(mark)))
      .when(fit.index, el => el.child(tabIndex(i).text_color(index)))
      .when(fit.map, el => el.child(minimap(t, this.maps.cells(c.id, v.space?.machine ?? null, v.byTab.get(c.id) ?? []), { ink: map })))
      .child(div().min_w(0).max_w(170).truncate().child(name))
      .when(!fit.tight && Boolean(c.zoomed), el => el.child(svg("mods/pane/unzoom.svg").size(12).flex_none().text_color(mark)))
      .when(!fit.tight && named(c.status), el => el.child(plate(t, c.status)))
      .when(c.active && !fit.tight, el => el.child(h_flex().id(`close-${c.id}`).size(16).ml(-3).mr(-5).flex_none().items_center().justify_center()
        .text_color(programSheet ? closeInk : t.dim).hover(h => h.text_color(ink))
        .accessibility_label("Close tab").tooltip("Close tab")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
  }

  // One tab's slot in the row: the chip and the drag's marks.
  tabItem(v, c, i) {
    const { t, allPanes, shown, active, landing, dragged, moving } = v;
    const lead = tabLead(c.id, allPanes);
    const name = tabName(c, v.space?.name, lead, v.titles, v.namesHidden);
    return h_flex().id(`tab-slot-${c.id}`).relative().h_full().items_start().flex_none()
      // names: the dragged tab fades, as if lifted out of the row; the gap it would land in is an
      // accent line. over() finds the gap from the pointer.
      .opacity(dragged === c.id ? DRAG_DIM : 1).transition("opacity", { duration: 120, easing: "ease-out" })
      .when(moving, el => el.on_mouse_move((e, cx) => this.over(e, i, shown, cx)))
      .when(landing === i, el => el.child(marker(t).left(i === 0 ? 0 : -CELL_GAP)))
      .when(landing === shown.length && i === shown.length - 1, el => el.child(marker(t).right(0)))
      // A rename or status code on this or an earlier tab can push the active one out.
      .on_size_change((size, cx) => {
        this.widths.set(c.id, size.width / (Number(settings().zoom) || 1));
        if (i <= active) { this.scroll.scroll_to_item(active); cx.notify(); }
        this.measure(cx);
      })
      .child(this.tabChip(v, c, i, name));
  }

  // How many tabs are off that side; a click lists them.
  moreTabs(v, side, list) {
    const { t } = v, w = moreTabsWidth(list.length);
    return h_flex().id(`more-${side}`).relative().h_full().w(w).flex_none().items_center().justify_center().bg(t.chrome).cursor_pointer()
      .font_family(monoFont()).text_size(sizes().mono).font_medium().text_color(t.muted).hover(h => h.bg(t.hover).text_color(t.foreground))
      .accessibility_label(`${list.length} more tabs`).tooltip(`${list.length} more`)
      .on_mouse_down("left", stop).on_click(() => openMenu(list.length, { hidden: list }))
      .child(side === "left" ? `‹ ${list.length}` : `${list.length} ›`);
  }

  // The fade over the tabs where some are off that side.
  // kumi: into the canvas between the cells; Glass has none to fade into.
  fade({ t }, side, cut) {
    const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
    return div().absolute().top(0).bottom(0).w(Math.min(FADE, cut)).when(side === "left", el => el.left(0)).when(side === "right", el => el.right(0))
      .when(t.canvas.length === 7, el => el.child(globalThis.window.paint_path(rect, Background.linear_gradient(side === "left" ? 270 : 90, veil(t.canvas, "00"), t.canvas)).absolute().top(0).left(0).size_full()));
  }

  // names: Editor toggles a pane, while Files, Search and Git switch the side panel through togglePanel().
  // kumi: a cell, on as the shown tab is; its label in upper case when there is one.
  // `half`: a panel's, where its line is: at the top edge, or at the bottom one for the lower half.
  toolButton(v, id, label, icon, on, click, tip, half = "upper") {
    const { t, panelLabels } = v;
    const s = sizes();
    const line = div().absolute().left(0).right(0).h(2).bg(t.accent);
    return h_flex().id(id).relative().h_full().min_w(v.cell).flex_grow(1).flex_shrink(0).items_center().justify_center()
      .bg(on ? t.background : t.chrome).text_color(on ? t.foreground : t.muted).cursor_pointer()
      .when(on, el => el.child(half === "lower" ? line.bottom(0) : line.top(0)))
      .when(panelLabels, el => el.px(s.compact ? 8 : 12).gap(6))
      .accessibility_label(label).when(Boolean(tip) || !panelLabels, el => el.tooltip(tip ?? label))
      .text_size(s.label).font_semibold()
      .hover(h => h.bg(on ? t.background : t.hover).text_color(t.foreground)).on_mouse_down("left", stop)
      // kumi: an icon is a path (tinted with the text) or an element drawn as is (a published picture).
      .on_click(click).child(typeof icon === "string" ? svg(icon).size(14) : icon).when(panelLabels, el => el.child(label.toUpperCase()));
  }

  // kumi: with panels in both halves, an unlit one shows under the pointer the edge its line will be at.
  halfHint(t, { id, half }) {
    const edge = div().id(`panel-edge-${id}`).absolute().inset_0().border_color("#00000000").hover(h => h.border_color(t.dim));
    return half === "lower" ? edge.border_b(2) : edge.border_t(2);
  }

  // kumi: an applet's button is never lit as a panel's is: its corner mark and its icon say whether it is open.
  appletButton(v, panel) {
    const { t } = v, open = appletOpen(panel.id);
    const icon = this.panelButtonGlyph(panel) ?? this.initialIcon(t, panel.label, open ? t.foreground : t.muted);
    return appletLook(this.toolButton(v, `panel-${panel.id}`, panel.label, icon, false, (e, cx) => this.pressPanel(panel, e, cx),
      appletTip(panel.label, open)), t, { open, cell: v.cell, labels: v.panelLabels });
  }

  panelToolButton(v, panel) {
    if (panel.kind === "applet") return this.appletButton(v, panel);
    const { t } = v, on = v.pair[panel.half] === panel.id;
    const icon = this.panelButtonGlyph(panel) ?? this.initialIcon(t, panel.label, on ? t.foreground : t.muted);
    return this.toolButton(v, `panel-${panel.id}`, panel.label, icon, on, (e, cx) => this.pressPanel(panel, e, cx),
      panelTip(panel, v.spread), panel.half)
      .when(!on && v.spread, el => el.child(this.halfHint(t, panel)))
      .when(panel.movable, el => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openHalfMenu(panel); }));
  }

  // kumi: the button that opens the overflow popup, drawn like moreTabs'.
  morePanels(t, panels) {
    return h_flex().id("panel-more").h_full().w(morePanelWidth(panels.length)).flex_none().items_center().justify_center()
      .bg(t.chrome).font_family(monoFont()).text_size(sizes().mono).font_medium().text_color(t.muted)
      .hover(h => h.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .accessibility_label(`${panels.length} more panels`).tooltip("More panels")
      .on_mouse_down("left", stop).on_click(() => openMenu(panels.length, { panels }))
      .child(`${panels.length} ›`);
  }

  // names: Editor, then Files, Search and Git (Changes when the slot holds Herdr's own panel).
  // kumi: cells; over an open side panel they stretch to its width, and give it back first.
  toolbar(v) {
    const { editor, editorOpen, visiblePanels, overflowPanels } = v;
    return h_flex().h_full().w(v.toolsOver).min_w(v.toolsWidth).flex_grow(0).flex_shrink(999).gap(CELL_GAP)
      .when(editor, el => el.child(this.toolButton(v, "toggle-editor", "Editor", "mods/workspace-chrome/square-pen.svg", editorOpen,
        () => this.editorAction(v.selected, "toggle-editor"), editorOpen ? "Close this tab’s file editor" : "Open this tab’s file editor")))
      .children(visiblePanels.map(panel => this.panelToolButton(v, panel)))
      .when(overflowPanels.length > 0, el => el.child(this.morePanels(v.t, overflowPanels)));
  }

  // Minimize, maximize and close, on a platform where the window draws no title bar of its own.
  captionButtons(v) {
    const windowIcon = name => svg(`mods/kumi-tabs/win-${name}.svg`).size(v.w.platform === "windows" && v.cell > 20 ? 16 : 14);
    const maxLabel = v.w.maximized ? "Restore" : "Maximize";
    return h_flex().h_full().ml(CAPTION_GAP).gap(CELL_GAP).flex_none()
      .child(this.cell(v, "minimize", windowIcon("min"), "Minimize", () => run("window.minimize")))
      .child(this.cell(v, "maximize", windowIcon(v.w.maximized ? "restore" : "max"), maxLabel, () => run("window.maximize")))
      .child(this.cell(v, "close-window", windowIcon("close"), "Close window", () => run("window.close")));
  }

  // names: the move also starts the drag (stir()), and outside the row nothing is aimed at;
  // without the button held, the drag ends with no move.
  rowMove(e, cx) {
    if (e.pressed_button !== "left") { this.pressed = null; this.still(cx); return; }
    this.stir(e, cx);
    const l = e.local_position, b = e.bounds;
    if (l.x < 0 || l.y < 0 || l.x >= b.width || l.y >= b.height) this.aim(null, cx);
  }

  // The row: the sidebar's restore button, the tabs (with their overflow), +, and the toolbar.
  tabRow(v) {
    const { t, moving, hiddenLeft, hiddenRight, active } = v;
    return h_flex().id("sheet-tab-row").relative().size_full().min_w(0).pl(v.lights).gap(CELL_GAP).items_start()
      .on_size_change(({ width }, cx) => {
        if (width === this.rowWidth) return;
        this.rowWidth = width;
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => this.rowMove(e, cx))
      // names: over the row but not over a tab (the + button, the toolbar, empty space): nowhere.
      .when(moving, el => el.on_mouse_move((_e, cx) => { const d = this.drag; if (!d?.moving) return; if (!d.hit) this.aim(null, cx); d.hit = false; }))
      // names: a release in the row that no tab took, and any press that didn't start the drag,
      // end it with no move; a release elsewhere in the window too, a step later (ended()).
      .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.still(cx); })
      .on_window_mouse_up("left", (_e, cx) => this.ended(cx))
      .on_mouse_down("left", (_e, cx) => this.still(cx))
      .on_mouse_down_out((_e, cx) => this.still(cx))
      .when(moving, el => el.cursor_grabbing())
      // names: holds the keyboard while a tab is dragged, for Escape. Not under the pointer, so a
      // click never focuses it.
      .child(div().id("tab-drag-keys").absolute().size(0).track_focus(this.keys).on_key_down((e, cx) => {
        if (e.key !== "escape" || !this.drag?.moving) return;
        cx.stop_propagation();
        this.pressed = null;
        this.still(cx);
      }))
      .on_scroll_wheel((e, cx) => { this.wheel(e); this.measure(cx); })
      // kumi: with the sidebar hidden, its fold and Layout buttons lead the row (kumi-side's icons).
      .when(Boolean(v.sidebar?.hidden), el => el
        .child(Button.new("restore-sidebar").w(v.cell).h_full().flex_none().flex().items_center().justify_center()
          .bg(t.chrome).text_color(t.muted).hover(h => h.bg(t.hover).text_color(t.foreground)).focus(h => h.bg(t.selected))
          .accessibility_label("Show sidebar").tooltip("Show sidebar").on_mouse_down("left", stop)
          .on_click(toggleSidebar).child(svg("mods/kumi-side/fold.svg").size(14)))
        .child(this.cell(v, "tabs-layout", svg("mods/kumi-side/sliders.svg").size(14), "Panels, updates and settings", openLayoutPanel)))
      .when(hiddenLeft.length > 0, el => el.child(this.moreTabs(v, "left", hiddenLeft)))
      .child(div().relative().flex_initial().min_w(0).h_full()
        .child(h_flex().id("tab-scroll").h_full().gap(CELL_GAP).items_start().overflow_x_scroll().track_scroll(this.scroll)
          .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } this.measure(cx); })
          .children(v.shown.map((c, i) => this.tabItem(v, c, i))))
        .when(hiddenLeft.length > 0 && this.edges.cutLeft > 0, el => el.child(this.fade(v, "left", this.edges.cutLeft)))
        .when(hiddenRight.length > 0 && this.edges.cutRight > 0, el => el.child(this.fade(v, "right", this.edges.cutRight))))
      .when(hiddenRight.length > 0, el => el.child(this.moreTabs(v, "right", hiddenRight)))
      .child(this.cell(v, "tab-new", svg("mods/workspace-chrome/plus.svg").size(14), "New tab", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .child(div().flex_1().min_w(DRAG_ROOM))
      .when(v.toolsWidth > 0, el => el.child(this.toolbar(v)))
      .when(Boolean(v.w?.buttons), el => el.child(this.captionButtons(v)));
  }
}
