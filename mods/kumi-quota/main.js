// kumi: from Orca's usage-limits (Apache-2.0); see licenses/.
// Helpers invoke the CLIs without handling tokens, except OpenCode Go's: it has no CLI, so its
// helper hands the Go key to curl. Keep usage-limits.* keys for existing settings.
import { View, div, image, svg } from "gpui-kit";
import { HoverCard, h_flex, v_flex } from "gpui-base";
import { exec, focused, theme, props, shared, setShared, appHome, checking } from "herdr";
import { PROVIDERS } from "./providers/index.js";
import { barModel, cardModel, panelOnEnter } from "./lib/view.js";
import { effectivePrefs, isOnBar, isShown, toggleOnBar, toggleProvider, toggleShowBars, toggleShowRemaining, toggleShowResetTime, toggleWindow } from "./lib/prefs.js";
import { parseSession, sessionOnBar, sessionView } from "./lib/session.js";
import { nextState } from "./lib/state.js";
import { cells, heading, label, monoFont, sizes, veil } from "./eva.js";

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
const PANEL_W = 360;
const PANEL_BAR_W = 96;
// The percent column fits "100%", or "100% left" when showing what remains.
const PCT_W = { used: 40, remaining: 66 };
const SESSION_BAR_W = 60;
const LEFT_W = 48;                   // the time-left column in the panel
const PANEL_OPEN_DELAY = 350;       // ms, so passing over the bar doesn't flash it
const PANEL_CLOSE_DELAY = 300;      // ms, lets the pointer cross from the bar to the card
// kumi: a window's cells on the bar.
const CELLS = 5;
const DATA_NOTE = "Data: claude, codex and agy CLIs, OpenCode Go API; session logs.";

const now = () => Math.floor(Date.now() / 1000);
// kumi: typed (shared state is unknown to the checker).
const states = () => /** @type {Record<string, any>} */ (shared(KEY_STATE) ?? {});
const refreshedAt = () => Number(shared(KEY_REFRESH) ?? 0);

// kumi: calm in `muted`, then `working`, then `blocked` (the theme's own alert colors).
/** @param {Record<string, Color>} t @returns {Color} */
function levelColor(level, t) {
  if (level === "hot") return t.blocked;
  if (level === "warn") return t.working;
  return t.muted;
}

// kumi: a figure's ink: plain until it's low (or high), dim with no reading.
/** @param {Record<string, Color>} t @returns {Color} */
function textColor(level, text, t) {
  if (text === "—") return t.dim;
  return level === "ok" ? t.foreground : levelColor(level, t);
}

// kumi: a one-color glyph (`tint`, fill="currentColor") takes the ink; image() would draw it black.
/** @param {Record<string, Color>} t */
function providerIcon(p, t) {
  return p.tint ? svg(p.icon).size(13).text_color(t.foreground) : image(p.icon).size(13);
}

