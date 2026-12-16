// The vitals row: CPU, GPU, RAM and disk, each an icon and its figure over a thin load bar.
// Power and temperature go on the machine's header line (statsSide). A click on the row opens
// the detail card.
// Drawn by machine-stats' own panel and by spaces-sidebar under each machine header:
//   const s = currentStats(shared(STATS_KEY), machine);
//   header.child(statsSide(s, theme()));   // null without power and temperature
//   if (s) items.push(statsRow(s, theme(), { id: machine ?? "local", machine, mod: MOD }));
// `mod` is the folder the icons are read from (stat-*.svg, the same files in both mods).
// The same file is in machine-stats and spaces-sidebar (a mod imports from its own folder only,
// docs/check-shared.py): change both copies together.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Popover } from "gpui-base";
import * as alias from "./alias.js";
// kumi: the EVA look (eva.js): upper-case names, kanji, cell meters, the terminal font.
import { cells, heading as evaHeading, kanji, kanjiOn, label as evaLabel, monoFont } from "./eva.js";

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

// Where a figure turns to the first and the second high color: a load from 70% and 85%, a
// disk's fill from 85% and 95% (a disk three quarters full is no news).
const LOAD = [70, 85];
const FULL = [85, 95];

// A high figure's color, or null below the first mark: magenta, then bright magenta. Not yellow
// and red, which the sidebar uses for Working and Needs you. Theme colors, so light and dark
// both read. By the figure as drawn (rounded), so "70%" is never in the under-70 color.
function high(v, t, [first, second] = LOAD) {
  if (v == null) return null;
  const n = Math.round(v);
  if (n >= second) return t.ansi13; // kumi: if, not nested ternaries
  return n >= first ? t.ansi5 : null;
}

// A figure is plain ink until it is high: the color is the bar's, blue for a load and neutral
// for a disk, and both take the high color together. A failed read's last figures are dim.
const kinds = (t) => ({ load: { marks: LOAD, fill: t.ansi4 }, disk: { marks: FULL, fill: t.muted } });
function inks(v, t, kind, failed) {
  const k = kinds(t)[kind];
  const hot = high(v, t, k.marks);
  return failed ? { text: t.dim, fill: t.dim } : { text: hot ?? t.foreground, fill: hot ?? k.fill };
}

const icon = (mod, name) => svg(`mods/${mod}/stat-${name}.svg`).flex_none();

// A load bar: a thin track on `border`, filled by the figure. kumi: square (EVA).
function bar(v, fill, t, h) {
  const n = v == null ? 0 : Math.round(Math.min(100, Math.max(0, v)));
  return div().flex_none().w_full().h(h).bg(t.border).overflow_hidden()
    .when(n > 0, el => el.child(div().h_full().w(`${n}%`).bg(fill)));
}

// One column of the row: the icon and its figure, over the bar. The icon's name is its tooltip.
function col(name, tip, v, kind, t, { id, mod, failed, size }) {
  const ink = inks(v, t, kind, failed);
  return v_flex().id(`stats-${id}-${name}`).flex_1().min_w(0).gap(3).tooltip(tip)
    .child(h_flex().gap(4).items_center()
      .child(icon(mod, name).size(size + 1).text_color(failed ? t.dim : t.muted))
      .child(div().min_w(0).truncate().font_semibold().text_color(ink.text).child(pct(v))))
    .child(bar(v, ink.fill, t, 2));
}

// The detail card, in the sidebar's own face, with every figure and path in the mono one.
// Load bars and per-core bars take the row's colors. It is kept calm: one pattern a line (what
// it is, then its figure flush right), full ink for a section's name, its percentage and a
// disk's path only, and a hairline between sections.
// kumi: the mono face is the person's terminal font (eva.js), not a font named here.
const MONO = monoFont();
const CARD_W = 380;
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
// A load bar's height on the card, and a disk's, one of several; the row's is 2.
const BAR_H = 4;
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
  return v_flex().flex_none().w(CORE_W).h(CORE_H).justify_end().bg(t.border)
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

