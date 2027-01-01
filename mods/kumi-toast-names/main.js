// How notifications look. Anything can post one with notify({ title, body,
// level, icon, action }); replace this mod to restyle them all. Click to
// run its action (e.g. go to the agent) and dismiss it.
//
// A clone of Herdr's `toast` (version 0.1.18), chosen by the layout's root `"toast"`. Changes, each
// marked "names:": while shared `names.hidden` is on, the title and body are drawn with made-up
// names (names.js), and a machine's login command is drawn with a made-up machine while Copy copies
// the real one; and on the fixed 340x72 card Herdr gives a toast mod not its own, a hover shows the
// complete drawn text (names.present), since only its first lines show.
// kumi: cloned as `kumi-toast-names` from Herdr Power Tools' `toast-names` (4201bca, Apache-2.0;
// its LICENSE and NOTICE are in this folder), so from Herdr's `toast` 0.1.18 through it: mod.json's
// `cloned_from` names the Power Tools mod. It reads shared `names.hidden`, which keeps its name.
// kumi: Console restyle (eva.js, synced from lib/): a plate at the left says the level, its Japanese
// word and its label; it is filled only for an agent that needs you (with hazard stripes) or is done.
// kumi: a cross dismisses without running the action.
// kumi: a sub-agent's "finished" toast (names.subagentDone, Pi between its pi-subagents
// included) closes unseen at once; its "needs you" and the true finish still draw.
// kumi: a structured tab target gets the tab's number, title, logo and space marker with its
// message; the hover's details hold all of it, masked, at either height.
// kumi: a notification with no card glyphs its source instead — a tool's or agent's logo, or a
// plain terminal's `$` — resolved from its action in names.js; the posted icon stands only when
// no source is known.
// kumi: for tsc and pi-lens, theme() is typed and render() drops its unused `cx`.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, shared, layoutOptions, settings, spaces, machines, panes, terminals, agents, home } from "herdr";
import { button, hazard, iconButton, kanji, label, monoFont, sizes, veil } from "./eva.js";
// kumi: the tab strip's pane glyph and session titles (synced from lib/), so the attached
// card's glyph and tab title match the strip without a runtime dependency on another mod.
import { paneGlyph } from "./pane-glyph.js";
import { SESSION_TITLES } from "./pane-label.js";
import { EMOJI, markOf, SPACE_MARKS_KEY } from "./space-mark.js";
// names: made-up names while shared `names.hidden` is on.
import * as names from "./names.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };
const WORD = { error: "Error", warning: "Warning", success: "Done", info: "Info" };
const STATE = { blocked: "Needs you", done: "Done" };
const HAZARD = 10;
// Inside the corners of the card Herdr draws around a notification.
const CARD_RADIUS = 5;

const plateWidth = (/** @type {ReturnType<typeof sizes>} */ s) => (s.compact ? 52 : 62);
const firstLine = (value) => (typeof value === "string" ? value.split("\n", 1)[0] : value);

// One drawn line: whole when the card grows (fitHeight), its first line truncated otherwise;
// the complete text stays in the hover details (names.present).
const drawnLine = (fitHeight, value) => fitHeight
  ? div().child(value)
  : div().truncate().child(firstLine(value));

export default class Toast extends View {
  // The plate at the left. An agent's state fills it, its label standing at the text's side; any
  // other level is its color's ink on a faint plate, the label under its word.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {string} level @param {"blocked" | "done" | null} status */
  plate(t, s, level, status) {
    const color = t[status ?? DOT[level] ?? "accent"];
    const box = v_flex().absolute().top(0).bottom(0).left(status === "blocked" ? HAZARD : 0).w(plateWidth(s))
      .items_center().justify_center().gap(s.compact ? 4 : 6)
      .when(status !== "blocked", (el) => el.rounded_l(CARD_RADIUS));
    if (status) {
      const word = kanji(STATE[status], t.solid_foreground, s.compact ? 17 : 22);
      return box.bg(color).child(word ?? label(status === "blocked" ? "Need" : "Done", t.solid_foreground, s.label + 2));
    }
    const text = WORD[level] ?? WORD.info, word = kanji(text, color, s.compact ? 13 : 16);
    return box.bg(veil(color, "1f")).when(word !== null, (el) => el.child(word)).child(label(text, color, word ? 9 : s.label));
  }

