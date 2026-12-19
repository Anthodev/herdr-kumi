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
// kumi: EVA restyle (eva.js, synced from lib/): a 2 px rail in the level's color, always shown,
// sizes() for the dimensions, a square Copy; a login keeps the title Herdr gave it over the command.
// kumi: a structured tab target gets the tab's badges, title and space marker above the
// message. The full space name stays in the masked hover details at either height.
// kumi: for tsc and pi-lens, theme() is typed and render() drops its unused `cx`.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, shared, layoutOptions, settings, spaces, machines, panes, terminals, agents, home } from "herdr";
import { glyph, monoFont, rail, sizes, veil } from "./eva.js";
// kumi: the tab strip's pane glyph and session titles (synced from lib/), so the attached
// card's glyph and tab title match the strip without a runtime dependency on another mod.
import { paneGlyph } from "./pane-glyph.js";
import { SESSION_TITLES } from "./pane-label.js";
import { EMOJI, markOf, SPACE_MARKS_KEY } from "./space-mark.js";
// names: made-up names while shared `names.hidden` is on.
import * as names from "./names.js";

const DOT = { error: "blocked", warning: "working", success: "done", info: "accent" };

const firstLine = (value) => (typeof value === "string" ? value.split("\n", 1)[0] : value);

// One drawn line: whole when the card grows (fitHeight), its first line truncated otherwise;
// the complete text stays in the hover details (names.present).
const drawnLine = (fitHeight, value) => fitHeight
  ? div().child(value)
  : div().truncate().child(firstLine(value));

export default class Toast extends View {
  // The login command, drawn, with its square Copy: copying stops the toast's own click.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>} v */
  loginRow(t, s, v) {
    return h_flex().gap(s.gap).items_center()
      .child(div().flex_1().min_w(0).truncate().tooltip(v.login.drawn).text_size(s.label + 1).text_color(t.muted).child(v.login.drawn))
      .child(div().id("toast-login-copy").flex_none().px(6).py(3).bg(t.raised)
        .text_size(s.label + 1).text_color(t.foreground).cursor_pointer().hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(v.login.command); this.copied = true; cx.notify(); })
        .child(this.copied ? "Copied" : "Copy"));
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

  // At normal density the two 20 px badges start at x=18 and 44, the pipe at 72 and
  // the title at 80. Only the title can shrink; the marker stays flush with the rule.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>} v */
  attachedRow(t, s, v) {
    const marker = this.spaceMark(t, s, v.card);
    return h_flex().min_w(0).items_center().flex_none().h(s.glyph)
      .child(h_flex().flex_none().items_center().gap(s.gap)
        .child(glyph(t, v.card.number, s.glyph, t.muted))
        .when(Boolean(v.card.program), (el) => el.child(paneGlyph(t, v.card.program, t.muted, s.glyph))))
      .child(div().flex_none().w(1).h(Math.round(s.glyph * 0.65)).bg(t.dim).ml(s.gap + 2).mr(s.gap + 1))
      .child(div().flex_1().min_w(0).mr(marker ? s.pad : 0).truncate().text_size(s.label + 1).font_medium()
        .line_height(`${s.glyph}px`).text_color(t.muted).child(firstLine(v.card.title)))
      .when(Boolean(marker), (el) => el.child(marker));
  }

  // Normal: 20 + 4 + 1 + 5 + 20 = 50 px, centred in the fixed 72 px slot. A growing
  // toast wraps the full message below the rule instead of clipping it to one line.
  /** @param {Record<string, import("gpui-kit").Color>} t @param {ReturnType<typeof sizes>} s @param {ReturnType<typeof names.present>} v */
  attachedCard(t, s, v) {
    return v_flex().flex_1().min_w(0).overflow_hidden()
      .child(this.attachedRow(t, s, v))
      .child(div().flex_none().w_full().h(1).bg(t.raised).mt(s.gap - 2).mb(s.gap - 1))
      .child(drawnLine(v.fitHeight, v.card.message).font_semibold().text_size(Math.round(s.text))
        .line_height(`${s.label + 9}px`).text_color(t.foreground));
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
    const v = names.present(p, world, hidden);
    const text = (value) => drawnLine(Boolean(p.fitHeight), value);
    return h_flex()
      .id("toast")
      .relative()
      .when(p.fitHeight, (el) => el.w_full().min_h(70).flex_none().py(s.pad))
      .when(!p.fitHeight, (el) => el.size_full())
      .when(v.details, (el) => el.tooltip(v.details))
      .pl(s.pad + 6)
      .pr(s.pad + 6)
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
      .child(rail(t[DOT[p.level] ?? "accent"]))
      .when(!v.card && Boolean(p.icon), (el) => el.child(image(p.icon).w(s.glyph).h(s.glyph).flex_none()))
      .when(Boolean(v.card), (el) => el.child(this.attachedCard(t, s, v)))
      .when(!v.card, (el) => el.child(
        v_flex()
          .flex_1()
          .min_w(0)
          .overflow_hidden()
          .child(text(v.title).font_semibold().text_size(s.text).text_color(t.foreground))
          .when(!v.login && Boolean(v.body), (el) => el.child(text(v.body).text_size(s.label + 1).text_color(t.muted)))
          .when(Boolean(v.login), (el) => el.child(this.loginRow(t, s, v))),
      ));
  }
}
