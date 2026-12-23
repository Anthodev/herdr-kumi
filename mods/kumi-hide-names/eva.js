// kumi: source for the synced EVA helpers. Edit here, then run scripts/sync-eva.sh.
// The one module a mod imports for the Console look: the sizes, the titles, plates and controls
// below, the shapes of draw.js, and the color helpers.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layoutOptions, openOverlay, settings, window } from "herdr";
import { flat, luminance, mix, veil } from "./color.js";
import { busMark, lead, seg7 } from "./draw.js";
import { splitDuration } from "./state-history.js";
import { BRAND, wordFile, wordFor } from "./words.js";

export * from "./draw.js";
export { contrast, flat, luminance, mix, veil } from "./color.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("gpui-kit").NativeElement} El */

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

/** Glass Light in every form: with an accent of its own, with a chosen opacity (theme-variants.js names them). */
export function isGlassLight() {
  return /^kumi-glass-light(?:-accent)?(?:-(?:100|[1-9]?\d))?$/.test(String(settings().theme));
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

/**
 * A width or height from `on_size_change`, in the mod's own pixels: it comes in the window's, which
 * Herdr's zoom makes larger. Keep the measure as it came and convert it in `render()`, so that a
 * zoom changed at the same size counts. An unusable zoom changes nothing.
 * @template {number | null | undefined} T @param {T} px @returns {T | number}
 */
export function unzoom(px) {
  const zoom = Number(settings()?.zoom);
  return typeof px === "number" && zoom > 0 && Number.isFinite(zoom) ? px / zoom : px;
}

// Keep top, bar and head in sync with the layout's density option (layouts/herdr-kumi.json).
// `side` and `panel` are the widths a sidebar and a side panel start with; a person's own stays.
// `wire`: a Spaces row's wiring (draw.js); `badge`: its number's box, on the bus.
const NORMAL = Object.freeze({
  compact: false, row: 28, row2: 17, sub: 22, sec: 26, pad: 10, indent: 18, gap: 6,
  text: 13.5, label: 11, mono: 11.5, glyph: 20, logo: 16, kpi: 30, kanji: 19, top: 40, bar: 28, head: 30,
  popup: 34, plate: 16, seg: 19, side: 268, panel: 368,
  wire: Object.freeze({ width: 33, bus: 18, split: 27, branch: 45, node: 9, gap: 3, badge: Object.freeze({ x: 8, w: 24, h: 18 }) }),
});
const COMPACT = Object.freeze({
  compact: true, row: 20, row2: 13, sub: 17, sec: 20, pad: 8, indent: 14, gap: 5,
  text: 12, label: 10, mono: 10.5, glyph: 16, logo: 12, kpi: 20, kanji: 15, top: 26, bar: 22, head: 22,
  popup: 26, plate: 13, seg: 14, side: 236, panel: 300,
  wire: Object.freeze({ width: 26, bus: 14, split: 21, branch: 36, node: 7, gap: 3, badge: Object.freeze({ x: 6, w: 20, h: 14 }) }),
});

/** A density's sizes. @param {unknown} density the option's value */
export const sizesOf = density => (density === "compact" ? COMPACT : NORMAL);

/** The sizes for the layout's density. */
export const sizes = () => sizesOf(layoutOptions().density);

/** The Layout panel's own measures, shared by the panel and its popup's height. @param {ReturnType<typeof sizes>} s */
export function panelMetrics(s) {
  return s.compact ? { line: 18, gap: 3, pad: 5, swatch: 30, card: 48, foot: 24 } : { line: 23, gap: 4, pad: 7, swatch: 36, card: 56, foot: 30 };
}

/**
 * Opens the Layout panel (kumi-side's popup) under the top bar, sized for the density so its
 * rows fit without scrolling. Here so any kumi mod can open it: the sidebar's button, and the tab
 * bar's when the sidebar is hidden (a `kumi-side.*` command reaches shown copies only).
 */
export function openLayoutPanel() {
  const s = sizes(), m = panelMetrics(s);
  /** A section's height: its padding and line, `lines` rows, other parts, a gap between all. */
  const section = (/** @type {number} */ lines, /** @type {number[]} */ ...parts) =>
    1 + 2 * m.pad + lines * m.line + parts.reduce((sum, h) => sum + h, 0) + (lines + parts.length - 1) * m.gap;
  // Theme, Glass, Accent and Follow system, two rows of cards and the accents; the Glass opacity
  // shows only with Glass, its room is kept: a theme can be picked while the panel is open.
  const glassOpacity = window()?.platform === "linux" ? 2 : 0;
  const theme = section(4 + glassOpacity, m.card, m.card, 14);
  const density = section(2);
  const options = section(5); // the layout's five other options
  // Its two options; Beside name hides while the git line is below, its room kept should it come
  // back while the panel is open.
  const git = section(2);
  const panels = section(1);
  // Its title, status, buttons and mode rows, then the mode's default note; the buttons and the
  // note keep their room, kumi-tabs' status and the choice can change while the panel is open.
  const updates = section(4, s.row2);
  // One term per section of LayoutPanel.render(), head, foot and frame included: a new section adds one here.
  const height = s.popup + theme + density + options + git + panels + updates + m.foot + 2;
  openOverlay({ mod: "kumi-side", kind: "popup", frame: "none", width: s.compact ? 308 : 340, height,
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

/** The person's terminal font, for numbers and codes that should line up. */
export function monoFont() {
  return String(settings().font_family ?? "monospace");
}

/** An upper-case label: section titles, column heads, units. */
export function label(text, color, size) {
  return div().flex_none().text_size(size).font_semibold().text_color(color)
    .child(String(text).toUpperCase());
}

/** A word's drawing: condensed mincho, 640 by 960 a character. @param {string} word @param {Color} color @param {number} height */
function drawn(word, color, height) {
  return svg(wordFile(word)).flex_none().w(([...word].length * 640 - 20) / 960 * height).h(height).text_color(color);
}

/**
 * The Japanese of a Latin label (words.js), `height` px high; null when kanji are off or the label
 * has no word. It takes the label, never a Japanese word: that is what keeps them translations.
 * @param {string} text @param {Color} color @param {number} height
 */
export function kanji(text, color, height) {
  const word = kanjiOn() ? wordFor(text) : "";
  return word ? drawn(word, color, height) : null;
}

/** The brand mark: its kanji, or a bus and its nodes when kanji are off. @param {Color} color @param {number} height */
export function brandMark(color, height) {
  return kanjiOn() ? drawn(BRAND, color, height) : busMark(color, height * 0.85);
}

/** The warm ink of secondary data: branches, group names, column heads. @param {Record<string, Color>} t */
export function meta(t) {
  return luminance(t.foreground) < 0.2 ? t.working : veil(t.working, "ad");
}

/**
 * A title: its kanji in the accent (or `color`), then its label. A label without a word, or kanji
 * off, takes over: larger, bold, in the title's color.
 * @param {Record<string, Color>} t @param {string} text
 * @param {{ color?: Color, height?: number, small?: boolean }} [o] `height`: the kanji's (default
 *   a section's); `small`: a title inside a section, whose label never grows.
 */
export function heading(t, text, o = {}) {
  const s = sizes(), color = o.color ?? t.accent;
  const word = kanji(text, color, o.height ?? (o.small ? 15 : s.kanji));
  const row = h_flex().flex_none().gap(s.compact ? 6 : 8).items_center();
  if (word) return row.child(word).child(label(text, o.color ?? t.foreground, s.label));
  if (o.small) return row.child(label(text, o.color ?? t.foreground, s.label));
  return row.child(label(text, color, s.label + 3).font_bold());
}

/**
 * A row's name in a list of settings: its kanji, small and warm, then its label.
 * @param {Record<string, Color>} t @param {string} text
 */
export function rowName(t, text) {
  const s = sizes(), word = kanji(text, meta(t), 15);
  const row = h_flex().flex_none().gap(s.compact ? 6 : 8).items_center();
  return (word ? row.child(word) : row).child(label(text, t.foreground, s.label));
}

/**
 * The head of a section: its title, then what stands at the right.
 * @param {Record<string, Color>} t @param {string} text @param {El[]} [right] @param {Parameters<typeof heading>[2]} [o]
 */
export function secHead(t, text, right = [], o = undefined) {
  const s = sizes();
  return h_flex().flex_none().w_full().h(s.sec).pl(s.pad).pr(s.pad - 4).gap(s.compact ? 6 : 8).items_center()
    .child(heading(t, text, o)).child(div().flex_1()).children(right);
}

/**
 * The head of a popover or a dialog, a plate of its own.
 * @param {Record<string, Color>} t @param {string} text @param {El[]} [right]
 */
export function popHead(t, text, right = []) {
  const s = sizes();
  return h_flex().flex_none().w_full().h(s.popup).pl(s.pad + 2).pr(s.pad - 2).gap(8).items_center().bg(t.chrome)
    .child(heading(t, text, { height: 17 })).child(div().flex_1()).children(right);
}

/** A table's head, over a line: give it the columns' cells (`th()`). @param {Record<string, Color>} t @param {El[]} cells */
export function tableHead(t, cells) {
  const s = sizes();
  return h_flex().flex_none().w_full().h(s.compact ? 17 : 22).px(s.pad).gap(8).items_center()
    .border_b(1).border_color(t.raised).children(cells);
}

/** A column's name. @param {Record<string, Color>} t @param {string} text */
export function th(t, text) {
  return label(text, meta(t), sizes().label - 0.5);
}

/** Keys and what they do, in one line under a list. @param {Record<string, Color>} t @param {[string, string][]} keys */
export function hints(t, keys) {
  const s = sizes();
  return h_flex().flex_none().w_full().h(s.compact ? 20 : 24).px(s.pad).gap(12).items_center().overflow_hidden()
    .border_t(1).border_color(t.border).font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim)
    .children(keys.map(([key, does]) => h_flex().flex_none().gap(5)
      .child(div().font_semibold().text_color(t.muted).child(key)).child(does)));
}

/** A framed key name: "ESC". @param {Record<string, Color>} t @param {string} text */
export function keyCap(t, text) {
  const s = sizes();
  return div().flex_none().h(s.plate).px(5).flex().items_center().border(1).border_color(t.raised)
    .font_family(monoFont()).text_size(s.compact ? 9 : 10).font_semibold().text_color(t.dim).child(text);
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
 * A state's plate: NEED and DONE filled, RUN outlined and breathing, IDLE a quiet outline; its
 * small mark says the same by shape. `text` instead of the code: a count, in a tally.
 * @param {Record<string, Color>} t @param {string} status @param {{ text?: string }} [o]
 */
export function plate(t, status, o = {}) {
  const s = sizes(), filled = status === "blocked" || status === "done";
  const idle = !filled && status !== "working";
  const line = idle ? veil(t.dim, "66") : stateColor(t, status);
  let ink = filled ? t.solid_foreground : stateColor(t, status);
  if (idle) ink = t.dim;
  return h_flex().flex_none().h(s.plate).px(s.compact ? 3 : 5).gap(s.compact ? 3 : 4).items_center()
    .border(1).border_color(line).when(filled, el => el.bg(line))
    .font_family(monoFont()).text_size(s.compact ? 9 : 10).font_semibold().text_color(ink)
    .child(lead(status, ink).when(status === "working", el => el.loop("opacity", { from: 0.38, to: 1, period: 2400 })))
    .child(o.text ?? stateCode(status));
}

/**
 * A state in a dense row: NEED and DONE as their plate, RUN and IDLE as ink alone (RUN breathes).
 * `wide` keeps the column's width when codes are stacked.
 * @param {Record<string, Color>} t
 */
export function code(t, status, wide) {
  if (status === "blocked" || status === "done") return plate(t, status);
  const s = sizes();
  return div().flex_none().font_family(monoFont()).text_size(s.compact ? 9 : 10).font_semibold()
    .when(Boolean(wide), e => e.w(s.label * 2.6).flex().justify_end())
    .text_color(stateColor(t, status)).child(stateCode(status))
    .when(status === "working", e => e.loop("opacity", { from: 0.4, to: 1, period: 2000 }));
}

/**
 * How long, in whole minutes then hours then days: "<1M", "4M", "2H". Null when it isn't known.
 * Redraw it once a minute (state-history.js's `everyMinute()`).
 * @param {number | null} ms @param {number} height the digits' @param {Color} color
 */
export function duration(ms, height, color) {
  const d = splitDuration(ms);
  if (!d) return null;
  const small = (/** @type {string} */ text) => div().flex_none().font_family(monoFont()).text_size(9).line_height("9px").font_medium().child(text);
  return h_flex().flex_none().gap(2).items_end().text_color(color)
    .when(d.under, el => el.child(small("<"))).child(seg7(String(d.count).padStart(2, " "), height, color)).child(small(d.unit));
}

/**
 * A square switch, lit in the accent when on.
 * @param {Record<string, Color>} t
 */
export function toggle(t, on) {
  return div().flex_none().relative().w(30).h(15).border(1)
    .border_color(on ? t.accent : t.dim).when(Boolean(on), el => el.bg(veil(t.accent, "38")))
    .child(div().absolute().top(2).left(on ? 16 : 2).w(10).h(9).bg(on ? t.accent : t.dim));
}

/** The well a segmented control's choices sit in. @param {Record<string, Color>} t @param {El[]} choices */
export function segments(t, choices) {
  return h_flex().flex_none().p(2).items_center().bg(t.background).children(choices);
}

/**
 * One choice of a segmented control (`segments()`): an upper-case label, raised over an accent
 * line when selected. The caller adds its id and click.
 * @param {Record<string, Color>} t
 */
export function segment(t, text, selected, height = undefined) {
  const s = sizes();
  return h_flex().flex_none().relative().h(height ?? s.seg).px(s.compact ? 5 : 8).items_center()
    .when(Boolean(selected), el => el.bg(t.raised).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
    .text_size(s.label).font_semibold().text_color(selected ? t.foreground : t.muted)
    .hover(st => st.text_color(t.foreground)).cursor_pointer().child(String(text).toUpperCase());
}

/**
 * A small button, outlined; `primary`: filled with the accent. The caller adds its id and click.
 * @param {Record<string, Color>} t @param {string} text @param {{ primary?: boolean }} [o]
 */
export function button(t, text, o = {}) {
  const s = sizes();
  const el = h_flex().flex_none().h(s.compact ? 16 : 20).px(s.compact ? 5 : 8).items_center().border(1)
    .text_size(s.label).font_semibold().cursor_pointer().child(String(text).toUpperCase());
  if (o.primary) return el.border_color(t.accent).bg(t.accent).text_color(t.accent_foreground).hover(st => st.opacity(0.88));
  return el.border_color(t.raised).text_color(t.muted).hover(st => st.border_color(t.dim).text_color(t.foreground));
}

/**
 * A bare icon button: the icon in `dim`, a raised square under the pointer or while `on`. The
 * caller adds its click (and its accessibility label when it has no tooltip).
 * @param {Record<string, Color>} t @param {string} id @param {string} path an svg's @param {string} tip
 * @param {{ size?: number, icon?: number, on?: boolean }} [o]
 */
export function iconButton(t, id, path, tip, o = {}) {
  const size = o.size ?? (sizes().compact ? 18 : 22);
  return h_flex().id(id).flex_none().size(size).items_center().justify_center().cursor_pointer().tooltip(tip)
    .text_color(o.on ? t.accent : t.dim).when(Boolean(o.on), el => el.bg(t.raised))
    .hover(st => st.bg(t.raised).text_color(t.foreground))
    .child(svg(path).size(o.icon ?? Math.min(14, size - 6)).flex_none());
}

/**
 * The frame of a text field, its line in the accent while it holds the keyboard. The caller adds
 * its id and its Input.
 * @param {Record<string, Color>} t @param {boolean} [focused]
 */
export function field(t, focused = false) {
  const s = sizes();
  return h_flex().flex_none().h(s.row).px(8).gap(8).items_center().bg(t.background)
    .border(1).border_color(focused ? t.accent : t.input).cursor_text();
}

/**
 * The 2-px accent bar on the left of the selected row.
 * @param {Color} color
 */
export function rail(color) {
  return div().absolute().left(0).top(0).bottom(0).w(2).bg(color);
}

/**
 * How a glyph sits in its box. `active`: a filled plate, an agent that works, is done or has the
 * keyboard; `rest`: a quiet plate, an idle agent or a sub-agent; `need`: on a plate already filled
 * with `blocked`; `plain`: no plate, a shell or any other program; `bare`: no plate either, the
 * agent's logo in its state's ink (the Spaces block, whose node carries the state).
 * @typedef {"active" | "rest" | "need" | "plain" | "bare"} GlyphVariant
 */

/**
 * A variant's plate (null: none) and ink. @param {Record<string, Color>} t
 * @param {GlyphVariant} variant @param {string | null} [status] the state, for `bare`
 * @returns {{ plate: Color | null, ink: Color }}
 */
export function glyphColors(t, variant, status = null) {
  if (variant === "active") return { plate: t.solid, ink: t.solid_foreground };
  if (variant === "rest") return { plate: t.raised, ink: t.foreground };
  if (variant === "need") return { plate: t.solid_foreground, ink: t.blocked };
  if (variant === "bare") return { plate: null, ink: status === "idle" || !status ? t.muted : stateColor(t, status) };
  return { plate: null, ink: t.dim };
}

/** The variant of an agent's logo outside the Spaces block. @param {string | null | undefined} status @param {{ focused?: boolean, onNeed?: boolean }} [o] `onNeed`: it sits on a plate filled with `blocked` */
export function agentVariant(status, o = {}) {
  if (o.onNeed) return /** @type {GlyphVariant} */ ("need");
  return /** @type {GlyphVariant} */ (o.focused || (status && status !== "idle") ? "active" : "rest");
}

/**
 * A letter, a number or `$` in a square box; for a program or an agent use pane-glyph.js's
 * `paneGlyph()`, which draws its logo. `ink` replaces the variant's.
 * @param {Record<string, Color>} t @param {string} text @param {number} size
 * @param {{ variant?: GlyphVariant, status?: string | null, ink?: Color }} [o]
 */
export function glyph(t, text, size, o = {}) {
  const { plate, ink } = glyphColors(t, o.variant ?? "plain", o.status);
  return div().flex_none().size(size).flex().items_center().justify_center().when(plate !== null, el => el.bg(plate))
    .font_family(monoFont()).text_size(Math.max(8, Math.round(size * (text.length > 1 ? 0.52 : 0.68)))).font_bold()
    .text_color(o.ink ?? ink).child(text);
}

/**
 * A space's own mark, an emoji or an icon in its color, in a square slot of `size`; empty without one.
 * @param {number} size @param {{ color: Color, emoji?: string | null, icon?: string | null }} o
 */
export function spaceMark(size, o) {
  const slot = div().flex_none().size(size).flex().items_center().justify_center();
  if (o.emoji) return slot.text_size(size - 3).line_height(`${size}px`).child(o.emoji);
  return o.icon ? slot.child(svg(o.icon).size(size - 2).flex_none().text_color(o.color)) : slot;
}

/**
 * The box that opens a space's row, on its bus (`s.wire.badge`): its number under a strip of its
 * color, filled with the accent for the space in front. With `space_marks: letter`, its own mark
 * or its initial takes the number's place, tinted with its color: give `letter`, `icon` or `emoji`.
 * @param {Record<string, Color>} t @param {ReturnType<typeof sizes>} s
 * @param {{ color: Color, on?: boolean, number?: string, letter?: string, icon?: string | null, emoji?: string | null }} o
 */
export function spaceBadge(t, s, o) {
  const { w, h } = s.wire.badge;
  const own = Boolean(o.letter || o.icon || o.emoji);
  let ground = own ? mix(t.chrome, o.color, 0.22) : mix(t.chrome, flat(t.raised, t.chrome), 1);
  let ink = own ? o.color : t.foreground;
  if (o.on) { ground = t.accent; ink = t.accent_foreground; }
  const box = h_flex().relative().flex_none().w(w).h(h).pl(3).items_center().justify_center().bg(ground)
    .font_family(monoFont()).text_size(s.mono).font_semibold().text_color(ink)
    .child(div().absolute().left(0).top(0).w(3).h(h).bg(o.color));
  if (o.emoji || o.icon) return box.child(spaceMark(h - 3, { color: ink, emoji: o.emoji, icon: o.icon }));
  return box.child(o.letter ?? o.number ?? "");
}
