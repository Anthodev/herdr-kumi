// kumi: from Orca's usage-limits (Apache-2.0); see licenses/.
// Helpers invoke the CLIs without handling tokens, except OpenCode Go's: it has no CLI, so its
// helper hands the Go key to curl. Keep usage-limits.* keys for existing settings.
// kumi: the Console look (eva.js): the bar's windows as graduated rails with their 10% limit and
// figures in segments, what is spent as a red outline; the panel as a table of the same rails.
import { View, div, image, svg } from "gpui-kit";
import { HoverCard, h_flex, v_flex } from "gpui-base";
import { exec, focused, theme, props, shared, setShared, appHome, checking } from "herdr";
import { PROVIDERS } from "./providers/index.js";
import { barModel, cardModel, fitBar, GAUGE, gaugeOf, panelOnEnter, timeShown, windowsShown } from "./lib/view.js";
import { effectivePrefs, isOnBar, isShown, toggleOnBar, toggleProvider, toggleShowBars, toggleShowRemaining, toggleShowResetTime, toggleWindow } from "./lib/prefs.js";
import { parseSession, sessionOnBar, sessionView } from "./lib/session.js";
import { nextState } from "./lib/state.js";
import { gauge, heading, iconButton, kanji, kanjiOn, label, levels, mix, monoFont, popHead, seg7, sizes, tableHead, th, toggle, unzoom, veil } from "./eva.js";

/** @typedef {import("gpui-kit").Color} Color */

const MOD = "kumi-quota"; // kumi: this mod's folder (helpers, icons)
const KEY_STATE = "usage-limits.state";
const KEY_PREFS = "usage-limits.prefs";
const KEY_REFRESH = "usage-limits.refresh";
const FETCH_EVERY = 5 * 60;       // s, installed providers
const MISSING_EVERY = 60 * 60;    // s, not-installed providers
const REFRESH_COOLDOWN = 30;      // s
const SESSION_EVERY = 10 * 1000;   // ms, at most this often on hover
const AGENTS = { "claude-code": "claude", codex: "codex" }; // Herdr's app name → session.sh
// kumi: the panel's table: its rail, the figure and the time left, in px, for each density.
const NORMAL = { width: 470, rail: 160, high: 16, digits: 14, value: 40, left: 58, icon: 15, row: 24 };
const COMPACT = { width: 400, rail: 120, high: 14, digits: 11, value: 34, left: 54, icon: 13, row: 19 };
const table = (s) => (s.compact ? COMPACT : NORMAL);
const LIMIT = 10;                    // %, left of a quota: its limit (used: 90)
const CONTEXT_LIMIT = 80;            // %, of a session's context
const PANEL_OPEN_DELAY = 350;       // ms, so passing over the bar doesn't flash it
const PANEL_CLOSE_DELAY = 300;      // ms, lets the pointer cross from the bar to the card
const DATA_NOTE = "Data: claude, codex and agy CLIs, OpenCode Go API; session logs.";

const now = () => Math.floor(Date.now() / 1000);
// kumi: typed (shared state is unknown to the checker).
const states = () => /** @type {Record<string, any>} */ (shared(KEY_STATE) ?? {});
const refreshedAt = () => Number(shared(KEY_REFRESH) ?? 0);

// kumi: calm in `calm`, then `working`, then `blocked` (the theme's own alert colors).
/** @param {Record<string, Color>} t @param {Color} calm @returns {Color} */
function levelColor(level, t, calm) {
  if (level === "hot") return t.blocked;
  return level === "warn" ? t.working : calm;
}

// kumi: a percent in segments: plain until it's low (or high), two dashes with no reading.
/** @param {Record<string, Color>} t */
function figure(shown, level, height, t) {
  if (shown == null) return seg7("--", height, t.dim);
  return seg7(String(shown).padStart(2, " "), height, levelColor(level, t, t.foreground));
}

// kumi: a one-color glyph (`tint`, fill="currentColor") takes the ink; image() would draw it black.
/** @param {Record<string, Color>} t */
function providerIcon(p, t, size = 13) {
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(t.foreground) : image(p.icon).size(size).flex_none();
}