// A section's first line: its icon and name, what it is (a chip's name, a size) and, flush
// right, its figure.
/** @param {any} mod @param {any} name @param {any} label @param {any} t
 *  @param {{ detail?: any, value?: any, ink?: any }} [figure] the figure flush right */
// A section's first line: its icon and name, what it is (a chip's name, a size) and, flush
// right, its figure.
// kumi: EVA: the name in upper case, its kanji after it when they are on.
/** @param {any} mod @param {any} name @param {any} label @param {any} t
 *  @param {{ detail?: any, value?: any, ink?: any }} [figure] the figure flush right */
function heading(mod, name, label, t, { detail, value, ink } = {}) {
  return h_flex().gap(6).items_center().whitespace_nowrap()
    .child(icon(mod, name).size(13).text_color(t.muted))
    .child(evaLabel(label, t.foreground, 11).font_semibold())
    .when(Boolean(KANJI[name]) && kanjiOn(), el => el.child(kanji(KANJI[name], t.dim, 11)))
    .child(h_flex().flex_1().min_w(0).gap(5).items_center().children([detail].flat().filter(Boolean)))
    .when(value != null, el => el.child(mono(value, ink ?? t.foreground).font_semibold()));
}
// kumi: each section's kanji.
const KANJI = { cpu: "演算", gpu: "画像", ram: "記憶", disk: "容量", power: "電力", temp: "温度" };
const section = (...lines) => v_flex().gap(7).children(lines.filter(Boolean));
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
    // Every line under a section's first is one of these: what it is, and its figure flush right.
    pair: (label, value) => ends(span(label, t.muted), mono(value, soft)),
  };
}

function cpuSection(s, k) {
  const { t, m, mod, load, pair } = k;
  // "P-cores ▮▮▮▮▮▮  1.48 GHz": the boxes wrap under each other when a machine has many.
  const cores = (label, loads, mhz) => ends(
    [span(label, t.muted).w(CORE_LABEL_W), div().flex_1().min_w(0).child(coreBars(loads, t, k.failed))],
    mhz != null && mono(clock(mhz), k.soft));
  const many = m.cores?.length > 0;
  return section(
    heading(mod, "cpu", "CPU", t, { detail: m.cpuName && words(cpuLabel(m.cpuName), t.muted), value: pct(s.cpu), ink: load(s.cpu).text }),
    bar(s.cpu, load(s.cpu).fill, t, BAR_H),
    ...(m.clusters ?? []).map(c => cores(`${c.label}-cores`, c.cores, c.mhz)),
    many && cores("Cores", m.cores, m.cpuMHz),
    !many && m.cpuMHz != null && pair("Clock", clock(m.cpuMHz)),
  );
}

// Null without a GPU figure or name.
function gpuSection(s, k) {
  const { t, m, mod, load, pair } = k;
  // kumi: startsWith, not a regex with a caret.
  const apple = s.os === "mac" && (m.cpuName ?? "").startsWith("Apple");
  const gpuName = m.gpuName ?? (apple ? `${cpuLabel(m.cpuName)} GPU` : null);
  if (s.gpu == null && !gpuName) return null;
  const known = s.gpu != null;
  return section(
    heading(mod, "gpu", "GPU", t, { detail: gpuName && words(gpuName, t.muted), value: known ? pct(s.gpu) : null, ink: load(s.gpu).text }),
    known && bar(s.gpu, load(s.gpu).fill, t, BAR_H),
    m.vramTotal != null && m.vramUsed != null && pair("VRAM", usedOf(m.vramUsed, m.vramTotal)),
    m.gpuMem != null && pair("Unified memory", `${gb(m.gpuMem)} GB`),
    m.gpuMHz != null && pair("Clock", clock(m.gpuMHz)),
  );
}

