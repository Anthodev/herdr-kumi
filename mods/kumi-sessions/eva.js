// kumi: source for the synced EVA helpers. Edit here, then run scripts/sync-eva.sh.
// The one module a mod imports for the Console look: the sizes, the titles, plates and controls
// below, the shapes of draw.js, and the color helpers.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layoutOptions, openOverlay, settings, shared } from "herdr";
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
// `wire`: a Spaces row's wiring (draw.js), measured from the right of its tab's number cell (`cell`);
// `gap`: above each tab; `head`: the box of a space's own number; `badge`: that number elsewhere.
// `between` two spaces of that list: `open`, one of them lists panes; `line`, neither does;
// `other`: around a machine's row.
const NORMAL = Object.freeze({
  compact: false, row: 28, row2: 17, sub: 22, sec: 26, pad: 10, indent: 18, gap: 6,
  text: 13.5, label: 11, mono: 11.5, glyph: 20, logo: 16, kpi: 30, kanji: 19, top: 40, bar: 28, head: 30,
  popup: 34, plate: 16, seg: 19, side: 268, panel: 368,
  wire: Object.freeze({ cell: 16, width: 22, bus: 8, split: 16, branch: 34, node: 9, gap: 2, head: 30, badge: Object.freeze({ w: 24, h: 18 }) }),
  between: Object.freeze({ open: 7, line: 4, other: 3 }),
});
const COMPACT = Object.freeze({
  compact: true, row: 20, row2: 13, sub: 17, sec: 20, pad: 8, indent: 14, gap: 5,
  text: 12, label: 10, mono: 10.5, glyph: 16, logo: 12, kpi: 20, kanji: 15, top: 26, bar: 22, head: 22,
  popup: 26, plate: 13, seg: 14, side: 236, panel: 300,
  wire: Object.freeze({ cell: 13, width: 17, bus: 7, split: 13, branch: 27, node: 7, gap: 2, head: 25, badge: Object.freeze({ w: 20, h: 14 }) }),
  between: Object.freeze({ open: 5, line: 3, other: 3 }),
});

/** A density's sizes. @param {unknown} density the option's value */
export const sizesOf = density => (density === "compact" ? COMPACT : NORMAL);

/** The sizes for the layout's density. */
export const sizes = () => sizesOf(layoutOptions().density);

/** The menu's own measures, shared by the menu and its popup's height. @param {ReturnType<typeof sizes>} s */
export function panelMetrics(s) {
  return s.compact ? { line: 18, gap: 3, pad: 5, panel: 22, mode: 24, foot: 28 } : { line: 23, gap: 4, pad: 8, panel: 30, mode: 32, foot: 38 };
}

/**
 * The menu's height for `panels` lines. One term per section of LayoutPanel.render(): a new section or
 * row adds one here. Updates keeps the room of its buttons and of its mode's note, which come and go.
 * @param {ReturnType<typeof sizes>} s @param {number} panels
 */
export function menuHeight(s, panels) {
  const m = panelMetrics(s), frame = 2, line = 1;
  const list = s.popup + Math.max(1, panels) * m.panel + m.pad;
  const updates = line + s.popup + m.line + m.gap + m.line + m.mode + s.row2 + m.pad;
  return frame + list + updates + line + m.foot;
}

/** The side panels that come with Kumi's layout, in panel-settings.js's BUILTIN_PANELS. */
const BUILTIN_PANELS = Object.freeze(["files", "search", "sessions", "notes", "gitlab"]);

/**
 * How many panels are checked in `kumi.panelSettings`: the lines the menu can need. One whose mod is
 * missing or off counts too, which only a read of mods/ tells: the menu draws its plate as high as
 * what it lists, and what is left under it is clear.
 * @param {unknown} raw
 */
export function checkedPanels(raw) {
  const value = /** @type {any} */ (raw);
  /** @type {Map<string, boolean>} */
  const on = new Map(BUILTIN_PANELS.map(id => [id, true]));
  const seen = new Set();
  for (const item of value?.v === 1 && Array.isArray(value.items) ? value.items : []) {
    if (typeof item?.id !== "string" || seen.has(item.id)) continue;
    if (!on.has(item.id) && !item.id.startsWith("ext-")) continue;
    seen.add(item.id);
    on.set(item.id, item.enabled !== false);
  }
  return [...on.values()].filter(Boolean).length;
}