// kumi: a window's rail. What is left empties toward its limit on the left, what is used fills
// toward it on the right; without a reading, neither bar nor warning.
/** @param {Record<string, Color>} t */
function rail(x, remaining, width, height, t) {
  const o = { width, height, limit: remaining ? LIMIT : 100 - LIMIT, low: remaining };
  const none = veil(t.dim, "00");
  if (x.shown == null) return gauge(t, remaining ? 100 : 0, { ...o, color: none, limitColor: t.dim, pointer: none });
  if (remaining) return gauge(t, x.shown, { ...o, color: levelColor(x.level, t, t.accent) });
  // Used up, the bar would be all red: an outline instead, and a softer red just before that.
  if (x.out) {
    return div().relative().flex_none().w(width).h(height).child(gauge(t, 0, { ...o, pointer: none }))
      .child(div().absolute().left(0).top(0).w(width).h(height < 13 ? height - 5 : height - 7).border(1).border_color(t.blocked));
  }
  return gauge(t, x.shown, { ...o, color: levelColor(x.level, t, t.accent), limitColor: x.level === "hot" ? mix(t.popover, t.blocked, 0.6) : t.blocked });
}

// kumi: a spent window: a red outline, the one place it shows in red.
/** @param {Record<string, Color>} t @param {number} height @param {import("gpui-kit").NativeElement[]} parts */
function spent(t, height, parts) {
  return h_flex().flex_none().h(height).px(height < 18 ? 3 : 5).gap(5).items_center().border(1).border_color(t.blocked).children(parts);
}

export default class UsageLimits extends View {
  init(_props, cx) {
    this.width = 0;
    this.panel = "limits"; // or "settings"
    this.leftAt = null;    // ms, when the pointer left the bar and the panel
    this.terminal = null;  // the focused terminal the session below belongs to
    this.session = null;   // { data: Session, title } or null
    this.sessionAt = 0;    // ms, last session read
    this.sessionBusy = false;
    this.lastFetch = {};   // providerId → epoch s of last attempt
    this.busy = {};        // providerId → fetch in flight
    this.seenRefresh = refreshedAt();
    // kumi: no CLI runs during `herdr-app check`.
    if (checking()) return;
    this.tick(cx, true);
    cx.timer.every(60 * 1000, (cx) => this.tick(cx, false));
  }

  // Fetch whatever is due, then redraw (countdowns and pace move every minute).
  tick(cx, force) {
    const st = states();
    for (const p of PROVIDERS) {
      const every = st[p.id]?.installed === false ? MISSING_EVERY : FETCH_EVERY;
      if (force || now() - (this.lastFetch[p.id] ?? 0) >= every) this.fetch(p, cx);
    }
    this.readSession(cx);
    cx.notify();
  }

  fetch(p, cx) {
    if (this.busy[p.id]) return;
    this.busy[p.id] = true;
    this.lastFetch[p.id] = now();
    cx.spawn(async (cx) => {
      let next;
      const prev = states()[p.id] ?? { report: null, lastGood: null, installed: null };
      try {
        const r = await exec("sh", [`${appHome()}/mods/${MOD}/${p.helper}`]);
        next = r.code === 127 ? nextState(prev, null, false) : nextState(prev, p.parse(r.stdout, now()), true);
      } catch (e) {
        // kumi: typed (a rejection's reason is unknown).
        const message = e instanceof Error ? e.message : String(e);
        next = { ...prev, report: { status: "error", message, plan: null, observedAt: now(), source: p.helper, windows: [] } };
      }
      this.busy[p.id] = false;
      setShared(KEY_STATE, { ...states(), [p.id]: next });
      cx.notify();
    });
  }

  // Terminal → its agent's process → that process's session. Any step failing means
  // no block at all: another session's numbers would be worse than none.
  readSession(cx) {
    if (this.sessionBusy) return; // a hung hc mustn't pile up; it re-reads below if focus moved
    const terminal = this.terminal;
    this.sessionAt = Date.now();
    if (!terminal) {
      this.session = null;
      return;
    }
    this.sessionBusy = true;
    cx.spawn(async (cx) => {
      let next = null;
      try {
        const info = JSON.parse((await exec("hc", ["get", terminal])).stdout);
        const app = AGENTS[info.status?.app];
        const pid = info.foreground?.pid;
        if (app && pid) {
          const r = await exec("sh", [`${appHome()}/mods/${MOD}/helpers/session.sh`, app, String(pid)]);
          const data = r.code === 0 ? parseSession(r.stdout, app) : null;
          if (data) next = { data, title: (info.cwd ?? "").split("/").pop() };
        }
      } catch {
        next = null;
      } finally {
        this.sessionBusy = false;
      }
      if (terminal !== this.terminal) {
        this.readSession(cx); // focus moved on while this was reading
        return;
      }
      this.session = next;
      cx.notify();
    });
  }