function ramSection(s, k) {
  const { t, m, mod, load, pair } = k;
  const ramSizes = m.ramTotal != null && m.ramUsed != null;
  return section(
    heading(mod, "ram", "RAM", t, { detail: ramSizes && mono(sizeOf(m.ramTotal), t.muted), value: pct(s.ram), ink: load(s.ram).text }),
    bar(s.ram, load(s.ram).fill, t, BAR_H),
    ramSizes && pair("Used", sizeOf(m.ramUsed, m.ramTotal)),
    ramSizes && pair("Free", sizeOf(m.ramTotal - m.ramUsed, m.ramTotal)),
    m.swapTotal > 0 && m.swapUsed != null && pair("Swap", usedOf(m.swapUsed, m.swapTotal)),
  );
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
  const { t, m, mod, full, pair } = k;
  const fake = madeUp();
  if (m.disks?.length) {
    const head = heading(mod, "disk", "Disks", t).children(diskCells(span("free", t.dim), span("size", t.dim), span("used", t.dim)));
    return section(head, ...m.disks.map((d) => diskLine(s, k, d, fake)));
  }
  return section(
    heading(mod, "disk", "Disk", t, { detail: m.diskKind && span(m.diskKind, t.muted), value: pct(s.disk), ink: full(s.disk).text }),
    bar(s.disk, full(s.disk).fill, t, BAR_H),
    m.diskTotal != null && m.diskFree != null && pair("Free", sizeOf(m.diskFree, m.diskTotal)),
    m.diskTotal != null && pair("Size", sizeOf(m.diskTotal)));
}

// Where the power and the temperature are read from, and the power's split, beside each name.
// Null without either.
function vitalsSection(s, k) {
  const { t, mod, ink } = k;
  const split = [["CPU", s.cpuW], ["GPU", s.gpuW]].filter(([, w]) => w != null).map(([n, w]) => `${n} ${int(w)} W`);
  const power = s.watts != null && heading(mod, "power", "Power", t, { detail: words([s.wattsFrom, ...split].filter(Boolean).join(" · "), t.muted), value: `${int(s.watts)} W`, ink });
  const temp = s.temp != null && heading(mod, "temp", "Temperature", t, { detail: s.tempFrom && words(s.tempFrom, t.muted), value: `${int(s.temp)}°C`, ink });
  return (power || temp) ? section(power, temp) : null;
}

// kumi: EVA: MACHINE and its kanji, the machine and its OS; four figure tiles (CPU, RAM, disk,
// temperature or GPU), big, over a cell meter; then the details. Square, framed in `raised`.
function card(s, t, { title, local, mod, namesHidden }) {
  const k = cardInks(s, t, mod, namesHidden);
  const head = h_flex().gap(6).items_center().whitespace_nowrap()
    .child(evaHeading(t, "Machine", "機体監視"))
    .child(svg(`mods/workspace-chrome/${local ? "monitor" : "server"}.svg`).size(12).flex_none().text_color(t.muted))
    .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(title))
    .child(span([OS[s.os] ?? s.os ?? "?", k.m.uptime != null && upFor(k.m.uptime)].filter(Boolean).join(" · "), t.dim));
  const rule = () => div().flex_none().w_full().h(1).bg(t.border);
  const err = k.failed && h_flex().gap(6).items_center().child(span("!", t.ansi5)).child(words(namesHidden ? "last read failed" : `last read failed: ${s.error}`, t.dim));
  // Sections apart, each under a hairline: the space between two is wider than inside one.
  const parts = [cpuSection(s, k), gpuSection(s, k), ramSection(s, k), diskSection(s, k), vitalsSection(s, k), err]
    .filter(Boolean).flatMap((part) => [rule(), part]);
  return v_flex().w(CARD_W).p(12).gap(10).text_size(11)
    .bg(t.popover).border_1().border_color(t.raised).shadow_lg()
    .children([head, tiles(s, k), ...parts]);
}

// kumi: one figure tile: its name and kanji, the figure big with its unit, a cell meter, a note.
function tile(k, name, label, value, unit, ink, note) {
  const { t } = k;
  const n = value == null ? 0 : value;
  return v_flex().flex_1().min_w(0).gap(5).px(10).py(8).bg(t.surface)
    .child(h_flex().gap(5).items_center().child(evaLabel(label, t.muted, 10))
      .child(div().flex_1()).when(Boolean(KANJI[name]) && kanjiOn(), el => el.child(kanji(KANJI[name], t.dim, 10))))
    .child(h_flex().items_baseline().gap(2)
      .child(div().font_family(MONO).text_size(24).font_semibold().text_color(ink.text).child(value == null ? "–" : String(int(value))))
      .child(div().font_family(MONO).text_size(10).text_color(t.muted).child(unit)))
    .child(cells(unit === "%" ? n : Math.min(100, n), 24, ink.fill))
    .child(div().min_w(0).truncate().font_family(MONO).text_size(9.5).text_color(t.dim).child(note || " "));
}

