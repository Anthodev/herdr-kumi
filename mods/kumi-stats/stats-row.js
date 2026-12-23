// The vitals row: CPU, GPU, RAM and disk, each a level stack beside its name and figure.
// Power and temperature go on the machine's header line (statsSide). A click on the row opens
// the detail card.
// Drawn by kumi-machine-stats' own panel; kumi-stats draws the same card from the status bar:
//   const s = currentStats(shared(STATS_KEY), machine);
//   header.child(statsSide(s, theme()));   // null without power and temperature
//   if (s) items.push(statsRow(s, theme(), { id: machine ?? "local", machine, mod: MOD }));
// `mod` is the folder the icons are read from (stat-*.svg, the same files in both mods).
// The same file is in kumi-machine-stats and kumi-stats (a mod imports from its own folder only):
// change both copies together.
// kumi: the Console look (eva.js): level stacks with their limit, figures in segments, plates.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Popover } from "gpui-base";
import * as alias from "./alias.js";
import { label as evaLabel, levels, meta, monoFont, popHead, scale, seg7, sizes } from "./eva.js";

/** The shared-state key the collector publishes under: { machines: { [name, or "" here]: stats } }. */
export const STATS_KEY = "machine-stats";

// The collector stamps each machine's figures with `at` when it publishes, and publishes again at
// least every HEARTBEAT_MS while it reads. Shared state outlives the collector (it is saved with
// Herdr's state), so figures older than STALE_MS are an old sample, not current ones: after the
// collector was removed, or from before Herdr restarted.
export const HEARTBEAT_MS = 60 * 1000;
export const STALE_MS = 3 * HEARTBEAT_MS;

/** One machine's published figures, or null when there are none or they are stale. */
export function currentStats(value, machine, now = Date.now()) {
  const s = value?.machines?.[machine ?? ""];
  return s && typeof s.at === "number" && now - s.at < STALE_MS ? s : null;
}

// The machine header's type size.
const SIZE = 11;
const SIZE_COMPACT = 10;
// With four columns the row is two pairs, CPU with GPU and RAM with the disk, and the second
// goes under the first once both no longer fit side by side: a pair is never narrower than
// this, room for two columns of two digits. In the Spaces sidebar that is under about 218 px (seen: one line at 222, two at 214).
const PAIR_W = 88;
const PAIR_W_COMPACT = 80;
const GAP = 8;

const pct = (v) => (v == null ? "–" : `${Math.round(v)}%`);
const int = (v) => Math.round(v);
// kumi: a level of 0 to 100 as drawn, and its figure in segments: two dashes with no reading.
const level = (v) => (v == null ? 0 : Math.round(Math.min(100, Math.max(0, v))));
const digits = (v, height, ink) => seg7(v == null ? "--" : String(Math.max(0, int(v))).padStart(2, " "), height, ink);

// Where a figure turns to the first and the second high color: a load from 70% and 85%, a
// disk's fill from 85% and 95% (a disk three quarters full is no news).
// kumi: a temperature from 80 and 88 °C. The second is the limit marked on the stacks.
const MARKS = { load: [70, 85], disk: [85, 95], temp: [80, 88] };
const limitOf = (kind) => MARKS[kind][1];

// A figure is plain ink until it is high, and its stack the accent; both then take the high color
// together. By the figure as drawn (rounded), so "70%" is never in the under-70 color. A failed
// read's last figures are dim. kumi: the gauges' own colors, `working` then `blocked`.
function inks(v, t, kind, failed) {
  if (failed) return { text: t.dim, fill: t.dim };
  const n = v == null ? 0 : int(v), [first, second] = MARKS[kind];
  if (n >= second) return { text: t.blocked, fill: t.blocked };
  return n >= first ? { text: t.working, fill: t.working } : { text: t.foreground, fill: t.accent };
}

const icon = (mod, name) => svg(`mods/${mod}/stat-${name}.svg`).flex_none();

