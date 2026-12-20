// kumi: source for the synced EVA helpers. Edit here, then run scripts/sync-eva.sh.
import { div, Background, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layoutOptions, openOverlay, settings, window } from "herdr";

/** @typedef {import("gpui-kit").Color} Color */

/**
 * A theme color with a two-digit hex alpha, typed as the Color gpui's methods take. A color that
 * has its own alpha (Glass themes: "#rrggbbaa") has it replaced.
 */
export const veil = (c, aa) => /** @type {Color} */ (String(c).slice(0, 7) + aa);

/**
 * Glass keeps an explicit background alpha even at 100% (ff).
 * @param {Record<string, Color>} t
 * @param {Color} [fallback] The original surface on non-Glass themes.
 * @returns {Color}
 */
export function floatingBackground(t, fallback = t.background) {
  const glass = t.canvas?.slice(7) === "00" && t.background.length === 9;
  return glass ? t.popover : fallback;
}

export function isGlassLight() {
  return /^kumi-glass-light(?:-(?:100|[1-9]?\d))?$/.test(String(settings().theme));
}

/**
 * With pane gaps, the Files panel has a background under its chrome. Match it
 * only inside each Glass Light list, without extending it into the insets.
 * @param {Record<string, Color>} t
 * @param {import("gpui-kit").NativeElement} list
 */
export function withSidebarBackdrop(t, list) {
  const gap = layoutOptions().pane_gaps;
  if (gap !== "4" && gap !== "8" && gap !== "12") return list;
  if (!isGlassLight()) return list;
  return div().size_full().min_h(0).bg(t.background).child(list);
}

// Keep top, bar and head in sync with the layout's density option.
const NORMAL = Object.freeze({
  compact: false, row: 28, row2: 18, sec: 32, pad: 12, indent: 18, gap: 6,
  text: 13.5, label: 11, mono: 11.5, glyph: 20, kpi: 30, top: 46, bar: 28, head: 32,
});
const COMPACT = Object.freeze({
  compact: true, row: 20, row2: 15, sec: 22, pad: 8, indent: 14, gap: 5,
  text: 12, label: 10, mono: 10.5, glyph: 14, kpi: 20, top: 30, bar: 22, head: 22,
});

/** The sizes for the layout's density. */
export function sizes() {
  return layoutOptions().density === "compact" ? COMPACT : NORMAL;
}

/**
 * Opens the Layout panel (kumi-side's popup) under the top bar, sized for the density so its
 * rows fit without scrolling. Here so any kumi mod can open it: the sidebar's button, and the tab
 * bar's when the sidebar is hidden (a `kumi-side.*` command reaches shown copies only).
 */
export function openLayoutPanel() {
  const s = sizes();
  const line = s.row - 2;
  const card = s.row + 16 + 5 + s.label + 14;
  // The Catppuccin accent and the Glass opacity show only with their theme; their room is kept, a
  // theme can be picked while the panel is open.
  const theme = 16 + line + 4 + card + 4 + line + 4 + 16 + 4 + line + 4 + card + 4 + line;
  const glassOpacity = window()?.platform === "linux" ? 2 * line + 4 : 0;
  const density = 16 + 2 * line + 4;
  const options = 16 + 5 * line + 4 * 4; // the layout's five other options
  // Its two options; Beside name hides while the git line is below, its room kept should it come
  // back while the panel is open.
  const git = 16 + 2 * line + 4;
  const panels = 16 + line;
  // Its title, status, buttons and mode rows, then the mode's default note; the buttons and the
  // note keep their room, kumi-tabs' status and the choice can change while the panel is open.
  const updates = 16 + 4 * line + 3 * 4 + 4 + s.row2;
  // One term per section of LayoutPanel.render(), head and foot included: a new section adds one here.
  const height = s.sec + theme + glassOpacity + density + options + git + panels + updates + s.row + 2 + 20;
  openOverlay({ mod: "kumi-side", kind: "popup", frame: "none", width: s.compact ? 300 : 332, height,
    at: { x: 6, y: s.top + 4 }, props: { menu: "layout" } });
}

/**
 * Opens the update dialog (kumi-side's): what kumi-tabs' updater found, from shared `kumi.update`
 * (release notes, conflicts with your edits, new keys, commands for a dev checkout). Here so any
 * kumi mod can open it: the Layout panel's Updates section, and kumi-tabs' `update-notes`.
 * Returns the overlay's id.
 */
export function openUpdateDialog() {
  const s = sizes();
  return openOverlay({ mod: "kumi-side", kind: "dialog", frame: "none",
    width: s.compact ? 384 : 448, height: s.compact ? 480 : 560, props: { update: true } });
}

/** Whether kanji show beside the titles (the `kanji` layout option; on unless switched off). */
export function kanjiOn() {
  return layoutOptions().kanji !== false;
}

/** The mincho the platform ships, for kanji. */
function minchoFont() {
  const os = window()?.platform;
  if (os === "macos") return "Hiragino Mincho ProN";
  if (os === "windows") return "Yu Mincho";
  return "Noto Serif CJK JP";
}

/** The person's terminal font, for numbers and codes that should line up. */
export function monoFont() {
  return String(settings().font_family ?? "monospace");
}

/** An upper-case label: section titles, column heads, units. */
export function label(text, color, size) {
  return div().flex_none().text_size(size).font_medium().text_color(color)
    .child(String(text).toUpperCase());
}

/** A kanji in mincho, dim; one step larger than the label it follows. */
export function kanji(text, color, size) {
  return div().flex_none().font_family(minchoFont()).font_bold().text_size(size + 1)
    .text_color(color).child(text);
}

