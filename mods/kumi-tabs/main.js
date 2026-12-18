// Modified from Herdr's `sheet-tabs` mod (version 0.1.21, Apache-2.0): see NOTICE at the repository root.
// kumi: EVA tab strip and Power Tools panels; "names:" marks alias and drag changes.

import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { Button, h_flex, v_flex, ScrollHandle } from "gpui-base";
// names: appHome, readTextFile, focused, nextCommand and notify serve the Editor button and the key commands.
import { appHome, readTextFile, focused, nextCommand, notify, spaces, panes, checking, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, settings, home } from "herdr";
import { paneGlyph } from "./pane-glyph.js";
import { SESSION_TITLES, tabLabel, tabLead } from "./pane-label.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, railWidth, sidebarMode, sidebarWidthKey, resizeSidebar, rememberWidth, toggleSidebar, hideSidebar, showSidebar } from "./sidebar.js";
// names: made-up tab names while shared `names.hidden` is on.
import * as alias from "./alias.js";
import { code, glyph, monoFont, openLayoutPanel, sizes, veil } from "./eva.js";
import { BUILTIN_PANELS, PANEL_SETTINGS_KEY, extName, panelEntries } from "./panel-settings.js";
import { panelCatalog, requestLayoutRepair, startPanelSync } from "./panel-sync.js";
import { morePanelWidth, panelBecameUnavailable, panelHasButton, panelToolbar, TOOL_ICON_WIDTH } from "./panel-toolbar.js";
// kumi: Kumi's self-updater (update/updater.js); kumi-tabs hosts it as it shows in both layouts.
import { startUpdater, updateCommand } from "./update/host.js";

// kumi: Kumi's clone of File Editor; a builtin panel's mod comes from panel-settings.js.
const EDITOR_MOD = "kumi-file-editor";
const builtinMod = (id) => BUILTIN_PANELS.find(panel => panel.id === id)?.mod;

// kumi: leave space for the bottom border.
const tabH = () => sizes().top - 1;
const two = (n) => String(n).padStart(2, "0");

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

/** @returns {import("gpui-kit").Color} kumi: typed */
function mix(background, foreground, weight) {
  return /** @type {import("gpui-kit").Color} */ ("#" + [1, 3, 5].map(i => {
    const base = parseInt(background.slice(i, i + 2), 16);
    const ink = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(base + (ink - base) * weight).toString(16).padStart(2, "0");
  }).join(""));
}

// kumi: the GitLab button's tooltip while its icon is in ink.
function gitlabTip(here) {
  if (!here?.root) return "GitLab · not in a repository";
  if (here.gitlab === null) return `GitLab · checking whether ${here.host} is GitLab`;
  return "GitLab · this repository isn't on GitLab";
}

function shownPanel(panel, body) {
  return panel && !panel.hidden ? body?.active ?? null : null;
}

function savedPanels() {
  try {
    const panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    if (panels && typeof panels === "object" && !Array.isArray(panels)) return panels;
  } catch {}
  return {};
}

// names: each toolbar button's width with its label (its padding, icon, gap and text at 12.5 px),
// and with only its icon (a 28 px square, as the row's other buttons), so the squeeze makes room for
// Power Tools' extra buttons. The labels show only with Toolbar labels on in Power Tools Settings
// (shared `tabs-names.toolbarLabels`, off unless true).
// kumi: Jujutsu, Sessions and GitLab are panels of this layout too.
const TOOL_WIDTH = { editor: 71, files: 64, search: 78, git: 54, changes: 86, jj: 86, sessions: 92, gitlab: 80 };
// kumi: whether the focused folder's repository is on GitLab, published by gitlab-reviews' probe
// block ({ gitlab: true | false | null, host, path, root }; null while it asks the host).
const GITLAB_HERE = "gitlab-reviews.here";
const TOOLBAR_LABELS = "tabs-names.toolbarLabels";
// names: how far (px at zoom 1) the pointer moves with a tab held before it is a drag, so a plain
// click draws nothing new; and how a dragged tab and the place it would land look.
const DRAG_FROM = 4;
const DRAG_DIM = 0.4;