// A load bar: a thin track, filled by the figure. kumi: square, on `raised`.
function bar(v, fill, t, h) {
  const n = level(v);
  return div().flex_none().w_full().h(h).bg(t.raised).overflow_hidden()
    .when(n > 0, el => el.child(div().h_full().w(`${n}%`).bg(fill)));
}

// One column of the row: its stack, then its name over its figure. The full name is its tooltip.
function col(name, short, tip, v, kind, t, { id, failed, compact }) {
  const ink = inks(v, t, kind, failed);
  return h_flex().id(`stats-${id}-${name}`).flex_1().min_w(0).gap(compact ? 4 : 6).items_center().tooltip(tip)
    .child(levels(t, level(v), { count: 6, width: compact ? 8 : 12, cell: compact ? 2 : 3, limit: limitOf(kind), color: ink.fill }))
    .child(v_flex().flex_none().gap(4)
      .child(evaLabel(short, failed ? t.dim : t.muted, 9))
      .child(digits(v, compact ? 9 : 11, ink.text)));
}

// The detail card, in the sidebar's own face, with every figure and path in the mono one.
// kumi: a plate for each figure, big, beside its stack; under them one line of details a part,
// its name in a column of its own, a hairline between parts.
// kumi: the mono face is the person's terminal font (eva.js), not a font named here.
const MONO = monoFont();
// kumi: wide enough for four figures, and for a fifth when the machine tells its GPU's load.
const TILE_W = 112;
const NAME_W = 62;
// Per-core bars: each core a small box, filled from the bottom by its load, so an idle core is
// still a visible empty box.
const CORE_W = 5;
const CORE_H = 14;
// The cores' label ("P-cores") and a disk's percentage ("100%") each keep one width, so the
// boxes of two clusters start together and the percentages end together.
const CORE_LABEL_W = 44;
const PCT_W = 32;
// A disk's free space and its size, each in a column: room for "1.72 TB" and "52.3 GB".
const SIZE_W = 54;
const DISK_BAR_H = 3;
const OS = { mac: "macOS", linux: "Linux", windows: "Windows" };

const GiB = 2 ** 30;
const gb = (b) => { const g = b / GiB; return g >= 100 ? `${Math.round(g)}` : g.toFixed(1); };
const clock = (mhz) => (mhz >= 1000 ? `${(mhz / 1000).toFixed(2)} GHz` : `${Math.round(mhz)} MHz`);
function upFor(sec) {
  const h = Math.floor(sec / 3600);
  if (h < 1) return "up <1h";
  const d = Math.floor(h / 24);
  return d ? `up ${d}d ${h % 24}h` : `up ${h}h`;
}

// A word in the sidebar's face; a figure or a path in the mono one.
const span = (text, color) => div().flex_none().text_color(color).child(text);
const mono = (text, color) => span(text, color).font_family(MONO);
// Two ends of one line: what is on the left, and what is flush right.
const ends = (left, right) => h_flex().gap(8).items_center().whitespace_nowrap()
  .child(h_flex().flex_1().min_w(0).gap(6).items_center().children([left].flat().filter(Boolean)))
  .children([right].flat().filter(Boolean));

const coreBars = (loads, t, failed) => h_flex().flex_wrap().gap(2).children(loads.map(v => {
  const h = Math.round((Math.min(100, Math.max(0, v ?? 0)) / 100) * CORE_H);
  return v_flex().flex_none().w(CORE_W).h(CORE_H).justify_end().bg(t.raised)
    .when(h > 0, el => el.child(div().w_full().h(h).bg(inks(v, t, "load", failed).fill)));
}));

