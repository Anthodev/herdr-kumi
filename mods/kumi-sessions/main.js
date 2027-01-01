// kumi: EVA session picker.
// Props: `scope`: "repository" (default) lists the sessions started where the shown space works
// (its terminals' folders, their repos, and what is under them), "space" only in those folders,
// "all" every session. The panel's Space / Repository / All choice starts at the prop's scope.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, closeOverlay, focused, home, knownAgents, nextCommand, notify, panes, props, run, settings, spaces, theme, watchFolder } from "herdr";
import * as data from "./sessions.js";
// kumi: the Console look (eva.js): sizes after the `density` option, headings, state plates.
import { agentVariant, button, field, iconButton, label, meta, monoFont, plate, popHead, rail, secHead, segment, segments, sizes, tableHead, th, veil } from "./eva.js";
import { paneGlyph } from "./pane-glyph.js";
import { emptyState, keyHints } from "./panel-parts.js";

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
// kumi: the columns after the name: how many turns, then the age (or a running session's state).
const LIST = 450, POPUP = 918; // a popup's list, and its inside
const columns = () => (sizes().compact ? { turns: 28, age: 46 } : { turns: 32, age: 54 });
/** @type {[string, string][]} */
const KEYS = [["Enter", "resume"], ["⇧Enter", "split"], ["Ctrl+O", "fork"], ["Tab", "search transcripts"], ["Ctrl+S", "send last exchange"], ["⌘/Ctrl+Enter", "copy id"]];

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