// kumi: square (EVA): a track on `raised`, the fill, and the pace's tick when known.
/** @param {Record<string, Color>} t @param {Color} color */
function usageBar(width, fill, tick, color, t) {
  return div().relative().w(width).h(6).bg(t.raised).flex_none()
    .child(div().absolute().left(0).top(0).h(6).w(Math.round(width * fill)).bg(color))
    .when(tick != null, (b) => b.child(div().absolute().top(-1).left(Math.round(width * tick)).w(1).h(8).bg(t.foreground).opacity(0.75)));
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


  // kumi: the bar's width a draw needs, roughly: what to drop first when it doesn't fit (the
  // windows' names, then the cells).
  fit(model, numbersWidth, bars) {
    const s = sizes();
    const ch = s.mono * 0.62;
    const segment = (x, names, cellsOn) => (names ? ch * x.short.length + 5 : 0) + (cellsOn ? CELLS * 4 + 5 : 0) + ch * x.brief.length + 10;
    const need = (names, cellsOn) => 90 + numbersWidth + model.groups.reduce((w, g) => w + 26
      + g.segments.reduce((a, x) => a + segment(x, names, cellsOn), 0), 0);
    const room = this.width || Infinity;
    if (need(true, bars) <= room) return { names: true, bars };
    if (need(false, bars) <= room) return { names: false, bars };
    return { names: false, bars: false };
  }

  // kumi: one window on the bar: its name, its cells, its figure.
  segment(x, fit, t) {
    const s = sizes();
    return h_flex().flex_none().gap(4).items_center()
      .when(fit.names, (e) => e.child(label(x.short, t.dim, s.label - 0.5)))
      .when(fit.bars, (e) => e.child(cells(Math.round(x.fill * 100), CELLS, levelColor(x.level, t))))
      .child(div().whitespace_nowrap().font_family(monoFont()).text_color(textColor(x.level, x.brief, t)).child(x.brief));
  }

  compactGroup(g, fit, t) {
    return h_flex().id(`ul-${g.providerId}`).gap(8).items_center().flex_none().opacity(g.dim ? 0.55 : 1)
      .child(providerIcon(g, t))
      .when(g.mark != null, (e) => e.child(div().font_family(monoFont()).text_color(t.dim).child(g.mark)))
      .children(g.segments.map((x) => this.segment(x, fit, t)));
  }

  renderBar() {
    const t = /** @type {Record<string, Color>} */ (theme());
    const s = sizes();
    const st = states();
    const prefs = this.prefs();
    const model = barModel(st, prefs, now());
    const numbers = sessionOnBar(this.session?.data, prefs);
    const numbersWidth = numbers.reduce((w, n) => w + 7 * n.text.length + 14, numbers.length ? 14 : 0);
    const fit = this.fit(model, numbersWidth, prefs.showBars);
    const left = props()?.align === "left";
    const root = h_flex().id("root").size_full().px(10).gap(8).items_center().overflow_hidden()
      .when(left, (e) => e.justify_start()).when(!left, (e) => e.justify_end())
      .bg(t.chrome).text_size(s.mono).text_color(t.muted)
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); });
    // Only the limits themselves open the panel, not the empty rest of the block.
    // kumi: QUOTA and its kanji lead; "used" when the bar shows what's used.
    const content = h_flex().id("ul-content").h_full().px(4).gap(14).items_center().flex_none()
      .hover((h) => h.bg(t.hover)).on_hover((on, cx) => this.hover(on, cx))
      .child(heading(t, prefs.showRemaining ? "Quota" : "Used", "残量", t.muted));
    if (numbers.length) {
      content.child(h_flex().gap(10).items_center().flex_none().font_family(monoFont())
        .children(numbers.map((n) => div().whitespace_nowrap().text_color(textColor(n.level, n.text, t)).child(n.text))));
      if (!model.empty) content.child(div().w(1).h(12).bg(t.raised).flex_none());
    }
    if (model.empty) content.child(div().id("ul-empty").child(svg(`mods/${MOD}/icons/gauge.svg`).size(13)));
    model.groups.forEach((g) => content.child(this.compactGroup(g, fit, t)));
    const panel = cardModel(st, now(), undefined, prefs.showRemaining);
    // With no CLI installed there are no limits to show, so settings are all there is.
    const body = this.panel === "settings" || panel.empty ? this.settings(!panel.empty, t) : this.limits(panel, t);
    const cooling = this.cooling();
    return root.child(HoverCard.new("ul-panel").anchor(left ? "bottom_left" : "bottom_right").open_delay(PANEL_OPEN_DELAY).close_delay(PANEL_CLOSE_DELAY)
      .trigger(content)
      .content(body))
      .child(this.iconButton("ul-bar-refresh", "refresh", cooling ? "Refreshing…" : "Refresh now", !cooling, (cx) => this.refresh(cx), t));
  }


  cardRow(r, providerId, t) {
    const mono = monoFont();
    return v_flex().gap(3)
      .child(h_flex().id(`ul-row-${providerId}-${r.id}`).gap(8).items_center()
        .when(r.hint != null, (e) => e.tooltip(r.hint))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.long))
        .child(usageBar(PANEL_BAR_W, r.fill, r.tick, levelColor(r.level, t), t))
        .child(div().w(this.prefs().showRemaining ? PCT_W.remaining : PCT_W.used).flex_none().flex().justify_end().whitespace_nowrap()
          .font_family(mono).text_color(textColor(r.level, r.percent, t)).child(r.percent))
        .child(div().w(LEFT_W).flex_none().flex().justify_end().whitespace_nowrap().font_family(mono).text_size(11).text_color(t.dim).child(r.left)))
      .when(r.detail !== "", (e) => e.child(div().text_size(11).text_color(t.dim).truncate().child(r.detail)));
  }

  // kumi: the provider's name in upper case, its plan on a square chip in the accent.
  cardGroup(g, t) {
    return v_flex().gap(8)
      .child(h_flex().gap(6).items_center()
        .child(providerIcon(g, t))
        .child(label(g.name, t.foreground, 11).font_semibold())
        .when(g.plan != null, (e) => e.child(div().flex_none().px(4).border(1).border_color(veil(t.accent, "66"))
          .text_size(10).font_medium().text_color(t.accent).child(String(g.plan).toUpperCase())))
        .child(div().flex_1())
        .child(div().min_w(0).truncate().text_size(11).text_color(g.failed ? levelColor("hot", t) : t.dim).child(g.status)))
      .when(g.age != null, (e) => e.child(div().text_size(11).text_color(t.dim).child(g.age)))
      .child(v_flex().gap(6).opacity(g.dim ? 0.55 : 1).children(g.rows.map((r) => this.cardRow(r, g.providerId, t))));
  }

  sessionBlock(v, t) {
    const stats = [v.context.detail, v.calls, v.compactions, v.last].filter(Boolean).join(" · ");
    return v_flex().gap(4)
      .child(h_flex().gap(6).items_center()
        .child(heading(t, "This session", "会話", t.foreground))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(v.title))
        .when(v.context.fill != null, (r) => r.child(usageBar(SESSION_BAR_W, v.context.fill, null, levelColor(v.context.level, t), t)))
        .child(div().flex_none().whitespace_nowrap().font_family(monoFont()).text_color(textColor(v.context.level, v.context.text, t)).child(`ctx ${v.context.text}`)))
      .child(div().text_size(11).text_color(t.dim).child(stats));
  }

  // kumi: square, framed on hover.
  iconButton(id, icon, tip, enabled, onClick, t) {
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().tooltip(tip)
      .border(1).border_color(veil(t.raised, "00"))
      .when(enabled, (e) => e.cursor_pointer().hover((h) => h.border_color(t.raised)).on_click((_e, cx) => onClick(cx)))
      .child(svg(`mods/${MOD}/icons/${icon}.svg`).size(13).text_color(enabled ? t.muted : t.dim));
  }

  // kumi: square, framed in `raised` (EVA).
  shell(t) {
    return v_flex().id("ul-panel-body").w(PANEL_W).p(12).gap(12).border(1).border_color(t.raised).bg(t.popover).shadow_lg()
      .text_size(12.5).text_color(t.foreground)
      .on_hover((on, cx) => this.hover(on, cx));
  }

  limits(model, t) {
    const remaining = this.prefs().showRemaining;
    const body = this.shell(t)
      .child(h_flex().gap(8).items_center()
        .child(heading(t, remaining ? "Remaining" : "Used", "残量"))
        .child(div().flex_1()).child(label("Reset", t.muted, 10)));
    model.groups.forEach((g) => body.child(this.cardGroup(g, t)));
    const session = sessionView(this.session?.data, this.session?.title);
    if (session) body.child(v_flex().pt(10).border_t(1).border_color(t.border).child(this.sessionBlock(session, t)));
    const cooling = this.cooling();
    return body.child(h_flex().gap(2).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(DATA_NOTE))
      .child(this.iconButton("ul-refresh", "refresh", cooling ? "Refreshing…" : "Refresh now", !cooling, (cx) => this.refresh(cx), t))
      .child(this.iconButton("ul-settings", "gear", "Settings", true, (cx) => this.show("settings", cx), t)));
  }


  // kumi: a square check box, filled with the accent when on.
  check(id, on, parts, onToggle, t, indent = 0, extra = null) {
    return h_flex().id(id).gap(8).items_center().pl(indent).py(3).cursor_pointer()
      .hover((h) => h.bg(t.hover))
      .on_click((_e, cx) => { onToggle(); cx.notify(); })
      .child(div().size(12).border(1).border_color(on ? t.accent : t.input).bg(on ? t.accent : t.popover)
        .flex().items_center().justify_center().text_size(9).text_color(t.accent_foreground).child(on ? "✓" : ""))
      .children(parts)
      .when(extra != null, (e) => e.child(div().text_color(t.dim).truncate().child(extra)));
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
      rows.push(this.check(`p-${p.id}`, on, [providerIcon(p, t), div().text_color(s.installed === false ? t.dim : t.foreground).child(p.name)],
        () => save(toggleProvider(this.prefs(), p.id)), t, 0, this.reason(s)));
      const windows = (s.report?.status === "ok" ? s.report : s.lastGood)?.windows ?? [];
      for (const w of windows) {
        rows.push(this.check(`w-${p.id}-${w.id}`, on && isShown(prefs, p.id, w.id), [div().text_color(on ? t.muted : t.dim).child(w.long)],
          () => save(toggleWindow(this.prefs(), p.id, w.id)), t, 21));
      }
    }
    return this.shell(t)
      .child(h_flex().gap(6).items_center().h(24)
        .when(canGoBack, (e) => e.child(this.iconButton("ul-back", "back", "Back to limits", true, (cx) => this.show("limits", cx), t)))
        .child(heading(t, "Settings", "設定")))
      .child(div().text_size(11).text_color(t.dim).child("What the bar shows. This panel always shows everything."))
      .child(v_flex().gap(1).children(rows))
      .child(div().h(1).bg(t.border).flex_none())
      .child(this.check("opt-reset-time", prefs.showResetTime, [div().text_color(t.foreground).child("Always show time to reset")],
        () => save(toggleShowResetTime(this.prefs())), t))
      .child(this.check("opt-bars", prefs.showBars, [div().text_color(t.foreground).child("Show cells")],
        () => save(toggleShowBars(this.prefs())), t))
      .child(this.check("opt-remaining", prefs.showRemaining, [div().text_color(t.foreground).child("Show remaining instead of used")],
        () => save(toggleShowRemaining(this.prefs())), t))
      .child(div().h(1).bg(t.border).flex_none())
      .child(v_flex().gap(1)
        .child(div().pb(3).child(label("This session", t.foreground, 11).font_semibold()))
        .children(["Context", "Calls", "Compactions"].map((name) => {
          const row = name.toLowerCase();
          return this.check(`s-${row}`, isOnBar(prefs, row), [div().text_color(t.foreground).child(name)],
            () => save(toggleOnBar(this.prefs(), row)), t);
        })))
      .child(div().text_size(10.5).text_color(t.dim).child(DATA_NOTE));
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