// "Intel(R) Core(TM) i7-10700 CPU @ 2.90GHz" -> "Intel Core i7-10700": the marks, "CPU" and the
// base clock (the card shows the clock now) take room the name needs.
const cpuLabel = (n) => n.replace(/\((R|TM|C)\)/gi, "").replace(/@.*$/, "").replace(/\s+\d+-Core Processor\s*$/i, "")
  .replace(/\b(CPU|Processor)\b/gi, "").replace(/\s+/g, " ").trim() || n;

// Sizes in GB, in TB from 1000 GB on (a 2 TB disk reads 1.79 TB, not 1834 GB): the unit and
// the figure's form are the total's, so both figures of a pair read in the same unit.
function sized(total) {
  const tb = total >= 1000 * GiB;
  return { unit: tb ? "TB" : "GB", f: (b) => (tb ? (b / 2 ** 40).toFixed(2) : gb(b)) };
}
// "18.2 / 63.9 GB"
const usedOf = (used, total) => { const { unit, f } = sized(total); return `${f(used)} / ${f(total)} ${unit}`; };
// "45.7 GB": a part of `total`, in the total's unit.
const sizeOf = (b, total = b) => { const { unit, f } = sized(total); return `${f(b)} ${unit}`; };

// kumi: a part of the card: its icon and name in the left column, its lines beside them.
function part(k, name, label, ...lines) {
  const s = sizes();
  return h_flex().items_start().gap(8).px(s.pad + 2).py(s.compact ? 5 : 8).border_t(1).border_color(k.t.border)
    .child(h_flex().flex_none().w(NAME_W).h(14).gap(6).items_center()
      .child(icon(k.mod, name).size(12).text_color(k.t.dim)).child(evaLabel(label, meta(k.t), 10)))
    .child(v_flex().flex_1().min_w(0).gap(6).children(lines.filter(Boolean)));
}
const words = (text, color) => div().min_w(0).truncate().text_color(color).child(text);

// While names are hidden, no name a disk's mount path or label holds is drawn: any part of a
// path can be an account's, a client's or a project's ("/home/alice/Storage/blue",
// "/mnt/client-name", "/Volumes/Alice Backup"). What stays is what names no one: "/", a Windows
// drive's letter, and a first folder every Unix has (STANDARD: "/mnt", "/media", "/home"...).
// A home folder with its account is "~", a removable disk's account goes
// ("/media/<account>/<label>", "/run/media/<account>/<label>"), and every other part of the
// path, like a label, is a made-up name from alias.js ("~/Archive/Clients", "/mnt/Prototypes").
const STANDARD = new Set([
  "bin", "boot", "dev", "etc", "home", "lib", "lib32", "lib64", "libx32", "media", "mnt", "opt", "proc",
  "root", "run", "sbin", "srv", "sys", "tmp", "usr", "var", "Users", "Volumes",
]);

/**
 * One card's made-up names: a name gets the same one wherever it comes on the card, and two
 * different names never get the same one (as the sidebar's folders: alias.js, `folder()`), so
 * "/mnt/a" and "/mnt/b" don't read alike. Given in the order asked: the same disks, the same names.
 */
export function madeUp() {
  const made = new Map(), taken = new Set();
  return (name) => {
    if (!made.has(name)) {
      // alias.js gives a name of spaces no name at all, and can give a name itself ("Hardware" is
      // one of its folders, in any case): neither is drawn. The next free one instead.
      const real = name.trim().toLowerCase(), avoid = new Set(taken);
      let n = alias.folder(real ? name : `blank ${name.length}`, avoid);
      while (n.toLowerCase() === real) {
        avoid.add(n);
        n = alias.folder(name, avoid);
      }
      taken.add(n);
      made.set(name, n);
    }
    return made.get(name);
  };
}

