// kumi: source for the synced parts of the side panels (Files, Search, Sessions) beyond eva.js: an
// empty list's look, and key hints that fit. Edit here, then run scripts/sync-eva.sh.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { hexField, hints, kanji, mix, sizes } from "./eva.js";

/** @typedef {import("gpui-kit").Color} Color */

/**
 * An empty list: a faint field of hexagons, what is missing on a plate, and why under it. For a
 * list with nothing to show only: not while it loads, nor for an error. Over the list's box
 * (`relative()`), `width` by `height`.
 * @param {Record<string, Color>} t @param {string} title @param {string} why
 * @param {number} width @param {number} height
 */
export function emptyState(t, title, why, width, height) {
  const s = sizes(), word = kanji(title, t.accent, s.kanji);
  const most = Math.max(120, width - 6 * s.pad);
  return div().absolute().left(0).top(0).size_full().overflow_hidden()
    .when(height > 120, el => el.child(div().absolute().left(0).top(0).child(hexField(mix(t.chrome, t.accent, 0.6), width, height, s.compact ? 40 : 52))))
    .child(v_flex().absolute().left(0).right(0).top(Math.max(s.pad, Math.round(height * 0.3))).items_center()
      .child(v_flex().max_w(most).px(s.pad + 4).py(s.pad).gap(s.gap).items_center().bg(t.raised)
        .child(h_flex().gap(s.compact ? 6 : 8).items_center().children(word ? [word] : [])
          .child(div().min_w(0).text_center().text_size(word ? s.label : s.label + 1).font_semibold()
            .text_color(word ? t.foreground : t.accent).child(title.toUpperCase())))
        .when(why !== "", el => el.child(div().text_center().text_size(s.text - 1.5).text_color(t.muted).child(why)))));
}

/**
 * The key hints that fit `width` whole, in order; the others are in the line's tooltip.
 * @param {Record<string, Color>} t @param {[string, string][]} keys @param {number} width
 */
export function keyHints(t, keys, width) {
  const s = sizes(), advance = (s.mono - 0.5) * 0.63;
  let room = width - 2 * s.pad + 12, fit = 0;
  for (const [key, does] of keys) {
    room -= (key.length + does.length) * advance + 5 + 12;
    if (room < 0) break;
    fit++;
  }
  const line = hints(t, keys.slice(0, Math.max(1, fit))).id("panel-hints");
  return fit < keys.length ? line.tooltip(keys.map(([key, does]) => `${key} ${does}`).join(" · ")) : line;
}
