// kumi: the menu, a popup opened by eva.js's openLayoutPanel() from the sidebar's top bar (or the tab
// bar's, with the sidebar hidden): the side panels that have a button (hide one, choose its half; the
// Panels dialog has them all), Kumi's updates, and the way to the settings window. A panel's choices go
// to shared `kumi.panelSettings` and kumi-tabs moves what must move: a popup's tasks stop as it closes.
// Updates shows kumi-tabs' updater (shared `kumi.update`) and sets its mode (shared `kumi.updates`).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, openOverlay, props, readTextFile, setShared, shared, updates } from "herdr";
import { button, checkedPanels, heading, iconButton, keyCap, label, monoFont, openSettingsWindow, panelMetrics, rowName, segment, segments, sizes } from "./eva.js";
import { iconPath } from "./menus.js";
import { MOD_SWITCHES_KEY } from "./mod-switches.js";
import { knownPanelMods, readPanelMods } from "./panel-catalog.js";
import { halfControl, panelMark } from "./panel-controls.js";
import { panelLines } from "./panel-lines.js";
import { PANEL_SETTINGS_KEY, panelButtonKey, resolvePanelButtonIcon, withPanelHalves, withPanelShown } from "./panel-settings.js";
import { actionButtons, statusView } from "./update-dialog.js";
import { UPDATE_MODE_KEY, UPDATE_STATUS_KEY, effectiveMode, modeNote, readUpdate } from "./update-state.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {import("./panel-settings.js").PanelEntry} PanelEntry */
/** @typedef {{ t: Record<string, Color>, s: ReturnType<typeof sizes>, m: ReturnType<typeof panelMetrics> }} Draw */

// kumi-tabs' copy of Kumi's own files (a gallery install copies only layouts/ and mods/).
const INSTALL = "mods/kumi-tabs/install";
// The Updates section's mode: kumi-tabs' updater reads it from shared `kumi.updates`.
const UPDATE_MODE_CHOICES = [
  { mode: "notify", text: "Notify", tip: "Say when a version is out; update on your click" },
  { mode: "auto", text: "Auto", tip: "Download in the background, update at the next start" },
  { mode: "off", text: "Off", tip: "No automatic checks" },
];

// The popup's height is eva.js's menuHeight(): a section or a row added to render() needs its height there too.
export class LayoutPanel {
  constructor(cx) {
    this.version = "";
    /** The mods installed, null until they are read; none when they can't be. @type {unknown[] | null} */
    this.catalog = knownPanelMods();
    /** The panel under the pointer, whose line can hide it. @type {string | null} */
    this.hovered = null;
    cx.spawn(async cx => {
      try {
        this.catalog = await readPanelMods();
      } catch { this.catalog ??= []; }
      cx.notify();
    });
    cx.spawn(async cx => {
      try {
        const version = (await readTextFile(`${appHome()}/${INSTALL}/VERSION`))?.trim() ?? "";
        if (/^\d+\.\d+\.\d+(?:-rc\.\d+)?$/.test(version)) {
          this.version = version;
          cx.notify();
        }
      } catch { /* No version without kumi-tabs' install copy. */ }
    });
  }

  close() { closeOverlay(props().overlay); }

  openPanels() {
    const s = sizes();
    openOverlay({ mod: "kumi-side", kind: "dialog", frame: "none",
      width: s.compact ? 440 : 520, height: s.compact ? 480 : 560, props: { panels: true, menu: props().overlay } });
  }

  /** A section's head. @param {Draw} v @param {string} text @param {(import("gpui-kit").NativeElement | null)[]} right */
  head({ t, s }, text, right) {
    return h_flex().flex_none().w_full().h(s.popup).pl(12).pr(10).gap(8).items_center().child(heading(t, text, { height: 17 }))
      .children(/** @type {import("gpui-kit").NativeElement[]} */ (right.filter(Boolean)));
  }

  /** @param {Draw} v */
  panelsSection(v) {
    const { t, s, m } = v, raw = shared(PANEL_SETTINGS_KEY);
    const known = this.catalog && panelLines(raw, shared(MOD_SWITCHES_KEY), this.catalog);
    const count = known && div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(t.dim).child(`${known.lines.length}/${known.total}`);
    const manage = button(t, "Manage…").id("panels-manage").tooltip("Add, hide or reorder panels").on_click(() => this.openPanels());
    const list = v_flex().flex_none().w_full().pb(m.pad);
    const section = v_flex().flex_none().w_full().child(this.head(v, "Panels", [count, div().flex_1(), manage]));
    // The first time, the folder is still being read: its lines' room, for that moment.
    if (!known) return section.child(list.h(checkedPanels(raw) * m.panel + m.pad));
    if (!known.lines.length) {
      return section.child(list.child(h_flex().h(m.panel).px(12).items_center().text_color(t.dim).child("No panel in the tab bar")));
    }
    return section.child(list.children(known.lines.map(entry => this.panelLine(v, entry))));
  }