/**
 * A section title: its label in the accent (or `color`), then its kanji when they are on.
 * @param {Record<string, Color>} t
 */
export function heading(t, text, jp, color) {
  const s = sizes();
  return h_flex().flex_none().gap(6).items_center()
    .child(label(text, color ?? t.accent, s.label))
    .when(Boolean(jp) && kanjiOn(), el => el.child(kanji(jp, t.dim, s.label)));
}

const CODES = Object.freeze({ blocked: "NEED", done: "DONE", working: "RUN", idle: "IDLE", unknown: "IDLE" });

/** The four-letter code of a state. */
export function stateCode(status) {
  return CODES[status] ?? "IDLE";
}

/**
 * The color of a state.
 * @param {Record<string, Color>} t
 * @returns {Color}
 */
export function stateColor(t, status) {
  if (status === "blocked") return t.blocked;
  if (status === "done") return t.done;
  if (status === "working") return t.working;
  return t.idle;
}

/**
 * A state code. NEED is a plate (read by its shape as much as its color), RUN breathes,
 * DONE and IDLE are ink. `wide` keeps the column's width when codes are stacked.
 * @param {Record<string, Color>} t
 */
export function code(t, status, wide) {
  const s = sizes();
  const el = div().flex_none().font_family(monoFont()).text_size(s.label - 0.5).font_semibold();
  if (status === "blocked") {
    return el.px(3).py(1).bg(t.blocked).text_color(t.solid_foreground).child("NEED");
  }
  return el.when(Boolean(wide), e => e.w(s.label * 2.6).flex().justify_end())
    .text_color(stateColor(t, status)).child(stateCode(status))
    .when(status === "working", e => e.loop("opacity", { from: 0.4, to: 1, period: 2000 }));
}

/**
 * A row of small cells, `pct` of them lit: the status bar's meters.
 * @param {Color} color
 */
export function cells(pct, count, color) {
  const lit = Math.round(Math.max(0, Math.min(100, pct)) / 100 * count);
  const row = h_flex().flex_none().gap(1).items_center();
  for (let i = 0; i < count; i++) row.child(div().w(3).h(8).bg(i < lit ? color : veil(color, "29")));
  return row;
}

const RECT = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%")
  .line_to("0%", "100%").close().build();

/**
 * A background (a gradient, a pattern) painted over the parent's box (put the parent `relative()`).
 * @param {import("gpui-kit").Background} background
 */
export function paint(background) {
  return div().absolute().top(0).left(0).size_full()
    .child(globalThis.window.paint_path(RECT, background).absolute().top(0).left(0).size_full());
}

/**
 * Diagonal hatching over the parent's box (put the parent `relative()`): an agent that needs you.
 * @param {Color} color
 */
export function hatch(color, interval) {
  return paint(Background.pattern_slash(color, 1, interval ?? 4));
}

/**
 * A square switch, lit in the accent when on.
 * @param {Record<string, Color>} t
 */
export function toggle(t, on) {
  return div().flex_none().relative().w(26).h(14).border(1)
    .border_color(on ? t.accent : t.raised).bg(on ? veil(t.accent, "2e") : t.chrome)
    .child(div().absolute().top(2).left(on ? 14 : 2).size(8).bg(on ? t.accent : t.dim));
}

/**
 * One choice of a segmented control: an upper-case label, framed when selected.
 * The caller adds its id and click.
 * @param {Record<string, Color>} t
 */
export function segment(t, text, selected, height) {
  const s = sizes();
  return h_flex().flex_none().h(height).px(7).items_center().border(1)
    .border_color(selected ? t.raised : veil(t.raised, "00")).when(selected, el => el.bg(t.hover))
    .text_size(s.label).font_semibold().text_color(selected ? t.foreground : t.muted)
    .hover(st => st.text_color(t.foreground)).cursor_pointer().child(String(text).toUpperCase());
}

/**
 * The 2-px accent bar on the left of the selected row.
 * @param {Color} color
 */
export function rail(color) {
  return div().absolute().left(0).top(0).bottom(0).w(2).bg(color);
}

/**
 * A tree mark drawn with borders, the row's full height whatever the font (text box-drawing
 * glyphs leave gaps between rows and wrap in a narrow cell): "│" runs through, "├" branches
 * off, "└" ends, anything else is an empty cell. Give its row a fixed height.
 * @param {string} mark
 * @param {Color} color
 * @param {number} width
 */
export function treeCell(mark, color, width) {
  const x = Math.floor(width / 2);
  const up = mark === "│" || mark === "├" || mark === "└";
  const arm = mark === "├" || mark === "└";
  const down = mark === "│" || mark === "├";
  return div().flex().flex_col().flex_none().w(width).h_full()
    .child(div().flex_1().ml(x).border_color(color).when(up, (el) => el.border_l(1)).when(arm, (el) => el.border_b(1)))
    .child(div().flex_1().ml(x).border_color(color).when(down, (el) => el.border_l(1)));
}

/**
 * A square glyph box: an agent's initial, `$` for a shell. `ink` is the glyph's color.
 * @param {Record<string, Color>} t
 * @param {Color} [ink]
 */
export function glyph(t, text, size, ink) {
  return div().flex_none().size(size).flex().items_center().justify_center()
    .border(1).border_color(t.raised).font_family(monoFont())
    .text_size(Math.max(8, size * 0.5)).font_semibold().text_color(ink ?? t.muted).child(text);
}
