// kumi: the settings window's Mods page: a row per feature that can be switched off, where it sits in
// Kumi's window, and the question a switch asks under its row when it touches another mod. The choices
// go to shared `kumi.mods`; Files', Sessions' and Notes' are their checkbox in the Panels dialog
// (`kumi.panelSettings`). kumi-tabs and the mods themselves act on them.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { setShared, shared, window } from "herdr";
import { button, keyCap, label, meta, monoFont, rail, toggle } from "./eva.js";
import { formatShortcut } from "./menus.js";
import { MOD_SWITCHES_KEY, featureOf, modSwitches } from "./mod-switches.js";
import { CORE_MODS, MOD_GROUPS, modCount, modQuestion, modRow, withAllOn, withTurns } from "./mods-list.js";
import { PANEL_SETTINGS_KEY } from "./panel-settings.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("./settings-parts.js").Draw} Draw */
/** @typedef {import("./mods-list.js").Choices} Choices */
/** @typedef {import("./mods-list.js").ModText} ModText */

const LINK = "mods/kumi-side/icons/lucide/link.svg";
const PLAN_WIDTH = 34;
/** Where each sits in Kumi's window, drawn in 34 by 22. @type {Record<string, [number, number, number, number]>} */
const ZONES = { panel: [24, 5, 9, 13], agents: [1, 12, 8, 6], quota: [15, 19, 9, 2], stats: [25, 19, 8, 2], editor: [17, 5, 7, 13], preview: [10, 5, 14, 13],
  links: [12, 11, 8, 2], palette: [11, 3, 12, 6], dialog: [9, 6, 16, 11], float: [14, 7, 13, 9], menu: [16, 8, 6, 8], toast: [25, 13, 8, 5] };

/** Kumi's window in small, a mod's zone filled, or dashed while it is off. @param {string} at @param {Color} ink @param {boolean} on */
function plan(at, ink, on) {
  const [x, y, w, h] = ZONES[at];
  // Inside the frame's own border.
  const part = (/** @type {number} */ left, /** @type {number} */ top) => div().absolute().left(left - 1).top(top - 1);
  const zone = part(x, y).w(w).h(h);
  return div().relative().flex_none().w(PLAN_WIDTH).h(22).border(1).border_color(ink)
    .child(part(1, 4).w(32).h(1).bg(ink).opacity(0.3)).child(part(1, 18).w(32).h(1).bg(ink).opacity(0.3)).child(part(9, 5).w(1).h(13).bg(ink).opacity(0.3))
    .child(on ? zone.bg(ink) : zone.border(1).border_dashed().border_color(ink));
}

/** The two shared values, as they are now. @returns {Choices} */
export const choicesNow = () => ({ mods: shared(MOD_SWITCHES_KEY), panels: shared(PANEL_SETTINGS_KEY) });

/** @param {Choices} next */
function save(next) {
  const now = choicesNow();
  if (next.mods !== now.mods) setShared(MOD_SWITCHES_KEY, next.mods);
  if (next.panels !== now.panels) setShared(PANEL_SETTINGS_KEY, next.panels);
}

export class Mods {
  /** @param {string | null} asked a feature to show first, with its question if it has one */
  constructor(asked) {
    this.asked = featureOf(asked) ? asked : null;
    /** The row under the pointer: it names its folders. @type {string | null} */
    this.hovered = null;
  }

  /** The place of the asked row among the page's children, -1 without one. */
  askedIndex() {
    const ids = MOD_GROUPS.flatMap(({ mods }) => [null, ...mods.map(({ id }) => id)]);
    return this.asked === null ? -1 : ids.indexOf(this.asked);
  }

  /** @param {string} id @param {(i: number) => void} reveal */
  click(id, reveal, cx) {
    const again = this.asked === id && modQuestion(id, choicesNow()) !== null;
    this.asked = null;
    if (!again) {
      const choices = choicesNow();
      if (modQuestion(id, choices)) {
        this.asked = id;
        reveal(this.askedIndex());
      } else save(withTurns(choices, [[id, modSwitches(choices.mods, choices.panels).isOff(id)]]));
    }
    cx.notify();
  }

  /** @param {[string, boolean][]} turns */
  answer(turns, cx) {
    this.asked = null;
    save(withTurns(choicesNow(), turns));
    cx.notify();
  }

  /** Closes the question; false when none was open. */
  cancel(cx) {
    if (this.asked === null) return false;
    const open = modQuestion(this.asked, choicesNow()) !== null;
    this.asked = null;
    cx.notify();
    return open;
  }

