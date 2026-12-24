// kumi: the settings window, opened by eva.js's openSettingsWindow() (the menu's All settings, the
// palette's "Layout settings", the Panels dialog's "Needs …"). Its pages: Appearance (settings-look.js
// and the layout's own options), Sidebar, Notes while it is on (settings-options.js) and Mods (settings-mods.js). Herdr drags a
// window by any press its mod doesn't stop: only the title bar lets them through.
import { div, svg } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, run, shared } from "herdr";
import { iconButton, kanji, keyCap, label, monoFont, popHead, sizes } from "./eva.js";
import { iconPath } from "./menus.js";
import { modLive } from "./mod-switches.js";
import { modCount } from "./mods-list.js";
import { Look } from "./settings-look.js";
import { Mods, choicesNow } from "./settings-mods.js";
import { layoutGroups, notesGroups, sidebarGroups } from "./settings-options.js";
import { windowMetrics } from "./settings-parts.js";

/** @typedef {import("./settings-parts.js").Draw} Draw */

const LUCIDE = "mods/kumi-side/icons/lucide";
const TABS = [
  { id: "appearance", name: "Appearance", icon: `${LUCIDE}/palette.svg` },
  { id: "sidebar", name: "Sidebar", icon: `${LUCIDE}/panel-left.svg` },
  { id: "notes", name: "Notes", icon: `${LUCIDE}/list-todo.svg` },
  { id: "mods", name: "Mods", icon: `${LUCIDE}/blocks.svg` },
];
/** The pages there are now: a mod's goes with it. */
const tabsNow = () => TABS.filter(({ id }) => id !== "notes" || modLive(shared, id));
const STEPS = new Map([["left", -1], ["right", 1]]);

export class SettingsWindow {
  /** @param {{ settings?: string, ask?: string | null }} options the overlay's props */
  constructor(options, cx) {
    this.tab = tabsNow().some(({ id }) => id === options.settings) ? options.settings : "appearance";
    this.look = new Look(cx);
    this.mods = new Mods(this.tab === "mods" ? options.ask ?? null : null);
    /** Each page keeps its place. */
    this.scrolls = new Map(TABS.map(({ id }) => [id, ScrollHandle.new()]));
    this.reveal(this.mods.askedIndex());
    // A window doesn't take the keyboard by itself; without it, Escape goes to the terminal under it.
    this.focus = cx.focus_handle();
    this.focus.focus();
  }

  close() { closeOverlay(props().overlay); }

  /** Scrolls the Mods page to one of its rows. @param {number} index */
  reveal(index) {
    if (index >= 0) this.scrolls.get("mods")?.scroll_to_item(index);
  }

  /** @param {string} id */
  show(id, cx) {
    this.tab = id;
    this.mods.cancel(cx);
    cx.notify();
  }

  // Escape leaves the opacity field, else closes the question, else the window.
  key(e, cx) {
    if (this.look.typing) {
      if (e.key !== "escape") return;
      cx.stop_propagation();
      this.focus.focus();
      return;
    }
    const step = STEPS.get(e.key);
    if (step) {
      const tabs = tabsNow(), i = tabs.findIndex(({ id }) => id === this.tab);
      this.show(tabs[(i + step + tabs.length) % tabs.length].id, cx);
    } else if (e.key === "escape") {
      cx.stop_propagation();
      if (!this.mods.cancel(cx)) this.close();
    }
  }

  /** @param {Draw} v */
  tabs(v) {
    const { t, s, m } = v, { on, total } = modCount(choicesNow());
    return h_flex().flex_none().w_full().py(2).gap(2).bg(t.canvas).children(tabsNow().map(({ id, name, icon }) => {
      const here = this.tab === id, ink = here ? t.foreground : t.muted;
      const word = kanji(name, here ? t.accent : t.dim, s.compact ? 12 : 14);
      return h_flex().id(`settings-tab-${id}`).relative().flex_1().min_w(0).h(m.tab).gap(8).items_center().justify_center().cursor_pointer()
        .bg(here ? t.popover : t.chrome).when(here, el => el.child(div().absolute().left(0).right(0).top(0).h(2).bg(t.accent)))
        .when(!here, el => el.hover(st => st.bg(t.hover))).on_click((_e, cx) => this.show(id, cx))
        .child(svg(icon).size(14).flex_none().text_color(here ? t.accent : ink)).when(word !== null, el => el.child(word))
        .child(label(name, ink, s.label))
        .when(id === "mods" && on < total, el => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(`${total - on} off`)));
    }));
  }

  /** @param {Draw} v */
  page(v) {
    if (this.tab === "sidebar") return sidebarGroups(v);
    if (this.tab === "notes") return notesGroups(v);
    if (this.tab === "mods") return this.mods.rows(v, i => this.reveal(i));
    return [...this.look.groups(v), ...layoutGroups(v)];
  }

  /** @param {Draw} v */
  foot({ t, s, m }) {
    return h_flex().flex_none().w_full().h(m.foot).pl(m.px).pr(10).gap(8).items_center().border_t(1).border_color(t.border)
      .child(h_flex().id("herdr-settings").gap(6).items_center().cursor_pointer().text_color(t.muted).hover(st => st.text_color(t.foreground))
        .tooltip("Fonts, sounds, keys, zoom: Herdr's own window").on_click(() => run("app.settings", { section: "look" }))
        .child(div().text_size(s.label).font_semibold().child("HERDR SETTINGS")).child(svg(`${LUCIDE}/external-link.svg`).size(11).flex_none()))
      .child(div().flex_1()).child(keyCap(t, "ESC"));
  }

  render(t) {
    // Notes was switched off in the Panels dialog while its page showed.
    if (!tabsNow().some(({ id }) => id === this.tab)) this.tab = "mods";
    const s = sizes(), v = { t, s, m: windowMetrics(s) };
    const close = iconButton(t, "settings-close", iconPath("x"), "Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => this.close());
    const body = v_flex().flex_1().min_h(0).w_full()
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.focus.focus(); })
      .child(this.tabs(v)).when(this.tab === "mods", el => el.child(this.mods.bar(v)))
      .child(v_flex().id(`settings-page-${this.tab}`).flex_1().min_h(0).w_full().pb(this.tab === "mods" ? 0 : 10)
        .overflow_y_scrollbar().track_scroll(this.scrolls.get(this.tab)).children(this.page(v)))
      .child(this.foot(v));
    return v_flex().id("kumi-settings").track_focus(this.focus).size_full().bg(t.popover).border(1).border_color(t.raised)
      .text_size(s.text).text_color(t.foreground).on_key_down((e, cx) => this.key(e, cx))
      .child(popHead(t, "Layout settings", [close]).cursor_move()).child(body);
  }
}