/** A disk's mount as drawn: itself, or while names are hidden with every name in it made up. */
export function mountShown(mount, namesHidden, fake = madeUp()) {
  if (!namesHidden || /^[A-Za-z]:$/.test(mount)) return mount;
  // Not a path and not a drive letter: nothing of it is known to be no one's name.
  if (!mount.startsWith("/")) return fake(mount);
  let parts = mount.split("/").filter(Boolean), head = "";
  if ((parts[0] === "home" || parts[0] === "Users") && parts.length > 1) { head = "~"; parts = parts.slice(2); }
  else if (parts[0] === "media") { head = "/media"; parts = parts.slice(parts.length > 2 ? 2 : 1); }
  else if (parts[0] === "run" && parts[1] === "media") { head = "/run/media"; parts = parts.slice(parts.length > 3 ? 3 : 2); }
  else if (STANDARD.has(parts[0])) { head = `/${parts[0]}`; parts = parts.slice(1); }
  return [head, ...parts.map(fake)].join("/") || "/";
}

/** A disk's label as drawn: itself, or a made-up name while names are hidden. */
export const labelShown = (label, namesHidden, fake = madeUp()) => (label && namesHidden ? fake(label) : label);

function cardInks(s, t, mod, namesHidden) {
  // A failed read keeps the last figures, dimmed.
  const failed = Boolean(s.error);
  const soft = failed ? t.dim : t.muted;
  return {
    t, mod, namesHidden, failed, soft,
    m: s.more ?? {},
    ink: failed ? t.dim : t.foreground,
    load: (v) => inks(v, t, "load", failed),
    full: (v) => inks(v, t, "disk", failed),
    // A line of what it is and its figure flush right, and several short ones on a line.
    pair: (label, value) => ends(span(label, t.muted), mono(value, soft)),
    facts: (...list) => h_flex().flex_wrap().gap_x(14).gap_y(4).whitespace_nowrap().children(list.filter(Boolean)
      .map(([label, value]) => h_flex().flex_none().gap(5).items_center().child(span(label, t.dim)).child(mono(value, soft)))),
  };
}

function cpuSection(s, k) {
  const { t, m, pair } = k;
  // "P-cores ▮▮▮▮▮▮  1.48 GHz": the boxes wrap under each other when a machine has many.
  const cores = (label, loads, mhz) => ends(
    [span(label, t.muted).w(CORE_LABEL_W), div().flex_1().min_w(0).child(coreBars(loads, t, k.failed))],
    mhz != null && mono(clock(mhz), k.soft));
  const many = m.cores?.length > 0;
  const lines = [
    m.cpuName && words(cpuLabel(m.cpuName), t.foreground),
    ...(m.clusters ?? []).map(c => cores(`${c.label}-cores`, c.cores, c.mhz)),
    many && cores("Cores", m.cores, m.cpuMHz),
    !many && m.cpuMHz != null && pair("Clock", clock(m.cpuMHz)),
  ];
  return lines.some(Boolean) ? part(k, "cpu", "CPU", ...lines) : null;
}

// Null without a GPU figure or name.
function gpuSection(s, k) {
  const { t, m, facts } = k;
  // kumi: startsWith, not a regex with a caret.
  const apple = s.os === "mac" && (m.cpuName ?? "").startsWith("Apple");
  const gpuName = m.gpuName ?? (apple ? `${cpuLabel(m.cpuName)} GPU` : null);
  const list = [
    m.vramTotal != null && m.vramUsed != null && ["VRAM", usedOf(m.vramUsed, m.vramTotal)],
    m.gpuMem != null && ["Unified memory", `${gb(m.gpuMem)} GB`],
    m.gpuMHz != null && ["Clock", clock(m.gpuMHz)],
  ].filter(Boolean);
  if (!gpuName && !list.length) return null;
  return part(k, "gpu", "GPU", gpuName && words(gpuName, t.foreground), list.length > 0 && facts(...list));
}

function ramSection(_s, k) {
  const { m, facts } = k;
  const list = [
    ...(m.ramTotal != null && m.ramUsed != null
      ? [["Used", usedOf(m.ramUsed, m.ramTotal)], ["Free", sizeOf(m.ramTotal - m.ramUsed, m.ramTotal)]] : []),
    m.swapTotal > 0 && m.swapUsed != null && ["Swap", usedOf(m.swapUsed, m.swapTotal)],
  ].filter(Boolean);
  return list.length ? part(k, "ram", "RAM", facts(...list)) : null;
}