  /** The line over the list, which doesn't scroll with it. @param {Draw} v */
  bar(v) {
    const { t, s, m } = v, { on, total, chosen } = modCount(choicesNow());
    return h_flex().flex_none().w_full().h(m.bar).px(m.px).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().font_family(monoFont()).text_size(s.mono).text_color(t.foreground).child(`${on}/${total}`))
      .child(div().text_size(s.text).text_color(t.muted).child("on")).child(div().flex_1())
      .child(chosen ? button(t, "Turn all on").id("mods-all").on_click((_e, cx) => { this.asked = null; save(withAllOn(choicesNow())); cx.notify(); })
        : div().text_size(s.text).text_color(t.dim).child("Changes apply at once"));
  }

  /** @param {Draw} v @param {(i: number) => void} reveal @returns {import("gpui-kit").NativeElement[]} */
  rows(v, reveal) {
    const { t, s, m } = v, choices = choicesNow();
    const question = this.asked === null ? null : modQuestion(this.asked, choices);
    const mac = window()?.platform === "macos";
    const shown = { ...v, choices, question, reveal, mac };
    const rows = MOD_GROUPS.flatMap(({ title, mods }) => [
      h_flex().flex_none().w_full().px(m.px).pt(s.compact ? 5 : 8).pb(s.compact ? 1 : 2).gap(8).items_center()
        .child(label(title, meta(t), s.label)).child(div().flex_1().h(1).bg(t.border)),
      ...mods.map(mod => this.row(shown, mod)),
    ]);
    return [...rows, div().id("mods-core").flex_none().w_full().px(m.px).pt(s.compact ? 7 : 10).pb(s.compact ? 10 : 12)
      .text_size(m.note).line_height(`${Math.round(m.note * 1.4)}px`).text_color(t.dim).tooltip(CORE_MODS.join(", "))
      .child("The sidebar, tabs, spaces, pane headers, status bar and New menu hold the layout together: always on.")];
  }

  /**
   * @param {Draw & { choices: Choices, question: ReturnType<typeof modQuestion>, reveal: (i: number) => void, mac: boolean }} v
   * @param {ModText} mod
   */
  row(v, mod) {
    const { t, s, m, question } = v, { id } = mod, asking = this.asked === id;
    // The mods an open question would turn off are marked; one that turns mods on marks none.
    const row = modRow(mod, v.choices, question && !asking ? this.asked : null);
    const line = h_flex().id(`mod-${id}`).flex_none().w_full().min_h(m.row).px(m.px).gap(s.compact ? 9 : 12).items_center().cursor_pointer()
      .when(Boolean(row.link), el => el.py(m.rowPad)).when(!asking, el => el.hover(st => st.bg(t.hover)))
      .accessibility_label(`${row.name}: ${row.on ? "on" : "off"}`)
      .on_hover((over, cx) => this.hover(id, over, cx)).on_click((_e, cx) => this.click(id, v.reveal, cx))
      .child(plan(mod.at, row.on ? t.muted : t.dim, row.on && !row.goes)).child(this.text(v, mod, row, asking))
      .when(this.hovered === id, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 1).text_color(t.dim).child(row.folders)))
      .child(toggle(t, row.on, { dashed: row.goes || row.waits }).when(row.waits, el => el.opacity(0.55)));
    return v_flex().relative().flex_none().w_full().when(asking, el => el.bg(t.selected).child(rail(t.accent)))
      .child(line).when(asking && question !== null, el => el.child(this.question(v, question)));
  }

  /** @param {Draw & { mac: boolean }} v @param {ModText} mod @param {ReturnType<typeof modRow>} row @param {boolean} asking */
  text(v, mod, row, asking) {
    const { t, s, m } = v, quiet = asking ? t.muted : t.dim;
    const name = div().flex_none().text_size(s.text).font_medium().text_color(row.on && !row.goes ? t.foreground : t.muted)
      .when(row.goes, el => el.line_through()).child(row.name);
    const small = (/** @type {Color} */ color) => div().min_w(0).text_size(m.note).line_height(`${Math.round(m.note * 1.25)}px`).text_color(color);
    let link = quiet;
    if (row.lacks && !asking) link = meta(t);
    return v_flex().flex_1().min_w(0).gap(s.compact ? 0 : 2)
      .child(h_flex().gap(7).items_center().child(name).when(Boolean(mod.keys), el => el.child(keyCap(t, formatShortcut(mod.keys, v.mac)))))
      .child(small(row.goes ? meta(t) : quiet).child(row.text))
      .when(Boolean(row.link), el => el.child(h_flex().gap(5).items_center().text_color(link).child(svg(LINK).size(10).flex_none()).child(small(link).child(row.link))));
  }

  /** @param {Draw} v @param {NonNullable<ReturnType<typeof modQuestion>>} q */
  question(v, q) {
    const { t, s, m } = v, wide = Math.round(s.text * 1.4);
    const run = (/** @type {string} */ text) => div().flex_none().child(text);
    // Text has one weight per element: the names go on a line of their own when the sentence is long.
    const sentence = h_flex().flex_wrap().w_full().text_size(s.text).line_height(`${wide}px`).text_color(t.foreground)
      .child(run(q.text.trimEnd()).mr(4)).child(div().min_w(0).font_semibold().child(`${q.strong}${q.end === "." ? "." : ""}`))
      .when(q.end !== ".", el => el.child(run(q.end)));
    const answers = q.answers.map((a, i) => button(t, a.text, { primary: i === 0 }).id(`ask-${a.id}`).on_click((_e, cx) => this.answer(a.turns, cx)));
    return h_flex().id("mods-question").flex_none().w_full().flex_wrap().pl(m.px + PLAN_WIDTH + (s.compact ? 9 : 12)).pr(m.px).pt(s.compact ? 1 : 2).pb(s.compact ? 8 : 11).gap(8).items_center()
      .child(v_flex().flex_1().min_w(s.compact ? 200 : 240).gap(2).child(sentence)
        .when(Boolean(q.note), el => el.child(div().text_size(m.note).line_height(`${Math.round(m.note * 1.4)}px`).text_color(t.muted).child(q.note))))
      .child(h_flex().flex_none().gap(4).children([...answers, button(t, "Cancel").id("ask-no").on_click((_e, cx) => { this.cancel(cx); })]));
  }

  /** @param {string} id @param {boolean} over */
  hover(id, over, cx) {
    const next = over ? id : null;
    // The row left says so after the one entered.
    if (this.hovered === next || (!over && this.hovered !== id)) return;
    this.hovered = next;
    cx.notify();
  }
}
