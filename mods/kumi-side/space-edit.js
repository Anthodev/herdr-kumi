// kumi: the Edit space dialog, opened from the space menu's "Edit space…" (menus.js): the
// space's name and its marker (an emoji, a Lucide icon, or none) in one dialog. The marker
// is stored apart from the name in shared `space.marks` (space-mark.js); saving renames only
// when the name itself changes, and Cancel/Escape write nothing. The icon grid is the
// Panels dialog's (panels-panel.js): the vendored Lucide catalogue, searched the same way.
import { div, svg } from "gpui-kit";
import { Input, InputState, Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { appHome, closeOverlay, notify, openOverlay, props, readTextFile, run, setShared, settings, shared, spaces } from "herdr";
import { heading, label, monoFont, rail, segment, sizes, veil } from "./eva.js";
import { columnAt, filterGroups, gridColumns, gridLines, lucideChoices } from "./icon-search.js";
import { LUCIDE_ICONS } from "./panel-settings.js";
import { SPACE_MARKS_KEY, editStateFor, planSpaceEdit, validEmoji } from "./space-mark.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {{ t: Record<string, Color>, s: ReturnType<typeof sizes> }} Draw */

// The icon grid: the Panels picker's measures (panels-panel.js).
const CELL_GAP = 2;
const GRID_ROWS = 6;
const GRID_GUTTER = 10;
const ICON = 14;
// A few markers one click away in the emoji field, for whoever has no emoji to paste.
const QUICK_EMOJI = ["🚀", "✨", "🔥", "⭐", "📌", "💡", "🐛", "📁", "🧪", "🎯"];

/** A workspace-chrome glyph, as menus.js's icon() draws them (kept local: no import cycle). */
const chromeIcon = (/** @type {string} */ name, /** @type {number} */ size) =>
  svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();

const cellSize = (/** @type {ReturnType<typeof sizes>} */ s) => s.row - 2;
const headSize = (/** @type {ReturnType<typeof sizes>} */ s) => s.row2 + s.gap;

/** The dialog's width until the grid is measured. */
function estimatedGridWidth(/** @type {ReturnType<typeof sizes>} */ s) {
  const dialog = s.compact ? 384 : 448;
  return dialog - 2 * (s.pad + 4) - 16;
}

/**
 * Opens the Edit space dialog for a space id, centered over the window.
 * @param {string} id
 */
export function openSpaceEditor(id) {
  const s = sizes();
  return openOverlay({ mod: "kumi-side", kind: "dialog", frame: "none",
    width: s.compact ? 384 : 448, height: s.compact ? 500 : 580, props: { spaceEdit: id } });
}

export class SpaceEditPanel {
  /**
   * @param {string} id the space being edited
   * @param {any} cx
   */
  constructor(id, cx) {
    this.id = id;
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.error = null;
    /** @type {string | null} the field holding the keyboard ("name", "emoji" or "search") */
    this.focused = null;
    const space = spaces().find((s) => s.id === id);
    const start = editStateFor(space, shared(SPACE_MARKS_KEY));
    this.mode = start.mode;
    /** @type {string | null} the icon picked in the grid, until Save */
    this.iconPath = start.iconPath;
    this.nameValue = start.nameValue;
    // kumi: the name as opened; saving renames only a change from this snapshot, so a
    // marker-only save leaves a concurrent rename alone.
    this.initialName = start.nameValue;
    this.emojiValue = start.emojiValue;
    this.query = "";
    this.lucide = null;
    this.lucideState = "idle";
    this.grid = null;
    this.gridWidth = 0;
    this.pressColumn = -1;
    this.gridScroll = VirtualListScrollHandle.new();
    this.nameInput = InputState.new({
      value: start.nameValue,
      placeholder: space?.named ? "Space name" : (space?.name ?? "Space name"),
    });
    this.emojiInput = InputState.new({ value: start.emojiValue, placeholder: "Paste or type an emoji" });
    this.searchInput = InputState.new({ placeholder: "Search icons" });
    this.wireField(this.nameInput, "name", true);
    this.wireField(this.emojiInput, "emoji", false);
    this.searchInput.on("change", (_e, cx) => this.searchChanged(cx));
    this.searchInput.on("focus", (_e, cx) => { this.focused = "search"; cx.notify(); });
    this.searchInput.on("blur", (_e, cx) => { if (this.focused === "search") this.focused = null; cx.notify(); });
    if (this.mode === "icon") this.loadLucide(cx);
    // The name field mounts with the next frame: focus it once it lands (the Panels picker does likewise).
    cx.timer.after(100, () => { if (spaces().some((s) => s.id === this.id)) this.nameInput.focus(); });
  }

  /**
   * A name or emoji field: typing clears a stale error and caches the value for the preview;
   * Enter (submit) saves.
   * @param {any} input @param {string} field @param {boolean} isName
   */
  wireField(input, field, isName) {
    input.on("submit", (_e, cx) => this.save(cx));
    input.on("change", (_e, cx) => {
      if (isName) this.nameValue = input.value();
      else this.emojiValue = input.value();
      this.error = null;
      cx.notify();
    });
    input.on("focus", (_e, cx) => { this.focused = field; cx.notify(); });
    input.on("blur", (_e, cx) => { if (this.focused === field) this.focused = null; cx.notify(); });
  }

  close() { closeOverlay(props().overlay); }

  /** Escape closes the dialog untouched: nothing was written yet. @param {any} e @param {any} cx */
  keys(e, cx) {
    if (e.key !== "escape") return;
    cx.stop_propagation();
    this.close();
  }

  searchChanged(/** @type {any} */ cx) {
    const query = this.searchInput.value();
    if (query === this.query) return;
    this.query = query;
    this.gridScroll.scroll_to_item(0);
    cx.notify();
  }

  loadLucide(/** @type {any} */ cx) {
    if (this.lucideState === "loading" || this.lucideState === "ready") return;
    this.lucideState = "loading";
    cx.spawn(async (/** @type {any} */ cx) => {
      const text = await readTextFile(`${appHome()}/${LUCIDE_ICONS}/index.json`).catch(() => null);
      this.lucide = typeof text === "string" ? lucideChoices(text) : null;
      this.lucideState = this.lucide ? "ready" : "missing";
      cx.notify();
    });
  }

  /** @param {string} mode @param {any} cx */
  setMode(mode, cx) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.error = null;
    if (mode === "icon") {
      this.loadLucide(cx);
      cx.timer.after(100, () => { if (this.mode === "icon") this.searchInput.focus(); });
    }
    cx.notify();
  }

  /** @param {string} emoji @param {any} cx */
  pickEmoji(emoji, cx) {
    this.emojiInput.set_value(emoji);
    this.emojiValue = emoji;
    this.error = null;
    cx.notify();
  }

  /** Picking an icon only stages it; picking the staged one again leaves the marker off. @param {string} path @param {any} cx */
  pickIcon(path, cx) {
    if (this.iconPath === path) {
      this.iconPath = null;
      this.mode = "none";
    } else {
      this.iconPath = path;
    }
    this.error = null;
    cx.notify();
  }

  /** Saves the plan space-mark.js decided; nothing is written when it refuses. @param {any} cx */
  save(cx) {
    const space = spaces().find((s) => s.id === this.id);
    const plan = planSpaceEdit({
      marks: shared(SPACE_MARKS_KEY), space,
      name: this.nameInput.value(), initialName: this.initialName, mode: this.mode,
      emoji: this.emojiInput.value(), icon: this.iconPath,
    });
    if (!plan.ok) {
      this.error = plan.error;
      cx.notify();
      return;
    }
    try {
      if (plan.rename !== null) run("space.rename", { id: this.id, name: plan.rename });
      if (plan.markChanged) setShared(SPACE_MARKS_KEY, plan.marks);
    } catch (e) {
      this.error = "Could not save. Try again.";
      notify({ title: "Could not save the space", body: String(/** @type {any} */ (e)?.message ?? e), level: "error" });
      cx.notify();
      return;
    }
    this.close();
  }

  // The icon grid, the Panels picker's (panels-panel.js): a virtual list over Lucide's
  // choices, searched by name and tags; a press notes its column for the row it lands on.
  measureGrid(/** @type {any} */ size, /** @type {any} */ cx) {
    const width = size.width / (Number(settings()?.zoom) || 1);
    if (Math.abs(width - this.gridWidth) < 1) return;
    this.gridWidth = width;
    cx.notify();
  }

  pressGrid(/** @type {any} */ e, /** @type {any} */ grid, /** @type {ReturnType<typeof sizes>} */ s, /** @type {any} */ cx) {
    cx.stop_propagation();
    const x = (e.local_position?.x ?? -1) / (Number(settings()?.zoom) || 1);
    this.pressColumn = columnAt(x, cellSize(s), CELL_GAP, grid.columns);
  }

  pickCell(/** @type {string} */ key, /** @type {any} */ cx) {
    const column = this.pressColumn;
    this.pressColumn = -1;
    const cell = this.grid?.byKey.get(key)?.cells?.[column];
    if (!cell) return;
    this.pickIcon(cell.path, cx);
  }

  /** The search's groups cut into grid lines, kept until the query, width or catalogue changes. @param {Draw} v */
  gridView(v) {
    const { s } = v;
    const columns = gridColumns((this.gridWidth || estimatedGridWidth(s)) - GRID_GUTTER, cellSize(s), CELL_GAP);
    const key = `${columns}\n${s.compact}\n${this.query}`;
    const memo = this.grid;
    if (memo?.key === key && memo.lucide === this.lucide) return memo;
    const groups = [{ key: "lucide", title: "Lucide", cells: this.lucide ?? [] }];
    const lines = gridLines(filterGroups(groups, this.query), columns);
    const heights = lines.map(line => (line.cells ? cellSize(s) + CELL_GAP : headSize(s)));
    this.grid = { key, lucide: this.lucide, columns, lines, heights,
      height: heights.reduce((sum, h) => sum + h, 0), byKey: new Map(lines.map(line => [line.key, line])) };
    return this.grid;
  }

  /** @param {Draw} v @param {any} cell */
  choice(v, cell) {
    const { t, s } = v;
    const selected = this.iconPath === cell.path;
    const ink = selected ? t.foreground : t.muted;
    return h_flex().id(`space-mark-icon-${cell.name}`).relative().size(cellSize(s)).flex_none()
      .items_center().justify_center().text_color(ink).cursor_pointer()
      .tooltip(cell.name).accessibility_label(`${cell.name} icon`)
      .when(selected, el => el.bg(t.selected).child(rail(t.accent)))
      .when(!selected, el => el.hover(st => st.bg(t.hover)))
      .child(svg(cell.path).size(ICON).flex_none());
  }

  /** @param {Draw} v @param {any} line */
  gridLine(v, line) {
    const { t, s } = v;
    if (!line.cells) {
      return h_flex().w_full().h(headSize(s)).pb(3).gap(6).items_end()
        .child(label(line.head, t.dim, s.label - 1))
        .child(div().flex_none().font_family(monoFont()).text_size(s.mono - 2).text_color(t.dim).child(String(line.count)));
    }
    return h_flex().w_full().h(cellSize(s) + CELL_GAP).gap(CELL_GAP).items_start()
      .children(line.cells.map((/** @type {any} */ cell) => this.choice(v, cell)));
  }

  /** @param {Draw} v @param {any} grid */
  iconGrid(v, grid) {
    const { t, s } = v;
    if (grid.lines.length === 0) {
      return div().flex_none().h(s.row).flex().items_center().text_size(s.mono - 1).text_color(t.dim).child("No icon matches");
    }
    const height = Math.min(grid.height, GRID_ROWS * (cellSize(s) + CELL_GAP) + headSize(s));
    return div().id("space-icon-grid").relative().flex_none().w_full().h(height)
      .on_size_change((size, cx) => this.measureGrid(size, cx))
      .on_mouse_down("left", (e, cx) => this.pressGrid(e, grid, s, cx))
      .child(v_virtual_list("space-icon-rows", grid.lines.length, grid.heights, i => grid.lines[i].key,
        range => grid.lines.slice(range.start, range.end).map((/** @type {any} */ line) => this.gridLine(v, line)))
        .track_scroll(this.gridScroll).size_full()
        .on_item_click((key, cx) => this.pickCell(key, cx)))
      .child(Scrollbar.vertical("space-icon-rows").viewport_from_layout().mode("always").absolute().inset_0());
  }

  lucideNote() {
    if (this.lucideState === "loading") return "Reading Lucide's icons…";
    if (this.lucideState === "missing") return `Lucide's icons are missing from ${LUCIDE_ICONS}/.`;
    return null;
  }

  /** @param {Draw} v @param {string} id @param {any} state @param {string} focused @param {number} textSize */
  textField(v, id, state, focused, textSize) {
    const { t, s } = v;
    return h_flex().id(id).flex_none().h(s.row).px(6).gap(6).items_center().bg(t.background)
      .border(1).border_b(2).border_color(this.focused === focused ? t.accent : t.raised).cursor_text()
      .child(Input.new(state).flex_1().h_full().text_size(textSize).text_color(t.foreground));
  }

  /** @param {Draw} v */
  searchField(v) {
    const { t, s } = v;
    const field = h_flex().id("space-icon-search").flex_none().h(s.row).px(6).gap(6).items_center().bg(t.background)
      .border(1).border_b(2).border_color(this.focused === "search" ? t.accent : t.raised).cursor_text()
      .child(chromeIcon("search", 12).text_color(t.dim))
      .child(Input.new(this.searchInput).flex_1().h_full().text_size(s.text - 1).text_color(t.foreground));
    if (this.query === "") return field;
    return field.child(h_flex().id("space-icon-clear").flex_none().size(s.row - 10)
      .items_center().justify_center().text_color(t.dim).cursor_pointer().hover(st => st.text_color(t.foreground))
      .tooltip("Clear search").accessibility_label("Clear the icon search")
      .on_click((_e, cx) => { this.searchInput.set_value(""); this.query = ""; this.searchInput.focus(); cx.notify(); })
      .child(chromeIcon("x", 11)));
  }

  /** @param {Draw} v */
  head(v) {
    const { t, s } = v;
    return h_flex().flex_none().h(s.sec).pl(s.pad).pr(6).gap(6).items_center().border_b(1).border_color(t.border)
      .child(heading(t, "Edit space", "編集")).child(div().flex_1())
      .child(h_flex().id("space-edit-close").size(s.row - 6).items_center().justify_center().text_color(t.dim)
        .hover(st => st.text_color(t.foreground)).cursor_pointer().tooltip("Close")
        .on_click(() => this.close()).child(chromeIcon("x", 13)));
  }

  /** @param {Draw} v @param {any} space */
  nameSection(v, space) {
    const { t, s } = v;
    return v_flex().flex_none().gap(s.gap)
      .child(label("Name", t.muted, s.label))
      .child(this.textField(v, "space-edit-name", this.nameInput, "name", s.text - 1))
      .when(Boolean(space.named), el => el.child(div().flex_none().text_size(s.mono - 1).text_color(t.dim)
        .child("Leave empty to restore the automatic name.")));
  }

  /** @param {Draw} v */
  modeRow(v) {
    const { t, s } = v;
    const mode = (/** @type {string} */ id, /** @type {string} */ text) =>
      segment(t, text, this.mode === id, s.row - 8).id(`space-edit-mode-${id}`)
        .on_click((_e, cx) => this.setMode(id, cx));
    return h_flex().flex_none().gap(4).items_center()
      .child(mode("emoji", "Emoji")).child(mode("icon", "Icon")).child(mode("none", "None"));
  }

  /** @param {Draw} v */
  emojiSection(v) {
    const { t, s } = v;
    const value = this.emojiValue.trim();
    const chip = (/** @type {string} */ emoji, /** @type {number} */ i) =>
      h_flex().id(`space-edit-quick-${i}`).size(s.row - 4).flex_none().items_center().justify_center()
        .border(1).border_color(veil(t.raised, "00")).text_size(s.text + 2)
        .hover(st => st.bg(t.hover)).cursor_pointer().accessibility_label(`Use ${emoji} as the marker`)
        .on_click((_e, cx) => this.pickEmoji(emoji, cx)).child(emoji);
    return v_flex().flex_none().gap(s.gap)
      .child(this.textField(v, "space-edit-emoji", this.emojiInput, "emoji", s.text + 2))
      .child(h_flex().flex_none().gap(4).items_center().children(QUICK_EMOJI.map(chip)))
      .when(value !== "" && !validEmoji(value), el => el.child(div().flex_none()
        .text_size(s.mono - 1).text_color(t.dim).child("Not a single emoji yet.")));
  }

  /** @param {Draw} v */
  iconSection(v) {
    const { t, s } = v;
    const note = this.lucideNote();
    return v_flex().flex_none().gap(s.gap)
      .child(this.searchField(v))
      .child(this.iconGrid(v, this.gridView(v)))
      .when(note !== null, el => el.child(div().flex_none().text_size(s.mono - 1).text_color(t.dim).child(note)));
  }

  /** The marker section by mode: the emoji field, the icon search and grid, or a quiet note. @param {Draw} v */
  markerSection(v) {
    if (this.mode === "emoji") return this.emojiSection(v);
    if (this.mode === "icon") return this.iconSection(v);
    const { t, s } = v;
    return div().flex_none().text_size(s.mono - 1).text_color(t.dim)
      .child("No marker: the space shows its usual mark.");
  }

  /** What the row will show: the staged marker before the name it would carry. @param {Draw} v @param {any} space */
  preview(v, space) {
    const { t, s } = v;
    const name = this.nameValue.trim() || space.name;
    const emoji = this.emojiValue.trim();
    let mark = div().flex_none().text_size(s.text + 1).text_color(t.dim)
      .child([...name][0]?.toUpperCase() ?? "?");
    if (this.mode === "emoji" && validEmoji(emoji)) {
      mark = div().flex_none().text_size(s.text + 1).child(emoji);
    } else if (this.mode === "icon" && this.iconPath) {
      mark = svg(this.iconPath).size(ICON).flex_none().text_color(t.muted);
    }
    return v_flex().flex_none().gap(s.gap)
      .child(label("Preview", t.muted, s.label))
      .child(h_flex().flex_none().gap(6).items_center()
        .child(mark)
        .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(name)));
  }

  /** @param {Draw} v @param {boolean} canSave */
  foot(v, canSave) {
    const { t, s } = v;
    return h_flex().flex_none().h(s.row + 6).px(s.pad).gap(4).items_center().justify_end()
      .border_t(1).border_color(t.border)
      .child(segment(t, "Cancel", false, s.row - 8).id("space-edit-cancel")
        .on_click(() => this.close()))
      .when(canSave, el => el.child(segment(t, "Save", false, s.row - 8).id("space-edit-save")
        .text_color(t.accent).on_click((_e, cx) => this.save(cx))));
  }

  /** @param {Record<string, Color>} t */
  render(t) {
    const v = { t, s: sizes() };
    const { s } = v;
    const space = spaces().find((x) => x.id === this.id);
    const root = v_flex().id("kumi-space-edit").track_focus(this.focus).size_full().bg(t.popover)
      .border(1).border_color(t.raised).text_size(s.text).text_color(t.foreground)
      .on_key_down((e, cx) => this.keys(e, cx));
    if (!space) {
      return root.child(this.head(v))
        .child(div().flex_1().px(s.pad + 4).pt(s.pad).text_size(s.mono).text_color(t.muted)
          .child("This space is no longer available."))
        .child(this.foot(v, false));
    }
    return root
      .child(this.head(v))
      .child(v_flex().id("space-edit-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(v_flex().flex_none().px(s.pad + 4).pt(s.pad).pb(s.pad + 2).gap(s.row2)
          .child(this.nameSection(v, space))
          .child(v_flex().flex_none().gap(s.gap)
            .child(label("Marker", t.muted, s.label))
            .child(this.modeRow(v))
            .child(this.markerSection(v)))
          .child(this.preview(v, space))
          .when(Boolean(this.error), el => el.child(div().flex_none().text_size(s.mono - 1)
            .text_color(t.blocked).child(this.error ?? "")))))
      .child(this.foot(v, true));
  }
}