  cooling() {
    return now() - Math.floor(refreshedAt() / 1000) < REFRESH_COOLDOWN;
  }

  refresh(cx) {
    if (!this.cooling()) setShared(KEY_REFRESH, Date.now());
    cx.notify();
  }

  // Herdr's props come from props(), not init's first argument (shipped mods ignore it too).
  prefs() {
    return effectivePrefs(shared(KEY_PREFS), props());
  }

  hover(on, cx) {
    if (!on) {
      this.leftAt = Date.now();
      return;
    }
    this.panel = panelOnEnter(this.panel, this.leftAt, Date.now(), PANEL_CLOSE_DELAY);
    this.leftAt = null;
    if (Date.now() - this.sessionAt >= SESSION_EVERY) this.readSession(cx);
    cx.notify();
  }

  show(panel, cx) {
    this.panel = panel;
    cx.notify();
  }

  // kumi: one window on the bar: its name, its rail (or a small stack), its figure, its time.
  segment(g, x, fit, remaining, t) {
    const s = sizes(), kind = gaugeOf(g, x, fit);
    const ink = x.out ? t.blocked : t.dim;
    const name = fit.names || x.out ? [label(x.short, ink, 10)] : [];
    const time = [];
    if (timeShown(x, fit)) time.push(div().flex_none().whitespace_nowrap().font_family(monoFont()).text_size(s.mono - 1).text_color(x.out ? t.blocked : t.muted).child(x.time));
    if (x.out) return spent(t, s.compact ? 15 : 18, [...name, label("Out", t.blocked, 10), ...time]);
    const parts = [...name];
    if (kind === "rail") parts.push(rail(x, remaining, GAUGE.rail, s.compact ? 11 : 14, t));
    if (kind === "stack") parts.push(levels(t, x.shown ?? 0, { count: 5, width: GAUGE.stack - 4, cell: 2, limit: 101, color: levelColor(x.level, t, t.accent) }));
    return h_flex().flex_none().gap(5).items_center().children([...parts, figure(x.shown, x.level, s.compact ? 10 : 12, t), ...time]);
  }

  // kumi: no reading yet, or a failed one: said in the bar's own quiet ink.
  mark(text, t) {
    const s = sizes();
    return h_flex().flex_none().h(s.compact ? 15 : 18).px(4).items_center().border(1).border_color(t.raised)
      .child(label(text === "!" ? "Err" : text, t.muted, 10));
  }

  compactGroup(g, fit, remaining, t) {
    return h_flex().id(`ul-${g.providerId}`).gap(fit.tight ? 5 : 8).items_center().flex_none().opacity(g.dim ? 0.55 : 1)
      .child(providerIcon(g, t))
      .when(g.mark != null, (e) => e.child(this.mark(g.mark, t)))
      .children(windowsShown(g, fit).map((x) => this.segment(g, x, fit, remaining, t)));
  }

  // kumi: this session's numbers, when asked for on the bar.
  sessionNumbers(numbers, fit, t) {
    const s = sizes();
    const value = (n) => {
      if (n.value != null) return figure(n.value, n.level, s.compact ? 10 : 12, t);
      return div().whitespace_nowrap().font_family(monoFont()).text_size(s.mono).text_color(t.foreground).child(n.text);
    };
    return h_flex().gap(fit.tight ? 6 : 10).items_center().flex_none().children(numbers.map((n) => h_flex().flex_none().gap(5).items_center()
      .child(label(n.name, t.dim, 10)).child(value(n))));
  }

  // kumi: the bar's title, as much of it as fits.
  title(fit, remaining, t) {
    const s = sizes(), name = remaining ? "Quota" : "Used";
    if (!fit.title) return [];
    const word = [kanji(name, t.muted, s.compact ? 11 : 15)].filter(Boolean);
    if (fit.title === "kanji") return word;
    return [h_flex().flex_none().gap(8).items_center().children(word).child(label(name, t.muted, s.label))];
  }