// A table: the path, then what is free, the disk's size and how full it is, each in a column of
// its own under the section's first line, and the disk's bar under them. The path gives way first.
const diskCell = (el, w) => h_flex().flex_none().w(w).justify_end().child(el);
const diskCells = (free, size, used) => [diskCell(free, SIZE_W), diskCell(size, SIZE_W), diskCell(used, PCT_W)];

// One disk of the table. `fake`: the card's one set of made-up names.
function diskLine(s, k, d, fake) {
  const { t, full, soft } = k;
  const p = d.system && s.disk != null ? s.disk : (100 * (d.total - d.free)) / d.total;
  const names = [
    div().min_w(0).truncate().font_family(MONO).text_color(k.ink).child(mountShown(d.mount, k.namesHidden, fake)),
    d.label && words(labelShown(d.label, k.namesHidden, fake), t.muted),
    d.kind && span(d.kind, t.dim),
  ];
  return v_flex().gap(5)
    .child(h_flex().gap(6).items_center().whitespace_nowrap()
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().children(names.filter(Boolean)))
      .children(diskCells(mono(sizeOf(d.free, d.total), soft), mono(sizeOf(d.total), soft), mono(pct(p), full(p).text))))
    .child(bar(p, full(p).fill, t, DISK_BAR_H));
}

// Every local disk when the machine lists them (the system one first, as the row's), else the
// system disk alone. One set of made-up names for the whole card: a name two disks share reads
// the same on both, and two names never read the same.
function diskSection(s, k) {
  const { t, m, facts } = k;
  const fake = madeUp();
  if (m.disks?.length) {
    const head = h_flex().h(14).gap(6).items_center().child(div().flex_1())
      .children(diskCells(span("free", t.dim), span("size", t.dim), span("used", t.dim)));
    return part(k, "disk", "Disks", head, ...m.disks.map((d) => diskLine(s, k, d, fake)));
  }
  const list = [
    m.diskTotal != null && m.diskFree != null && ["Free", sizeOf(m.diskFree, m.diskTotal)],
    m.diskTotal != null && ["Size", sizeOf(m.diskTotal)],
    m.diskKind && ["Kind", m.diskKind],
  ].filter(Boolean);
  return list.length ? part(k, "disk", "Disk", facts(...list)) : null;
}

// The power, its split and where it is read from; and where the temperature is, when no plate
// shows it. Null without either.
function vitalsSection(s, k) {
  if (s.watts == null) return null;
  const split = [["CPU", s.cpuW], ["GPU", s.gpuW]].filter(([, w]) => w != null).map(([n, w]) => `${n} ${int(w)} W`);
  return part(k, "power", "Power", ends(words([s.wattsFrom, ...split].filter(Boolean).join(" · "), k.t.muted), mono(`${int(s.watts)} W`, k.ink)));
}

const STEPS = ["IDLE", "SLOW", "NORMAL", "RACING", "DANGER"];
// kumi: the processor's load in a word, the last at its limit.
function step(v) {
  const n = level(v);
  return n >= limitOf("load") ? 4 : Math.min(3, Math.floor(n / 22));
}