  // The login command, drawn, with its square Copy: copying stops the toast's own click.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>} v */
  loginRow(t, s, v) {
    return h_flex().gap(s.gap).items_center()
      .child(div().flex_1().min_w(0).truncate().tooltip(v.login.drawn).text_size(s.label + 1).text_color(t.muted).child(v.login.drawn))
      .child(button(t, this.copied ? "Copied" : "Copy").id("toast-login-copy")
        .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(v.login.command); this.copied = true; cx.notify(); }));
  }

  // Stock layouts offer color and letter; off (not offered by Kumi) and inherit also come from
  // custom layouts. A chosen mark wins in every mode, as in the Spaces sidebar; without one,
  // letter draws its tile and every other mode the color square.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>["card"]} card */
  spaceMark(t, s, card) {
    const mode = layoutOptions().space_marks;
    if (mode === "off") return null;
    const id = card.spaceId;
    const mark = markOf(shared(SPACE_MARKS_KEY), id);
    const size = s.text + 1;
    if (mark?.emoji) return div().flex_none().text_size(size).line_height(`${s.glyph}px`).child(mark.emoji);
    const color = shared("space.colors")?.[id] ?? "ansi6";
    const fill = typeof color === "string" && color.startsWith("#")
      ? /** @type {import("gpui-kit").Color} */ (color) : (t[color] ?? t.accent);
    if (mark?.icon) return svg(mark.icon).size(size).flex_none().text_color(fill);
    if (mode === "letter") {
      // As in Spaces, but card.space is already an alias when Hide Names is on.
      const avatar = EMOJI.exec(card.space)?.[0] ?? ([...card.space][0]?.toUpperCase() ?? "?");
      return h_flex().flex_none().size(s.row - 8).items_center().justify_center()
        .bg(veil(fill, settings().dark ? "2e" : "24")).border(1).border_color(veil(fill, "73"))
        .font_family(monoFont()).text_size(s.label).font_bold().text_color(fill).child(avatar);
    }
    return div().flex_none().size(7).bg(fill);
  }

  // A tab's notification: where it comes from, then its message beside the tab's logo. An agent's
  // state and its space come first, the message being its tab's title; another one names its tab.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>} v @param {"blocked" | "done" | null} status */
  attachedCard(t, s, v, status) {
    const { card } = v;
    const marker = this.spaceMark(t, s, card);
    const mono = () => div().font_family(monoFont()).text_size(s.mono).text_color(t.dim);
    return v_flex().flex_1().min_w(0).overflow_hidden().gap(s.gap)
      .child(h_flex().flex_none().w_full().min_w(0).h(s.compact ? 14 : 18).gap(s.gap + 1).items_center()
        .when(Boolean(status), (el) => el.child(label(STATE[status], t[status], s.label)))
        .when(Boolean(marker), (el) => el.child(marker))
        .child(mono().min_w(0).truncate().text_color(t.muted).child(firstLine(status ? card.space : card.title)))
        .child(mono().flex_none().child(card.number)))
      .child(h_flex().w_full().min_w(0).gap(s.gap + 2).when(v.fitHeight, (el) => el.items_start()).when(!v.fitHeight, (el) => el.items_center())
        .when(Boolean(card.program), (el) => el.child(paneGlyph(t, card.program, status ? "active" : "rest")))
        .child(drawnLine(v.fitHeight, status ? card.line : card.message).flex_1().min_w(0).font_semibold().text_size(s.text)
          .line_height(`${s.glyph}px`).text_color(t.foreground)));
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = props() ?? {};
    const s = sizes();
    // names: what is drawn; the action and the copied command stay real. The world is read
    // every time now: an attached card resolves its tab from it even when nothing is hidden.
    const hidden = shared("names.hidden") === true;
    const world = {
      spaces: spaces(), machines: hidden ? machines() : [], panes: panes(),
      terminals: terminals(), agents: agents(), home: home(), titles: shared(SESSION_TITLES) ?? {},
    };
    // kumi: not this person's completion: close the overlay without drawing anything.
    if (names.subagentDone(p, world)) {
      if (p.overlay) closeOverlay(p.overlay);
      return div();
    }
    const v = names.present(p, world, hidden);
    const text = (value) => drawnLine(Boolean(p.fitHeight), value);
    const status = v.card ? names.alertStatus(p) : null;
    return h_flex()
      .id("toast")
      .relative()
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(s.pad))
      .when(!p.fitHeight, (el) => el.size_full())
      .when(v.details, (el) => el.tooltip(v.details))
      .pl(plateWidth(s) + (status === "blocked" ? HAZARD : 0) + s.pad + 2)
      .pr(s.pad + 18)
      .gap(s.pad)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click(() => {
        for (const a of v.clicks ?? []) {
          if (a?.name) run(a.name, a.args ?? {});
        }
        closeOverlay(p.overlay);
      })
      .when(status === "blocked", (el) => el.child(div().absolute().left(0).top(0).bottom(0).w(HAZARD).child(hazard(t.blocked))))
      .child(this.plate(t, s, p.level, status))
      .when(!v.card && Boolean(v.source), (el) => el.child(paneGlyph(t, /** @type {any} */ (v.source.program ?? { shell: true }), "rest")))
      .when(!v.card && !v.source && Boolean(p.icon), (el) => el.child(image(p.icon).w(s.glyph).h(s.glyph).flex_none()))
      .when(Boolean(v.card), (el) => el.child(this.attachedCard(t, s, v, status)))
      .when(!v.card, (el) => el.child(
        v_flex()
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .gap(s.compact ? 2 : 3)
          .child(text(v.title).font_semibold().text_size(s.text).text_color(t.foreground))
          .when(!v.login && Boolean(v.body), (el) => el.child(text(v.body).text_size(s.label + 1).text_color(t.muted)))
          .when(Boolean(v.login), (el) => el.child(this.loginRow(t, s, v))),
      ))
      .child(div().absolute().top(4).right(4)
        .child(iconButton(t, "toast-dismiss", "mods/workspace-chrome/x.svg", "Dismiss", { size: 18, icon: 11 })
          .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(p.overlay); })));
  }
}