  /** @param {Draw} v @param {PanelEntry} entry */
  panelLine(v, entry) {
    const { t, s, m } = v, { id, title } = entry, over = this.hovered === id;
    const look = resolvePanelButtonIcon(entry, shared(panelButtonKey(entry.name) ?? ""));
    const save = (/** @type {unknown} */ value) => setShared(PANEL_SETTINGS_KEY, value);
    const hide = iconButton(t, `panel-hide-${id}`, iconPath("x"), `Hide ${title}; Manage… brings it back`, { size: s.compact ? 16 : 20, icon: 11 })
      .accessibility_label(`Hide ${title}`).when(!over, el => el.opacity(0))
      .on_click((_e, cx) => { save(withPanelShown(shared(PANEL_SETTINGS_KEY), this.catalog, id, false)); cx.notify(); });
    return h_flex().id(`panel-line-${id}`).flex_none().w_full().h(m.panel).pl(12).pr(10).gap(9).items_center().hover(st => st.bg(t.hover))
      .on_hover((inside, cx) => this.hover(id, inside, cx))
      .child(div().flex_none().w(16).flex().items_center().justify_center().text_color(t.muted).child(panelMark(v, look?.icon ?? null, title, t.muted, look?.tint)))
      .child(div().flex_1().min_w(0).truncate().child(title)).child(hide).child(this.placeOf(v, entry));
  }

  /** The half a panel opens in; an applet has none. @param {Draw} v @param {PanelEntry} entry */
  placeOf(v, entry) {
    const { t, s } = v;
    if (entry.opens === "applet") return label("Applet", t.dim, s.label - 1);
    return halfControl(v, entry, { width: s.compact ? 19 : 22, height: s.compact ? 18 : 22, choose: (half, cx) => {
      if (entry.half === half) return;
      setShared(PANEL_SETTINGS_KEY, withPanelHalves(shared(PANEL_SETTINGS_KEY), this.catalog, { [entry.id]: half }));
      cx.notify();
    } });
  }

  /** @param {string} id @param {boolean} inside */
  hover(id, inside, cx) {
    const next = inside ? id : null;
    // The line left says so after the one entered.
    if (this.hovered === next || (!inside && this.hovered !== id)) return;
    this.hovered = next;
    cx.notify();
  }

  // kumi: the installed version, kumi-tabs' updater's status and buttons (its notes, conflicts and
  // new keys open the update dialog), and the mode.
  /** @param {Draw} v */
  updatesSection(v) {
    const { t, s, m } = v;
    const u = readUpdate(shared(UPDATE_STATUS_KEY));
    const installed = this.version || u.installed;
    const version = installed ? div().flex_none().font_family(monoFont()).text_size(s.mono).text_color(t.muted).child(`v${installed}`) : null;
    const buttons = actionButtons(v, u, "update");
    return v_flex().flex_none().w_full().pb(m.pad).border_t(1).border_color(t.border)
      .child(this.head(v, "Updates", [div().flex_1(), version]))
      .child(v_flex().flex_none().w_full().px(12).gap(m.gap).child(statusView(v, u, "update-status"))
        .when(buttons.length > 0, el => el.child(h_flex().flex_none().h(m.line).gap(4).items_center().children(buttons))))
      .child(this.updateMode(v));
  }

  // Until one is chosen, the mode shown is the default (notify, off while Herdr's own updates are
  // off), and a line under it says so.
  /** @param {Draw} v */
  updateMode({ t, s, m }) {
    const effective = effectiveMode(shared(UPDATE_MODE_KEY), updates());
    const control = segments(t, UPDATE_MODE_CHOICES.map(c =>
      segment(t, c.text, effective.mode === c.mode).id(`update-mode-${c.mode}`).tooltip(c.tip)
        .on_click(() => setShared(UPDATE_MODE_KEY, { mode: c.mode }))));
    const note = modeNote(effective);
    return v_flex().flex_none().w_full().pl(12).pr(10)
      .child(h_flex().flex_none().h(m.mode).gap(8).items_center().child(rowName(t, "Mode")).child(div().flex_1()).child(control))
      .when(Boolean(note), el => el.child(div().flex_none().h(s.row2).truncate().text_size(s.mono - 1).text_color(t.dim).child(note)));
  }

  /** @param {Draw} v */
  foot({ t, s, m }) {
    return h_flex().id("layout-all").flex_none().w_full().h(m.foot).pl(12).pr(10).gap(9).items_center().border_t(1).border_color(t.border)
      .bg(t.chrome).cursor_pointer().hover(st => st.bg(t.hover)).on_click(() => { this.close(); openSettingsWindow(); })
      .child(svg("mods/kumi-side/sliders.svg").size(14).flex_none().text_color(t.accent)).child(label("All settings", t.foreground, s.label))
      .child(svg(iconPath("chevron-right")).size(12).flex_none().text_color(t.dim)).child(div().flex_1()).child(keyCap(t, "ESC"));
  }

  render(t) {
    const s = sizes(), v = { t, s, m: panelMetrics(s) };
    const plate = v_flex().id("kumi-layout").flex_none().w_full().max_h("100%").bg(t.popover).border(1).border_color(t.raised)
      .text_size(s.text).text_color(t.foreground).overflow_y_scrollbar()
      .child(this.panelsSection(v)).child(this.updatesSection(v)).child(this.foot(v));
    // The popup has the room of what can come back (menuHeight()): what is left is clear, and a click there closes it.
    return v_flex().size_full().child(plate).child(div().id("layout-beside").flex_1().min_h(0).w_full().on_mouse_down("left", () => this.close()));
  }
}