// kumi: where the shown space works, and what the scope choice limits the list to.
const activeFolders = () => data.spaceFoldersOf(spaces(), panes(), home());
const SCOPE_LABELS = [
  ["space", "Space", "Only this space's folders"],
  ["repository", "Repository", "This space's folders and their repos"],
  ["all", "All", "Every session"],
];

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
    this.tops = {};    // folder -> its repo's top level, once git answers
    this.pending = new Set(); // folders git is being asked for; apart from the answers in tops
    this.scope = data.scopeOf(props()?.scope);
    this.folders = activeFolders();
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
    // kumi: the field's line follows the keyboard.
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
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

  // kumi: the rows of the chosen scope, by the query or by the transcript hits (searched in
  // every session, so they hold when the scope or the space changes).
  rescope() {
    if (!this.all) return;
    const mine = data.within(this.all, data.scopedRoots(this.scope, this.folders, this.tops));
    this.count = mine.length;
    this.rows = this.textMode() ? mine.filter((s) => this.hits[s.path] !== undefined) : data.match(mine, this.query);
  }

  // kumi: a docked list follows the shown space. Called from render: no notify. Under `all`
  // the folders are still tracked (for the next choice of scope) but the rows do not move.
  follow() {
    const folders = activeFolders();
    if (data.sameFolders(folders, this.folders)) return;
    this.folders = folders;
    if (this.scope === "all") return;
    this.at = 0;
    this.rescope();
  }

  // kumi: asks git for the repos of the folders not asked yet; render has no `cx` to do it.
  // Only `repository` widens. An answer arriving after the scope or the space changed caches
  // only its own folder's top and rescopes what is current now, so A→B→A widens again instead
  // of staying narrowed; scopedRoots still ignores tops of folders not currently shown.
  raise(cx) {
    if (this.scope !== "repository") return;
    const asked = data.unaskedTops(this.tops, this.pending, this.folders);
    if (!asked.length) return;
    cx.spawn(async (cx) => {
      await data.settleTops(this.tops, this.pending, asked, (f) => data.top(f), () => {
        // kumi: capture the selection at settle time, not when raise started: widening inserts
        // newer rows ahead of it, and a selection or space moved while git was in flight is
        // the current one. Restore its index and select() it, so the preview follows instead
        // of pointing at whatever row now sits at the old index.
        const path = this.current()?.path;
        this.rescope();
        this.at = data.restoredAt(this.rows, path, this.at);
        this.select(cx);
        cx.notify();
      });
    });
  }

  // kumi: Space / Repository / All, from the panel (the prop only chooses the first scope).
  setScope(scope, cx) {
    const next = data.scopeOf(scope);
    if (next === this.scope) return;
    this.scope = next;
    this.at = 0;
    this.rescope();
    this.raise(cx);
    this.select(cx);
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
    if (!this.target) return notify({ title: "No terminal to send to", body: "Focus an agent's pane, then open sessions again.", level: "warning", timeout: 4500 });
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

  // kumi: the agent's logo on its plate, filled while the session works, is done or needs you.
  agentIcon(s, live, size = undefined) {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    const p = this.programs[s.agent] ?? { key: s.agent, name: data.agentName(s), icon: AGENT_ICON[s.agent] ?? "icons/agent.svg", tint: true, tile: null, color: null, shell: false };
    return paneGlyph(t, { ...p, agent: true }, agentVariant(live?.status), { size });
  }

  // kumi: a table's row in two lines: its number, the agent's logo, the headline over the project
  // in the terminal font, the turns, then the age (or a running session's state) over the
  // provider; the selected row on `selected` with the accent rail. Under 340 px the turns join the
  // second line.
  row(s, index, t) {
    const z = sizes(), w = columns(), mono = monoFont(), wide = this.width() >= 340;
    const live = this.liveIds[s.id], hit = this.hits[s.path], on = index === this.at;
    const quiet = on ? t.muted : t.dim;
    const line = () => h_flex().h(z.row2).items_center().gap(z.gap).font_family(mono).text_size(z.mono - 0.5);
    const under = [data.providerMark(s), wide ? "" : `${s.turns}T`].filter(Boolean).join(" · ");
    return h_flex().id(`row-${s.path}`).relative().h(rowH()).flex_none().px(z.pad).gap(8).items_center().cursor_pointer()
      .border_b(1).border_color(t.border)
      .when(on, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!on, (el) => el.hover((h) => h.bg(t.hover)))
      .on_click((e, cx) => {
        if (this.at !== index) { this.at = index; this.select(cx); cx.notify(); return; }
        this.submit(submitMode(e.modifiers.platform || e.modifiers.control, e.modifiers.shift), cx);
      })
      .child(this.number(t).text_color(quiet).child(String(index + 1).padStart(2, "0")))
      .child(this.agentIcon(s, live))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).when(on, (el) => el.font_medium()).child(data.headline(s)))
          .when(wide, (el) => el.child(div().w(w.turns).flex_none().text_right().font_family(mono).text_size(z.mono).text_color(quiet).child(`${s.turns}T`)))
          .child(h_flex().w(w.age).flex_none().justify_end().child(this.when(s, live, on, t))))
        .child(line().text_color(hit !== undefined || on ? t.muted : t.dim)
          .child(div().flex_1().min_w(0).truncate().child(this.detail(s, hit, t)))
          .when(under !== "", (el) => el.child(div().flex_none().text_color(quiet).child(under)))));
  }

  // kumi: the cell of a row's number.
  number(t) {
    const z = sizes();
    return div().w(Math.ceil(z.mono * 1.4)).flex_none().font_family(monoFont()).text_size(z.mono).text_color(t.dim);
  }

  // kumi: the second line: the project and its branch, or the project and what was said there,
  // the text looked for lit as in Search.
  detail(s, hit, t) {
    const project = data.project(s);
    if (hit === undefined) return [project, s.branch].filter(Boolean).join(" · ");
    const term = this.query.slice(1).trim(), at = term ? hit.toLowerCase().indexOf(term.toLowerCase()) : -1;
    if (at < 0) return `${project} · ${hit}`;
    // Cut a long lead, so the text found stays in sight.
    const room = Math.max(6, Math.floor(this.width() / 24)), lead = at > room ? `…${hit.slice(at - room, at)}` : hit.slice(0, at);
    return h_flex().min_w(0).overflow_hidden().whitespace_nowrap()
      .child(div().flex_none().child(`${clip(project, 18)} · ${lead}`))
      .child(div().flex_none().bg(veil(t.accent, "4d")).text_color(t.foreground).child(hit.slice(at, at + term.length)))
      .child(div().flex_1().min_w(0).truncate().child(hit.slice(at + term.length)));
  }

  previewPane(t) {
    const s = this.current();
    if (!s) return v_flex().flex_1().min_w(0);
    const live = this.liveIds[s.id];
    const p = this.previews[s.path];
    const z = sizes();
    const fact = (icon, text, color = t.muted) => h_flex().gap(8).items_center().min_w(0)
      .child(svg(ICON(icon)).size(13).flex_none().text_color(t.dim))
      .child(div().truncate().font_family(monoFont()).text_size(z.mono).text_color(color).child(text));
    const items = p?.items ?? [];
    return v_flex().flex_1().min_w(0).h_full().min_h(0).gap(10).p(12).bg(t.background).border_l_1().border_color(t.raised)
      .child(v_flex().gap(6).flex_none()
        .child(h_flex().gap(8).items_center()
          .child(this.agentIcon(s, live, 24))
          .child(div().flex_1().min_w(0).truncate().text_size(z.text + 1).font_semibold().text_color(t.foreground).child(data.headline(s))))
        .when(Boolean(s.prompt && data.headline(s) !== s.prompt), (el) =>
          el.child(div().text_size(z.text - 1.5).text_color(t.muted).child(clip(s.prompt, 160))))
        .child(fact("folder", data.tilde(s.cwd ?? "?")))
        .when(Boolean(s.branch), (el) => el.child(fact("git-branch", s.branch, meta(t))))
        .child(fact("clock", `${data.agentName(s)}${s.provider ? ` · ${s.provider}/${s.model}` : ""} · ${ago(s.mtime) === "now" ? "just now" : `${ago(s.mtime)} ago`} · ${s.turns} ${s.turns === 1 ? "turn" : "turns"}`))
        .child(fact("hash", s.id, t.dim))
        .when(Boolean(live), (el) => el.child(h_flex().gap(8).items_center()
          .child(plate(t, live.status))
          .child(div().truncate().text_size(z.text - 1.5).text_color(t.foreground).child(`Running in ${live.where} · ${live.status}`)))))
      .child(h_flex().gap(6).flex_none().items_center()
        .child(this.button("act-resume", live ? "Show" : "Resume", t, (cx) => this.submit("tab", cx), { primary: true }))
        .child(this.button("act-fork", "Fork", t, (cx) => this.submit("fork", cx)))
        .child(this.button("act-send", this.target ? `Send to ${this.target.name}` : "Send", t, (cx) => this.sendLast(cx), { off: !this.target || !items.length }))
        .child(this.button("act-copy", "Copy id", t, (cx) => this.submit("copy", cx))))
      .child(div().h(1).flex_none().bg(t.border))
      .when(!items.length, (el) => el.child(div().text_size(z.text - 1.5).text_color(t.dim).child(p ? "Nothing to preview" : "Loading…")))
      .child(v_flex().id("exchanges").flex_1().min_h(0).gap(10).overflow_hidden()
        .on_size_change((size, cx) => { const h = unzoom(size.height), w = unzoom(size.width); if (h !== this.pvH || w !== this.pvW) { this.pvH = h; this.pvW = w; cx.notify(); } })
        .children(this.fitting(items).map((m, i) => v_flex().id(`msg-${i}`).gap(3).flex_none()
          .child(h_flex().justify_between().items_center()
            .child(label(m.who === "you" ? "You" : data.agentName(s), m.who === "you" ? t.accent : meta(t), z.label))
            .when(Boolean(this.target), (el) => el.child(button(t, "Send").id(`send-${i}`).h(16).px(6)
              .on_click((_e, cx) => this.send([m.src], cx)))))
          .child(div().text_size(12.5).text_color(m.who === "you" ? t.foreground : t.muted).child(m.text)))));
  }

  // kumi: a row's age, or the running session's state as its plate.
  when(s, live, on, t) {
    if (live) return plate(t, live.status);
    return div().font_family(monoFont()).text_size(sizes().mono).text_color(on ? t.muted : t.dim).child(ago(s.mtime));
  }

  // kumi: eva.js's button, dimmed and dead while `off`.
  button(id, text, t, act, o = {}) {
    if (o.off) return h_flex().id(id).opacity(0.4).cursor_default().child(button(t, text).cursor_default());
    return button(t, text, o).id(id).on_click((_e, cx) => act(cx));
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
    // A popup sizes to its content, so the height is set here and stays put while typing.
    // In a layout block there is no overlay: fill the block and drop the preview.
    const docked = !props()?.overlay;
    const over = this.nothing(t, rows);
    const list = v_flex().when(docked, (el) => el.flex_1().min_w(0)).when(!docked, (el) => el.w(LIST).flex_none()).h_full().min_h(0)
      .child(this.columnNames(t))
      .child(v_flex().id("list").relative().flex_1().min_h(0).overflow_hidden()
        .on_size_change((size, cx) => {
          const h = unzoom(size.height), w = unzoom(size.width);
          if (h !== this.listH || w !== this.listW) { this.listH = h; this.listW = w; cx.notify(); }
        })
        .on_scroll_wheel((e, cx) => {
          // Trackpads send many small deltas: move a row per row's height scrolled.
          this.wheel = (this.wheel ?? 0) + (e.delta_lines ? e.delta_lines.y : e.delta.y / rowH());
          const steps = Math.trunc(this.wheel);
          if (steps) { this.wheel -= steps; this.move(-steps, cx); cx.notify(); }
        })
        .children(over ? [over] : [])
        .children(shown.map((s, i) => this.row(s, first + i, t))));
    // kumi: SESSIONS (or TRANSCRIPTS) and its kanji, the counts in the terminal font, a square
    // search field, a table of sessions, the keys. A popup draws its own square frame.
    return v_flex().id("sessions").w_full().when(docked, (el) => el.h_full()).when(!docked, (el) => el.h(560)).min_h(0)
      .bg(docked ? t.chrome : t.popover).when(!docked, (el) => el.border_1().border_color(t.raised)).text_size(z.text)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(this.head(t, text ? "Transcripts" : "Sessions", rows.length, docked))
      .child(this.scopeRow(t, docked))
      .child(field(t, this.typing).id("sessions-search").mx(docked ? 8 : z.pad).mt(docked ? 0 : 8).mb(z.compact ? 5 : 8)
        .child(svg(ICON(text ? "text-search" : "search")).size(13).flex_none().text_color(text ? t.accent : t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(z.text - 1).text_color(t.foreground)))
      .child(h_flex().flex_1().min_h(0).items_start().gap(0)
        .child(list)
        .when(!docked, (el) => el.child(this.previewPane(t))))
      .child(keyHints(t, KEYS, docked ? this.width() : POPUP));
  }

  // kumi: Space / Repository / All under the head: what the list is limited to.
  scopeRow(t, docked) {
    const z = sizes();
    return h_flex().flex_none().px(docked ? 8 : z.pad).py(z.compact ? 3 : 5)
      .child(segments(t, SCOPE_LABELS.map(([id, text, tip]) => segment(t, text, this.scope === id)
        .id(`sessions-scope-${id}`).tooltip(tip)
        .on_click((_e, cx) => { this.setScope(id, cx); cx.notify(); }))));
  }

  // kumi: the list's width, and so a docked panel's; before it is measured, the panel's default.
  width() {
    return this.listW ?? (props()?.overlay ? LIST : sizes().panel);
  }

  // kumi: the title, how many sessions run in a terminal, how many are listed, Refresh (an icon
  // where its word doesn't fit).
  head(t, title, shown, docked) {
    const z = sizes(), live = Object.keys(this.liveIds).length, room = docked ? this.width() : POPUP;
    const count = (/** @type {string} */ text, /** @type {import("gpui-kit").Color} */ color) => div().flex_none().font_family(monoFont()).text_size(z.mono).text_color(color).child(text);
    const right = [];
    if (live > 0 && room >= 330) right.push(count(`${live} live`, t.muted).id("sessions-live").tooltip("Sessions running in a terminal of this window"));
    if (this.all) right.push(count(`${shown}/${this.count ?? 0}`, t.dim));
    if (room >= 350) right.push(this.button("sessions-refresh", this.refreshing ? "Refreshing…" : "Refresh", t, (cx) => this.refresh(cx), { off: this.refreshing }));
    else right.push(iconButton(t, "sessions-refresh", ICON("refresh"), this.refreshing ? "Refreshing…" : "Refresh").when(this.refreshing, (el) => el.opacity(0.4)).on_click((_e, cx) => this.refresh(cx)));
    return (docked ? secHead : popHead)(t, title, right);
  }

  // kumi: the names of the rows' columns.
  columnNames(t) {
    const w = columns(), right = (/** @type {number} */ size, /** @type {string} */ text) => div().w(size).flex_none().flex().justify_end().child(th(t, text));
    return tableHead(t, [this.number(t).child(th(t, "#")), div().flex_1().min_w(0).child(th(t, "Session")),
      ...(this.width() >= 340 ? [right(w.turns, "Turn")] : []), right(w.age, "Age")]);
  }

  // kumi: over a list without rows: an error, a read under way or what to type as a line of text;
  // a list that is truly empty as its empty state. Null with rows, unless there is an error.
  nothing(t, rows) {
    const z = sizes(), text = this.textMode();
    const say = (/** @type {string} */ words, color = t.dim) => div().flex_none().px(z.pad).py(8).text_size(z.text - 1.5).text_color(color).child(words);
    if (this.error) return say(this.error, t.blocked);
    if (this.rows === null) return say("Reading sessions…");
    if (rows.length) return null;
    if (this.searching) return say("Searching transcripts…");
    if (text && !this.query.slice(1).trim()) return say("Type to search what was said in every session");
    const over = (/** @type {string} */ title, /** @type {string} */ why) => emptyState(t, title, why, this.width(), this.listH ?? 0);
    if (!this.all?.length) return over("No sessions", "No Claude Code, Codex, omo, omp or pi sessions found");
    if (text) return over("No matches", "Nobody said that");
    let where = "Among the sessions of this space";
    if (this.scope === "all") where = "Among every session";
    if (this.scope === "repository") where = "Among the sessions of this space's repositories";
    if (this.count) return over("No matches", where);
    if (this.scope === "all") return over("No sessions", where);
    if (!this.folders?.length) return over("No sessions", "No space is shown");
    if (this.scope === "repository") return over("No sessions", "In this space's repositories");
    return over("No sessions", "In this space");
  }
}
