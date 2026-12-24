// The due's popup, Kumi's own: three days at hand, a month, and a time that can stay empty. Herdr's
// calendar has no time and a look of its own.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, Popup } from "gpui-base";
import { addDays, addMonths, dayLong, dayOf, monthGrid, monthName, nextMonday } from "./due.js";
import { ICON } from "./rows.js";
import { iconButton, label, meta, monoFont, sizes, veil } from "./eva.js";

/** @typedef {import("./rows.js").Theme} Theme @typedef {import("./main.js").default} Notes */

const WIDTH = 254;

/** Hangs from the due's button, under it or over it. @param {Notes} v @param {Theme} t */
export function dueAnchor(v, t) {
  const up = v.cal.up;
  return Popup.new("due-popup", div()).absolute().left(0).size(1).when(up, el => el.top(-4)).when(!up, el => el.bottom(-4)).anchor(up ? "bottom_left" : "top_left").content(popup(v, t));
}

/** @param {Theme} t @param {Notes} v @param {string} name @param {string} day */
function preset(t, v, name, day) {
  const z = sizes();
  return h_flex().id(`preset-${name}`).flex_none().h(z.compact ? 18 : 22).px(8).items_center().cursor_pointer().text_size(z.label).font_semibold().text_color(t.muted)
    .hover(s => s.bg(t.raised).text_color(t.foreground)).tooltip(dayLong(day)).on_click((_e, cx) => v.pickDay(day, cx)).child(name.toUpperCase());
}

/** @param {Notes} v @param {Theme} t @param {string} day */
function cell(v, t, day) {
  const z = sizes(), { cal } = v, chosen = v.item(cal.id)?.due?.slice(0, 10) === day, today = dayOf(v.now) === day;
  let ink = t.muted;
  if (today || chosen) ink = t.foreground;
  else if (day.slice(0, 7) !== cal.day.slice(0, 7)) ink = veil(t.dim, "a6");
  return h_flex().id(`day-${day}`).relative().flex_1().h(z.compact ? 20 : 24).items_center().justify_center().cursor_pointer().font_family(monoFont()).text_size(z.mono).text_color(ink)
    .when(today, el => el.font_bold()).when(chosen, el => el.bg(t.raised).child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
    .hover(s => s.bg(t.selected).text_color(t.foreground)).on_click((_e, cx) => v.pickDay(day, cx))
    .when(cal.day === day && !v.inTime, el => el.child(div().absolute().inset_0().border(1).border_color(t.accent)))
    .child(String(Number(day.slice(8))));
}

/** @param {Notes} v @param {Theme} t */
function time(v, t) {
  const z = sizes(), { cal } = v;
  let line = t.input;
  if (cal.wrong) line = t.blocked;
  else if (v.inTime) line = t.accent;
  return h_flex().id("due-time").h(z.compact ? 28 : 34).mt(4).px(12).gap(8).items_center().border_t(1).border_color(t.raised).cursor_text()
    .on_click(() => cal.time.focus())
    .child(label("Time", t.muted, z.label - 1))
    .child(h_flex().w(66).h(z.compact ? 18 : 22).px(6).items_center().bg(t.background).border(1).border_color(line)
      .child(Input.new(cal.time).w_full().h_full().font_family(monoFont()).text_size(z.mono + 0.5).text_color(t.foreground)))
    .child(div().text_size(z.text - 1.5).text_color(cal.wrong ? t.blocked : t.dim).child(cal.wrong ? "Not a time" : "Optional"));
}

/** @param {Notes} v @param {Theme} t */
function popup(v, t) {
  const z = sizes(), { cal } = v, today = dayOf(v.now), days = monthGrid(cal.day);
  const turn = (/** @type {number} */ by, /** @type {string} */ name, /** @type {string} */ tip) => iconButton(t, `month-${name}`, ICON(`chevron-${name}`), tip)
    .on_click((_e, cx) => { cal.day = addMonths(cal.day, by); cx.notify(); });
  return v_flex().id("due-calendar").w(WIDTH).bg(t.popover).border(1).border_color(t.raised).shadow_lg().text_color(t.foreground).cursor_default()
    .track_focus(v.calHandle)
    .on_mouse_down("left", (_e, cx) => { v.pressed = true; cx.stop_propagation(); })
    .on_mouse_down_out((_e, cx) => { if (v.cal) v.closeCal(true, cx); })
    .child(v_flex().px(6).pt(6)
      .child(h_flex().justify_between().mb(4).child(preset(t, v, "Today", today)).child(preset(t, v, "Tomorrow", addDays(today, 1))).child(preset(t, v, "Next week", nextMonday(v.now))))
      .child(h_flex().h(z.row).items_center().child(turn(-1, "left", "Previous month"))
        .child(div().flex_1().flex().justify_center().child(label(monthName(cal.day), t.foreground, z.label))).child(turn(1, "right", "Next month")))
      .child(h_flex().h(z.compact ? 16 : 20).items_center().children(["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(name =>
        div().flex_1().flex().justify_center().text_size(z.label - 1).text_color(meta(t)).child(name))))
      .children(Array.from({ length: 6 }, (_, week) => h_flex().children(days.slice(week * 7, week * 7 + 7).map(day => cell(v, t, day))))))
    .child(time(v, t));
}
