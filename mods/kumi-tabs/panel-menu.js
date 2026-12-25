// kumi: the tab bar's square popups: their frame and rows, and the menu of a panel's button (its half).
import { div, svg } from "gpui-kit";
import { ScrollHandle, h_flex, v_flex } from "gpui-base";
import { closeOverlay, layout, openOverlay, props, shared, spaces } from "herdr";
import { rail, sizes } from "./eva.js";
import { halfMark } from "./half-mark.js";
import { HALVES, panelNodes } from "./panel-halves.js";
import { PANEL_SETTINGS_KEY, normalizePanelSettings } from "./panel-settings.js";
import { SplitPanel, homeOf, resetSplit, shownNow, swapHalves } from "./split-panel.js";

/** Each popup draws its own square frame (openMenu()); past nine rows it scrolls. */
export function menuFrame(t, id, menu, count) {
  const s = sizes();
  return v_flex().id(id).track_focus(menu.focus).w_full().min_h(0).py(4).bg(t.popover).border(1).border_color(t.raised).text_size(s.text)
    .when(count > 9, el => el.h(9 * s.row + 10).overflow_y_scrollbar().mode("hover").track_scroll(menu.scroll));
}

export function menuRow(t, id, on) {
  const s = sizes();
  return h_flex().id(id).relative().h(s.row).px(s.pad).gap(8).items_center().flex_none().cursor_pointer()
    .when(on, el => el.bg(t.selected).child(rail(t.accent))).hover(h => h.bg(t.hover));
}

/** @param {number} count of rows @param {object} props @param {number} [extra] what the menu has besides its rows */
export function openMenu(count, props, extra = 0) {
  openOverlay({ mod: "kumi-tabs", kind: "popup", frame: "none", width: 240, height: Math.min(9, count) * sizes().row + 10 + extra, props });
}

const ROWS = 5, SEPARATOR = 9;

/** The menu of a panel's button. @param {{ id: string, label: string }} panel */
export function openHalfMenu({ id, label }) {
  openMenu(ROWS, { panelHalf: { id, label } }, SEPARATOR);
}

// kumi-side's Panels dialog, as its Layout settings open it.
function openPanelsDialog() {
  const { compact } = sizes();
  openOverlay({ mod: "kumi-side", kind: "dialog", frame: "none", width: compact ? 440 : 520, height: compact ? 480 : 560, props: { panels: true } });
}

const lucide = name => `mods/kumi-side/icons/lucide/${name}.svg`;

export class HalfMenu {
  constructor(panel, cx) {
    this.panel = panel;
    this.at = 0;
    this.focus = cx.focus_handle();
    this.focus.focus();
    this.scroll = ScrollHandle.new();
    this.split = new SplitPanel();
  }

  items() {
    const nodes = panelNodes(layout()), pair = shownNow(nodes), home = homeOf(this.panel.id);
    const known = new Set(normalizePanelSettings(shared(PANEL_SETTINGS_KEY)).items.map(item => item.id));
    const both = pair.upper !== null && pair.lower !== null;
    const space = spaces().find(s => s.active);
    return [
      ...HALVES.map(half => ({
        id: half, label: `Open in ${half} half`, half, checked: half === home, off: false,
        action: cx => this.split.openIn(space, this.panel.id, half, cx),
      })),
      { id: "swap", label: "Swap halves", icon: lucide("arrow-down-up"), separated: true,
        off: !both || !known.has(pair.upper) || !known.has(pair.lower), action: swapHalves },
      { id: "reset", label: "Reset split", icon: lucide("rotate-ccw"), off: !both, action: resetSplit },
      { id: "manage", label: "Manage panels…", icon: "mods/kumi-side/sliders.svg", off: false, action: openPanelsDialog },
    ];
  }

  pick(item, cx) {
    if (!item || item.off) return;
    closeOverlay(props().overlay);
    item.action(cx);
  }

  // The next row that can be picked.
  step(items, by) {
    this.at = (this.at + by + items.length) % items.length;
    while (items[this.at].off) this.at = (this.at + by + items.length) % items.length;
  }

  row(t, item, i) {
    const ink = item.off ? t.dim : t.foreground, mark = item.off ? t.dim : t.muted;
    const picture = item.half ? halfMark(mark, item.half) : svg(item.icon).size(14).flex_none().text_color(mark);
    const row = menuRow(t, `panel-half-${item.id}`, i === this.at && !item.off).text_color(ink)
      .when(item.off, el => el.cursor_default().hover(h => h.bg(t.popover)))
      .on_click((_e, cx) => this.pick(item, cx))
      .child(h_flex().w(14).flex_none().justify_center().child(picture))
      .child(div().flex_1().min_w(0).truncate().child(item.label))
      .when(Boolean(item.checked), el => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(t.accent)));
    return item.separated ? [div().flex_none().my(4).h(1).bg(t.border), row] : [row];
  }

  render(t) {
    const items = this.items();
    return menuFrame(t, "panel-half", this, items.length).accessibility_label(this.panel.label)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "up" || e.key === "down") this.step(items, e.key === "down" ? 1 : -1);
        else if (e.key === "enter") this.pick(items[this.at], cx);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(items.flatMap((item, i) => this.row(t, item, i)));
  }
}
