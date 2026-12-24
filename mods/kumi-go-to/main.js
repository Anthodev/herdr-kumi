import { View, div } from "gpui-kit";
import { Input, InputState, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, hc, layoutOptions, nextCommand, notify, panes, props, run, shared, spaces, terminals, theme, window } from "herdr";
import * as fieldKeys from "./fieldkeys.js";
import * as alias from "./alias.js";
import { rows, selectedIndex } from "./rows.js";
import { Preview } from "./preview.js";
import { EMOJI, markOf, SPACE_MARKS_KEY } from "./space-mark.js";
import { agentVariant, duration, glyph, heading, hints, kanji, keyCap, label, meta, monoFont, plate, popHead, sizes, spaceBadge, triangle } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";
import { stateAge } from "./state-history.js";
import { modLive, offNotice } from "./mod-switches.js";

// kumi: Kumi's clone of Herdr Power Tools' `go-to` (4201bca). Its name gives its commands
// (`kumi-go-to.up`, `kumi-go-to.down`) and its keys.json section, `mod:kumi-go-to > Input`; the
// shared keys it reads keep theirs (`names.hidden`, `agents.unread`). JSDoc types (a theme color,
// an action as a tuple) are for `tsc` only.
// kumi: the Console look (eva.js): one line a row, its state as a plate; what is under the cursor
// shows beside the list.
const MOD = "kumi-go-to";
// The body's height, in rows, and the narrowest window with room for the preview.
const TALL = 12, WIDE = 620;
const heightOf = (row, s) => row.header ? s.sec - 2 : s.popup;

// kumi: what Enter does, as a function rather than nested ternaries.
function enterHint(row, expanded) {
  if (!row?.fold) return "go to";
  return expanded ? "collapse" : "expand";
}

async function screen(address) {
  const result = await hc(["read", address, "--lines", "0"]);
  return result.code === 0 ? result.stdout : "";
}

// kumi: a space's box, as in Spaces: its number under its color, or its own mark with the
// `space_marks` option on letters.
function badge(t, s, space, title) {
  const stored = shared("space.colors")?.[space.id] ?? "ansi6";
  const color = typeof stored === "string" && stored.startsWith("#") ? /** @type {import("gpui-kit").Color} */ (stored) : t[stored] ?? t.accent;
  if (layoutOptions().space_marks !== "letter") return spaceBadge(t, s, { color, number: String(space.index).padStart(2, "0") });
  const chosen = markOf(shared(SPACE_MARKS_KEY), space.id);
  return spaceBadge(t, s, { color, ...(chosen ?? { letter: EMOJI.exec(title)?.[0] ?? [...title][0]?.toUpperCase() ?? "?" }) });
}