const stop = (_e, cx) => cx.stop_propagation();
// The accent line where a dragged tab would land.
const marker = (t) => div().absolute().top(6).w(2).h(tabH() - 12).bg(t.accent);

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
    this.edges = { left: [], right: [] };
    if (!checking()) {
      const stopSync = startPanelSync(cx);
      const stopUpdater = startUpdater(cx);
      this.close = () => {
        stopSync();
        stopUpdater();
      };
    }
    // names: Hide Names can also be installed without File Editor.
    // kumi: File Editor and Project Search are Kumi's clones, kumi-file-editor and kumi-project-search.
    if (!checking()) cx.spawn(async cx => {
      this.hasEditor = await readTextFile(`${appHome()}/mods/${EDITOR_MOD}/mod.json`).then(text => text != null, () => false);
      if (this.hasEditor) cx.notify();
      for (;;) {
        const command = await nextCommand();
        // kumi: the palette's "Kumi: Repair layouts" (mod.json), also a foreign-edit notice's action.
        if (command === "repair-layouts") requestLayoutRepair();
        // kumi: update-check, update-apply, update-undo, update-notes, update-replace-edits, update-ask-agent.
        else if (updateCommand(cx, command)) continue;
        else if (command === "toggle-git") this.togglePanel("git", cx);
        else if (this.hasEditor && (command === "toggle-editor" || command === "open-editor")) this.editorAction(focused()?.tab, command);
      }
    });
  }

  // The scroll position only settles after layout: look once things have moved.
  measure(cx) {
    if (!this.shown.length || this.measuring) return;
    this.measuring = cx.timer.after(30, cx => {
      this.measuring = null;
      // Size observers schedule a fresh measurement when the strip gets space.
      const next = this.hidden(), key = e => `${e.left}|${e.right}`;
      if (key(next) !== key(this.edges)) { this.edges = next; cx.notify(); }
    });
  }

  // Tabs at least partly scrolled out of view on each side, nearest first.
  hidden() {
    const off = this.scroll.offset().x, view = this.scroll.viewport_size().width;
    const left = [], right = [];
    if (view <= 0) return { left, right };
    let x = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) left.unshift(id);
      else if (x + w > off + view + 1) right.push(id);
      x += w;
    }
    return { left, right };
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
    if (beside) run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR_MOD, props: { tab } });
  }

  // names: the toolbar and the Git shortcut use the same panel switch. Search opens
  // through `kumi-project-search`, which takes the keyboard; Git is the Changes slot's `git-panel`.
  // kumi: a panel with no button (unchecked in Layout settings, or absent from the layout) does
  // not open here; Search is the exception — its shortcut and command stay live, only its button
  // goes. Closing the shown panel always works.
  togglePanel(id, cx) {
    const root = layout(), panel = findNode(root, "panel"), body = findNode(panel, "panel-body");
    if (!body) return;
    const enabled = /** @type {string[]} kumi: typed */ (shared("workspace.panels") ?? ["files", "changes"]);
    if (id === "git") {
      if (!enabled.includes("changes") || findNode(body, "changes")?.content?.mod !== "git-panel") return;
      id = "changes";
    }
    const space = spaces().find(p => p.active);
    if (shownPanel(panel, body) === id) { this.choosePanel(space, null, cx); return; }
    if (id === "search") { run(`${builtinMod("search")}.open`); return; }
    const panels = this.panelDescriptors(body, enabled, this.panelFlags(body));
    if (!panels.some(p => p.id === id)) return;
    this.choosePanel(space, id, cx);
  }

  savePanel(space, value) {
    const panels = savedPanels();
    if (checking() || panels[space] === value) return;
    localStorage.setItem("panels", JSON.stringify({ ...panels, [space]: value }));
  }

  // names: back-and-forward puts a step's panel back 300 ms after its space switch; the 1 s
  // `pending` window below keeps this restore from recording the state it is replacing.
  showPanel(value, cx) {
    const pending = { want: value };
    this.pending = pending;
    // The commands and a reset can both land before the next paint.
    cx.timer.after(1000, cx => {
      if (this.pending !== pending) return;
      this.pending = null;
      cx.notify();
    });
    if (value) {
      // kumi: a generated external block starts hidden in the layout file, so show it too
      // (and the panel first), before selecting it.
      if (extName(value)) {
        run("layout.show", { id: "panel" });
        run("layout.show", { id: value });
        run("layout.select", { stack: "panel-body", child: value });
      } else {
        run("layout.select", { stack: "panel-body", child: value });
        run("layout.show", { id: "panel" });
      }
    } else {
      run("layout.hide", { id: "panel" });
    }
  }

  choosePanel(space, value, cx) {
    if (space) this.savePanel(space.id, value);
    this.showPanel(value, cx);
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

  // The first space follows the saved layout clicks. Only a space switch
  // restores a panel from the tab row's own store. Unchecking closes a shown panel once;
  // the user can still open Search by command without its button.
  syncPanel(space, panel, body, available, cx) {
    if (!space || !panel) return;
    const now = shownPanel(panel, body);
    const stored = savedPanels()[space.id];
    const becameUnavailable = panelBecameUnavailable(this.availablePanels, available, now);
    this.availablePanels = available;
    if (space.id !== this.space) {
      const switching = this.space !== undefined;
      this.space = space.id;
      this.pending = null;
      const want = available.includes(stored) ? stored : null;
      if (switching && want !== now) {
        this.showPanel(want, cx);
        return;
      }
    }
    if (becameUnavailable) {
      this.showPanel(null, cx);
      return;
    }
    if (now !== null && !available.includes(now)) return;
    if (this.pending && this.pending.want !== now) return;
    this.pending = null;
    // Keep choices for panels available in a different composition.
    if (now !== null || typeof stored !== "string" || available.includes(stored)) {
      this.savePanel(space.id, now);
    }
  }

  renderMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const allPanes = panes();
    const hidden = shared("names.hidden") === true; // names:
    const space = spaces().find(s => s.active);
    const titles = shared(SESSION_TITLES) ?? {};
    const tabs = (space?.tabs ?? []).filter(tab => this.menu.ids.includes(tab.id));
    const pick = tab => { close(); run("tab.select", { id: tab.id }); };
    return v_flex().id("hidden-tabs").track_focus(this.menu.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(tabs.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.menu.scroll))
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
        return h_flex().id(`hidden-tab-${tab.id}`).h(31).px(8).gap(9).items_center().flex_none()
          .text_color(t.foreground).when(i === this.menu.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
          .on_click(() => pick(tab))
          .when(Boolean(lead), el => el.child(paneGlyph(t, lead?.program, t.muted, sizes().glyph)))
          .child(div().flex_1().min_w(0).truncate().child(name))
          .when(tab.status === "working" || tab.status === "blocked" || tab.status === "done", el => el.child(code(t, tab.status)));
      }));
  }

  // kumi: the overflow popup: the panels that did not fit the toolbar, in toolbar order.
  // Clicking one switches it like its button would (and closes this).
  renderPanelMenu(t) {
    const close = () => closeOverlay(props().overlay);
    const panels = this.panelMenu.panels ?? [];
    const root = layout(), panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    const on = shownPanel(panel, body);
    const pick = (p, cx) => { close(); this.togglePanel(p.id, cx); };
    return v_flex().id("hidden-panels").track_focus(this.panelMenu.focus).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(panels.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.panelMenu.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && panels.length) {
          this.panelMenu.at = (this.panelMenu.at + (e.key === "down" ? 1 : panels.length - 1)) % panels.length;
          if (panels.length > 9) this.panelMenu.scroll.scroll_to_item(this.panelMenu.at);
        }
        else if (e.key === "enter") { if (panels[this.panelMenu.at]) pick(panels[this.panelMenu.at], cx); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(panels.map((p, i) => h_flex().id(`panel-menu-${p.id}`).h(31).px(8).gap(9).items_center().flex_none()
        .text_color(p.id === on ? t.foreground : t.muted).when(i === this.panelMenu.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
        .on_click((_e, cx) => pick(p, cx))
        .child(this.panelIconEl(t, p, p.id === on ? t.foreground : t.muted))
        .child(div().flex_1().min_w(0).truncate().child(p.label))
        .when(p.id === on, el => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(t.accent)))));
  }

  // kumi: a panel's icon as an element: GitLab's (see gitlabIcon()), any other its svg or, without
  // one, its initial in an EVA glyph box sized from the density's label.
  panelIconEl(t, p, ink) {
    if (p.id === "gitlab") {
      const icon = this.gitlabIcon(p).icon;
      return typeof icon === "string" ? svg(icon).size(13) : icon;
    }
    if (p.icon) return svg(p.icon).size(13);
    return this.initialIcon(t, p.label, ink);
  }

  initialIcon(t, label, ink) {
    let mark = "?";
    const first = [...String(label ?? "").trim()][0];
    if (first) mark = first.toUpperCase();
    return glyph(t, mark, Math.round(sizes().label * 1.2), ink);
  }

  render(cx) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (this.menu) return this.renderMenu(t);
    if (this.panelMenu) return this.renderPanelMenu(t);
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
    const moving = Boolean(this.drag?.moving);
    const v = {
      t, space, shown, active, selected, allPanes, sidebar, w, moving,
      titles: shared(SESSION_TITLES) ?? {},
      namesHidden: shared("names.hidden") === true, // names:
      // names: the drag's feedback (see stir()).
      dragged: moving ? this.drag.id : null,
      landing: moving ? this.drag.gap : null,
      ...tools,
      ...this.geometry(w, sidebar, root, tools.panels, tools.editor),
      ...sheetOf(allPanes, selected),
      ...this.trackShown(shown, selected, cx),
    };
    // kumi: a space remembers its panel among the buttoned ones (Files, Jujutsu, Sessions,
    // GitLab, and any external the settings show).
    this.syncPanel(space, tools.panel, tools.body, tools.panelIds, cx);
    return this.tabRow(v);
  }

  // kumi: the sidebar's width remembered and followed; with the sidebar gone the sheet would touch
  // the window's edge: it gets the same margin as on the right.
  syncLayout(root, sidebar) {
    rememberWidth(root, sidebar);
    this.syncSidebar(sidebar);
    const leftMargin = findNode(root, "sheet-left-margin");
    if (leftMargin && Boolean(leftMargin.hidden) === Boolean(sidebar?.hidden))
      run(sidebar?.hidden ? "layout.show" : "layout.hide", { id: "sheet-left-margin" });
  }

  // kumi: what this layout's panel-body actually holds, by slot.
  panelFlags(body) {
    return {
      search: findNode(body, "search")?.content?.mod === builtinMod("search"),
      git: findNode(body, "changes")?.content?.mod === "git-panel",
      changes: Boolean(findNode(body, "changes")),
      jj: Boolean(findNode(body, "jj")),
      sessions: Boolean(findNode(body, "sessions")),
      gitlab: findNode(body, "gitlab")?.content?.mod === builtinMod("gitlab"),
    };
  }

  // kumi: one ordered descriptor per buttoned panel: the settings' choice (`kumi.panelSettings`)
  // in its order, kept only when the layout has the block — Files also needs `workspace.panels`,
  // Search and GitLab their mod in the slot. Changes/Git and Jujutsu are not in the settings:
  // they keep their place beside Sessions (else after Search, else Files, else first). An external
  // shows only once its generated block is in the layout. The catalog comes from panel-sync.
  panelDescriptors(body, workspace, flags) {
    const entries = panelEntries(shared(PANEL_SETTINGS_KEY), panelCatalog());
    const panels = [];
    for (const entry of entries) {
      const panel = this.descriptorOf(entry, body, workspace, flags);
      if (panel) panels.push(panel);
    }
    const fixed = [];
    if (workspace.includes("changes") && flags.changes) fixed.push({ id: "changes", kind: "changes", label: flags.git ? "Git" : "Changes", icon: "mods/changes/changes.svg" });
    if (flags.jj) fixed.push({ id: "jj", kind: "jj", label: "Jujutsu", icon: "mods/changes/changes.svg" });
    return this.withFixedPanels(panels, fixed);
  }

  descriptorOf(entry, body, workspace, flags) {
    // kumi: chosen and installed: a builtin whose mod folder is missing gets no button.
    if (!panelHasButton(entry)) return null;
    if (entry.kind === "external") {
      return findNode(body, entry.id) ? { id: entry.id, kind: "external", label: entry.title, icon: entry.icon } : null;
    }
    const builtin = { id: entry.id, kind: "builtin", label: entry.title, icon: entry.icon, iconSource: entry.iconSource };
    if (entry.id === "files") return workspace.includes("files") && findNode(body, "files") ? builtin : null;
    if (entry.id === "search") return flags.search ? builtin : null;
    if (entry.id === "sessions") return flags.sessions ? builtin : null;
    if (entry.id === "gitlab") return flags.gitlab ? builtin : null;
    return null;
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
    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    const flags = this.panelFlags(body);
    const changes = enabled.includes("changes") && flags.changes;
    const panels = this.panelDescriptors(body, enabled, flags);
    const editor = Boolean(this.hasEditor && selected);
    const editorOpen = editor && allPanes.some(p => p.tab === selected && p.mod === EDITOR_MOD);
    const tools = [editor && "editor", ...panels.map(p => p.id === "changes" && flags.git ? "git" : p.id)].filter(Boolean);
    return { enabled, panel, body, ...flags, changes, editor, editorOpen, tools, panels, panelIds: panels.map(p => p.id) };
  }

  // kumi: a button's labelled width: the known panels' (TOOL_WIDTH), else estimated from its
  // label (padding, icon and gap at 12.5 px) — externals have no entry in the table.
  toolWidth(panel) {
    const known = TOOL_WIDTH[panel.id];
    if (known) return known;
    return Math.round(35 + String(panel.label ?? "").length * 7);
  }



  geometry(w, sidebar, root, panels, editor) {
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const sidebarPx = sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0;
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(0, (root.traffic_lights[0] + 64) / Number(settings().zoom) - sidebarPx)
      : 0;
    const windows = w?.platform === "windows";
    const rowWidth = (this.rowWidth ?? Infinity) / Number(settings().zoom);
    const captionW = windows ? 28 : 22;
    const captions = w?.buttons ? 3 * captionW + 2 * 8 + 16 : 0;
    const restore = sidebar?.hidden ? 28 : 0;
    const compact = rowWidth - Math.max(11, lightsPadding) - 12 - captions - restore - 28 < 90;
    const left = Math.max(compact ? 4 : 11, lightsPadding);
    const right = compact ? 4 : 12;
    const captionWidth = w?.buttons && compact ? 3 * 20 + 2 * 4 : captions;
    const tabRoom = rowWidth - left - right - restore - captionWidth - 28;
    const tools = panelToolbar(panels, tabRoom, editor ? TOOL_WIDTH.editor : 0,
      shared(TOOLBAR_LABELS) === true, panel => this.toolWidth(panel));
    const tabWidth = tabRoom - tools.width;
    return { windows, captionW, compact, left, right, panelLabels: tools.labels, tabWidth,
      narrowTab: tabWidth < 145, visiblePanels: tools.visible, overflowPanels: tools.overflow };
  }

  // kumi: the tabs drawn now, and which ones are off each side (measure()).
  trackShown(shown, selected, cx) {
    this.shown = shown;
    const ids = new Set(shown.map(tab => tab.id));
    for (const id of this.widths.keys()) if (!ids.has(id)) this.widths.delete(id);
    if (!shown.length) {
      this.measuring?.cancel();
      this.measuring = null;
      this.edges = { left: [], right: [] };
    }
    const shape = `${[...ids]}|${selected}|${this.rowWidth}`;
    if (shape !== this.shape) { this.shape = shape; this.measure(cx); }
    return { hiddenLeft: this.edges.left.filter(id => ids.has(id)), hiddenRight: this.edges.right.filter(id => ids.has(id)) };
  }

  // kumi: square (EVA); caption buttons keep their raised background.
  button(t, id, icon, label, action, round = false, size = round ? 22 : 28) {
    return div().id(id).size(size).flex_none().flex().items_center().justify_center()
      .border(1).border_color(veil(t.raised, "00")).when(round, el => el.bg(t.raised)).text_color(t.muted)
      .hover(s => s.border_color(t.raised).text_color(t.foreground))
      .accessibility_label(label).tooltip(label).on_mouse_down("left", stop).on_click(action).child(icon);
  }

  // kumi: a program's background extends into its active tab.
  tabChip(v, c, i, name, lead) {
    const { t, sheetColor, sheetInk, closeInk, tabWidth, compact, dragged } = v;
    const s = sizes();
    const programSheet = c.active && sheetColor;
    const ink = c.active ? sheetInk ?? t.foreground : t.muted;
    const squeeze = c.active && v.narrowTab;
    const showCode = !squeeze && (c.status === "working" || c.status === "blocked" || c.status === "done");
    return h_flex().id(`tab-${c.id}`).relative().h(tabH()).px(squeeze ? 4 : 10).gap(squeeze ? 4 : 6).items_center().flex_none()
      .border_r(1).border_color(t.border).text_size(s.text).font_medium()
      .when(c.active, el => el.bg(sheetColor ?? t.surface)
        .child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent))
        .when(Number.isFinite(tabWidth), tab => tab.max_w(Math.max(0, tabWidth - (compact ? 0 : 18))).tooltip(name)))
      .when(!programSheet, el => el.hover(h => h.bg(c.active ? sheetColor ?? t.surface : t.hover)))
      // names: a dragged tab that isn't the sheet's keeps a slab under it, so it reads as held.
      .when(!c.active && dragged === c.id, el => el.bg(t.selected))
      .text_color(ink)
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
      .when(!squeeze, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_normal()
        .text_color(c.active ? t.muted : t.dim).child(two(i + 1))))
      .when(Boolean(lead), el => el.child(paneGlyph(t, lead?.program, ink, s.glyph)))
      .child(div().min_w(0).max_w(170).truncate().child(name))
      .when(!squeeze && Boolean(c.zoomed), el => el.child(svg("mods/pane/unzoom.svg").size(12).flex_none().text_color(t.accent)))
      .when(showCode, el => el.child(code(t, c.status)))
      .when(c.active && !squeeze, el => el.child(div().id(`close-${c.id}`).flex_none().text_color(closeInk ?? t.dim).hover(h => h.text_color(ink))
        .accessibility_label("Close tab").tooltip("Close tab")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
  }

  // One tab's slot in the row: the chip and the drag's marks.
  tabItem(v, c, i) {
    const { t, allPanes, shown, active, landing, dragged, moving } = v;
    const lead = tabLead(c.id, allPanes);
    const name = tabName(c, v.space?.name, lead, v.titles, v.namesHidden);
    return h_flex().id(`tab-slot-${c.id}`).relative().h(tabH()).items_start().flex_none()
      // names: the dragged tab fades, as if lifted out of the row; the gap it would land in is an
      // accent line. over() finds the gap from the pointer.
      .opacity(dragged === c.id ? DRAG_DIM : 1).transition("opacity", { duration: 120, easing: "ease-out" })
      .when(moving, el => el.on_mouse_move((e, cx) => this.over(e, i, shown, cx)))
      .when(landing === i, el => el.child(marker(t).left(i === 0 ? 0 : -1)))
      .when(landing === shown.length && i === shown.length - 1, el => el.child(marker(t).right(0)))
      // A rename or status code on this or an earlier tab can push the active one out.
      .on_size_change((size, cx) => {
        this.widths.set(c.id, size.width / Number(settings().zoom));
        if (i <= active) { this.scroll.scroll_to_item(active); cx.notify(); }
        this.measure(cx);
      })
      .child(this.tabChip(v, c, i, name, lead));
  }

  // How many tabs are off that side; a click lists them.
  moreTabs(t, side, list) {
    const s = sizes();
    return div().h(tabH()).flex_none().flex().items_center().when(side === "left", el => el.mr(4)).when(side === "right", el => el.ml(4).mr(6))
      .child(h_flex().id(`more-${side}`).h(s.row - 8).px(6).items_center().border(1).border_color(t.raised)
        .font_family(monoFont()).text_size(s.mono).font_medium().text_color(t.muted).hover(h => h.bg(t.hover).text_color(t.foreground))
        .accessibility_label(`${list.length} more tabs`).tooltip(`${list.length} more`)
        .on_mouse_down("left", stop).on_click(() => openOverlay({ mod: "kumi-tabs", kind: "popup", width: 220,
          height: Math.min(310, list.length * 31 + 10), props: { hidden: list } }))
        .child(side === "left" ? `‹ ${list.length}` : `${list.length} ›`));
  }

  // The fade over the tabs where some are off that side.
  fade(t, side) {
    const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
    return div().absolute().top(0).h_full().w(36).when(side === "left", el => el.left(0)).when(side === "right", el => el.right(0))
      .child(globalThis.window.paint_path(rect, Background.linear_gradient(side === "left" ? 270 : 90, `${t.chrome}00`, t.chrome)).absolute().top(0).left(0).size_full());
  }

  // names: Editor toggles a pane, while Files, Search and Git switch the side panel through togglePanel().
  // kumi: EVA: one choice of a segmented control, framed when on; labels in upper case.
  toolButton(v, id, label, icon, on, click, tip) {
    const { t, panelLabels } = v;
    const s = sizes();
    return h_flex().id(id).h(Math.min(26, tabH() - 10)).flex_none().items_center().border(1)
      .border_color(on ? t.raised : veil(t.raised, "00")).when(on, el => el.bg(t.hover))
      .when(panelLabels, el => el.px(8).gap(6)).when(!panelLabels, el => el.w(TOOL_ICON_WIDTH).justify_center())
      .accessibility_label(label).when(Boolean(tip) || !panelLabels, el => el.tooltip(tip ?? label))
      .text_size(s.label).font_semibold().text_color(on ? t.foreground : t.muted)
      .hover(h => h.text_color(t.foreground)).on_mouse_down("left", stop)
      // kumi: an icon is a path (tinted with the text) or an element drawn as is (GitLab's).
      .on_click(click).child(typeof icon === "string" ? svg(icon).size(13) : icon).when(panelLabels, el => el.child(label.toUpperCase()));
  }

  panelOn(v, id) {
    return Boolean(v.panel && !v.panel.hidden && v.body?.active === id);
  }

  // kumi: tip, an optional tooltip.
  panelButton(v, id, label, icon, tip) {
    const on = this.panelOn(v, id);
    const glyph = icon ?? this.initialIcon(v.t, label, on ? v.t.foreground : v.t.muted);
    return this.toolButton(v, `panel-${id}`, label, glyph, on, (_e, cx) => this.togglePanel(id, cx), tip);
  }

  panelToolButton(v, panel) {
    if (panel.id === "gitlab") return this.gitlabButton(v, panel);
    return this.panelButton(v, panel.id, panel.label, panel.icon);
  }

  // kumi: the button that opens the overflow popup, drawn like moreTabs'.
  morePanels(t, panels) {
    const s = sizes();
    return h_flex().id("panel-more").h(Math.min(26, tabH() - 10)).w(morePanelWidth(panels.length)).flex_none().items_center().justify_center().border(1)
      .border_color(t.raised).bg(t.surface).font_family(monoFont()).text_size(s.mono).font_medium().text_color(t.muted)
      .hover(h => h.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .accessibility_label(`${panels.length} more panels`).tooltip("More panels")
      .on_mouse_down("left", stop)
      .on_click(() => openOverlay({ mod: "kumi-tabs", kind: "popup", width: 220,
        height: Math.min(310, panels.length * 31 + 10), props: { panels } }))
      .child(`${panels.length} ›`);
  }

  // kumi: GitLab's tanuki in its own color when the focused repository is on GitLab, in the
  // toolbar's ink otherwise: the panel has nothing to list there. An icon chosen in the Panels
  // dialog is always in ink; the tooltip still tells the repository's state.
  gitlabIcon(p) {
    const here = /** @type {{ gitlab: boolean | null, host: string | null, path: string | null, root: string | null } | null} kumi: typed */ (shared(GITLAB_HERE));
    const chosen = p.iconSource === "user" ? p.icon : null;
    if (here?.gitlab === true) {
      return { icon: chosen ?? image("mods/gitlab-reviews/gitlab-color.svg").size(14), tip: `GitLab · ${here.path ?? here.host}` };
    }
    return { icon: chosen ?? "mods/gitlab-reviews/gitlab.svg", tip: gitlabTip(here) };
  }

  gitlabButton(v, p) {
    const { icon, tip } = this.gitlabIcon(p);
    return this.panelButton(v, "gitlab", "GitLab", icon, tip);
  }

  // names: Editor, then Files, Search and Git (Changes when the slot holds Herdr's own panel); then
  // the window's buttons where it draws them.
  // kumi: the panels in one segmented control (EVA), Editor beside it.
  toolbar(v) {
    const { t, editor, editorOpen, visiblePanels, overflowPanels } = v;
    const segment = visiblePanels.map(panel => this.panelToolButton(v, panel));
    if (overflowPanels.length) segment.push(this.morePanels(t, overflowPanels));
    return h_flex().h(tabH()).flex_none().items_center().gap(6)
      .when(editor, el => el.child(this.toolButton(v, "toggle-editor", "Editor", "mods/workspace-chrome/square-pen.svg", editorOpen,
        () => this.editorAction(v.selected, "toggle-editor"), editorOpen ? "Close this tab’s file editor" : "Open this tab’s file editor")))
      .when(visiblePanels.length > 0, el => el.child(h_flex().flex_none().p(2).gap(2).items_center().bg(t.surface).children(segment)))
      .when(visiblePanels.length === 0 && overflowPanels.length > 0, el => el.child(this.morePanels(t, overflowPanels)))
      .when(v.w?.buttons, el => el.child(this.captionButtons(v)));
  }

  // Minimize, maximize and close, on a platform where the window draws no title bar of its own.
  captionButtons(v) {
    const { t, w, windows, compact } = v;
    const windowIcon = name => svg(`mods/kumi-tabs/win-${name}.svg`).size(windows && !compact ? 16 : 14);
    const size = compact ? 20 : v.captionW;
    const maxLabel = w.maximized ? "Restore" : "Maximize";
    return h_flex().ml(compact ? 0 : 16).gap(compact ? 4 : 8).flex_none()
      .child(this.button(t, "minimize", windowIcon("min"), "Minimize", () => run("window.minimize"), !windows, size))
      .child(this.button(t, "maximize", windowIcon(w.maximized ? "restore" : "max"), maxLabel, () => run("window.maximize"), !windows, size))
      .child(this.button(t, "close-window", windowIcon("close"), "Close window", () => run("window.close"), !windows, size));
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
    return h_flex().id("sheet-tab-row").relative().size_full().min_w(0).pl(v.left).pr(v.right).border_b(1).border_color(t.border).items_start()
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
      .when(Boolean(v.sidebar?.hidden), el => el.child(h_flex().h(tabH()).flex_none().items_center().gap(2).pr(6).mr(4)
        .border_r(1).border_color(t.border)
        .child(Button.new("restore-sidebar").size(sizes().row - 4).flex_none().flex().items_center().justify_center()
          .border(1).border_color(veil(t.raised, "00")).text_color(t.muted)
          .hover(h => h.border_color(t.raised).text_color(t.foreground)).focus(h => h.bg(t.selected))
          .accessibility_label("Show sidebar").tooltip("Show sidebar").on_mouse_down("left", stop)
          .on_click(toggleSidebar).child(svg("mods/kumi-side/fold.svg").size(14)))
        .child(this.button(t, "tabs-layout", svg("mods/kumi-side/sliders.svg").size(14), "Layout", openLayoutPanel, false, sizes().row - 4))))
      .when(hiddenLeft.length > 0, el => el.child(this.moreTabs(t, "left", hiddenLeft)))
      .child(div().relative().flex_initial().min_w(0).h_full()
        .child(h_flex().id("tab-scroll").h_full().items_end().overflow_x_scroll().track_scroll(this.scroll)
          .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } this.measure(cx); })
          .children(v.shown.map((c, i) => this.tabItem(v, c, i))))
        .when(hiddenLeft.length > 0, el => el.child(this.fade(t, "left")))
        .when(hiddenRight.length > 0, el => el.child(this.fade(t, "right"))))
      .when(hiddenRight.length > 0, el => el.child(this.moreTabs(t, "right", hiddenRight)))
      .child(div().h(tabH()).flex_none().flex().items_center().pl(4)
        .child(this.button(t, "tab-new", svg("mods/workspace-chrome/plus.svg").size(14), "New tab", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))))
      .child(div().flex_1())
      .child(this.toolbar(v));
  }
}
