// From Herdr's sheet-side 0.1.21 (Apache-2.0); see licenses/.
// kumi: the EVA chrome and Layout controls; Spaces and Agents are separate mods.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, layout, nextCommand, openOverlay, props, run, shared, spaces, theme, updates, window } from "herdr";
// names: a made-up machine name while shared `names.hidden` is on.
import * as alias from "./alias.js";
import { SidebarMenu, icon } from "./menus.js";
import { LayoutPanel } from "./layout-panel.js";
import { PanelsPanel } from "./panels-panel.js";
import { UpdateDialog } from "./update-dialog.js";
// kumi: the Edit space dialog, opened as an overlay by the space menu (menus.js).
import { SpaceEditPanel } from "./space-edit.js";
import { isGlassLight, kanji, kanjiOn, label, monoFont, openLayoutPanel, sizes, veil } from "./eva.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, orderedTopButtons, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

// kumi: this mod's own icons (square), else Herdr's workspace-chrome ones.
const OWN_ICONS = new Set(["fold", "sliders"]);
const glyphIcon = (name, size) => (OWN_ICONS.has(name) ? svg(`mods/kumi-side/${name}.svg`).size(size).flex_none() : icon(name, size));

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu === "layout") { this.panel = new LayoutPanel(cx); return; }
    // kumi: the Panels dialog, opened as an overlay from the Layout panel's Panels line.
    if (options?.panels) { this.panels = new PanelsPanel(cx); return; }
    // kumi: the update dialog, opened as an overlay by eva.js's openUpdateDialog().
    if (options?.update) { this.updateDialog = new UpdateDialog(); return; }
    // kumi: the Edit space dialog (name and marker), opened by the space menu.
    if (options?.spaceEdit) { this.spaceEdit = new SpaceEditPanel(options.spaceEdit, cx); return; }
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    // kumi: `top` or `foot`; any other part draws nothing.
    this.part = options?.part ?? "top";
    if (this.part !== "top" || checking()) return;
    cx.spawn(async () => {
      for (;;) if (await nextCommand() === "layout") openLayoutPanel();
    });
  }

  // kumi: square, framed on hover; `size` follows the density.
  button(t, id, glyph, label, action, size) {
    const s = size ?? sizes().row - 2;
    return h_flex().id(id).size(s).flex_none().items_center().justify_center().border(1).border_color(t.chrome)
      .text_color(t.dim).hover(st => st.border_color(t.raised).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(glyphIcon(glyph, Math.min(15, s - 9)));
  }

  brand(t, s) {
    const side = Math.min(s.top - 12, 24);
    const mark = h_flex().size(side).flex_none().items_center().justify_center().bg(t.accent);
    if (kanjiOn()) mark.child(kanji("組", t.accent_foreground, side - 7));
    else mark.child(div().font_family(monoFont()).font_bold().text_size(side - 9).text_color(t.accent_foreground).child("K"));
    return h_flex().flex_none().gap(8).items_center().child(mark)
      .child(label("Kumi", t.foreground, s.text).font_semibold());
  }

  top(t, narrow, mac) {
    const s = sizes();
    let tip = sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    if (narrow) tip = "Expand sidebar";
    const small = narrow ? 20 : undefined;
    const toggle = this.button(t, "sheet-sidebar-toggle", "fold", tip, toggleSidebar, small);
    const config = this.button(t, "kumi-layout", "sliders", "Layout", openLayoutPanel, small);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center().items_center().border_b(1).border_color(t.border);
      return hasLights && window()?.titlebar === "none" ? rail : rail.children(orderedTopButtons(config, toggle));
    }

    // names: no "Search or run" field, on any platform.
    // kumi: the mark and name at the left, where macOS has the window buttons; the Layout and fold buttons at the right, in the chosen order.
    return h_flex().size_full().pl(hasLights ? 78 : s.pad).pr(s.pad - 4).gap(4).items_center()
      .border_b(1).border_color(t.border)
      .when(!hasLights, el => el.child(this.brand(t, s)))
      .child(div().flex_1()).children(orderedTopButtons(config, toggle));
  }

  footer(t, narrow) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    // names: made up while hidden; this computer's label stays.
    let label = "This computer";
    if (machine) label = shared("names.hidden") === true ? alias.machine(machine) : machine;
    const openMachines = () => openOverlay({ mod: "kumi-side", kind: "popup", width: 220, height: 320,
      props: { menu: "machines" } });
    // Match the status bar's chrome without painting it twice on idle button frames.
    const glassLight = isGlassLight();
    const buttons = glassLight ? { ...t, chrome: veil(t.chrome, "00") } : t;
    const footer = (narrow ? v_flex() : h_flex()).size_full().items_center()
      .when(glassLight, el => el.bg(t.chrome))
      .when(!glassLight, el => el.border_t(1).border_color(t.border));
    if (narrow) return footer.justify_center()
      .child(h_flex().gap(2).child(this.button(buttons, "sheet-machines", machine ? "server" : "monitor", label, openMachines, 20))
        .child(this.button(buttons, "sheet-settings-narrow", "settings", "Settings", () => run("app.settings"), 20)));

    const { app, mode } = updates();
    const s = sizes();
    const settings = this.button(buttons, "sheet-settings", "settings", "Settings", () => run("app.settings"))
      .relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(div().absolute().top(3).right(3).size(5).bg(t.accent)));
    // kumi: the machine in upper case, square hover frames.
    return footer.px(s.pad - 4).justify_between()
      .child(h_flex().id("sheet-machines").h(s.row - 2).min_w(0).px(4).gap(6).items_center().border(1).border_color(buttons.chrome)
        .text_color(t.muted).hover(st => st.border_color(t.raised).text_color(t.foreground)).cursor_pointer().on_click(openMachines)
        .child(icon(machine ? "server" : "monitor", 13))
        .child(div().min_w(0).truncate().text_size(s.label).font_medium().child(label.toUpperCase()))
        .child(icon("chevron-down", 11).text_color(t.dim)))
      .child(settings);
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    if (this.panel) return this.panel.render(t);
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
      case "top": return this.top(t, narrow, window()?.platform === "macos");
      case "foot": return this.footer(t, narrow);
      default: return div().size_full();
    }
  }
}
