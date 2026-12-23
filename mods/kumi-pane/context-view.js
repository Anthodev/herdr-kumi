// kumi: from Herdr Roundup's context-view.js 0.12.0 (Apache-2.0). Quotas stay in the status bar.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { CRITICAL, share, severity, usedText, tokens } from "./context/text.js";
import { cardModel } from "./context/card.js";
import { gauge, kanji, label, monoFont, popHead, seg7, sizes } from "./eva.js";

export function barColor(t, sev) {
  if (sev === "critical") return t.blocked; // kumi: if, not nested ternaries
  return sev === "tight" ? t.working : t.accent;
}

// The share of a window the bar shows, or null: a reading with a window (a percent alone draws no
// bar). 0 is a share.
function windowShare(reading) {
  if (!reading || !(Number.isFinite(reading.window) && reading.window > 0)) return null;
  const p = share(reading);
  return Number.isFinite(p) ? p : null;
}

// kumi: a percent in seven segments, with what the digits can't say beside them: "<", "~", "%".
function percent(p, rounded, height, color) {
  const small = (/** @type {string} */ text) => div().flex_none().font_family(monoFont()).text_size(9).line_height("9px").font_medium().child(text);
  const before = `${rounded ? "~" : ""}${p > 0 && p < 1 ? "<" : ""}`;
  return h_flex().flex_none().gap(2).items_end().text_color(color).when(Boolean(before), (e) => e.child(small(before)))
    .child(seg7(String(p > 0 && p < 1 ? 1 : Math.round(p)).padStart(2, " "), height, color)).child(small("%"));
}

// The context's part of the header, as its children, or null: nothing of the context to show.
// kumi: a graduated gauge with its limit mark, in the accent on the focused pane only.
function contextPart(t, reading, tier, { focused, need }) {
  const p = windowShare(reading);
  const s = sizes(), words = usedText(reading), ink = focused || need ? t.foreground : t.muted;
  const count = (text) => div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(focused || need ? t.muted : t.dim).child(text);
  if (p === null) return Number.isFinite(reading?.used) ? [count(tokens(reading.used))] : null;
  const sev = severity(p);
  const kids = [];
  if (tier !== "percent") {
    let color = t.muted;
    if (focused) color = need ? t.foreground : t.accent;
    if (sev === "tight") color = t.working;
    let width = s.compact ? 56 : 60;
    if (tier === "wide") width = s.compact ? 84 : 110;
    kids.push(gauge(t, p, { width, height: s.compact ? 12 : 16, limit: CRITICAL, color, pointer: ink }));
  } else if (sev !== "ok") kids.push(svg("mods/kumi-pane/alert.svg").size(10).flex_none().text_color(barColor(t, sev)));
  kids.push(percent(p, reading.windowRounded, s.compact ? 11 : 14, sev === "ok" ? ink : t.foreground));
  // No tokens beside a share without them (pi's footer): gauge and percent only.
  if ((tier === "full" || tier === "wide") && words) kids.push(count(words));
  return kids;
}
// `covered`: an overlay the card would draw above is open (the card's layer is above popups).
// `head`: { pic, name } for the card's top line, as the header shows them.
// `tier`: context/text.js headerTier()'s word for the header's width.
export function meter(t, { pane, reading, tier, agent, hint = null, covered = false, head = null, focused = false, need = false }) {
  if (tier === "none") return null;
  const ctx = contextPart(t, reading, tier, { focused, need });
  if (!ctx) return null;
  const s = sizes(), ink = focused || need ? t.foreground : t.muted;
  const size = s.compact ? 11 : 14, word = tier === "wide" ? kanji("Context", ink, size) : null;
  const el = h_flex().id(`ph-ctx-${pane}`).flex_none().h_full().gap(7).items_center()
    .children([word].filter(Boolean)).when(tier !== "percent", (e) => e.child(label("Ctx", ink, s.label))).children(ctx);
  return HoverCard.new(`ph-ctx-card-${pane}`).anchor("top_right").open_delay(400).close_delay(150).trigger(el)
    .content(covered ? div() : card(t, cardModel(reading, { agent, hint }), windowShare(reading), head));
}

export const CARD_W = 276;
const LABEL_W = 84, VALUE_W = 50, PAD_X = 12;
const row = (t, id, r, valueColor, mark = null) => h_flex().id(id).h(sizes().sub).gap(8).items_center()
  .child(div().flex_none().w(LABEL_W).child(label(r.label, t.muted, sizes().label - 0.5)))
  .child(h_flex().gap(3).items_center().when(Boolean(r.extra), (e) => e.flex_none().w(VALUE_W)).when(!r.extra, (e) => e.flex_1().min_w(0))
    .when(Boolean(mark), (e) => e.child(mark))
    .child(div().when(!r.extra, (e) => e.flex_1().truncate()).font_semibold().text_color(valueColor).child(r.value)))
  .when(Boolean(r.extra), (e) => e.child(div().flex_1().truncate().text_color(t.dim).child(r.extra)));

// kumi: a popover as the others: an accent edge, its head plate, then the figures over a gauge.
function card(t, model, used, head) {
  const s = sizes();
  const name = div().min_w(0).truncate().text_size(s.mono).text_color(t.muted).child(head?.name ?? "");
  const box = v_flex().id("ph-ctx-card").mt(4).w(CARD_W).border_t(2).border_color(t.accent).bg(t.popover).shadow_lg().text_size(12)
    .child(popHead(t, "Context", [name, head?.pic].filter(Boolean)));
  if (!model) return box;
  const { big, rows, notes } = model;
  const pct = h_flex().id("ph-ctx-pct").ml_auto().pl(14).gap(4).items_center().flex_none().font_family(monoFont()).text_size(s.text).font_semibold().text_color(t.foreground);
  if (big.sev !== "ok") pct.child(svg("mods/kumi-pane/alert.svg").size(11).flex_none().text_color(barColor(t, big.sev)));
  pct.child(big.percent);
  const body = v_flex().px(PAD_X).py(10);
  body.child(h_flex().id("ph-ctx-big").items_baseline().gap(5).mb(6)
    .child(div().flex_none().font_family(monoFont()).text_size(s.kpi * 0.7).font_semibold().text_color(t.foreground).child(big.used))
    .child(div().flex_none().text_color(t.muted).child(big.of))
    .when(Boolean(big.percent), (e) => e.child(pct)));
  if (used !== null) body.child(div().mb(6).child(gauge(t, used, { width: CARD_W - 2 * PAD_X, height: 18, limit: CRITICAL, color: barColor(t, severity(used)) })));
  body.children(rows.map((r, i) => row(t, `ph-ctx-row-${i}`, r, r.kind === "warn" ? t.working : t.foreground)));
  if (notes.length) body.child(v_flex().id("ph-ctx-notes").mt(5).gap(3).text_size(11).text_color(t.dim)
    .children(notes.map((n, i) => div().id(`ph-ctx-note-${i}`).child(n))));
  box.child(body);
  return box;
}
