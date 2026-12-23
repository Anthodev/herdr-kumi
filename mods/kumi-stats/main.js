// Machine stats for the status bar: this computer's CPU, GPU, RAM, disk, power and temperature
// on one line, from what the kumi-machine-stats collector publishes in shared state
// ("machine-stats"). Hovering opens the collector's own detail card (stats-row.js, a copy of
// kumi-machine-stats' file with `card` exported).
// kumi: the Console look (eva.js): each figure an upper-case name, a level stack with its limit and
// its value in segments; the bar's height after the `density` option. When they don't all fit, the
// figures move closer, then the stacks go, then the power, which the card has too.
//
// The machine shown is the active space's (this computer for a local space).
//
// Props:
//   align: "left" | "right"   which end of the block the figures sit at (default "right")
//   bars: false               figures only, without the stacks
import { View, div } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { shared, theme, props, spaces } from "herdr";
import { currentStats, card, digits, inks, level, limitOf, STATS_KEY } from "./stats-row.js";
import { label, levels, monoFont, sizes, unzoom } from "./eva.js";

const MOD = "kumi-stats";
const NAME = 10; // px, the names' size

export default class StatusStats extends View {
  // One figure: its name, its stack (a power has no limit to show one against) and its value.
  /** @param {any} v @param {{ name: string, tip: string, value: any, kind?: string, unit?: string }} x */
  item(v, { name, tip, value, kind, unit }) {
    const { t, s, fit, failed } = v;
    let ink = { text: failed ? t.dim : t.foreground, fill: t.dim };
    if (kind) ink = inks(value, t, kind, failed);
    return h_flex().id(`status-stats-${name}`).flex_none().gap(fit.tight ? 4 : 6).items_center().tooltip(tip)
      .child(label(name, failed ? t.dim : t.muted, NAME))
      .when(fit.stacks && Boolean(kind), el => el.child(levels(t, level(value), { count: 6, width: s.compact ? 10 : 12, cell: s.compact ? 1 : 2, limit: limitOf(kind), color: ink.fill })))
      .child(digits(value, s.compact ? 10 : 12, ink.text))
      .when(Boolean(unit), el => el.child(div().flex_none().font_family(monoFont()).text_size(9).text_color(t.dim).child(unit)));
  }

  // What the block shows of its figures, for its width. Rough widths, over rather than under.
  fit(list, stacks, s) {
    const digit = s.compact ? 6.6 : 7.9;
    const one = (x, fit) => {
      const gap = fit.tight ? 4 : 6, stack = fit.stacks && x.kind ? 16 + gap : 0;
      const figure = Math.max(2, String(Math.round(x.value ?? 0)).length) * digit;
      return x.name.length * 6.7 + gap + figure + stack + (x.unit ? gap + 6 : 0);
    };
    const need = (fit) => 16 + list.filter(x => fit.power || x.kind).reduce((sum, x) => sum + (fit.tight ? 8 : 12) + one(x, fit), 0);
    const width = unzoom(this.width) || Infinity;
    let fit = { stacks, tight: false, power: true };
    for (const step of [{}, { tight: true }, { stacks: false }, { power: false }]) {
      fit = { ...fit, ...step };
      if (need(fit) <= width) break;
    }
    return fit;
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = props() ?? {};
    const sz = sizes();
    const left = p.align === "left";
    const machine = spaces().find(sp => sp.active)?.machine ?? null;
    const hidden = shared("names.hidden") === true;
    const s = currentStats(shared(STATS_KEY), machine);
    const root = h_flex().id("root").size_full().min_w(0).overflow_hidden().px(2).items_center().bg(t.chrome)
      .text_size(sz.mono).when(!left, el => el.justify_end())
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });
    // Nothing published: the collector is off, absent, or has not read this machine yet.
    if (!s || (s.cpu == null && s.ram == null && s.disk == null)) return root;
    const disk = s.more?.diskKind === "HDD" ? "HDD" : "SSD";
    const list = [
      { name: "CPU", tip: "CPU load, %", value: s.cpu, kind: "load" },
      s.gpu != null && { name: "GPU", tip: "GPU load, %", value: s.gpu, kind: "load" },
      { name: "RAM", tip: "Memory in use, %", value: s.ram, kind: "load" },
      { name: "Disk", tip: `${disk} in use, %`, value: s.disk, kind: "disk" },
      s.temp != null && { name: "Temp", tip: "Temperature, °C", value: s.temp, kind: "temp" },
      s.watts != null && { name: "Pwr", tip: "Power, W", value: s.watts, unit: "W" },
    ].filter(Boolean);
    const fit = this.fit(list, p.bars !== false, sz);
    const v = { t, s: sz, fit, failed: Boolean(s.error) };
    const line = h_flex().id("status-stats").flex_none().h_full().px(6).gap(fit.tight ? 8 : 12).items_center()
      .hover(st => st.bg(t.hover))
      .children(list.filter(x => fit.power || x.kind).map(x => this.item(v, x)));
    let title = hidden ? "Remote" : machine; // if/else rather than nested ternaries
    if (machine == null) title = "This computer";
    return root.child(HoverCard.new("status-stats-card").anchor(left ? "bottom_left" : "bottom_right").open_delay(250).close_delay(150)
      .trigger(line)
      .content(card(s, t, { title, local: machine == null, mod: MOD, namesHidden: hidden })));
  }
}
