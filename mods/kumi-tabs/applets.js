// kumi: an applet is a panel too wide for the side panel: its button opens it in a window above the space, which has
// Kumi's title bar (AppletBar, a copy of this mod) over the panel's own mod.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, openOverlay, run, shared, spaces } from "herdr";
import { MARK, OpenApplets, appletSize, isApplet, markInset } from "./applet-state.js";
import { button, heading, iconButton, sizes, unzoom } from "./eva.js";
import { PANEL_SETTINGS_KEY, panelEntries } from "./panel-settings.js";
import { panelCatalog } from "./panel-sync.js";

/** @typedef {import("gpui-kit").Color} Color */
/** @typedef {{ id: string, mod: string, label: string, icon: string | null, iconSource: string | null }} AppletPanel */

// Shared by every copy of the mod: a window's bar says it is there, the tab bar draws it.
const windows = new OpenApplets();

const entries = () => panelEntries(shared(PANEL_SETTINGS_KEY), panelCatalog());

/** @param {string} id */
export const appletOpen = id => windows.windowOf(id) !== null;

/** The next applet opened or closed. */
export const appletChange = () => windows.change();

/** Its bar takes the window off the list as it ends; done here too, so that one that didn't can't hold the button. */
function closeApplet(/** @type {string} */ overlay) {
  try {
    closeOverlay(overlay);
  } finally {
    windows.remove(overlay);
  }
}

/** Opens a panel's applet, or closes the open one. @param {AppletPanel} panel */
export function toggleApplet({ id, mod, label, icon, iconSource }) {
  const open = windows.windowOf(id);
  if (open !== null) {
    closeApplet(open);
    return;
  }
  const bar = sizes().bar, room = globalThis.window?.viewport_size?.();
  const view = room && { width: Number(unzoom(room.width)), height: Number(unzoom(room.height)) };
  const declared = entries().find(entry => entry.id === id)?.overlaySize ?? null;
  openOverlay({
    kind: "window", key: `kumi-applet:${mod}`, frame: "none", ...appletSize(declared, bar, view),
    layout: { type: "column", background: "popover", border: { width: 1, color: "raised" }, children: [
      { type: "block", size: { px: bar }, content: { mod: "kumi-tabs", props: { applet: { id, mod, label, icon, iconSource } } } },
      { type: "block", content: { mod } },
    ] },
  });
}

/** Closes every applet: an older Kumi would draw its whole tab bar as their title bar, whose close button quits Herdr. */
export function closeApplets() {
  for (const overlay of windows.all()) closeApplet(overlay);
}

/** Closes the windows of panels unchecked, back in the side panel or uninstalled. Not before mods/ was read once. */
export function closeStrayApplets() {
  if (!panelCatalog().length) return;
  // panel-sync.js reads mods/ again within 30 s, whatever happens there: a mod really removed closes by then.
  for (const overlay of windows.strays(entries(), panelCatalog())) closeApplet(overlay);
}

/**
 * An applet button's look over a plain button's: its corner mark, and its ink while its window is open.
 * @param {import("gpui-kit").NativeElement} el @param {Record<string, Color>} t @param {{ open: boolean, cell: number, labels: boolean }} o
 */
export function appletLook(el, t, { open, cell, labels }) {
  const s = sizes(), padding = s.compact ? 8 : 12;
  const inset = markInset(cell, s.top, labels ? padding : null);
  return el.when(open, on => on.text_color(t.foreground))
    .child(appletMark(open ? t.accent : t.dim).absolute().top(inset).right(inset));
}

/** The mark of an applet: a corner, its top and right edges. @param {Color} ink */
export function appletMark(ink) {
  return div().relative().flex_none().size(MARK)
    .child(div().absolute().top(0).left(0).right(0).h(1.5).bg(ink))
    .child(div().absolute().top(0).bottom(0).right(0).w(1.5).bg(ink));
}

const stop = (_e, cx) => cx.stop_propagation();

/** The title bar over an applet's mod. */
export class AppletBar {
  /** @param {AppletPanel} panel @param {string} overlay @param {import("gpui-kit").Context} cx */
  constructor(panel, overlay, cx) {
    this.opened = panel;
    this.overlay = overlay;
    this.focus = cx.focus_handle();
    windows.add(overlay, panel.id);
  }

  /** The panel as the settings have it now: its icon can change while the window is open. @returns {AppletPanel} */
  panel() {
    const entry = entries().find(({ id }) => id === this.opened.id);
    if (!entry || !isApplet(entry)) return this.opened;
    return { id: entry.id, mod: entry.name, label: entry.title, icon: entry.icon, iconSource: entry.iconSource };
  }

  closeWindow() { closeOverlay(this.overlay); }

  closed() { windows.remove(this.overlay); }

  tabButton(t, { mod, label }) {
    const space = spaces().find(s => s.active);
    const chip = button(t, "Tab").id("applet-tab").on_mouse_down("left", stop);
    if (!space) return chip.tooltip("No space to open a tab in").text_color(t.dim).border_color(t.border).cursor_default().hover(h => h.text_color(t.dim).border_color(t.border));
    return chip.tooltip("Open in a tab").on_click(() => {
      run("tab.new", { name: label, space: space.id, mod });
      this.closeWindow();
    });
  }

  /**
   * It doesn't take the keyboard as it opens: the mod under it may, or a terminal has it. A press does, then moves
   * the window, as Herdr drags one by any press left alone.
   * @param {Record<string, Color>} t @param {(panel: AppletPanel) => import("gpui-kit").NativeElement} icon
   */
  render(t, icon) {
    const s = sizes(), panel = this.panel();
    return h_flex().id("applet-bar").track_focus(this.focus).size_full().pl(s.pad).pr(s.pad - 4).gap(s.gap + 2).items_center()
      .bg(t.chrome).text_color(t.foreground).accessibility_label(`${panel.label} applet`)
      .on_mouse_down("left", () => this.focus.focus())
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        this.closeWindow();
      })
      .child(icon(panel))
      .child(div().flex_1().min_w(0).overflow_hidden().child(heading(t, panel.label, { height: s.compact ? 13 : 17 })))
      .child(this.tabButton(t, panel))
      .child(iconButton(t, "applet-close", "mods/workspace-chrome/x.svg", "Close").accessibility_label("Close the applet")
        .on_mouse_down("left", stop).on_click(() => this.closeWindow()));
  }
}