// kumi: MACHINE, the machine, its OS and how long it has been up; a plate for each figure (CPU,
// GPU, RAM, disk, temperature); the load in a word; then the details.
function card(s, t, { title, local, mod, namesHidden }) {
  const k = cardInks(s, t, mod, namesHidden), z = sizes();
  const head = popHead(t, "Machine", [
    svg(`mods/workspace-chrome/${local ? "monitor" : "server"}.svg`).size(12).flex_none().text_color(t.muted),
    div().min_w(0).truncate().text_size(z.label + 1).text_color(t.foreground).child(title),
    mono([OS[s.os] ?? s.os ?? "?", k.m.uptime != null && upFor(k.m.uptime)].filter(Boolean).join(" · "), t.dim).text_size(z.mono - 0.5),
  ]);
  const err = k.failed && h_flex().gap(6).px(z.pad + 2).py(6).items_center().border_t(1).border_color(t.border)
    .child(span("!", t.working).font_semibold()).child(words(namesHidden ? "last read failed" : `last read failed: ${s.error}`, t.dim));
  const list = tiles(s, k);
  const parts = [cpuSection(s, k), gpuSection(s, k), ramSection(s, k), diskSection(s, k), vitalsSection(s, k), err].filter(Boolean);
  return v_flex().w(Math.max(4, list.length) * (z.compact ? 98 : TILE_W)).text_size(z.label + 0.5)
    .bg(t.popover).border_t(2).border_color(t.accent).shadow_lg()
    .child(head)
    .child(h_flex().children(list))
    .when(s.cpu != null, (el) => el.child(div().px(z.pad + 2).py(z.compact ? 6 : 10).border_t(1).border_color(t.border)
      .child(scale(t, STEPS, step(s.cpu), k.load(s.cpu).fill))))
    .children(parts);
}

// kumi: one figure's plate: its name, its stack with the limit, the figure big, a note.
function tile(k, kind, { label, value, note, tip }, last) {
  const { t } = k, z = sizes(), ink = inks(value, t, kind, k.failed);
  return v_flex().id(`stats-tile-${label}`).tooltip(tip).flex_1().min_w(0).gap(z.compact ? 5 : 8).p(z.compact ? 7 : 10)
    .border_t(1).border_color(t.border).when(!last, (el) => el.border_r(1))
    .child(evaLabel(label, k.failed ? t.dim : t.muted, z.label))
    .child(h_flex().items_end().justify_between()
      .child(levels(t, level(value), { count: 10, width: z.compact ? 24 : 34, cell: z.compact ? 3 : 5, limit: limitOf(kind), color: ink.fill }))
      .child(digits(value, z.kpi, ink.text)))
    .child(div().min_w(0).truncate().font_family(MONO).text_size(9.5).text_color(t.dim).child(note || " "));
}

// kumi: the plates, in the order of the bar. No plate for what the machine doesn't tell.
function tiles(s, k) {
  const { m } = k;
  let cores = "";
  if (m.cores?.length) cores = `${m.cores.length} threads`;
  else if (m.cpuMHz != null) cores = clock(m.cpuMHz);
  const list = [
    { kind: "load", label: "CPU", value: s.cpu, note: cores, tip: "CPU load, %" },
    s.gpu != null && { kind: "load", label: "GPU", value: s.gpu, note: m.gpuName ?? "", tip: "GPU load, %" },
    { kind: "load", label: "RAM", value: s.ram, note: m.ramTotal != null && m.ramUsed != null ? usedOf(m.ramUsed, m.ramTotal) : "", tip: "Memory in use, %" },
    { kind: "disk", label: diskLabel(s), value: s.disk, note: m.diskTotal != null && m.diskFree != null ? `${sizeOf(m.diskFree, m.diskTotal)} free` : "", tip: "Disk in use, %" },
    s.temp != null && { kind: "temp", label: "Temp", value: s.temp, note: ["°C", s.tempFrom].filter(Boolean).join(" · "), tip: "Temperature, °C" },
  ].filter(Boolean);
  return list.map((x, i) => tile(k, x.kind, x, i === list.length - 1));
}

// "HDD" when the machine says its disk spins; "SSD" otherwise, as before the card knew.
const diskLabel = (s) => (s.more?.diskKind === "HDD" ? "HDD" : "SSD");

