// Machine stats for the status bar: this computer's CPU, GPU, RAM, disk, power and temperature
// on one line, from what the kumi-machine-stats collector publishes in shared state
// ("machine-stats"). Hovering opens the collector's own detail card (stats-row.js, a copy of
// kumi-machine-stats' file with `card` exported).
// kumi: EVA look (eva.js): each figure an upper-case name, a cell meter and its value in the
// terminal font; the bar's height after the `density` option.
//
// The machine shown is the active space's (this computer for a local space).
//
// Props:
//   align: "left" | "right"   which end of the block the figures sit at (default "right")
//   bars: false               figures only, without the cell meters
import { View, div } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { shared, theme, props, spaces } from "herdr";
import { currentStats, statsSide, card, inks, STATS_KEY } from "./stats-row.js";
import { cells, label, monoFont, sizes } from "./eva.js";

const MOD = "kumi-stats";
const CELLS = 5;

export default class StatusStats extends View {
  // One figure: its name, its cells (unless `bars` is off) and its value, high in the alert colors.
  item(v, name, tip, value, kind) {
    const { t, s, bars, failed } = v;
    const ink = inks(value, t, kind, failed);
    const n = value == null ? 0 : Math.round(Math.min(100, Math.max(0, value)));
    return h_flex().id(`status-stats-${name}`).flex_none().gap(5).items_center().tooltip(tip)
      .child(label(name, failed ? t.dim : t.muted, s.label))
      .when(bars, el => el.child(cells(n, CELLS, ink.fill)))
      .child(div().flex_none().font_family(monoFont()).text_size(s.mono).font_medium().text_color(ink.text)
        .child(value == null ? "–" : String(n)));
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = props() ?? {};
    const sz = sizes();
    const left = p.align === "left";
    const machine = spaces().find(sp => sp.active)?.machine ?? null;
    const hidden = shared("names.hidden") === true;
    const s = currentStats(shared(STATS_KEY), machine);
    const root = h_flex().size_full().min_w(0).overflow_hidden().px(8).items_center().bg(t.chrome)
      .text_size(sz.mono).when(!left, el => el.justify_end());
    // Nothing published: the collector is off, absent, or has not read this machine yet.
    if (!s || (s.cpu == null && s.ram == null && s.disk == null)) return root;
    const v = { t, s: sz, bars: p.bars !== false, failed: Boolean(s.error) };
    const line = h_flex().id("status-stats").flex_none().h_full().px(6).gap(12).items_center()
      .hover(st => st.bg(t.hover))
      .child(this.item(v, "Cpu", "CPU", s.cpu, "load"))
      .when(s.gpu != null, el => el.child(this.item(v, "Gpu", "GPU", s.gpu, "load")))
      .child(this.item(v, "Ram", "RAM", s.ram, "load"))
      .child(this.item(v, "Disk", s.more?.diskKind === "HDD" ? "HDD" : "SSD", s.disk, "disk"))
      .children([statsSide(s, t, { compact: sz.compact })].filter(Boolean));
    let title = hidden ? "Remote" : machine; // if/else rather than nested ternaries
    if (machine == null) title = "This computer";
    return root.child(HoverCard.new("status-stats-card").anchor(left ? "bottom_left" : "bottom_right").open_delay(250).close_delay(150)
      .trigger(line)
      .content(card(s, t, { title, local: machine == null, mod: MOD, namesHidden: hidden })));
  }
}
