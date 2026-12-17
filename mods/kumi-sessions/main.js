// kumi: EVA session picker.
// Props: `scope`: "space" (default) lists the sessions started where the shown space works (its
// terminals' folders, their repos, and what is under them), "all" lists every session.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, closeOverlay, focused, home, knownAgents, nextCommand, notify, panes, props, run, settings, spaces, theme, watchFolder } from "herdr";
import * as data from "./sessions.js";
// kumi: the EVA look (eva.js): sizes after the `density` option, headings, state codes.
import { code, heading, monoFont, rail, sizes } from "./eva.js";

// kumi: where a submit goes (copy the id, a split on the right, a new tab), as if/else rather
// than nested ternaries.
const submitMode = (copy, split) => {
  if (copy) return "copy";
  return split ? "right" : "tab";
};

const ICON = (name) => `mods/kumi-sessions/${name}.svg`;
// Until the program table answers (and for tools it doesn't list): Herdr's shipped icons.
const AGENT_ICON = { claude: "icons/claude.svg", codex: "icons/codex.svg", omp: "icons/omp.svg", pi: "icons/pi.svg" };
// kumi: a row is two lines (eva.js sizes: the `density` option).
const rowH = () => sizes().row + sizes().row2;
const WINDOW = 9;

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  const d = new Date(ms), now = new Date();
  const month = MONTHS[d.getMonth()];
  return d.getFullYear() === now.getFullYear() ? `${month} ${d.getDate()}` : `${month} ${d.getFullYear()}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// on_size_change reports sizes with the app's zoom applied; layout values are unzoomed.
const unzoom = (px) => px / (Number(settings()?.zoom) || 1);

// The terminal the popup was opened over: where "Send" pastes. Mod panes have none.
function sendTarget() {
  const terminal = focused()?.terminal;
  if (!terminal) return null;
  const a = agents().find((x) => x.address === terminal);
  const pane = panes().find((p) => p.terminal === terminal);
  return { terminal, name: a?.program?.name ?? pane?.program?.name ?? "terminal", agent: Boolean(a) };
}

// kumi: where the shown space works: its terminals' live folders (a space's own `folder` is only
// where its new terminals start), else that folder. Null to list every session.
function spaceFolders() {
  if (props()?.scope === "all") return null;
  const sp = spaces().find((s) => s.active);
  if (!sp) return null;
  const tabs = new Set(sp.tabs.map((tab) => tab.id));
  const live = panes().filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd);
  return [...new Set(live.length ? live : [sp.folder || home()])].sort();
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// kumi: the mod's key commands (keys.json `kumi-sessions.<name>`), each on the popup.
const COMMANDS = new Map([
  ["next", (v, cx) => v.move(1, cx)],
  ["prev", (v, cx) => v.move(-1, cx)],
  ["copy", (v, cx) => v.submit("copy", cx)],
  ["split", (v, cx) => v.submit("right", cx)],
  ["fork", (v, cx) => v.submit("fork", cx)],
  ["send", (v, cx) => v.sendLast(cx)],
]);

export default class Sessions extends View {
  init(_props, cx) {
    this.query = "";
    this.at = 0;
    this.all = null;   // every session, newest first
    this.refreshing = false;
    this.refreshQueued = false;
    this.refreshPending = false;
    this.unwatched = new Set();
    this.tops = {};    // folder -> its repo's top level, once asked
    this.folders = spaceFolders();
    this.rows = null;  // what the query shows
    this.hits = {};    // path -> matching text, in transcript search
    this.liveIds = {};
    this.previews = {};
    this.n = 0;
    this.target = sendTarget();
    // Icons follow programs.json, so personal icons and tiles show here too.
    this.programs = {};
    cx.spawn(async (cx) => {
      const list = await knownAgents().catch(() => []);
      this.programs = Object.fromEntries(list.map((p) => [p.key, p]));
      cx.notify();
    });
    this.input = InputState.new({ placeholder: "Find a session…   /text searches what was said" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; this.update(cx); });
    this.input.on("submit", (e, cx) => this.submit(submitMode(e?.secondary, e?.shift), cx));
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    this.watchSessions(cx);
    this.refresh(cx);
    this.raise(cx);
    cx.timer.every(500, (cx) => this.raise(cx));
    // Agents start and stop while the popup is open.
    cx.timer.every(4000, (cx) => {
      cx.spawn(async (cx) => {
        const next = await data.live().catch(() => null);
        if (next && JSON.stringify(next) !== JSON.stringify(this.liveIds)) { this.liveIds = next; cx.notify(); }
      });
    });
    // kumi: the key commands through COMMANDS, not an else-if chain.
    cx.spawn(async (cx) => {
      for (;;) {
        const act = COMMANDS.get(await nextCommand());
        if (!act) continue;
        act(this, cx);
        cx.notify();
      }
    });
  }

  watchSessions(cx) {
    cx.spawn(async (cx) => {
      for (const { agent, root } of await data.sessionDirectories()) {
        cx.spawn(async (cx) => {
          try {
            for (;;) {
              const paths = await watchFolder(root);
              if (!paths.length) return;
              if (this.newTranscript(paths, agent, root)) this.queueRefresh(cx);
            }
          } catch {
            this.unwatched.add(agent);
          }
        });
      }
    });
    // Missing folders and trees too large to watch fall back to scanning for active local agents.
    cx.timer.every(12000, (cx) => {
      if (agents().some((a) => !a.address.includes("/") && this.unwatched.has(data.harnessOf(a)))) {
        this.queueRefresh(cx);
      }
    });
  }

  newTranscript(paths, agent, root) {
    const indexed = new Set(this.all?.map((s) => s.path));
    return paths.some((path) => {
      if (path === root) return true;
      if (!path.startsWith(`${root}/`) || indexed.has(path)) return false;
      const parts = path.slice(root.length + 1).split("/");
      // A file written immediately in a new directory can predate its recursive watch.
      if (!path.endsWith(".jsonl")) return parts.length <= (agent === "codex" ? 3 : 1);
      return agent === "codex" ? parts.at(-1)?.startsWith("rollout-") : parts.length === 2;
    });
  }

  queueRefresh(cx) {
    if (this.refreshQueued) return;
    this.refreshQueued = true;
    cx.timer.after(750, (cx) => {
      this.refreshQueued = false;
      if (this.refreshing) this.refreshPending = true;
      else this.refresh(cx);
    });
  }

  refresh(cx) {
    if (this.refreshing) return;
    this.refreshing = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const cache = await data.cached();
        if (this.all === null) {
          if (cache) { this.all = data.visible(cache.sessions); this.update(cx); }
          this.liveIds = await data.live().catch(() => ({}));
        }
        const loaded = await data.load(cache);
        this.all = loaded.sessions;
        this.error = null;
      } catch (e) {
        this.error = String(/** @type {any} */ (e)?.message ?? e) /* kumi: `any` */;
        cx.notify();
        return;
      } finally {
        this.refreshing = false;
        if (this.refreshPending) {
          this.refreshPending = false;
          this.queueRefresh(cx);
        }
      }
      this.update(cx);
    });
  }

  // How many rows fit the list's measured height (the popup shrinks in a short window).
  fit() {
    return this.listH ? Math.max(1, Math.floor((this.listH + 1) / (rowH() + 1))) : WINDOW;
  }

  textMode() {
    return this.query.startsWith("/");
  }

  // Filtering by title and folder is instant; transcript search waits for typing to pause.
  update(cx) {
    const n = ++this.n, q = this.query;
    if (!this.all) return cx.notify();
    if (!this.textMode()) {
      this.hits = {};
      this.searching = false;
      this.rescope();
      this.select(cx);
      return cx.notify();
    }
    const term = q.slice(1).trim();
    if (!term) { this.rows = []; this.hits = {}; return cx.notify(); }
    this.searching = true;
    cx.notify();
    cx.timer.after(180, (cx) => {
      if (n !== this.n) return;
      cx.spawn(async (cx) => {
        try {
          const hits = await data.searchText(this.all, term);
          if (n !== this.n) return;
          this.hits = hits;
          this.rescope();
          this.error = null;
        } catch (e) { if (n === this.n) this.error = String(/** @type {any} */ (e)?.message ?? e) /* kumi: `any` */; }
        this.searching = false;
        this.select(cx);
        cx.notify();
      });
    });
  }

  // kumi: the rows of the shown space, by the query or by the transcript hits (searched in
  // every session, so they hold when the space changes).
  rescope() {
    if (!this.all) return;
    const roots = this.folders?.flatMap((f) => [f, this.tops[f] ?? f]);
    const mine = data.within(this.all, roots ? [...new Set(roots)] : null);
    this.count = mine.length;
    this.rows = this.textMode() ? mine.filter((s) => this.hits[s.path] !== undefined) : data.match(mine, this.query);
  }

  // kumi: a docked list follows the shown space. Called from render: no notify.
  follow() {
    const folders = spaceFolders();
    if (String(folders) === String(this.folders)) return;
    this.folders = folders;
    this.at = 0;
    this.rescope();
  }

  // kumi: asks git for the repos of the folders not asked yet; render has no `cx` to do it.
  raise(cx) {
    const asked = (this.folders ?? []).filter((f) => this.tops[f] === undefined);
    if (!asked.length) return;
    for (const f of asked) this.tops[f] = f;
    cx.spawn(async (cx) => {
      for (const f of asked) this.tops[f] = await data.top(f);
      this.rescope();
      cx.notify();
    });
  }

  current() {
    return this.rows?.[this.at] ?? null;
  }

  move(step, cx) {
    const count = this.rows?.length ?? 0;
    if (!count) return;
    this.at = (this.at + step + count) % count;
    this.select(cx);
  }

  // Loads the selected session's preview once the selection rests.
  select(cx) {
    const s = this.current();
    if (!s || this.previews[s.path]?.mtime === s.mtime) return;
    const n = (this.selN = (this.selN ?? 0) + 1);
    cx.timer.after(90, (cx) => {
      if (n !== this.selN) return;
      cx.spawn(async (cx) => {
        const items = await data.preview(s).catch(() => null);
        this.previews[s.path] = { mtime: s.mtime, items };
        cx.notify();
      });
    });
  }

  close() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  // how: "tab", "right", "fork" (a new tab branching from the session) or "copy".
  submit(how, cx) {
    const s = this.current();
    if (!s || this.twice(how)) return;
    if (how === "copy") { data.copy(cx, s.id); return this.close(); }
    const live = this.liveIds[s.id];
    // A fork starts a new session, so a running original doesn't stop it.
    if (live && how !== "fork") { this.close(); return run("agent.focus", { terminal: live.terminal }); }
    cx.spawn(async () => {
      // Worktrees and scratch folders come and go; the agent can't resume outside its folder.
      if (!(await data.folderExists(s.cwd))) {
        return notify({ title: "That session's folder is gone", body: `${data.tilde(s.cwd ?? "?")} no longer exists. Recreate it, then run: ${data.command(s).join(" ")}`, level: "error" });
      }
      this.close();
      data.resume(s, how === "fork" ? "tab" : how, how === "fork");
    });
  }

  // A key bound in keys.json may also reach on_key_down; act once.
  twice(what) {
    const now = Date.now(), dup = this.lastAct?.what === what && now - this.lastAct.at < 400;
    this.lastAct = { what, at: now };
    return dup;
  }

  // Pastes messages from the selected session into the agent that had focus when the popup
  // opened, without sending them.
  send(items, cx) {
    const s = this.current();
    if (!s || !items?.length || this.twice("send")) return;
    if (!this.target) return notify({ title: "No terminal to send to", body: "Focus an agent's pane, then open sessions again.", level: "warning", timeout: 3000 });
    const text = data.quote(s, items), terminal = this.target.terminal;
    // The popup closes after the clipboard is put back: closing it cancels its tasks.
    cx.spawn(async (cx) => { await data.pasteInto(cx, terminal, text); this.close(); });
  }

  sendLast(cx) {
    const items = this.previews[this.current()?.path]?.items;
    if (items?.length) this.send(data.lastExchange(items), cx);
  }

  key(e, cx) {
    if (e.key === "escape") return this.close();
    // kumi: what the key does, from keyAction() (returns, not an else-if chain); null: not ours.
    const act = this.keyAction(e);
    if (!act) return;
    act(cx);
    cx.stop_propagation();
    cx.notify();
  }

  keyAction(e) {
    const ctrl = (k) => e.modifiers.control && e.key === k;
    if (e.key === "down" || ctrl("n")) return (cx) => this.move(1, cx);
    if (e.key === "up" || ctrl("p")) return (cx) => this.move(-1, cx);
    if (e.key === "pagedown") return (cx) => this.move(Math.min(this.fit(), (this.rows?.length ?? 1) - 1 - this.at) || 0, cx);
    if (e.key === "pageup") return (cx) => this.move(-Math.min(this.fit(), this.at), cx);
    if (ctrl("o")) return (cx) => this.submit("fork", cx);
    if (ctrl("s")) return (cx) => this.sendLast(cx);
    if (e.key === "tab") return (cx) => this.flipMode(cx);
    return null;
  }

  // Tab flips between filtering the list and searching inside transcripts.
  flipMode(cx) {
    const next = this.textMode() ? this.query.slice(1) : `/${this.query}`;
    this.input.set_value(next);
    this.query = next; this.at = 0; this.update(cx);
  }

  // kumi: the agent's icon in a square glyph box (EVA).
  agentIcon(s, size = 16) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = this.programs[s.agent];
    const icon = p?.icon ?? AGENT_ICON[s.agent] ?? "icons/agent.svg";
    const glyph = p?.tint ? svg(icon).text_color(/** @type {import("gpui-kit").Color} */ (p.color ?? t.foreground)) /* kumi: typed as Color */ : image(icon);
    return div().size(size + 6).flex_none().border(1).border_color(t.raised).when(Boolean(p?.tile), (el) => el.bg(p.tile))
      .flex().items_center().justify_center().child(glyph.size(Math.round(size * 0.75)));
  }

  // kumi: EVA: the row's number, a square glyph box, the headline over the project in the terminal
  // font, the age (or LIVE in its state's color) over the turns; the selected row on `selected`
  // with the accent rail.
  row(s, index, t) {
    const z = sizes();
    const mono = monoFont();
    const live = this.liveIds[s.id];
    const hit = this.hits[s.path];
    const project = data.project(s);
    const detail = hit !== undefined ? `${project} · ${hit}` : [project, s.branch].filter(Boolean).join(" · ");
    const on = index === this.at;
    return h_flex().id(`row-${s.path}`).relative().h(rowH()).flex_none().px(z.pad).gap(8).items_center().cursor_pointer()
      .border_b(1).border_color(t.border)
      .when(on, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!on, (el) => el.hover((h) => h.bg(t.hover)))
      .on_click((e, cx) => {
        if (this.at !== index) { this.at = index; this.select(cx); cx.notify(); return; }
        this.submit(submitMode(e.modifiers.platform || e.modifiers.control, e.modifiers.shift), cx);
      })
      .child(div().w(z.mono * 1.4).flex_none().font_family(mono).text_size(z.mono).text_color(on ? t.muted : t.dim).child(String(index + 1).padStart(2, "0")))
      .child(this.agentIcon(s, z.glyph - 4))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(z.text - 0.5).text_color(t.foreground).child(data.headline(s)))
        .child(div().truncate().font_family(mono).text_size(z.mono - 0.5).text_color(hit !== undefined || on ? t.muted : t.dim).child(detail)))
      .child(v_flex().flex_none().items_end().gap(2)
        .child(this.when(s, live, on, t))
        .child(div().font_family(mono).text_size(z.mono - 1).text_color(t.dim).child([data.providerMark(s), `${s.turns}T`].filter(Boolean).join(" · "))));
  }

  previewPane(t) {
    const s = this.current();
    if (!s) return v_flex().flex_1().min_w(0);
    const live = this.liveIds[s.id];
    const p = this.previews[s.path];
    const meta = (icon, text, color = t.muted) => h_flex().gap(7).items_center().min_w(0)
      .child(svg(ICON(icon)).size(13).flex_none().text_color(t.dim))
      .child(div().truncate().font_family(monoFont()).text_size(11.5).text_color(color).child(text));
    const items = p?.items ?? [];
    return v_flex().flex_1().min_w(0).h_full().min_h(0).gap(10).p(12).border_l_1().border_color(t.border)
      .child(v_flex().gap(6).flex_none()
        .child(h_flex().gap(8).items_center()
          .child(this.agentIcon(s, 18))
          .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(data.headline(s))))
        .when(Boolean(s.prompt && data.headline(s) !== s.prompt), (el) =>
          el.child(div().text_size(12).text_color(t.muted).child(clip(s.prompt, 160))))
        .child(meta("folder", data.tilde(s.cwd ?? "?")))
        .when(Boolean(s.branch), (el) => el.child(meta("git-branch", s.branch)))
        .child(meta("clock", `${data.agentName(s)}${s.provider ? ` · ${s.provider}/${s.model}` : ""} · ${ago(s.mtime) === "now" ? "just now" : `${ago(s.mtime)} ago`} · ${s.turns} ${s.turns === 1 ? "turn" : "turns"}`))
        .child(meta("hash", s.id, t.dim))
        .when(Boolean(live), (el) => el.child(h_flex().gap(7).items_center()
          .child(code(t, live.status === "idle" ? "done" : live.status))
          .child(div().truncate().text_size(12).text_color(t.foreground).child(`Running in ${live.where} · ${live.status}`)))))
      .child(h_flex().gap(6).flex_none().items_center()
        .child(this.button("act-resume", live ? "Show" : "Resume", t, (cx) => this.submit("tab", cx)))
        .child(this.button("act-fork", "Fork", t, (cx) => this.submit("fork", cx)))
        .child(this.button("act-send", this.target ? `Send to ${this.target.name}` : "Send", t, (cx) => this.sendLast(cx), !this.target || !items.length))
        .child(this.button("act-copy", "Copy id", t, (cx) => this.submit("copy", cx))))
      .child(div().h(1).flex_none().bg(t.border))
      .when(!items.length, (el) => el.child(div().text_size(12).text_color(t.dim).child(p ? "Nothing to preview" : "Loading…")))
      .child(v_flex().id("exchanges").flex_1().min_h(0).gap(10).overflow_hidden()
        .on_size_change((size, cx) => { const h = unzoom(size.height), w = unzoom(size.width); if (h !== this.pvH || w !== this.pvW) { this.pvH = h; this.pvW = w; cx.notify(); } })
        .children(this.fitting(items).map((m, i) => v_flex().id(`msg-${i}`).gap(3).flex_none()
          .child(h_flex().justify_between().items_center()
            .child(div().text_size(11).font_semibold().text_color(m.who === "you" ? t.accent : t.muted)
              .child(m.who === "you" ? "YOU" : data.agentName(s).toUpperCase()))
            .when(Boolean(this.target), (el) => el.child(div().id(`send-${i}`).px(6).border_1().border_color(t.raised).text_size(10.5).text_color(t.dim).cursor_pointer()
              .hover((x) => x.text_color(t.accent).bg(t.hover))
              .on_click((_e, cx) => this.send([m.src], cx))
              .child("SEND"))))
          .child(div().text_size(12.5).text_color(m.who === "you" ? t.foreground : t.muted).child(m.text)))));
  }

  // kumi: a row's age, or the live session's state as a code (one at rest reads DONE).
  when(s, live, on, t) {
    const z = sizes();
    if (!live) return div().font_family(monoFont()).text_size(z.mono).text_color(on ? t.muted : t.dim).child(ago(s.mtime));
    return code(t, live.status === "idle" ? "done" : live.status);
  }

  // kumi: square, upper case (EVA).
  button(id, label, t, act, disabled = false) {
    return h_flex().id(id).h(22).px(7).flex_none().items_center().border_1().border_color(t.raised)
      .text_size(10.5).font_semibold().text_color(disabled ? t.dim : t.foreground)
      .when(!disabled, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click((_e, cx) => act(cx)))
      .child(String(label).toUpperCase());
  }

  // The newest exchanges that fit the preview's measured size, oldest first. Line counts
  // are estimated from the width, so the newest one is never the one cut off.
  fitting(items) {
    const perLine = Math.max(20, Math.floor((this.pvW || 420) / 6.6));
    const lines = (text) => text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
    let room = (this.pvH || 300) - 2;
    const out = [];
    // kumi: newest first by index, without reverse().
    for (let i = items.length - 1; i >= 0; i--) {
      const m = items[i];
      let text = clip(m.text.replace(/\n{3,}/g, "\n\n"), m.who === "you" ? 280 : 420);
      const need = 17 + lines(text) * 18 + 10;
      if (need > room) {
        if (out.length) break;
        // The newest alone is too tall: show as much of it as fits.
        text = clip(text, Math.max(40, Math.floor((room - 27) / 18) * perLine));
      }
      out.unshift({ who: m.who, text, src: m });
      room -= need;
    }
    return out;
  }

  render() {
    this.follow();
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), rows = this.rows ?? [], text = this.textMode();
    const z = sizes();
    const fit = this.fit();
    const first = Math.max(0, Math.min(this.at - Math.floor(fit / 2), rows.length - fit));
    const shown = rows.slice(first, first + fit);
    // kumi: the status line as a function, not nested ternaries.
    const quietStatus = () => {
      if (this.rows === null) return "Reading sessions…";
      if (this.searching && !rows.length) return "Searching transcripts…";
      if (rows.length) return null;
      if (text) return this.query.slice(1).trim() ? "Nobody said that" : "Type to search what was said in every session";
      if (!this.all?.length) return "No Claude Code, Codex, omo, omp or pi sessions found";
      return this.count ? "No sessions match" : "No sessions in this space";
    };
    const status = this.error ?? quietStatus();
    const live = Object.keys(this.liveIds).length;
    const footer = "Enter resume · Shift+Enter split · Ctrl+O fork · Ctrl+S send last exchange · ⌘/Ctrl+Enter copy id · Tab search transcripts";
    // A popup sizes to its content, so the height is set here and stays put while typing.
    // In a layout block there is no overlay: fill the block and drop the preview.
    const docked = !props()?.overlay;
    // kumi: EVA: SESSIONS (or TRANSCRIPTS) and its kanji, the counts in the terminal font, a square
    // search field underlined in the accent, a hairline between rows.
    return v_flex().id("sessions").w_full().when(docked, (el) => el.h_full()).when(!docked, (el) => el.h(560)).min_h(0)
      .bg(docked ? t.chrome : t.popover).when(!docked, (el) => el.border_1().border_color(t.raised)).text_size(z.text)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().h(z.sec).flex_none().px(z.pad).gap(8).items_center().border_b(1).border_color(t.border)
        .child(heading(t, text ? "Transcripts" : "Sessions", text ? "全文" : "記録"))
        .when(live > 0, (el) => el.child(code(t, "working")).child(div().font_family(monoFont()).text_size(z.mono).text_color(t.muted).child(String(live))))
        .child(div().flex_1())
        .child(div().font_family(monoFont()).text_size(z.mono).text_color(t.dim).child(this.all ? `${rows.length}/${this.count ?? 0}` : ""))
        .child(this.button("sessions-refresh", this.refreshing ? "Refreshing…" : "Refresh", t, (cx) => this.refresh(cx), this.refreshing)))
      .child(h_flex().h(z.row + 2).flex_none().mx(z.pad).my(6).px(8).gap(8).items_center().border_1().border_color(t.raised)
        .border_b(2).border_color(t.accent).bg(t.background)
        .child(svg(ICON(text ? "text-search" : "search")).size(13).flex_none().text_color(t.muted))
        .child(Input.new(this.input).flex_1().h_full().text_size(z.text - 0.5).text_color(t.foreground)))
      .child(h_flex().flex_1().min_h(0).items_start().gap(0).border_t(1).border_color(t.border)
        .child(v_flex().id("list").when(docked, (el) => el.flex_1().min_w(0)).when(!docked, (el) => el.w(450).flex_none()).h_full().min_h(0).overflow_hidden()
          .on_size_change((size, cx) => { const h = unzoom(size.height); if (h !== this.listH) { this.listH = h; cx.notify(); } })
          .on_scroll_wheel((e, cx) => {
            // Trackpads send many small deltas: move a row per row's height scrolled.
            this.wheel = (this.wheel ?? 0) + (e.delta_lines ? e.delta_lines.y : e.delta.y / rowH());
            const steps = Math.trunc(this.wheel);
            if (steps) { this.wheel -= steps; this.move(-steps, cx); cx.notify(); }
          })
          .when(Boolean(status), (el) => el.child(div().p(z.pad).font_family(monoFont()).text_size(z.mono).text_color(this.error ? t.blocked : t.muted).child(status ?? "")))
          .children(shown.map((s, i) => this.row(s, first + i, t))))
        .when(!docked, (el) => el.child(this.previewPane(t))))
      .child(div().flex_none().px(z.pad).py(5).border_t(1).border_color(t.border).truncate().font_family(monoFont())
        .text_size(z.mono - 1).text_color(t.dim).child(footer));
  }
}