/**
 * A machine's power and temperature, for the right end of its header line, or null when the
 * machine tells neither. `t` is theme().
 * kumi: upper-case names and figures in segments, no icons (so no `mod`).
 */
export function statsSide(s, t, { compact = false } = {}) {
  if (!s || (s.watts == null && s.temp == null)) return null;
  const height = compact ? 9 : 10;
  const item = (name, v, unit, ink) => h_flex().flex_none().gap(4).items_center()
    .child(evaLabel(name, t.muted, 9)).child(digits(v, height, ink)).child(span(unit, t.dim).text_size(9));
  return h_flex().flex_none().gap(10).items_center()
    .when(s.watts != null, (el) => el.child(item("Pwr", s.watts, "W", s.error ? t.dim : t.foreground)))
    .when(s.temp != null, (el) => el.child(item("Temp", s.temp, "°", inks(s.temp, t, "temp", Boolean(s.error)).text)));
}

/**
 * One machine's row. `s` is what the collector published for it; `t` is theme().
 * Options: `id` (unique per row), `compact` (smaller type), `px` (side padding),
 * `namesHidden` (hide names is on), `machine` (its name, null for this computer),
 * `mod` (the folder the icons are in).
 */
export function statsRow(s, t, { id = "local", compact = false, px = 8, namesHidden = false, machine = null, mod = "machine-stats" } = {}) {
  const size = compact ? SIZE_COMPACT : SIZE;
  // Any figure is worth a row: a cut read can bring the disk alone ("–" for the rest).
  if (!s || (s.cpu == null && s.ram == null && s.disk == null)) {
    return h_flex().id(`stats-${id}`).flex_none().px(px).pb(5).text_size(size).text_color(t.dim)
      .when(Boolean(s?.error), (el) => el.tooltip(namesHidden ? "couldn't read this machine" : s.error))
      .child(s?.error ? "stats unavailable" : "reading stats…");
  }
  const o = { id, failed: Boolean(s.error), compact };
  const cpu = col("cpu", "CPU", "CPU load", s.cpu, "load", t, o);
  const ram = col("ram", "RAM", "Memory in use", s.ram, "load", t, o);
  const disk = col("disk", "Disk", `${diskLabel(s)} in use`, s.disk, "disk", t, o);
  const pair = (a, b) => h_flex().flex_1().min_w(compact ? PAIR_W_COMPACT : PAIR_W).gap(GAP).items_start().child(a).child(b);
  const row = h_flex().id(`stats-${id}`).flex_none().px(px).pt(3).pb(5).mb(2).gap_x(GAP).gap_y(6).items_start().text_size(size)
    .cursor_pointer().hover((st) => st.bg(t.hover))
    // Four columns: two pairs, which wrap into two lines on a very narrow sidebar.
    .when(s.gpu != null, (el) => el.flex_wrap().child(pair(cpu, col("gpu", "GPU", "GPU load", s.gpu, "load", t, o))).child(pair(ram, disk)))
    // No GPU reading (no NVIDIA GPU on Linux or Windows): no GPU column, and three columns fit
    // down to the rail's width, so they stay on one line.
    .when(s.gpu == null, (el) => el.child(cpu).child(ram).child(disk));
  // While names are hidden the card is titled by the OS's place, not the machine's name.
  let title = namesHidden ? "Remote" : machine; // kumi: if/else, not nested ternaries
  if (machine == null) title = "This computer";
  // A click opens the card, and a click outside it or Escape closes it: the pointer crosses the
  // row on its way to the spaces, where a card on hover kept opening unasked.
  // flex_none: the list's other children don't shrink; without it a list long enough to scroll
  // squashes the row.
  return Popover.new(`stats-card-${id}`).anchor("top_left")
    .flex_none().trigger(row).content(card(s, t, { title, local: machine == null, mod, namesHidden }));
}

// kumi: the status bar draws the same figures on one line and opens the same card.
export { card, digits, inks, level, limitOf };
