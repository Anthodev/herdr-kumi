// From Herdr's sheet-side 0.1.21 (Apache-2.0); see licenses/.
// kumi: the EVA chrome and Layout controls; Spaces and Agents are separate mods.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, layout, nextCommand, openOverlay, props, readTextFile, run, shared, spaces, theme, updates, window } from "herdr";
// names: a made-up machine name while shared `names.hidden` is on.
import * as alias from "./alias.js";
import { SidebarMenu, icon, iconPath } from "./menus.js";
import { LayoutPanel } from "./layout-panel.js";
import { SettingsWindow } from "./settings-window.js";
import { resumeSettings } from "./settings-resume.js";
import { readPanelMods } from "./panel-catalog.js";
import { PanelsPanel } from "./panels-panel.js";
import { UpdateDialog } from "./update-dialog.js";
// kumi: the Edit space dialog, opened as an overlay by the space menu (menus.js).
import { SpaceEditPanel } from "./space-edit.js";
import { UPDATE_STATUS_KEY, readUpdate } from "./update-state.js";
import { brandMark, iconButton, label, meta, monoFont, openLayoutPanel, openSettingsWindow, sizes } from "./eva.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, orderedTopButtons, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

// kumi: this mod's own icons (square), else Herdr's workspace-chrome ones.
const OWN_ICONS = new Set(["fold", "sliders"]);
const glyphPath = name => (OWN_ICONS.has(name) ? `mods/kumi-side/${name}.svg` : iconPath(name));
// Under this width the brand keeps its mark and its name.
const VERSION_WIDTH = 200;

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu === "layout") { this.panel = new LayoutPanel(cx); return; }
    // kumi: the settings window, opened by eva.js's openSettingsWindow().
    if (options?.settings) { this.settings = new SettingsWindow(options, cx); return; }
    // kumi: the Panels dialog, opened as an overlay from the menu's Panels line.
    if (options?.panels) { this.panels = new PanelsPanel(cx); return; }
    // kumi: the update dialog, opened as an overlay by eva.js's openUpdateDialog().
    if (options?.update) { this.updateDialog = new UpdateDialog(); return; }
    // kumi: the Edit space dialog (name and marker), opened by the space menu.
    if (options?.spaceEdit) { this.spaceEdit = new SpaceEditPanel(options.spaceEdit, cx); return; }
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    // kumi: `top` or `foot`; any other part draws nothing.
    this.part = options?.part ?? "top";
    if (this.part !== "top" || checking()) return;
    // kumi: what the settings window left to do when Glass switched the layout.
    resumeSettings(cx);
    // For the menu's first opening; it reads the folder again itself.
    cx.spawn(async () => { await readPanelMods().catch(() => {}); });
    cx.spawn(async cx => {
      // kumi: no version without kumi-tabs' install copy.
      const text = await readTextFile(`${appHome()}/mods/kumi-tabs/install/VERSION`).catch(() => null);
      this.version = text?.trim() ?? "";
      if (this.version) cx.notify();
    });
    cx.spawn(async () => {
      for (;;) if (await nextCommand() === "layout") openSettingsWindow();
    });
  }

  button(t, id, glyph, tip, action, size) {
    return iconButton(t, id, glyphPath(glyph), tip, { size })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action);
  }

  // kumi: the mark, the name, and the version's first two numbers.
  brand(t, s, width) {
    // An update that leaves this mod as it is doesn't reload it: kumi-tabs says what is installed now.
    const version = readUpdate(shared(UPDATE_STATUS_KEY)).installed || this.version || "";
    const short = width >= VERSION_WIDTH ? /^\d+\.\d+/.exec(version)?.[0] : null;
    return h_flex().id("kumi-brand").min_w(0).overflow_hidden().gap(8).items_center()
      .when(Boolean(version), el => el.tooltip(`Kumi ${version}`))
      .child(brandMark(t.accent, Math.round(s.top * 0.7)))
      .child(label("Kumi", t.foreground, s.text + 3).font_bold())
      .when(Boolean(short), el => el.child(div().flex_none().font_family(monoFont()).text_size(10).text_color(meta(t)).child(short ?? "")));
  }

  top(t, narrow, mac, width = DEFAULT_SIDEBAR_WIDTH) {
    const s = sizes();
    let tip = sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    if (narrow) tip = "Expand sidebar";
    const small = narrow ? 20 : undefined;
    const toggle = this.button(t, "sheet-sidebar-toggle", "fold", tip, toggleSidebar, small);
    const config = this.button(t, "kumi-layout", "sliders", "Panels, updates and settings", openLayoutPanel, small);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center().items_center().bg(t.chrome);
      return hasLights && window()?.titlebar === "none" ? rail : rail.children(orderedTopButtons(config, toggle));
    }

    // names: no "Search or run" field, on any platform.
    // kumi: the brand at the left, where macOS has the window buttons; the Layout and fold buttons at the right, in the chosen order.
    return h_flex().size_full().pl(hasLights ? 78 : s.pad).pr(s.pad - 2).gap(2).items_center().bg(t.chrome)
      .when(!hasLights, el => el.child(this.brand(t, s, width)))
      .child(div().flex_1()).children(orderedTopButtons(config, toggle));
  }

  footer(t, narrow) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    // names: made up while hidden; this computer's label stays.
    let name = "This computer";
    if (machine) name = shared("names.hidden") === true ? alias.machine(machine) : machine;
    const openMachines = () => openOverlay({ mod: "kumi-side", kind: "popup", frame: "none", width: 220, height: 320,
      props: { menu: "machines" } });
    const footer = (narrow ? v_flex() : h_flex()).size_full().items_center().bg(t.chrome);
    if (narrow) return footer.justify_center()
      .child(h_flex().child(this.button(t, "sheet-machines", machine ? "server" : "monitor", name, openMachines, 20))
        .child(this.button(t, "sheet-settings-narrow", "settings", "Settings", () => run("app.settings"), 20)));

    const { app, mode } = updates();
    const s = sizes();
    const settings = this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))
      .relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(div().absolute().top(3).right(3).size(5).bg(t.accent)));
    // kumi: the machine in upper case.
    return footer.pl(s.pad).pr(s.pad - 4).justify_between()
      .child(h_flex().id("sheet-machines").h_full().min_w(0).gap(7).items_center()
        .text_color(t.muted).hover(st => st.text_color(t.foreground)).cursor_pointer().on_click(openMachines)
        .child(icon(machine ? "server" : "monitor", 14))
        .child(div().min_w(0).truncate().text_size(s.label).font_semibold().child(name.toUpperCase()))
        .child(icon("chevron-down", 11).text_color(t.dim)))
      .child(settings);
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (this.panel) return this.panel.render(t);
    if (this.settings) return this.settings.render(t);
    if (this.panels) return this.panels.render(t);
    if (this.updateDialog) return this.updateDialog.render(t);
    if (this.spaceEdit) return this.spaceEdit.render(t);
    if (this.menu) return this.menu.render(t);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    if (this.part === "top") rememberWidth(root, node);
    switch (this.part) {
      case "top": return this.top(t, narrow, window()?.platform === "macos", width);
      case "foot": return this.footer(t, narrow);
      default: return div().size_full();
    }
  }
}