  renderBar() {
    const t = /** @type {Record<string, Color>} */ (theme());
    const s = sizes();
    const st = states();
    const prefs = this.prefs();
    const remaining = prefs.showRemaining;
    const model = barModel(st, prefs, now());
    const numbers = sessionOnBar(this.session?.data, prefs);
    const fit = fitBar(model, { width: unzoom(this.width) || Infinity, numbers, bars: prefs.showBars, times: prefs.showResetTime, kanji: kanjiOn(), s });
    const left = props()?.align === "left", gap = s.compact ? 10 : 12;
    const root = h_flex().id("root").size_full().px(s.compact ? 4 : 5).gap(2).items_center().overflow_hidden()
      .when(left, (e) => e.justify_start()).when(!left, (e) => e.justify_end())
      .bg(t.chrome).text_size(s.mono).text_color(t.muted)
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });
    // Only the limits themselves open the panel, not the empty rest of the block.
    // kumi: QUOTA and its kanji lead; "used" when the bar shows what's used.
    const content = h_flex().id("ul-content").h_full().px(6).gap(fit.tight ? 6 : gap).items_center().flex_none()
      .hover((h) => h.bg(t.hover)).on_hover((on, cx) => this.hover(on, cx))
      .children(this.title(fit, remaining, t));
    if (numbers.length && fit.session) {
      content.child(this.sessionNumbers(numbers.slice(0, fit.session), fit, t));
      if (!model.empty) content.child(div().w(1).h(12).bg(t.raised).flex_none());
    }
    if (model.empty) content.child(div().id("ul-empty").child(svg(`mods/${MOD}/icons/gauge.svg`).size(13)));
    model.groups.forEach((g) => content.child(this.compactGroup(g, fit, remaining, t)));
    const panel = cardModel(st, now(), undefined, remaining);
    // With no CLI installed there are no limits to show, so settings are all there is.
    const body = this.panel === "settings" || panel.empty ? this.settings(!panel.empty, t) : this.limits(panel, t);
    return root.child(HoverCard.new("ul-panel").anchor(left ? "bottom_left" : "bottom_right").open_delay(PANEL_OPEN_DELAY).close_delay(PANEL_CLOSE_DELAY)
      .trigger(content)
      .content(body))
      .child(this.refreshButton("ul-bar-refresh", t));
  }

  // kumi: refresh, resting for a moment after each use.
  refreshButton(id, t) {
    if (!this.cooling()) return iconButton(t, id, `mods/${MOD}/icons/refresh.svg`, "Refresh now").on_click((_e, cx) => this.refresh(cx));
    return h_flex().id(id).flex_none().size(sizes().compact ? 18 : 22).items_center().justify_center().tooltip("Refreshing…")
      .child(svg(`mods/${MOD}/icons/refresh.svg`).size(14).text_color(veil(t.dim, "80")));
  }

  // kumi: a window's name: what it covers gives way, never which window it is.
  windowName(r, t) {
    const at = r.long.lastIndexOf(" · ");
    return h_flex().flex_1().min_w(0).text_color(t.muted)
      .child(div().min_w(0).truncate().child(at < 0 ? r.long : r.long.slice(0, at)))
      .when(at >= 0, (e) => e.child(div().flex_none().whitespace_nowrap().child(`\u00a0· ${r.long.slice(at + 3)}`)));
  }

  // kumi: the rail, with a small mark over it where an even pace would be now.
  paced(r, remaining, t) {
    const { rail: width, high } = table(sizes());
    return div().relative().flex_none().w(width).h(high).child(rail(r, remaining, width, high, t))
      .when(r.tick != null, (e) => e.child(div().absolute().top(-3).left(Math.round((width - 1) * r.tick) - 1).size(3).bg(t.muted)));
  }

  cardRow(r, providerId, t) {
    const s = sizes(), w = table(s), remaining = this.prefs().showRemaining;
    return v_flex()
      .child(h_flex().id(`ul-row-${providerId}-${r.id}`).h(w.row).pl(w.icon + 9).gap(9).items_center()
        .when(r.hint != null, (e) => e.tooltip(r.hint))
        .child(this.windowName(r, t))
        .child(this.paced(r, remaining, t))
        .child(h_flex().w(w.value).flex_none().justify_end()
          .child(r.out ? spent(t, s.plate, [label("Out", t.blocked, 10)]) : figure(r.shown, r.level, w.digits, t)))
        .child(div().w(w.left).flex_none().flex().justify_end().whitespace_nowrap().font_family(monoFont()).text_size(s.mono).text_color(t.muted).child(r.left)))
      .when(r.detail !== "", (e) => e.child(div().pl(w.icon + 9).pb(3).text_size(s.label).text_color(t.dim).truncate().child(r.detail)));
  }

  // kumi: the provider's logo and name, its plan on a quiet plate, how old the reading is.
  cardGroup(g, t) {
    const s = sizes(), w = table(s);
    return v_flex()
      .child(h_flex().h(w.row).gap(9).items_center()
        .child(providerIcon(g, t, w.icon))
        .child(label(g.name, t.foreground, s.label))
        .when(g.plan != null, (e) => e.child(h_flex().flex_none().h(s.plate).px(s.compact ? 3 : 5).items_center().border(1).border_color(t.raised)
          .child(label(String(g.plan), t.muted, 10))))
        .child(div().flex_1())
        .child(div().id(`ul-status-${g.providerId}`).min_w(0).truncate().tooltip(g.status).font_family(monoFont()).text_size(s.mono - 0.5)
          .text_color(g.failed ? t.blocked : t.dim).child(g.status)))
      .when(g.age != null, (e) => e.child(div().pl(w.icon + 9).pb(3).text_size(s.label).text_color(t.dim).child(g.age)))
      .child(v_flex().opacity(g.dim ? 0.55 : 1).children(g.rows.map((r) => this.cardRow(r, g.providerId, t))));
  }

  sessionBlock(v, t) {
    const s = sizes(), w = table(s), percent = v.context.percent;
    const stats = [v.context.detail, v.calls, v.compactions, v.last].filter(Boolean).join(" · ");
    // kumi: a session's title is its folder's name.
    const title = shared("names.hidden") === true ? "" : v.title;
    const level = percent >= CONTEXT_LIMIT ? "hot" : v.context.level;
    return v_flex().px(s.pad + 2).py(s.compact ? 5 : 8).gap(4).border_t(1).border_color(t.border)
      .child(h_flex().gap(9).items_center()
        .child(heading(t, "This session", { small: true }))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(title))
        .child(label("Ctx", t.dim, 10))
        .when(percent != null, (r) => r.child(gauge(t, percent ?? 0, { width: 110, height: w.high, limit: CONTEXT_LIMIT })).child(figure(percent, level, w.digits, t)))
        .when(percent == null, (r) => r.child(div().flex_none().whitespace_nowrap().font_family(monoFont()).text_color(t.foreground).child(v.context.text))))
      .child(div().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim).truncate().child(stats));
  }

  // kumi: a plate under a line of the accent, no frame.
  shell(t) {
    const s = sizes();
    return v_flex().id("ul-panel-body").w(table(s).width).border_t(2).border_color(t.accent).bg(t.popover).shadow_lg()
      .text_size(s.label + 1).text_color(t.foreground)
      .on_hover((on, cx) => this.hover(on, cx));
  }

  // kumi: the columns' names, the rail's own scale over it.
  columns(remaining, t) {
    const s = sizes(), w = table(s), at = (p) => Math.min(w.rail - 18, Math.max(0, p / 100 * (w.rail - 1) - 9));
    const steps = [0, 25, 50, 75, 100].map((p) => {
      const el = div().absolute().left(p === 0 ? 0 : at(p)).top(0).w(18).h_full().flex().items_center();
      if (p === 100) el.justify_end();
      else if (p > 0) el.justify_center();
      return el.child(String(p));
    });
    return tableHead(t, [div().flex_1().child(th(t, "Window")),
      div().relative().flex_none().w(w.rail).h(12).font_family(monoFont()).text_size(9).text_color(t.dim).children(steps),
      div().w(w.value).flex_none().flex().justify_end().child(th(t, remaining ? "% left" : "% used")),
      div().w(w.left).flex_none().flex().justify_end().child(th(t, "Resets in"))]).px(s.pad + 2).gap(9);
  }

  limits(model, t) {
    const s = sizes(), remaining = this.prefs().showRemaining;
    const body = this.shell(t)
      .child(popHead(t, remaining ? "Quota left" : "Used", [this.refreshButton("ul-refresh", t),
        iconButton(t, "ul-settings", `mods/${MOD}/icons/gear.svg`, "Settings").on_click((_e, cx) => this.show("settings", cx))]))
      .child(this.columns(remaining, t))
      .child(v_flex().px(s.pad + 2).py(s.compact ? 3 : 6).gap(s.compact ? 3 : 6).children(model.groups.map((g) => this.cardGroup(g, t))));
    const session = sessionView(this.session?.data, this.session?.title);
    if (session) body.child(this.sessionBlock(session, t));
    return body.child(this.note(t));
  }

  note(t) {
    const s = sizes();
    return h_flex().h(s.compact ? 20 : 24).px(s.pad + 2).items_center().border_t(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(s.label - 0.5).text_color(t.dim).child(DATA_NOTE));
  }

  // kumi: one choice, a row to click with its switch at the end.
  check(id, on, parts, onToggle, t, { indent = 0, extra = null } = {}) {
    const s = sizes();
    return h_flex().id(id).h(s.compact ? 19 : 22).gap(8).items_center().px(s.pad + 2).cursor_pointer()
      .hover((h) => h.bg(t.hover))
      .on_click((_e, cx) => { onToggle(); cx.notify(); })
      .when(indent > 0, (e) => e.child(div().flex_none().w(indent)))
      .children(parts)
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(extra ?? ""))
      .child(toggle(t, on));
  }

  // kumi: a group of choices under its name.
  choices(name, note, rows, t) {
    const s = sizes();
    return v_flex().py(s.compact ? 4 : 6).border_t(1).border_color(t.border)
      .child(h_flex().h(s.compact ? 18 : 22).px(s.pad + 2).gap(8).items_center()
        .child(heading(t, name, { small: true })).child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(note)))
      .children(rows);
  }

  // kumi: why a provider is off, as if/else (no nested ternary).
  reason(s) {
    if (s.installed === false) return "not installed";
    if (s.report && s.report.status !== "ok") return s.report.message;
    return null;
  }

  settings(canGoBack, t) {
    const prefs = this.prefs();
    const st = states();
    const save = (p) => setShared(KEY_PREFS, p);
    const rows = [];
    for (const p of PROVIDERS) {
      const s = st[p.id] ?? {};
      const on = isShown(prefs, p.id);
      rows.push(this.check(`p-${p.id}`, on, [providerIcon(p, t), div().flex_none().font_semibold().text_color(s.installed === false ? t.dim : t.foreground).child(p.name)],
        () => save(toggleProvider(this.prefs(), p.id)), t, { extra: this.reason(s) }));
      const windows = (s.report?.status === "ok" ? s.report : s.lastGood)?.windows ?? [];
      for (const w of windows) {
        rows.push(this.check(`w-${p.id}-${w.id}`, on && isShown(prefs, p.id, w.id), [div().flex_none().text_color(on ? t.muted : t.dim).child(w.long)],
          () => save(toggleWindow(this.prefs(), p.id, w.id)), t, { indent: 13 }));
      }
    }
    const option = (id, on, name, onToggle) => this.check(id, on, [div().flex_none().text_color(t.foreground).child(name)], onToggle, t);
    const back = canGoBack ? [iconButton(t, "ul-back", `mods/${MOD}/icons/back.svg`, "Back to limits").on_click((_e, cx) => this.show("limits", cx))] : [];
    return this.shell(t)
      .child(popHead(t, "Settings", back))
      .child(this.choices("On the bar", "This panel always shows everything.", rows, t))
      .child(this.choices("Show", "", [
        option("opt-reset-time", prefs.showResetTime, "Always show time to reset", () => save(toggleShowResetTime(this.prefs()))),
        option("opt-bars", prefs.showBars, "Show gauges", () => save(toggleShowBars(this.prefs()))),
        option("opt-remaining", prefs.showRemaining, "Show remaining instead of used", () => save(toggleShowRemaining(this.prefs()))),
      ], t))
      .child(this.choices("This session", "On the bar, for the agent in front.", ["Context", "Calls", "Compactions"].map((name) => {
        const row = name.toLowerCase();
        return option(`s-${row}`, isOnBar(prefs, row), name, () => save(toggleOnBar(this.prefs(), row)));
      }), t))
      .child(this.note(t));
  }

  render(cx) {
    const terminal = focused()?.terminal ?? null;
    if (terminal !== this.terminal) {
      this.terminal = terminal;
      this.session = null;
      this.readSession(cx);
    }
    const asked = refreshedAt();
    if (asked !== this.seenRefresh && !checking()) {
      this.seenRefresh = asked;
      for (const p of PROVIDERS) this.fetch(p, cx);
    }
    return this.renderBar();
  }
}