export default class GoTo extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.overlay = p.overlay;
    // kumi: switched off, its key still opens it: it says so and closes, with nothing read or drawn.
    this.off = !checking() && !modLive(shared, "goto");
    if (this.off) {
      cx.timer.after(0, () => { notify(offNotice(shared, "goto")); closeOverlay(this.overlay); });
      return;
    }
    this.list = [];
    this.expanded = false;
    this.preview = new Preview();
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Go to an agent, space, tab or terminal…" });
    this.input.on("change", (_e, cx) => {
      this.selected = null;
      this.scroll.scroll_to_item(0);
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.pick(this.current, cx));
    fieldKeys.bind(MOD, cx);
    if (p.query) this.input.set_value(p.query);
    this.input.focus();
    if (checking()) return;
    cx.timer.after(600, () => this.input.focus());
    cx.timer.every(30000, cx => { if (window()?.visible) cx.notify(); });
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "up" || c === "down") this.move(c === "up" ? -1 : 1, cx);
      }
    });
  }

  move(step, cx) {
    const index = selectedIndex(this.list, this.selected, step);
    if (index < 0) return;
    this.current = this.list[index];
    this.selected = this.current.id;
    cx.notify();
  }

  pick(row, cx) {
    if (!row || this.gone) return;
    if (row.fold) {
      this.expanded = !this.expanded;
      this.selected = row.id;
      this.input.focus();
      cx.notify();
      return;
    }
    this.gone = true;
    closeOverlay(this.overlay);
    run(.../** @type {[string, Record<string, unknown>]} */ (row.action));
  }

  header(t, s, r, selected) {
    const ink = selected ? t.foreground : meta(t);
    return h_flex().id(r.id).h(heightOf(r, s)).flex_none().items_center().px(s.pad).gap(8)
      .when(r.fold, el => el.cursor_pointer().hover(st => st.bg(selected ? t.selected : t.hover))
        .on_click((_e, cx) => this.pick(r, cx)))
      .when(selected, el => el.bg(t.selected))
      .child(heading(t, r.title, { small: true, color: ink, height: s.compact ? 12 : 14 }))
      .child(div().font_family(monoFont()).text_size(s.mono - 0.5).text_color(selected ? t.muted : t.dim).child(String(r.count)))
      .when(r.fold, el => el.child(div().text_size(s.label).text_color(selected ? t.muted : t.dim).child(this.expanded ? "▾" : "▸")));
  }

  // kumi: a row's box: a space's number or mark, an agent's logo on its plate, a shell's `$`.
  mark(t, s, r) {
    if (r.space) return badge(t, s, r.space, r.title);
    if (!r.agent) return paneGlyph(t, r.program, "plain");
    return paneGlyph(t, r.program, r.helper ? "rest" : agentVariant(r.status, { focused: r.agent.focused }), { status: r.status });
  }

  row(t, s, r, selected, now) {
    if (r.header) return this.header(t, s, r, selected);
    const quiet = selected ? t.muted : t.dim;
    const age = r.agent && duration(stateAge(r, now), s.compact ? 9 : 10, quiet);
    return h_flex().id(r.id).h(heightOf(r, s)).flex_none().items_center().gap(s.compact ? 7 : 9).pl(s.pad).pr(s.pad + 2)
      .cursor_pointer().when(selected, el => el.bg(t.selected))
      .hover(st => st.bg(selected ? t.selected : t.hover))
      .on_click((_e, cx) => this.pick(r, cx))
      .child(div().flex_none().w(7).when(selected, el => el.child(triangle(t.accent))))
      .child(h_flex().flex_none().w(s.wire.badge.w).justify_center().child(this.mark(t, s, r)))
      .child(div().flex_1().min_w(0).truncate().text_size(s.text - 0.5).text_color(t.foreground).child(r.title))
      .child(div().flex_shrink(1).min_w(0).max_w("42%").truncate().font_family(monoFont()).text_size(s.mono - 0.5).text_color(quiet).child(r.place))
      .when(Boolean(r.tag), el => el.child(label(r.tag, r.status === "blocked" ? t.blocked : t.muted, s.label - 1)))
      .when(Boolean(r.agent), el => el
        .child(h_flex().flex_none().w(s.compact ? 25 : 28).justify_end().children(age ? [age] : []))
        .child(h_flex().flex_none().w(s.compact ? 38 : 50).justify_end().child(plate(t, r.status))));
  }

  // kumi: a space's tabs, for its preview.
  tabs(t, s, space, hidden) {
    const name = tab => {
      if (!tab.named) return "Tab " + tab.index;
      return hidden ? alias.label(tab.name) : tab.name;
    };
    return space.tabs.slice(0, TALL - 2).map(tab => h_flex().h(s.row - 2).flex_none().gap(8).items_center()
      .child(glyph(t, String(tab.index).padStart(2, "0"), s.glyph, { ink: t.dim }))
      .child(div().flex_1().min_w(0).truncate().text_size(s.label + 1).text_color(t.muted).child(name(tab)))
      .when(Boolean(tab.status), el => el.child(plate(t, tab.status))));
  }

  // kumi: beside the list, what is under the cursor: all of its line, then its last message and
  // the end of its screen, or a space's tabs. Nothing of a screen while names are hidden.
  side(t, s, r, hidden) {
    const p = this.preview, mono = monoFont();
    const box = v_flex().id("preview").flex_1().min_w(0).h_full().overflow_hidden().px(12).py(s.compact ? 7 : 10).gap(8)
      .bg(t.background).border_l(1).border_color(t.raised);
    if (!r || r.header) return box;
    let note = "";
    if (r.terminal && hidden) note = "No preview while names are hidden";
    else if (r.terminal && p.loading && !p.text) note = "Reading…";
    else if (r.agent && !p.text && !p.lines?.length) note = "No message available";
    return box
      .child(div().flex_none().w_full().truncate().font_family(mono).text_size(s.mono - 0.5).text_color(t.dim).child(r.detail))
      .when(Boolean(note), el => el.child(div().text_size(s.label + 1).text_color(t.dim).child(note)))
      .when(Boolean(p.text), el => el.child(div().flex_none().text_size(s.text - 1).line_height(s.compact ? "16px" : "18px").text_color(t.foreground).child(p.text)))
      .when(Boolean(r.space), el => el.child(v_flex().children(this.tabs(t, s, r.space, hidden))))
      .when(Boolean(p.lines?.length), el => el.child(v_flex().flex_shrink(1).min_h(0).justify_end().overflow_hidden().pt(8).border_t(1).border_color(t.border)
        .font_family(mono).text_size(s.compact ? 10 : 11).line_height(s.compact ? "14px" : "16px").text_color(t.muted)
        .children(p.lines.map(line => div().flex_none().whitespace_nowrap().child(line || " ")))));
  }

  // kumi: nothing to go to: said large, in the middle.
  empty(t, s) {
    const text = this.input.value().trim() ? "No match" : "No open tabs";
    return v_flex().size_full().items_center().justify_center().gap(12)
      .children([kanji(text, t.dim, 30)].filter(Boolean)).child(label(text, t.muted, s.label));
  }

  render(cx) {
    if (this.off) return div();
    fieldKeys.watch(MOD, cx);
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), now = Date.now(), hidden = Boolean(shared("names.hidden"));
    const list = this.list = rows({
      spaces: spaces(), panes: panes(), agents: agents(), terminals: terminals(),
      marks: shared("agents.unread"), hidden, query: this.input.value(), expanded: this.expanded,
    });
    const index = selectedIndex(list, this.selected);
    const current = this.current = list[index];
    if (this.selected && index !== this.index) this.scroll.scroll_to_item(index <= 1 ? 0 : index);
    this.index = index;
    this.selected = current?.id;
    const s = sizes(), wide = globalThis.window.viewport_size().width >= WIDE;
    const show = wide && current?.terminal && !hidden && !checking() && window()?.active && window()?.visible;
    this.preview.update(show ? current.agent ?? { address: current.terminal } : null, cx, screen);
    return v_flex().id(MOD).track_focus(this.handle).w_full().min_h(0).bg(t.popover).border(1).border_color(t.raised).shadow_lg()
      .on_key_down((e, cx) => {
        if (!this.handle.is_focused()) return;
        if (e.key === "up" || e.key === "down") this.move(e.key === "up" ? -1 : 1, cx);
        else if (e.key === "enter") this.pick(current, cx);
        else return;
        cx.stop_propagation();
      })
      .child(popHead(t, "Go to", [div().id("exit").cursor_pointer().tooltip("Close").on_click(() => closeOverlay(this.overlay)).child(keyCap(t, "ESC"))]))
      .child(h_flex().h(s.compact ? 32 : 42).flex_none().items_center().gap(10).px(s.pad + 4).border_b(1).border_color(t.raised)
        .child(triangle(t.accent))
        .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(s.text + 1).text_color(t.foreground)))
      .child(h_flex().h(TALL * s.popup).flex_shrink(1).min_h(0)
        .when(!list.length, el => el.child(this.empty(t, s)))
        .when(list.length > 0, el => el
          // The width on a box of its own: a scrolling one gives its share to its content again.
          .child(div().h_full().min_w(0).when(wide, box => box.w("57%").flex_none()).when(!wide, box => box.flex_1())
            .child(v_flex().id("destinations").size_full().overflow_y_scrollbar().track_scroll(this.scroll)
              .children(list.map((r, i) => this.row(t, s, r, i === index, now)))))
          .when(wide, el => el.child(this.side(t, s, current, hidden)))))
      .child(hints(t, [["↑↓", "choose"], ["Enter", enterHint(current, this.expanded)], ["Esc", "close"]]));
  }
}
