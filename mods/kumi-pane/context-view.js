// kumi: from Herdr Roundup's context-view.js 0.12.0 (Apache-2.0). Quotas stay in the status bar.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { share, percentText, severity, usedText, tokens } from "./context/text.js";
import { cardModel } from "./context/card.js";
import { heading, label, monoFont, sizes, veil } from "./eva.js";


export const BAR_W = 44;
export const BAR_H = 2;
export const PILL_H = 20;
export const PCT_MIN_W = 26;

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

// The context's part of the pill, as its children, or null: nothing of the context to show.
function contextPart(t, reading, tier) {
  const p = windowShare(reading);
  const mono = monoFont();
  if (p === null) return Number.isFinite(reading?.used) ? [div().flex_none().font_family(mono).text_color(t.muted).child(tokens(reading.used))] : null;
  const sev = severity(p);
  const color = barColor(t, sev);
  const loud = sev !== "ok";
  const kids = [];
  if (tier !== "percent") {
    const fill = Math.max(1, Math.round((BAR_W * Math.min(p, 100)) / 100));
    const ticks = [0, 1, 2, 3, 4].map((k) => div().absolute().bottom(0).left(Math.min(BAR_W - 1, Math.round(k * BAR_W / 4))).w(1).h(3).bg(t.dim));
    kids.push(div().relative().flex_none().w(BAR_W).h(7)
      .child(div().absolute().top(0).left(0).w(BAR_W).h(BAR_H).bg(veil(color, "40")))
      .child(div().absolute().top(0).left(0).w(fill).h(BAR_H).bg(color))
      .children(ticks));
  }
  // The number with its mark keeps a least width, so 9 % → 10 % doesn't move the tokens.
  const num = h_flex().flex_none().min_w(PCT_MIN_W).gap(3).items_center().font_family(mono);
  if (loud) num.child(svg("mods/kumi-pane/alert.svg").size(10).flex_none().text_color(color));
  num.child(div().flex_none().text_color(loud ? t.foreground : t.muted).when(loud, (e) => e.font_medium())
    .child(`${reading.windowRounded ? "~" : ""}${percentText(p)}`));
  kids.push(num);
  // No tokens beside a share without them (pi's footer): bar and percent only.
  const words = usedText(reading);
  if (tier === "full" && words) kids.push(div().flex_none().font_family(mono).text_color(t.dim).child(words));
  return kids;
}
// `covered`: an overlay the card would draw above is open (the card's layer is above popups).
// `head`: { pic, name } for the card's top line, as the header shows them.
// `tier`: context/text.js headerTier()'s word for the header's width.
export function meter(t, { pane, reading, tier, agent, hint = null, covered = false, head = null }) {
  if (tier === "none") return null;
  const ctx = contextPart(t, reading, tier);
  if (!ctx) return null;
  const s = sizes();
  const el = h_flex().id(`ph-ctx-${pane}`).flex_none().h(Math.min(PILL_H, s.head - 6)).px(5).gap(6).items_center()
    .border_1().border_color(veil(t.raised, "00")).text_size(s.mono).hover((h) => h.border_color(t.raised))
    .child(label("Ctx", t.muted, s.label)).children(ctx);
  return HoverCard.new(`ph-ctx-card-${pane}`).anchor("top_right").open_delay(400).close_delay(150).trigger(el)
    .content(covered ? div() : card(t, cardModel(reading, { agent, hint }), head));
}

export const CARD_W = 260;
const LABEL_W = 84, VALUE_W = 50, PAD_X = 11;
const row = (t, id, r, valueColor, mark = null) => h_flex().id(id).h(20).gap(8).items_center()
  .child(div().flex_none().w(LABEL_W).text_color(t.muted).child(r.label))
  .child(h_flex().gap(3).items_center().when(Boolean(r.extra), (e) => e.flex_none().w(VALUE_W)).when(!r.extra, (e) => e.flex_1().min_w(0))
    .when(Boolean(mark), (e) => e.child(mark))
    .child(div().when(!r.extra, (e) => e.flex_1().truncate()).font_semibold().text_color(valueColor).child(r.value)))
  .when(Boolean(r.extra), (e) => e.child(div().flex_1().truncate().text_color(t.dim).child(r.extra)));

function card(t, model, head) {
  const top = h_flex().id("ph-ctx-head").gap(7).items_center().mb(6);
  if (head?.pic) top.child(head.pic);
  top.child(div().flex_none().font_semibold().text_color(t.foreground).child(head?.name ?? "Context"));
  top.child(div().flex_1()).child(heading(t, "Context", "文脈", t.muted));
  const box = v_flex().id("ph-ctx-card").mt(4).w(CARD_W).py(9).px(PAD_X).border_1().border_color(t.raised)
    .bg(t.popover).shadow_lg().text_size(12).child(top);
  if (model) {
    const { big, rows, notes } = model;
    const loud = big.sev !== "ok";
    const pct = h_flex().id("ph-ctx-pct").ml_auto().pl(14).gap(3).items_center().flex_none().font_family(monoFont()).font_semibold().text_color(t.foreground);
    if (loud) pct.child(svg("mods/kumi-pane/alert.svg").size(11).flex_none().text_color(barColor(t, big.sev)));
    pct.child(big.percent);
    box.child(h_flex().id("ph-ctx-big").items_baseline().gap(5).mb(5)
      .child(div().flex_none().font_family(monoFont()).text_size(sizes().kpi * 0.7).font_semibold().text_color(t.foreground).child(big.used))
      .child(div().flex_none().text_color(t.muted).child(big.of))
      .when(Boolean(big.percent), (e) => e.child(pct)))
      .children(rows.map((r, i) => row(t, `ph-ctx-row-${i}`, r, r.kind === "warn" ? t.working : t.foreground)));
    if (notes.length) box.child(v_flex().id("ph-ctx-notes").mt(5).gap(3).text_size(11).text_color(t.dim)
      .children(notes.map((n, i) => div().id(`ph-ctx-note-${i}`).child(n))));
  }
  return box;
}