/**
 * Opens the menu (kumi-side's popup: panels, updates, the way to the settings) under the top bar.
 * Here so any kumi mod can open it: the sidebar's button, and the tab bar's when the sidebar is
 * hidden (a `kumi-side.*` command reaches shown copies only).
 */
export function openLayoutPanel() {
  const s = sizes();
  openOverlay({ mod: "kumi-side", kind: "popup", frame: "none", width: s.compact ? 308 : 340,
    height: menuHeight(s, checkedPanels(shared("kumi.panelSettings"))), at: { x: 6, y: s.top + 4 }, props: { menu: "layout" } });
}

/**
 * The settings window's size: the density's, or what Herdr's window leaves (its page scrolls).
 * @param {ReturnType<typeof sizes>} s @param {{ width: number, height: number } | undefined} view Herdr's window, in the mods' pixels
 */
export function settingsSize(s, view) {
  const margin = 16, { width, height } = s.compact ? { width: 500, height: 568 } : { width: 572, height: 742 };
  /** @param {number} want @param {number | undefined} room */
  const within = (want, room) => (room !== undefined && room > margin ? Math.min(want, Math.floor(room - margin)) : want);
  return { width: within(width, view?.width), height: within(height, view?.height) };
}

/**
 * Opens the settings window (kumi-side's), or brings the open one to a tab: the key keeps its place.
 * Here so any kumi mod can open it. `ask`: a feature of the Mods tab (mod-switches.js) to show, with
 * its question. `density`: the one being switched to, before the layout says it.
 * @param {{ tab?: string, ask?: string | null, density?: unknown }} [o]
 */
export function openSettingsWindow(o = {}) {
  const s = o.density === undefined ? sizes() : sizesOf(o.density);
  const room = globalThis.window?.viewport_size?.();
  const view = room && { width: Number(unzoom(room.width)), height: Number(unzoom(room.height)) };
  return openOverlay({ mod: "kumi-side", kind: "window", key: "kumi-settings", frame: "none", ...settingsSize(s, view),
    props: { settings: o.tab ?? "appearance", ask: o.ask ?? null } });
}

/**
 * Opens the update dialog (kumi-side's): what kumi-tabs' updater found, from shared `kumi.update`
 * (release notes, conflicts with your edits, new keys, commands for a dev checkout). Here so any
 * kumi mod can open it: the menu's Updates section, and kumi-tabs' `update-notes`.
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
 * A square switch, lit in the accent when on. `dashed`: it doesn't rest on its own choice alone
 * (what it needs is off, or about to be).
 * @param {Record<string, Color>} t @param {unknown} on @param {{ dashed?: boolean }} [o]
 */
export function toggle(t, on, o = {}) {
  const dashed = Boolean(o.dashed);
  return div().flex_none().relative().w(30).h(15).border(1).when(dashed, el => el.border_dashed())
    .border_color(on ? t.accent : t.dim).when(Boolean(on) && !dashed, el => el.bg(veil(t.accent, "38")))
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
 * agent's logo in a neutral ink (the Spaces block, whose node carries the state).
 * @typedef {"active" | "rest" | "need" | "plain" | "bare"} GlyphVariant
 */

/**
 * A variant's plate (null: none) and ink. @param {Record<string, Color>} t
 * @param {GlyphVariant} variant
 * @returns {{ plate: Color | null, ink: Color }}
 */
export function glyphColors(t, variant) {
  if (variant === "active") return { plate: t.solid, ink: t.solid_foreground };
  if (variant === "rest") return { plate: t.raised, ink: t.foreground };
  if (variant === "need") return { plate: t.solid_foreground, ink: t.blocked };
  if (variant === "bare") return { plate: null, ink: t.muted };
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
 * @param {{ variant?: GlyphVariant, ink?: Color }} [o]
 */
export function glyph(t, text, size, o = {}) {
  const { plate, ink } = glyphColors(t, o.variant ?? "plain");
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
 * A space's number outside the Spaces list (`s.wire.badge`): in a box, beside a strip of its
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
