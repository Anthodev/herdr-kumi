// kumi: the Panels dialog, opened from the menu's Panels line ("Manage…"). It lists, in
// the settings' order within each section. Choices go to shared `kumi.panelSettings`. A panel kept
// away by Layout settings › Mods says so, and the way there.
import { div } from "gpui-kit";
import { Input, InputState, Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { appHome, closeOverlay, props, readTextFile, setShared, settings, shared } from "herdr";
import { field, iconButton, label, meta, monoFont, openSettingsWindow, popHead, rail, sizes, veil } from "./eva.js";
import { columnAt, fileChoice, filterGroups, gridColumns, gridLines, lucideChoices, resetChoice } from "./icon-search.js";
import { icon, iconPath } from "./menus.js";
import { MOD_SWITCHES_KEY, modSwitches } from "./mod-switches.js";
import { readPanelMods } from "./panel-catalog.js";
import { halfControl, opensControl, panelMark } from "./panel-controls.js";
import { panelBlocked } from "./panel-lines.js";
import { arrangePanelSections, movePanelItem, targetAtGap } from "./panel-order.js";
import { LUCIDE_ICONS, PANEL_SETTINGS_KEY, normalizePanelSettings, panelEntries, panelIconChoices, withPanelHalves, withPanelOpens, withPanelShown, waitsForMod } from "./panel-settings.js";

// A press on a grip only arms a drag; it starts once the pointer has moved this far (px at zoom
// 1), so a plain click draws nothing new. A dragged row dims, as if lifted out of the list.
const DRAG_FROM = 4;
const DRAG_DIM = 0.4;
// The icon grid: cells `row - 2` square, CELL_GAP apart, about GRID_ROWS rows high; it scrolls
// inside the dialog (Lucide alone has ~2,200 icons), its scrollbar over GRID_GUTTER.
const CELL_GAP = 2;
const GRID_ROWS = 6;
const GRID_GUTTER = 10;

const checkSize = s => Math.max(14, s.label + 3);
const cellSize = s => s.row - 2;
const headSize = s => s.row2 + s.gap;
// The picker sits under its row's icon.
const pickerIndent = s => 8 + checkSize(s) + s.gap + 2;

/** The grid's width in the dialog (520 or 440 px wide) until it is measured. */
function estimatedGridWidth(s) {
  const dialog = s.compact ? 440 : 520;
  return dialog - 2 - 2 * (s.pad + 4) - pickerIndent(s) - 8 - 2 - 2 * (s.gap + 2);
}

/** The reset cell is chosen when no icon is, or when the mod's own one is. */
function isChosen(cell, chosen) {
  if (cell.path === "") return chosen === null || chosen === cell.shown;
  return chosen === cell.path;
}

/** A panel the tab bar shows, a builtin whose mod is installed or an external: its icon can be chosen. */
function pickable(entry) {
  return entry.enabled && entry.installed && entry.eligible;
}

export class PanelsPanel {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.catalog = null;
    this.catalogFailed = false;
    this.otherExpanded = false;
    this.picking = null;
    this.drag = null;
    this.pressed = null;
    this.query = "";
    this.typing = false;
    // Lucide's choices, read once for the dialog when a picker first opens.
    this.lucide = null;
    this.lucideState = "idle";
    this.grid = null;
    this.gridWidth = 0;
    this.pressColumn = -1;
    this.gridScroll = VirtualListScrollHandle.new();
    this.search = InputState.new({ placeholder: "Search icons" });
    this.search.on("change", (_e, cx) => this.searchChanged(cx));
    this.search.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.search.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    cx.spawn(async cx => {
      try {
        this.catalog = await readPanelMods();
      } catch { this.catalogFailed = true; }
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  searchChanged(cx) {
    const query = this.search.value();
    if (query === this.query) return;
    this.query = query;
    this.gridScroll.scroll_to_item(0);
    cx.notify();
  }

  clearSearch() {
    this.query = "";
    this.search.set_value("");
    this.gridScroll.scroll_to_item(0);
  }

  // The field mounts with the next frame, and a focus asked before it lands nowhere (as Herdr's
  // worktree dialog notes): the dialog keeps the keyboard until then.
  openPicker(entry, cx) {
    this.picking = entry.id;
    this.clearSearch();
    this.loadLucide(cx);
    cx.timer.after(100, () => { if (this.picking === entry.id) this.search.focus(); });
  }

  // The keyboard goes back to the dialog, where Escape closes it.
  closePicker() {
    this.picking = null;
    this.clearSearch();
    this.focus.focus();
  }

  loadLucide(cx) {
    if (this.lucideState === "loading" || this.lucideState === "ready") return;
    this.lucideState = "loading";
    cx.spawn(async cx => {
      const text = await readTextFile(`${appHome()}/${LUCIDE_ICONS}/index.json`).catch(() => null);
      this.lucide = typeof text === "string" ? lucideChoices(text) : null;
      this.lucideState = this.lucide ? "ready" : "missing";
      cx.notify();
    });
  }

  currentItems() {
    return normalizePanelSettings(shared(PANEL_SETTINGS_KEY), this.catalog ?? []).items;
  }

  writeItems(items) {
    setShared(PANEL_SETTINGS_KEY, normalizePanelSettings({ v: 1, items }, this.catalog ?? []));
  }

  toggleEntry(entry) {
    if (this.picking === entry.id) this.closePicker();
    setShared(PANEL_SETTINGS_KEY, withPanelShown(shared(PANEL_SETTINGS_KEY), this.catalog ?? [], entry.id, !entry.enabled));
  }

  // An empty path clears the choice: the predefined or mod's own icon, or the initial, comes back.
  chooseIcon(entry, path) {
    this.closePicker();
    const items = this.currentItems().map(item => {
      if (item.id !== entry.id) return item;
      const { icon: _icon, ...rest } = item;
      return path ? { ...rest, icon: path } : rest;
    });
    this.writeItems(items);
  }

  // The panel's home: kumi-tabs then moves its block there, open if it was.
  chooseHalf(entry, half) {
    if (entry.half !== half) setShared(PANEL_SETTINGS_KEY, withPanelHalves(shared(PANEL_SETTINGS_KEY), this.catalog ?? [], { [entry.id]: half }));
  }

  chooseOpens(entry, opens) {
    if (entry.opens !== opens) setShared(PANEL_SETTINGS_KEY, withPanelOpens(shared(PANEL_SETTINGS_KEY), this.catalog ?? [], entry.id, opens));
  }

  moveEntry(section, id, target) {
    const items = this.currentItems();
    const moved = movePanelItem(items, section, id, target);
    if (moved !== items) this.writeItems(moved);
  }

  // The drag's feedback, from here to release(): a press on a grip only arms it, stir() starts
  // it once the pointer has moved, and over() finds the gap from the pointer. It ends with a
  // release over a row (release()), and with no move on a release elsewhere (ended()), Escape,
  // or a move with the button no longer held — kumi-tabs' tabs, turned vertical.
  stir(e, cx) {
    const d = this.drag;
    if (!d || d.moving) return;
    const zoom = Number(settings()?.zoom) || 1;
    if (Math.hypot(e.position.x - d.x, e.position.y - d.y) <= DRAG_FROM * zoom) return;
    d.moving = true;
    if (this.picking !== null) this.closePicker();
    cx.notify();
  }

  aim(gap, cx) {
    const d = this.drag;
    if (!d?.moving || d.gap === gap) return;
    d.gap = gap;
    cx.notify();
  }

  // The pointer is over the row at `i`: the gap on the side of its middle it is on, unless the
  // dragged row would stay where it is.
  over(e, i, section, cx) {
    const d = this.drag;
    if (!d?.moving) return;
    d.hit = true;
    const from = section.findIndex(entry => entry.id === d.id);
    let gap = i + (e.local_position.y >= e.bounds.height / 2 ? 1 : 0);
    if (from < 0 || gap === from || gap === from + 1) gap = null;
    this.aim(gap, cx);
  }

  // Ends the drag with no move.
  still(cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.moving) cx.notify();
  }

  // A release over a row: a drag lands at its gap. Without a drag nothing happens (the grip has
  // no click of its own).
  release(entry, section, cx) {
    const d = this.drag;
    this.drag = null;
    this.pressed = null;
    if (!d?.moving) return;
    const from = section.findIndex(row => row.id === d.id);
    if (d.gap !== null && from >= 0 && d.id !== entry.id) {
      this.moveEntry(section, d.id, targetAtGap(from, d.gap));
    }
    cx.notify();
  }

  // The left button went up anywhere in the window. Window observers run before the bubble
  // handlers of the same release, so this ends the drag a step later, once a row's release()
  // has had it (kumi-tabs' ended()).
  ended(cx) {
    const d = this.drag;
    if (d) cx.timer.after(0, cx => { if (this.drag === d) { this.pressed = null; this.still(cx); } });
  }

  // Every pointer move in the window while a grip is held: start the drag, and clear the gap
  // once the pointer leaves the list.
  rowMove(e, cx) {
    if (!this.drag) return;
    if (e.pressed_button !== "left") { this.pressed = null; this.still(cx); return; }
    this.stir(e, cx);
    const l = e.local_position, b = e.bounds;
    if (l.x < 0 || l.y < 0 || l.x >= b.width || l.y >= b.height) this.aim(null, cx);
  }

  badge(v, text) {
    const { t, s } = v;
    return div().flex_none().px(3).border(1).border_color(t.raised)
      .font_family(monoFont()).text_size(s.mono - 1.5).line_height(`${s.mono + 1}px`).text_color(t.dim).child(text);
  }

  badges(v, entry) {
    const texts = [];
    if (entry.overlay && entry.opens === "sidebar") texts.push("may not fit");
    if (!entry.installed) texts.push("not installed");
    return texts.map(text => this.badge(v, text));
  }

  // Blocked by Mods, it shows what the tab bar does, and a click leads to what blocks it. A mod that isn't there can't
  // say whether it is an applet: until it is back, or that is chosen on its row, there is nothing to check.
  checkbox(v, entry, blocked) {
    const { t, s } = v;
    const box = checkSize(s), on = entry.enabled && blocked === "";
    const waits = waitsForMod(shared(PANEL_SETTINGS_KEY), this.catalog, entry.id);
    let tip = blocked;
    if (waits) tip = "Its mod isn’t installed";
    else if (!blocked) tip = on ? "Hide panel" : "Show panel";
    return h_flex().id(`panel-toggle-${entry.id}`).size(box).flex_none().items_center().justify_center()
      .border(1).border_color(on ? t.accent : t.raised).when(on, el => el.bg(veil(t.accent, "2e")))
      .text_color(t.accent).when(!waits, el => el.cursor_pointer()).tooltip(tip)
      .on_click((_e, cx) => {
        if (waits || this.drag?.moving) return;
        if (blocked) { this.openMods(entry.id); return; }
        this.toggleEntry(entry);
        cx.notify();
      })
      .when(on, el => el.child(icon("check", box - 5)));
  }

  // Kept beside the grip, discreet and borderless: a drag is pointer-only, and the arrows stay
  // the precise, keyboard-reachable way to nudge one row (also for a not-installed one).
  moveButton(v, entry, i, dir) {
    const suffix = dir < 0 ? "up" : "down";
    const target = i + dir;
    const disabled = target < 0 || target >= v.section.length;
    const { t, s } = v;
    return h_flex().id(`panel-${suffix}-${entry.id}`).size(s.row - 8).flex_none().items_center().justify_center()
      .text_color(t.muted).hover(st => st.bg(t.hover).text_color(t.foreground))
      .cursor_pointer().accessibility_label(suffix === "up" ? `Move ${entry.title} up` : `Move ${entry.title} down`)
      .tooltip(suffix === "up" ? "Move up" : "Move down")
      .when(disabled, el => el.opacity(0.35))
      .on_click((_e, cx) => {
        if (disabled || this.drag?.moving) return;
        this.moveEntry(v.section, entry.id, target);
        cx.notify();
      })
      .child(div().font_family(monoFont()).text_size(s.mono + 1).child(dir < 0 ? "↑" : "↓"));
  }

  // An applet has no half: its room stays, so the choices line up from row to row.
  halfControl(v, entry) {
    const width = v.s.row - 6;
    if (entry.opens === "applet") return div().flex_none().w(2 * width + 2);
    return halfControl(v, entry, { width, height: v.s.row - 4, choose: (half, cx) => {
      if (this.drag?.moving) return;
      this.chooseHalf(entry, half);
      cx.notify();
    } });
  }

  opensControl(v, entry) {
    return opensControl(v, entry, (opens, cx) => {
      if (this.drag?.moving) return;
      this.chooseOpens(entry, opens);
      cx.notify();
    });
  }

  // The settings window at that mod's row, with its question. The menu under this dialog goes too: it would cover it.
  openMods(id) {
    const { menu } = props();
    this.close();
    if (menu) closeOverlay(menu);
    openSettingsWindow({ tab: "mods", ask: id });
  }

  // In place of the half: what keeps the panel away, and the way to it.
  whyButton({ t, s }, entry, blocked) {
    return div().id(`panel-why-${entry.id}`).flex_none().text_size(s.mono).text_color(t.dim).cursor_pointer().hover(st => st.text_color(t.foreground))
      .tooltip("Open Layout settings › Mods").on_click(() => { if (!this.drag?.moving) this.openMods(entry.id); }).child(`${blocked} ›`);
  }

  grip(v, entry) {
    const { t, s } = v;
    return h_flex().id(`panel-drag-${entry.id}`).w(s.row - 4).h(s.row).flex_none().items_center().justify_center()
      .text_color(t.dim).hover(st => st.bg(t.hover).text_color(t.foreground)).cursor_grab()
      .accessibility_label(`Drag to reorder ${entry.title}`).tooltip("Drag to reorder")
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.still(cx);
        this.pressed = entry.id;
        this.drag = { id: entry.id, x: e.position.x, y: e.position.y, moving: false, gap: null, hit: false };
      })
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono + 2).child("⋮⋮"));
  }

  // The row's icon. A panel the tab bar shows opens its icon picker from here.
  iconCell(v, entry) {
    const { t, s } = v;
    const open = this.picking === entry.id;
    const ink = open ? t.foreground : t.muted;
    const cell = h_flex().id(`panel-icon-${entry.id}`).size(s.row - 4).flex_none().items_center().justify_center()
      .border(1).border_color(open ? t.raised : veil(t.raised, "00")).text_color(ink)
      .child(panelMark(v, entry.icon, entry.title, ink));
    if (!pickable(entry)) return cell;
    return cell.cursor_pointer().when(open, el => el.bg(t.hover)).hover(st => st.bg(t.hover).text_color(t.foreground))
      .tooltip("Choose icon").accessibility_label(`Choose icon for ${entry.title}`)
      .on_click((_e, cx) => {
        if (this.drag?.moving) return;
        if (open) this.closePicker();
        else this.openPicker(entry, cx);
        cx.notify();
      });
  }

  // One case of the grid, drawn only: a virtual list's row takes no handler, so the list's
  // on_item_click and the press's column choose it (pickCell).
  choice(v, entry, cell, chosen) {
    const { t, s } = v;
    const selected = isChosen(cell, chosen);
    const ink = selected ? t.foreground : t.muted;
    return h_flex().id(`panel-pick-${cell.path || "default"}`).relative().size(cellSize(s)).flex_none()
      .items_center().justify_center().text_color(ink).cursor_pointer()
      .tooltip(cell.name).accessibility_label(`${cell.name} icon for ${entry.title}`)
      .when(selected, el => el.bg(t.selected).child(rail(t.accent)))
      .when(!selected, el => el.hover(st => st.bg(t.hover).text_color(t.foreground)))
      .child(panelMark(v, cell.shown, entry.title, ink));
  }

  // The groups, searched and cut into rows, kept until the entry, the query, the width or the
  // icons change.
  gridView(v, entry) {
    const { s } = v;
    const columns = gridColumns((this.gridWidth || estimatedGridWidth(s)) - GRID_GUTTER, cellSize(s), CELL_GAP);
    const key = `${entry.id}\n${columns}\n${s.compact}\n${this.query}`;
    const memo = this.grid;
    if (memo?.key === key && memo.catalog === this.catalog && memo.lucide === this.lucide) return memo;
    const { modIcon, own, kumi } = panelIconChoices(entry.name, this.catalog);
    const groups = [
      { key: "mod", title: entry.title, cells: [resetChoice(modIcon), ...own.map(fileChoice)] },
      { key: "kumi", title: "Kumi", cells: kumi.map(fileChoice) },
      { key: "lucide", title: "Lucide", cells: this.lucide ?? [] },
    ];
    const lines = gridLines(filterGroups(groups, this.query), columns);
    const heights = lines.map(line => (line.cells ? cellSize(s) + CELL_GAP : headSize(s)));
    this.grid = { key, catalog: this.catalog, lucide: this.lucide, columns, lines, heights,
      height: heights.reduce((sum, h) => sum + h, 0), byKey: new Map(lines.map(line => [line.key, line])) };
    return this.grid;
  }

  gridLine(v, entry, line, chosen) {
    const { t, s } = v;
    if (!line.cells) {
      return h_flex().w_full().h(headSize(s)).pb(3).gap(6).items_end()
        .child(label(line.head, meta(t), s.label - 1))
        .child(div().flex_none().font_family(monoFont()).text_size(s.mono - 2).text_color(t.dim).child(String(line.count)));
    }
    return h_flex().w_full().h(cellSize(s) + CELL_GAP).gap(CELL_GAP).items_start()
      .children(line.cells.map(cell => this.choice(v, entry, cell, chosen)));
  }

  measureGrid(size, cx) {
    const width = size.width / (Number(settings()?.zoom) || 1);
    if (Math.abs(width - this.gridWidth) < 1) return;
    this.gridWidth = width;
    cx.notify();
  }

  // A press in the grid leaves the keyboard in the search field (the dialog would take it) and
  // notes its column for the list's on_item_click, which names the row only.
  pressGrid(e, grid, s, cx) {
    cx.stop_propagation();
    const x = (e.local_position?.x ?? -1) / (Number(settings()?.zoom) || 1);
    this.pressColumn = columnAt(x, cellSize(s), CELL_GAP, grid.columns);
  }

  pickCell(entry, key, cx) {
    const column = this.pressColumn;
    this.pressColumn = -1;
    const cell = this.grid?.byKey.get(key)?.cells?.[column];
    if (!cell) return;
    this.chooseIcon(entry, cell.path);
    cx.notify();
  }

  // A virtual list: only the rows on screen are drawn.
  iconGrid(v, entry, grid) {
    const { t, s } = v;
    if (grid.lines.length === 0) {
      return div().flex_none().h(s.row).flex().items_center().text_size(s.mono - 1).text_color(t.dim).child("No icon matches");
    }
    const chosen = entry.iconSource === "user" ? entry.icon : null;
    const height = Math.min(grid.height, GRID_ROWS * (cellSize(s) + CELL_GAP) + headSize(s));
    return div().id("panel-icon-grid").relative().flex_none().w_full().h(height)
      .on_size_change((size, cx) => this.measureGrid(size, cx))
      .on_mouse_down("left", (e, cx) => this.pressGrid(e, grid, s, cx))
      .child(v_virtual_list("panel-icon-rows", grid.lines.length, grid.heights, i => grid.lines[i].key,
        range => grid.lines.slice(range.start, range.end).map(line => this.gridLine(v, entry, line, chosen)))
        .track_scroll(this.gridScroll).size_full()
        .on_item_click((key, cx) => this.pickCell(entry, key, cx)))
      .child(Scrollbar.vertical("panel-icon-rows").viewport_from_layout().mode("always").absolute().inset_0());
  }

  searchField(v) {
    const { t, s } = v;
    return field(t, this.typing).id("panel-icon-search")
      .child(icon("search", 13).text_color(t.dim))
      .child(Input.new(this.search).flex_1().h_full().text_size(s.text - 1).text_color(t.foreground))
      .when(this.query !== "", el => el.child(iconButton(t, "panel-icon-clear", iconPath("x"), "Clear search", { size: s.row - 10, icon: 11 })
        .accessibility_label("Clear the icon search")
        .on_click((_e, cx) => { this.clearSearch(); this.search.focus(); cx.notify(); })));
  }

  lucideNote() {
    if (this.lucideState === "loading") return "Reading Lucide's icons…";
    if (this.lucideState === "missing") return `Lucide's icons are missing from ${LUCIDE_ICONS}/.`;
    return null;
  }

  // Under a panel's row, aligned with its icon: a search field over the grid of its default (a
  // builtin's predefined icon, an external's own, else its initial) and its mod folder's svgs,
  // then Kumi's and Lucide's.
  picker(v, entry) {
    const { t, s } = v;
    const note = this.lucideNote();
    return v_flex().id(`panel-icons-${entry.id}`).flex_none().ml(pickerIndent(s)).mr(8)
      .p(s.gap + 2).gap(s.gap).border(1).border_color(t.border)
      .child(this.searchField(v))
      .child(this.iconGrid(v, entry, this.gridView(v, entry)))
      .when(note !== null, el => el.child(div().flex_none().text_size(s.mono - 1).text_color(t.dim).child(note)));
  }

  row(v, entry, i) {
    const { t, s } = v;
    const count = v.section.length, blocked = panelBlocked(entry.id, v.switches);
    let opacity = 1;
    if (v.moving && v.dragged === entry.id) opacity = DRAG_DIM;
    else if (!entry.installed) opacity = 0.45;
    const badges = this.badges(v, entry), named = entry.name !== entry.title;
    // Under the title: beside it, an external's choices would leave it no room.
    const titles = v_flex().flex_1().min_w(0).justify_center().gap(1)
      .child(div().truncate().text_size(s.text).font_medium().text_color(entry.enabled && !blocked ? t.foreground : t.muted).child(entry.title))
      .when(named || badges.length > 0, el => el.child(h_flex().w_full().min_w(0).gap(6).items_center()
        .when(named, line => line.child(div().min_w(0).truncate().font_family(monoFont()).text_size(s.mono - 1).text_color(t.dim).child(entry.name)))
        .children(badges)));
    // The accent line where the dragged row would land, in the gap above the row (or below the last).
    const line = side => div().absolute().left(0).right(0).h(2).bg(t.accent).when(side === "before", el => el.top(-Math.floor(s.gap / 2) - 1)).when(side === "after", el => el.bottom(-Math.floor(s.gap / 2) - 1));
    return h_flex().id(`panel-row-${entry.id}`).relative().flex_none().h(s.row + 8).px(8).gap(s.gap + 2).items_center()
      .opacity(opacity).transition("opacity", { duration: 120, easing: "ease-out" })
      .hover(st => st.bg(t.hover))
      .when(v.moving, el => el.on_mouse_move((e, cx) => this.over(e, i, v.section, cx)))
      .on_mouse_up("left", (_e, cx) => this.release(entry, v.section, cx))
      .when(v.landing === i, el => el.child(line("before")))
      .when(v.landing === count && i === count - 1, el => el.child(line("after")))
      .child(this.checkbox(v, entry, blocked))
      .child(this.iconCell(v, entry))
      .child(titles)
      .when(entry.kind === "external", el => el.child(this.opensControl(v, entry)))
      .child(blocked ? this.whyButton(v, entry, blocked) : this.halfControl(v, entry))
      .child(h_flex().flex_none().gap(2).items_center()
        .child(this.moveButton(v, entry, i, -1))
        .child(this.moveButton(v, entry, i, 1)))
      .child(this.grip(v, entry));
  }

  head(v) {
    return popHead(v.t, "Panels", [iconButton(v.t, "panels-close", iconPath("x"), "Close").on_click(() => this.close())]);
  }

  section(v, section) {
    const landing = section.some(entry => entry.id === v.dragged) ? v.landing : null;
    const row = { ...v, section, landing };
    const children = [];
    section.forEach((entry, i) => {
      children.push(this.row(row, entry, i));
      if (this.picking === entry.id && pickable(entry)) children.push(this.picker(row, entry));
    });
    return v_flex().flex_none().gap(v.s.gap + 2).children(children);
  }

  otherMods(v, entries) {
    const { t, s } = v;
    const title = `Other installed mods · ${entries.length}`;
    return v_flex().flex_none().gap(s.gap)
      .child(h_flex().id("panel-other-mods").h(s.row).px(8).gap(s.gap).items_center().text_color(t.muted)
        .cursor_pointer().hover(st => st.bg(t.hover).text_color(t.foreground))
        .accessibility_label(`${this.otherExpanded ? "Collapse" : "Expand"} ${title}`)
        .on_click((_e, cx) => { this.otherExpanded = !this.otherExpanded; cx.notify(); })
        .child(icon(this.otherExpanded ? "chevron-down" : "chevron-right", 11)).child(div().child(title)))
      .when(this.otherExpanded, el => el.child(this.section(v, entries)));
  }

  panelList(v) {
    const { t, s } = v;
    if (v.panels === null) {
      const status = this.catalogFailed ? "Could not read mods/." : "Looking in mods/…";
      return div().flex_none().text_size(s.mono - 1).text_color(t.dim).child(status);
    }
    const { primary, other } = arrangePanelSections(v.panels);
    const line = text => div().text_size(s.mono - 1).text_color(t.dim).child(text);
    const hint = v_flex().flex_none().gap(2).child(line("Drag the grip, or use ↑ ↓, to reorder."))
      .when(v.panels.some(entry => entry.kind === "external"), el => el.child(line("Applet: a window above the space, for a mod too wide for the side panel.")))
      .child(line(v.panels.every(entry => entry.half === "upper" || entry.opens === "applet")
        ? "Move a panel to the lower half to see two at once."
        : "Shift-click a panel’s button to move it to the other half."));
    return v_flex().flex_none().gap(s.gap).child(this.section(v, primary))
      .when(other.length > 0, el => el.child(this.otherMods(v, other))).child(hint);
  }

  body(v) {
    const { t, s } = v;
    const note = div().flex_none().text_size(s.mono - 1).line_height(`${s.mono + 4}px`).text_color(t.dim)
      .child("Mods are trusted code: they can use the network, run programs and read outside their folder. Kumi installs nothing — only mods already in mods/ can be chosen.");
    const group = this.panelList(v);
    return v_flex().flex_none().px(s.pad + 4).pt(s.pad).pb(s.pad + 2).gap(s.row2).children([note, group]);
  }

  render(t) {
    const s = sizes();
    const panels = this.catalog ? panelEntries(shared(PANEL_SETTINGS_KEY), this.catalog) : null;
    const moving = Boolean(this.drag?.moving);
    const v = { t, s, panels, switches: modSwitches(shared(MOD_SWITCHES_KEY), shared(PANEL_SETTINGS_KEY)),
      moving, dragged: moving ? this.drag.id : null, landing: moving ? this.drag.gap : null };
    return v_flex().id("kumi-panels").track_focus(this.focus).size_full().bg(t.popover).border(1).border_color(t.raised)
      .text_size(s.text).text_color(t.foreground).overflow_y_scrollbar()
      .when(moving, el => el.cursor_grabbing())
      .on_window_mouse_move((e, cx) => this.rowMove(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.ended(cx))
      .on_mouse_up("left", (_e, cx) => { this.pressed = null; this.still(cx); })
      .on_mouse_move((_e, cx) => { const d = this.drag; if (!d?.moving) return; if (!d.hit) this.aim(null, cx); d.hit = false; })
      .on_key_down((e, cx) => this.escape(e, cx))
      .child(this.head(v)).child(this.body(v));
  }

  // Escape ends a drag, else empties the icon search, else closes the icon picker, else the dialog.
  escape(e, cx) {
    if (e.key !== "escape") return;
    cx.stop_propagation();
    if (this.drag?.moving) { this.pressed = null; this.still(cx); return; }
    if (this.picking !== null && this.query !== "") { this.clearSearch(); cx.notify(); return; }
    if (this.picking !== null) { this.closePicker(); cx.notify(); return; }
    this.close();
  }
}