// kumi: the four tiles, two by two with a hairline between: CPU and RAM, the disk and the
// temperature (the GPU when the machine tells no temperature).
function tiles(s, k) {
  const { t, m, load, full } = k;
  let cores = "";
  if (m.cores?.length) cores = `${m.cores.length} threads`;
  else if (m.cpuMHz != null) cores = clock(m.cpuMHz);
  const ram = m.ramTotal != null && m.ramUsed != null ? usedOf(m.ramUsed, m.ramTotal) : "";
  const disk = m.diskTotal != null && m.diskFree != null ? `${sizeOf(m.diskFree, m.diskTotal)} free` : diskLabel(s);
  let last = tile(k, "gpu", "GPU", s.gpu, "%", load(s.gpu), m.gpuName ?? "");
  if (s.temp != null) last = tile(k, "temp", "Temp", s.temp, "°C", { text: k.ink, fill: t.muted }, s.tempFrom ?? "");
  const row = (a, b) => h_flex().gap(1).bg(t.border).child(a).child(b);
  return v_flex().gap(1).bg(t.border).border_1().border_color(t.border)
    .child(row(tile(k, "cpu", "CPU", s.cpu, "%", load(s.cpu), cores), tile(k, "ram", "RAM", s.ram, "%", load(s.ram), ram)))
    .child(row(tile(k, "disk", diskLabel(s), s.disk, "%", full(s.disk), disk), last));
}

// "HDD" when the machine says its disk spins; "SSD" otherwise, as before the card knew.
const diskLabel = (s) => (s.more?.diskKind === "HDD" ? "HDD" : "SSD");

/**
 * A machine's power and temperature, for the right end of its header line, or null when the
 * machine tells neither. `t` is theme().
 * kumi: EVA: upper-case names and figures in the terminal font, no icons (so no `mod`).
 */
export function statsSide(s, t, { compact = false } = {}) {
  if (!s || (s.watts == null && s.temp == null)) return null;
  const size = compact ? SIZE_COMPACT : SIZE;
  const ink = s.error ? t.dim : t.foreground;
  const item = (name, text) => h_flex().flex_none().gap(4).items_center()
    .child(evaLabel(name, t.muted, size))
    .child(div().font_family(MONO).font_medium().text_color(ink).child(text));
  return h_flex().flex_none().gap(10).items_center().text_size(size)
    .when(s.watts != null, (el) => el.child(item("Pwr", `${int(s.watts)}W`)))
    .when(s.temp != null, (el) => el.child(item("Temp", `${int(s.temp)}°`)));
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
  const o = { id, mod, failed: Boolean(s.error), size };
  const cpu = col("cpu", "CPU", s.cpu, "load", t, o);
  const ram = col("ram", "RAM", s.ram, "load", t, o);
  const disk = col("disk", diskLabel(s), s.disk, "disk", t, o);
  const pair = (a, b) => h_flex().flex_1().min_w(compact ? PAIR_W_COMPACT : PAIR_W).gap(GAP).items_start().child(a).child(b);
  const row = h_flex().id(`stats-${id}`).flex_none().px(px).pt(3).pb(5).mb(2).gap_x(GAP).gap_y(6).items_start().text_size(size)
    .cursor_pointer().hover((st) => st.bg(t.hover))
    // Four columns: two pairs, which wrap into two lines on a very narrow sidebar.
    .when(s.gpu != null, (el) => el.flex_wrap().child(pair(cpu, col("gpu", "GPU", s.gpu, "load", t, o))).child(pair(ram, disk)))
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
export { card, inks, icon, pct };
