// What the bar and its hover card show, as plain data. Pure: no Herdr imports.
import { timeLeft, level, pace, ago } from "./format.js";
import { isShown } from "./prefs.js";
import { PROVIDERS } from "../providers/index.js";

const STALE_AFTER = 15 * 60; // s

const leftText = (w, now) => (w.resetsAt == null ? "" : timeLeft(w.resetsAt - now));

// The pace tick sits on the shown side: from the right when showing what remains.
function tickAt(elapsed, remaining) {
  if (elapsed == null) return null;
  return remaining ? 1 - elapsed : elapsed;
}

// kumi: one window on the bar. `time` is what's left before its reset, "" when it isn't to be shown:
// an amber or red window always has it, a calm one with "Always show time to reset". `shown`: the
// percent, left or used, null once the reading is from before the reset.
export function segmentView(w, now, showResetTime = false, remaining = false) {
  if (w.resetsAt != null && w.resetsAt <= now) {
    return { id: w.id, short: w.short, shown: null, used: 0, level: "ok", out: false, time: "" };
  }
  const lv = level(w.percent);
  return {
    id: w.id,
    short: w.short,
    shown: remaining ? 100 - w.percent : w.percent,
    used: w.percent,
    level: lv,
    out: w.percent >= 100,
    time: showResetTime || lv !== "ok" ? leftText(w, now) : "",
  };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const VERDICT = { "on pace": "you're on pace", ahead: "you're using it up too fast", under: "you have room to spare" };

// What the tick means, in this limit's own numbers. No tick, nothing to explain.
function tickHint(percent, p, remaining) {
  if (!p) return null;
  if (remaining) return `Tick: ${Math.round((1 - p.elapsed) * 100)}% of the time is left.\nYou have ${100 - percent}% left, so ${VERDICT[p.verdict]}.`;
  return `Tick: ${Math.round(p.elapsed * 100)}% of the time has passed.\nYou've used ${percent}%, so ${VERDICT[p.verdict]}.`;
}

function cardRow(w, now, remaining = false) {
  if (w.resetsAt != null && w.resetsAt <= now) {
    return { id: w.id, long: w.long, shown: null, level: "ok", out: false, tick: null, hint: null, left: "", detail: "reset, waiting for a new reading" };
  }
  const p = pace(w, now);
  return {
    id: w.id,
    long: w.long,
    shown: remaining ? 100 - w.percent : w.percent,
    level: level(w.percent),
    out: w.percent >= 100,
    tick: tickAt(p?.elapsed, remaining),
    hint: tickHint(w.percent, p, remaining),
    left: leftText(w, now),
    detail: "",
  };
}

// The hover panel: everything known. What's hidden is hidden from the bar only.
export function cardModel(states, now, providers = PROVIDERS, remaining = false) {
  const groups = [];
  for (const p of providers) {
    const { report = null, lastGood = null, installed = null } = states[p.id] ?? {};
    if (installed === false) continue;
    const g = { providerId: p.id, name: p.name, icon: p.icon, tint: p.tint === true, plan: null, status: "loading…", failed: false, dim: false, age: null, rows: [] };
    if (report?.status === "ok") {
      g.plan = report.plan ? cap(report.plan) : null;
      g.status = `updated ${ago(report.observedAt, now)}`;
      g.dim = now - report.observedAt > STALE_AFTER;
      g.rows = report.windows.map((w) => cardRow(w, now, remaining));
    } else if (report) {
      g.status = report.message ?? report.status;
      g.failed = true;
      g.dim = true;
      g.age = lastGood ? `Last reading ${ago(lastGood.observedAt, now)}` : null;
      g.rows = (lastGood?.windows ?? []).map((w) => cardRow(w, now, remaining));
    }
    groups.push(g);
  }
  return { groups, empty: groups.length === 0 };
}

// The panel opens on limits: settings last only until it closes. It closes closeDelay
// after the pointer leaves, and nothing reports that, so it's worked out on the way back.
export function panelOnEnter(panel, leftAt, nowMs, closeDelay) {
  return leftAt != null && nowMs - leftAt > closeDelay ? "limits" : panel;
}

// kumi: "Gemini 5h", "Gemini wk" beside their provider's logo are "5h", "wk" while no other family of
// models shows there. The panel has the whole names.
function unprefixed(segments) {
  const families = new Set(segments.map((x) => x.short.split(" ").slice(0, -1).join(" ")));
  return families.size === 1 ? segments.map((x) => ({ ...x, short: x.short.split(" ").at(-1) })) : segments;
}

// ProviderState: { report: Report|null, lastGood: Report|null, installed: true|false|null }
export function barModel(states, prefs, now, providers = PROVIDERS) {
  const groups = [];
  for (const p of providers) {
    if (!isShown(prefs, p.id)) continue;
    const st = states[p.id] ?? { report: null, lastGood: null, installed: null };
    if (st.installed === false) continue;
    let mark = null;
    let source = st.report;
    if (!st.report) {
      mark = "…";
      source = null;
    } else if (st.report.status !== "ok") {
      mark = "!";
      source = st.lastGood;
    }
    const segments = (source?.windows ?? [])
      .filter((w) => isShown(prefs, p.id, w.id))
      .map((w) => segmentView(w, now, prefs.showResetTime, prefs.showRemaining));
    const dim = mark === "!" || (source != null && now - source.observedAt > STALE_AFTER);
    groups.push({ providerId: p.id, name: p.name, icon: p.icon, tint: p.tint === true, mark, dim, segments: unprefixed(segments) });
  }
  return { groups, empty: groups.length === 0 };
}

// kumi: what the bar shows, the first of these that fits. A figure always says which window it is
// for, so names go last. First goes the title, then the gauges of the calm windows that aren't their
// provider's tightest, then these windows (the panel has them), then the rails for small stacks, the
// times (a spent window's last), the gauges, some of the space between them, and this session's
// numbers, the last one first (session: how many show).
// asked: only with "Always show time to reset", where the gauges give way to the times.
// windows: "all", "two" (the tightest, the next one, and any low one), "main" (without the next one)
// or "one", the tightest. gauge: "rail", "main" (a rail for the main ones only), "stack" or "".
const FULL = { title: "word", windows: "all", gauge: "rail", names: true, times: "all", tight: false, asked: false, session: 3 };
const MAIN = { ...FULL, title: "", windows: "main", gauge: "main" };
const FITS = [
  FULL, { ...FULL, title: "kanji" }, { ...FULL, title: "" },
  { ...MAIN, windows: "all" }, { ...MAIN, windows: "two" }, MAIN, { ...MAIN, gauge: "stack" },
  { ...MAIN, gauge: "", asked: true }, { ...MAIN, gauge: "", tight: true, asked: true },
  { ...MAIN, times: "low" }, { ...MAIN, gauge: "stack", times: "low" }, { ...MAIN, gauge: "stack", times: "out" },
  { ...MAIN, windows: "one", gauge: "stack", times: "out" }, { ...MAIN, gauge: "", times: "out" },
  ...["out", ""].map((times) => ({ ...MAIN, windows: "one", gauge: "", times })),
  { ...MAIN, windows: "one", gauge: "", times: "", tight: true },
  ...[2, 1].map((session) => ({ ...MAIN, windows: "one", gauge: "", times: "", tight: true, session })),
  { ...MAIN, windows: "one", gauge: "", times: "out", tight: true, session: 0 },
  { ...MAIN, windows: "one", gauge: "", times: "", tight: true, session: 0 },
  { ...MAIN, windows: "one", gauge: "", times: "", tight: true, session: 0, names: false },
];
const TITLE = { word: 44, kanji: 30 };
export const GAUGE = { rail: 41, stack: 16 };

const byUse = (g) => g.segments.slice().sort((a, b) => b.used - a.used);

/** Whether a window is one that matters: its provider's tightest, or a low one. */
export const isMain = (g, x) => x.level !== "ok" || byUse(g)[0] === x;

/** The windows shown, in their own order. */
export function windowsShown(g, fit) {
  if (fit.windows === "all") return g.segments;
  const [first, next] = byUse(g);
  if (fit.windows === "one") return first ? [first] : [];
  return g.segments.filter((x) => isMain(g, x) || (fit.windows === "two" && x === next));
}

/** The gauge a window has: "rail", "stack" or "". */
export function gaugeOf(g, x, fit) {
  if (fit.gauge !== "main") return fit.gauge;
  return isMain(g, x) ? "rail" : "";
}

/** Whether a window's time shows. */
export function timeShown(x, fit) {
  if (x.time === "" || fit.times === "") return false;
  if (fit.times === "out") return x.out;
  return fit.times === "all" || x.level !== "ok";
}

// Rough widths, over rather than under: a clipped figure would be a wrong one.
function segmentWidth(g, x, fit, s) {
  const name = fit.names || x.out ? x.short.length * 6.8 + 5 : 0;
  const time = timeShown(x, fit) ? x.time.length * (s.mono - 1) * 0.64 + 5 : 0;
  if (x.out) return name + 24 + time + 12;
  const digits = Math.max(2, String(x.shown ?? "").length);
  const gauge = gaugeOf(g, x, fit);
  return name + (gauge ? GAUGE[gauge] + 5 : 0) + digits * (s.compact ? 6.6 : 7.9) + time;
}

// This session's numbers, with the line after them.
function sessionWidth(numbers, fit, s) {
  if (!fit.session) return 0;
  const shown = numbers.slice(0, fit.session);
  if (!shown.length) return 0;
  const digit = s.compact ? 6.6 : 7.9, [line, gap] = fit.tight ? [7, 6] : [15, 10];
  return shown.reduce((w, n) => w + n.name.length * 6.8 + 5 + Math.max(2, n.text.length) * digit + gap, line);
}

/**
 * What the bar shows in `width` px. `numbers`: this session's, beside the limits.
 * `times`: every window's time was asked for.
 * @param {{ width: number, numbers?: { name: string, text: string }[], bars?: boolean, times?: boolean, kanji?: boolean, s: { compact: boolean, mono: number } }} o
 */
export function fitBar(model, o) {
  const { width, numbers = [], bars = true, times = false, kanji = true, s } = o;
  /** @param {typeof FULL} fit */
  const need = (fit) => 38 + sessionWidth(numbers, fit, s) + (fit.title === "word" ? TITLE.word + 14 : 0) + (fit.title && kanji ? TITLE.kanji + 8 : 0)
    + model.groups.reduce((sum, g) => {
      const list = windowsShown(g, fit);
      return sum + 13 + (fit.tight ? 5 : 14) + (g.mark != null ? 34 : 0) + list.reduce((a, x) => a + segmentWidth(g, x, fit, s) + 8, 0);
    }, 0);
  const list = FITS.map((f) => ({ ...f, gauge: bars ? f.gauge : "" })).filter((f) => (kanji || f.title !== "kanji") && (times || !f.asked));
  return list.find((f) => need(f) <= width) ?? list.at(-1);
}
