// From Herdr Power Tools' project-search at 4201bca (Apache-2.0: LICENSE and NOTICE here).
// kumi: renamed kumi-project-search: its asset paths, overlays, key sections and commands
// (`kumi-project-search.<action>`); a result opens in Kumi's `kumi-file-editor`. The shared keys
// keep upstream's names: project-search.ask, project-search.toggle-ask, project-search.request
// (ops.js), file-editor.open and Herdr's workspace.panels.
// kumi: nested ternaries as small functions, key() and status() split (pi-lens's complexity and
// nesting limits), and theme colors, shared values and caught errors typed for `tsc`.
// kumi: the Console look (eva.js), in every place it is drawn: square fields and rows, sizes after
// the `density` option, the title's kanji, a table of lines and matches. Its frame and corners are
// the layout's, so upstream's `bare` variant (Herdr's sheet) is gone.
//
// Search in every file of the project, and replace: a panel beside Files and Changes.
//
// The project is the repository the focused pane is in, else its folder. ripgrep does the
// searching (search.js says what it is asked), on the project's own machine: what git ignores
// is left out unless asked for, and filters narrow it to some files. In a repository the search
// runs as the query is typed; elsewhere (a home folder is a lot to read) on Enter.
//
// A result opens in the tab's editor (the `kumi-file-editor` mod) with the match selected. Drag one
// onto a terminal to paste its path; right-click it for more (menu.js). With the replace row
// open every match shows what it becomes: replace one, a file's, or all of them. The files are
// written at once, and the last replace can be taken back from here.
//
// Others ask for a search through shared state, then run the command `kumi-project-search.open`:
//   project-search.ask  { query?, to?, folder?, on?, focus?, at }
// `to`: what to replace it with, which opens the replace row. `folder`: absolute, to search only
// there. `focus: false` leaves the keyboard where it is.
// A copy with props { keys: true, show: { stack, child, panel } } draws nothing: it sits in a
// block that is always shown, takes that command while the panel is hidden, and shows it.
// The panel's own props: { back: { stack, child } }, what its header's Files button shows, and
// { root, on }: a folder to search whatever pane has the focus.
//
// Key commands (keys.json): toggle, open, next, prev (to the next result, from anywhere), undo (the
// last replace), and for the panel's own keys: list, tab, back-tab, older, newer.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, theme, settings, props, openOverlay, notify, nextCommand, run, shared, setShared, home, checking, layout } from "herdr";
import Menu from "./menu.js";
import Confirm from "./confirm.js";
import * as search from "./search.js";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";
import * as fieldKeys from "./fieldkeys.js";
import { button, field, iconButton, meta, monoFont, popHead, rail, secHead, sizes, tableHead, th, toggle, veil } from "./eva.js";
import { emptyState, keyHints } from "./panel-parts.js";

const MOD = "kumi-project-search";
// The mod that shows a file, one pane a tab, and what it reads in shared state (its header).
// kumi: Kumi's clone of the editor, which still takes its request from upstream's shared key.
const EDITOR = "kumi-file-editor", EDITOR_OPEN = "file-editor.open";
const ASK = "project-search.ask";
const TOGGLE_ASK = "project-search.toggle-ask";
// Herdr's own: the panels its tab bar counts as enabled (ids of the layout's panel stack).
const PANELS = "workspace.panels";
// An ask older than this was left by a window that closed before it was taken.
const FRESH = 10000;
// How long after the last key the search runs, and the fields are put in localStorage.
const TYPE_AFTER = 150, STASH_AFTER = 800;
// How many rows are drawn at first, and with each "Show more" (or scroll to the end).
// Each row is built by the script engine in every draw (every key, every row the pointer
// crosses), and a draw is stopped at 50 ms. Under `herdr-app check`, which runs scripts slower
// than the app, 300 rows took 20 to 25 ms and 100 took 8.
const PAGE = 100;
const STORE = "state";
const HISTORY = 30;
// The most text a replace keeps to be taken back, before and after together.
const UNDO_MOST = 24000000;
// The panel may not be drawn yet when it is asked to take the keyboard: it is tried again.
const REFOCUS = [150, 450];
// How long a folder's repository is remembered.
const TOP_FOR = 60000;
const ICON = {
  right: "mods/workspace-chrome/chevron-right.svg", down: "mods/workspace-chrome/chevron-down.svg",
  x: "mods/workspace-chrome/x.svg", files: "mods/workspace-chrome/files.svg",
  replace: `mods/${MOD}/replace.svg`, all: `mods/${MOD}/replace-all.svg`, collapse: `mods/${MOD}/collapse.svg`,
  expand: `mods/${MOD}/expand.svg`, refresh: `mods/${MOD}/refresh.svg`, more: `mods/${MOD}/more.svg`,
  search: `mods/${MOD}/search.svg`,
};
/** @type {[string, string][]} */
const KEYS = [["Enter", "open"], ["F4", "next"], ["⇧F4", "previous"], ["Alt+↑", "earlier search"], ["Esc", "leave"]];

// kumi: a button's box inside a field or the status row.
const small = () => (sizes().compact ? 14 : 20);
const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const clip = (s, most = 60) => (s.length > most ? `${s.slice(0, most)}…` : s);
const fileKey = (path) => `\n${path}`;
const placeKey = ({ on, cwd }) => `${on ?? ""}\n${cwd ?? ""}`;
function findBlock(node, id) {
  if (!node || !id) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const match = findBlock(child, id);
    if (match) return match;
  }
  return null;
}

// kumi: what a popup or dialog copy draws, out of init()'s nested ternary.
function otherOf(p) {
  if (p?.menu) return Menu;
  return p?.confirm ? Confirm : null;
}

// kumi: top()'s answer from `git rev-parse --show-toplevel --show-prefix`, out of a nested ternary.
function topOf(cwd, stdout) {
  const [real, inside = ""] = stdout.split("\n"), under = inside.replace(/\/+$/, "");
  if (!under) return cwd;
  return cwd.endsWith(`/${under}`) ? cwd.slice(0, -under.length - 1) : real || null;
}

// kumi: where `folder` is in the project at `root` ("": the root itself), or null when outside it;
// out of answer()'s nested ternary.
function within(root, folder) {
  if (folder === root) return "";
  const top = ops.under(root, "");
  return folder.startsWith(top) ? folder.slice(top.length) : null;
}

// kumi: step()'s match from a file's row, out of a nested ternary. `first`: that file's first
// match, or -1 when no file's row has the cursor (then an end of the list).
function fromFile(first, by, n) {
  if (first < 0) return by > 0 ? 0 : n - 1;
  return by > 0 ? first : (first - 1 + n) % n;
}

// kumi: the project as the header names it, out of render()'s nested ternary.
function projectName(c) {
  if (!c) return "";
  return `${c.on ? `${c.on}: ` : ""}${c.name}`;
}

export default class ProjectSearch extends View {
  init(_props, cx) {
    const p = props();
    // Down, Tab and Shift+Tab in the fields (keys.json, `mod:kumi-project-search > Input`): see fieldkeys.js.
    fieldKeys.bind(MOD, cx);
    // Opened by itself as a popup or a dialog: a result's menu, the Replace All question.
    const Other = otherOf(p);
    if (Other) {
      this.other = new Other();
      this.other.init(cx);
      return;
    }
    // The copy that only listens for the key (see the header).
    if (p?.keys) {
      this.keysOnly = true;
      // Not in a check: the loop would be left stranded, and the shared state written.
      if (checking()) return;
      cx.spawn(async cx => {
        // Herdr's tab bar remembers which panel each space shows, among the ones listed in
        // its own shared state: listed there, Search is still shown on coming back to a space.
        const listed = shared(PANELS);
        if (p.show?.child && Array.isArray(listed) && !listed.includes(p.show.child)) setShared(PANELS, [...listed, p.show.child]);
        for (;;) {
          const name = await nextCommand();
          if (name === "open") this.summon(p.show);
          if (name === "toggle") this.toggle(p.show, cx);
        }
      });
      return;
    }
    this.back = p?.back ?? null;
    this.fixed = typeof p?.root === "string" && p.root ? { cwd: p.root, on: p.on ?? null } : null;
    this.held = new Map(); // tab: its last focused terminal pane (see location())
    this.tops = new Map(); // a folder: its repository's top folder, and when that was read
    this.where = null; // the pane's place, as last seen
    this.ctx = null; // what is searched: { key, root, on, name, repo, auto }
    this.placing = 0;
    this.handle = cx.focus_handle(); // the list's place for the keyboard
    this.scroll = ScrollHandle.new();
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { kept = null; }
    const text = (v) => (typeof v === "string" ? v : "");
    // cs: match case. word: whole words. ignored: also what git ignores. replacing, details:
    // the replace row and the filters are open (closed, they don't count).
    this.opt = { cs: Boolean(kept?.cs), word: Boolean(kept?.word), regex: Boolean(kept?.regex), ignored: Boolean(kept?.ignored), replacing: Boolean(kept?.replacing), details: Boolean(kept?.details) };
    this.history = Array.isArray(kept?.history) ? kept.history.filter((q) => typeof q === "string" && q).slice(0, HISTORY) : [];
    this.historyAt = -1; // which of them is in the field, -1: what was typed (`draft`)
    this.draft = "";
    this.query = InputState.new({ placeholder: "Search", value: text(kept?.query) });
    this.to = InputState.new({ placeholder: "Replace", value: text(kept?.to) });
    this.include = InputState.new({ placeholder: "files to include: src, *.ts, ./docs", value: text(kept?.include) });
    this.exclude = InputState.new({ placeholder: "files to exclude", value: text(kept?.exclude) });
    this.field = null; // the name of the field that has the keyboard
    for (const [name, input] of Object.entries(this.inputs())) {
      input.on("change", (_e, cx) => this.edited(name, cx));
      input.on("submit", (_e, cx) => { this.remember(); this.go(cx); });
      input.on("focus", (_e, cx) => { this.field = name; cx.notify(); });
      input.on("blur", (_e, cx) => { if (this.field === name) this.field = null; cx.notify(); });
    }
    this.result = null; // what search.parse() gave, with { want, o, root, on, repo }: the search it is of
    this.error = null; // or why there is none: { text, pattern }
    this.running = null; // the search under way, as `want` says it
    this.next = false; // another one is wanted when it ends
    this.search = null; // the search under way: { id: its token, on, stopped }
    this.turn = 0; // counts the keys, so that only the last one starts a search
    this.folded = new Set(); // the files whose matches are not shown
    this.limit = PAGE; // how many rows are drawn
    this.grown = null; // the list's height when `limit` last grew by itself (see reach())
    this.cursor = null; // the row last opened or gone to: a match's id, or fileKey()
    this.hot = null; // the row under the pointer
    this.busy = null; // what is being written, in words
    this.panelId = ops.token();
    this.revision = 0;
    this.undos = new Map(); // one per machine and project, within a single memory budget
    this.seen = 0; // the last ask taken
    this.pending = null; // an ask that waits for the project to be known
    // Not in a check: the loop would be left stranded.
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) { const command = await nextCommand(); this.command(command, cx); cx.notify(); }
    });
  }

  // The panel is going (or the app): the fields are kept for the next time.
  async close() {
    if (!this.other && !this.keysOnly) this.keep();
    if (this.search && !this.search.stopped) await ops.stop(this.search.id, this.search.on);
  }

  // The hidden copy's whole job: the panel is shown, and asked to take the keyboard unless
  // an ask is already waiting for it.
  summon(show) {
    if (show?.stack && show.child) run("layout.select", { stack: show.stack, child: show.child });
    if (show?.panel) run("layout.show", { id: show.panel });
    const a = /** @type {any} */ (shared(ASK));
    if (!a || Date.now() - (a.at ?? 0) > FRESH) setShared(ASK, { at: Date.now() });
  }

  toggle(show, cx) {
    if (!show?.stack || !show.child) return;
    const a = /** @type {any} */ (shared(TOGGLE_ASK));
    if (a) setShared(TOGGLE_ASK, null);
    const root = layout(), stack = findBlock(root, show.stack), panel = findBlock(root, show.panel);
    if (stack?.active !== show.child || panel?.hidden) {
      if (a && Date.now() - a.at < FRESH) setShared(ASK, a);
      return this.summon(show);
    }
    const back = findBlock(stack, show.child)?.content?.props?.back;
    if (back?.stack && back.child) run("layout.select", { stack: back.stack, child: back.child });
    else if (stack.children?.some(child => child.id === "files")) run("layout.select", { stack: show.stack, child: "files" });
    else if (show.panel) run("layout.hide", { id: show.panel });
    const id = focused()?.pane, pane = panes().find(p => p.pane === id);
    if (pane) {
      run("pane.focus", { pane: id });
      if (pane.mod === EDITOR) cx.timer.after(60, () => {
        if (focused()?.pane === id) run(`${EDITOR}.focus`);
      });
    }
  }

  // A task begun while the panel is drawn. Its first step would run inside the draw itself,
  // where asking for another draw (`cx.notify()`) is refused, and that ends the task: so it
  // waits one step, and runs once the draw is over. A sleep, not `await null`: that continuation
  // waits in the job queue every mod shares and can run under another mod, which would then own
  // what it makes (a localStorage write, a timer). A sleep resumes as this panel.
  after(cx, body) {
    cx.spawn(async (cx) => { await cx.sleep(0); await body(cx); });
  }

  inputs() {
    return { query: this.query, to: this.to, include: this.include, exclude: this.exclude };
  }

  keep() {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        ...this.opt, history: this.history,
        query: this.query.value(), to: this.to.value(), include: this.include.value(), exclude: this.exclude.value(),
      }));
    } catch (e) {
      // kumi: Herdr documents console.log only.
      // pi-lens-ignore: no-console-except-error-js
      console.log(`${MOD}: could not keep the fields: ${e}`);
    }
  }

  // Soon: once for a burst of typing.
  stash(cx) {
    if (this.stashing) return;
    this.stashing = true;
    cx.timer.after(STASH_AFTER, () => { this.stashing = false; this.keep(); });
  }

  // The shown tab owns the search, even when a panel has the keyboard. Read the last terminal's
  // live folder when the editor is focused, or use the tab's first terminal on a fresh visit.
  location() {
    if (this.fixed) return this.fixed;
    const space = spaces().find((s) => s.active), f = focused();
    if (f?.pane === null && f.terminal && f.cwd && (!space || f.space === space.id)) {
      return { cwd: f.cwd, on: f.terminal.includes("/") ? f.terminal.split("/")[0] : null };
    }
    const tab = space?.tabs.find((t) => t.active)?.id;
    const terminals = tab ? panes().filter((p) => p.tab === tab && p.terminal) : [];
    const pane = terminals.find((p) => p.pane === f?.pane);
    if (pane) this.held.set(tab, pane.pane);
    const last = terminals.find((p) => p.pane === this.held.get(tab));
    const first = terminals.find((p) => p.cwd);
    return { cwd: pane?.cwd || (pane && f.cwd) || last?.cwd || first?.cwd || space?.folder || null, on: space?.machine ?? null };
  }

  // The top folder of the repository `cwd` is in, or null. Spelled as `cwd` is, where it can
  // be: git names the folder behind a link, and the Files panel and the editor know a file by
  // the path the terminal is in.
  async top(cwd, on) {
    const key = `${on ?? ""}\n${cwd}`, had = this.tops.get(key);
    if (had && Date.now() - had.at < TOP_FOR) return had.top;
    const done = await exec("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd, on, timeout: 10000 }).catch(() => null);
    let top = null;
    if (done?.code === 0) top = topOf(cwd, done.stdout);
    this.tops.set(key, { top, at: Date.now() });
    return top;
  }

  // Follows the focused pane: when it is in another project, that one is searched.
  place(cx) {
    const at = this.location(), where = placeKey(at);
    if (where === this.where || checking()) return;
    this.where = where;
    const turn = ++this.placing;
    this.placed = false;
    this.ctx = null;
    this.result = null; this.error = null; this.cursor = null;
    this.next = false;
    this.halt(cx);
    this.after(cx, async (cx) => {
      const top = at.cwd ? await this.top(at.cwd, at.on) : null;
      if (turn !== this.placing) return;
      if (where !== placeKey(this.location())) return this.place(cx);
      const root = top ?? at.cwd, key = root ? `${at.on ?? ""}\n${root}` : null;
      // Outside a repository nothing says where the project ends: the search waits for Enter.
      this.ctx = root ? { key, root, on: at.on, name: root.split("/").pop() || root, repo: Boolean(top), auto: Boolean(top) && !(!at.on && root === home()) } : null;
      this.placed = true;
      const requested = this.searchWhenPlaced;
      this.searchWhenPlaced = false;
      if (!this.answer(cx) && (this.ctx?.auto || requested)) this.go(cx);
      cx.notify();
    });
  }

  // Someone asked for a search (the header): taken once, by this copy alone.
  asked(cx) {
    const a = /** @type {any} */ (shared(ASK));
    if (!a || a.at === this.seen) return;
    this.seen = a.at;
    this.after(cx, async (cx) => {
      if (/** @type {any} */ (shared(ASK))?.at === a.at) setShared(ASK, null);
      if (Date.now() - a.at > FRESH) return;
      this.pending = a;
      this.place(cx);
      this.answer(cx);
      cx.notify();
    });
  }

  // Does what the waiting ask says, once the project is known. True when it began a search.
  answer(cx) {
    const a = this.pending, c = this.ctx;
    if (!a || !this.placed) return false;
    this.pending = null;
    let any = false;
    if (typeof a.query === "string" && a.query) { this.query.set_value(a.query); any = true; }
    if (typeof a.to === "string") { this.to.set_value(a.to); this.opt.replacing = true; any = true; }
    if (typeof a.folder === "string" && c && (a.on ?? null) === c.on) {
      const under = within(c.root, a.folder);
      if (under !== null) {
        this.include.set_value(under ? `./${search.literal(under)}` : "");
        this.opt.details = true;
        any = true;
      }
    }
    if (a.focus !== false) this.focusQuery(cx);
    if (!any) return false;
    this.keep();
    this.go(cx);
    return true;
  }

  // The keyboard goes to the search field, with what is in it selected: typing replaces it.
  focusQuery(cx) {
    this.query.set_selected_range({ start: 0, end: this.query.value().length });
    this.query.focus();
    for (const after of REFOCUS) cx.timer.after(after, () => { if (!this.field && !this.handle.is_focused()) this.query.focus(); });
  }

  // The search as the fields say it now.
  options() {
    const o = this.opt;
    return {
      query: this.query.value(), cs: o.cs, word: o.word, regex: o.regex, ignored: o.details && o.ignored,
      include: o.details ? this.include.value() : "", exclude: o.details ? this.exclude.value() : "",
      replacing: o.replacing, to: o.replacing ? this.to.value() : "",
    };
  }

  want() {
    return this.ctx ? JSON.stringify([this.ctx.key, this.options()]) : null;
  }

  // The list is of the search the fields say: only then can it be replaced from.
  fresh() {
    return Boolean(this.result) && !this.running && this.result.want === this.want();
  }

  canReplace() {
    return this.fresh() && this.result.o.replacing && !this.busy;
  }

  // A field changed, by typing or by a command.
  edited(name, cx) {
    if (name === "query" && !(this.historyAt >= 0 && this.query.value() === this.history[this.historyAt])) this.historyAt = -1;
    this.stash(cx);
    if (this.ctx?.auto) this.later(cx);
    else { this.turn++; cx.notify(); }
  }

  // Soon: once for a burst of typing.
  later(cx) {
    const turn = ++this.turn;
    cx.notify();
    cx.timer.after(TYPE_AFTER, (cx) => { if (turn === this.turn) this.go(cx); });
  }

  // Searches now. One search at a time: asked again while one runs, that one is stopped, and
  // the next one starts when it ends, with the fields as they are then.
  go(cx) {
    this.place(cx);
    if (!this.placed) { this.searchWhenPlaced = true; return; }
    this.turn++;
    const c = this.ctx, o = this.options();
    if (!c || !o.query) {
      this.result = null; this.error = null; this.next = false; this.cursor = null;
      this.halt(cx);
      cx.notify();
      return;
    }
    const want = this.want();
    if (this.running) {
      this.next = this.running !== want;
      if (this.next) this.halt(cx);
      return;
    }
    this.running = want;
    const run = (this.search = { id: ops.token(), on: c.on, stopped: false });
    cx.notify();
    cx.spawn(async (cx) => {
      // Whatever happens, the search is over: nothing may leave it "running". An answer that
      // another search, another project or a cleared field has overtaken is not read, nor one
      // that was stopped: it is cut short.
      const stale = () => run.stopped || this.next || this.ctx !== c || !this.query.value();
      const found = /** @type {any} */ (await ops.find(c.root, c.on, o, stale, run.id).catch((e) => ({ error: String(e?.message ?? e) })));
      this.running = null; this.search = null;
      // Stopped, then asked for as it was (typed and taken back): it is run again.
      const again = this.next || (run.stopped && this.ctx === c && Boolean(this.query.value()));
      this.next = false;
      if (again) return this.go(cx);
      // Cleared, or another project, meanwhile.
      if (!found.stale && this.ctx === c && this.query.value()) this.take(found, { want, o, root: c.root, on: c.on, repo: c.repo });
      cx.notify();
    });
  }

  // Stops the search under way, once: Herdr can't cancel an exec, so ripgrep is ended on its
  // machine (ops.stop()), and the exec then comes back at once. In a task that waits a step:
  // go() may run in a draw.
  halt(cx) {
    const run = this.search;
    if (!run || run.stopped) return;
    run.stopped = true;
    this.after(cx, () => ops.stop(run.id, run.on));
  }

  take(found, of) {
    if (found.error) {
      this.result = null;
      this.error = { text: found.error, pattern: Boolean(found.pattern) };
      return;
    }
    this.error = null;
    this.result = { ...found, ...of, revision: ++this.revision };
    const paths = new Set(found.files.map((f) => f.path));
    this.folded = new Set([...this.folded].filter((path) => paths.has(path)));
    this.limit = PAGE; this.grown = null;
    this.hot = null;
    if (this.cursor && !this.rows().some((r) => r.key === this.cursor)) this.cursor = null;
  }

  // The query goes to the top of the earlier ones: on Enter, a result opened, a replace.
  remember() {
    const q = this.query.value();
    if (!q) return;
    this.history = [q, ...this.history.filter((h) => h !== q)].slice(0, HISTORY);
    this.historyAt = -1;
    this.keep();
  }

  // An earlier query (`by` 1) or a later one (-1) comes back in the field.
  recall(by, cx) {
    if (!this.history.length) return;
    if (this.historyAt < 0) this.draft = this.query.value();
    const at = Math.max(-1, Math.min(this.history.length - 1, this.historyAt + by));
    if (at === this.historyAt) return;
    this.historyAt = at;
    const q = at < 0 ? this.draft : this.history[at];
    this.query.set_value(q);
    this.query.set_selected_range({ start: q.length, end: q.length });
    this.edited("query", cx);
  }

  // Every row there is to draw: a file ({ key, f, m: null }), then its matches unless folded.
  rows() {
    const out = [];
    for (const f of this.result?.files ?? []) {
      out.push({ key: fileKey(f.path), f, m: null });
      if (!this.folded.has(f.path)) for (const m of f.matches) out.push({ key: m.id, f, m });
    }
    return out;
  }

  // The cursor's row is brought into sight.
  show(key) {
    this.cursor = key;
    const at = this.rows().findIndex((r) => r.key === key);
    if (at < 0) return;
    if (at >= this.limit) this.limit = (Math.floor(at / PAGE) + 1) * PAGE;
    this.scroll.scroll_to_item(at);
  }

  fold(f, folded) {
    if (folded) this.folded.add(f.path); else this.folded.delete(f.path);
  }

  // Shows a result in the tab's editor, a pane split in beside the focused one when the tab
  // has none yet: the editor takes the file, and what to select in it, from shared state.
  open(f, m) {
    const r = this.result, focus = focused(), tab = focus?.tab;
    if (!r || !tab) return;
    const here = panes().filter((p) => p.tab === tab), editor = here.find((p) => p.mod === EDITOR);
    const beside = here.find((p) => p.pane === focus.pane) ?? here[0];
    if (!editor && !beside) return;
    this.cursor = m ? m.id : fileKey(f.path);
    this.remember();
    const select = m ? { line: m.line, start: Math.max(0, m.start), end: Math.max(0, m.end) } : null;
    setShared(EDITOR_OPEN, { tab, path: ops.under(r.root, f.path), on: r.on ?? null, at: Date.now(), select });
    if (editor) run("pane.focus", { pane: editor.pane });
    else run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR, props: { tab } });
  }

  // To the next match (`by` 1) or the one before (-1), from the cursor and going round: it
  // opens in the editor.
  step(by) {
    const all = [];
    for (const f of this.result?.files ?? []) for (const m of f.matches) all.push({ f, m });
    if (!all.length) return;
    let at = all.findIndex((o) => o.m.id === this.cursor);
    if (at >= 0) at = (at + by + all.length) % all.length;
    else {
      // From a file's row: its first match, or the last of the file before it.
      const first = all.findIndex((o) => fileKey(o.f.path) === this.cursor);
      at = fromFile(first, by, all.length);
    }
    const { f, m } = all[at];
    this.fold(f, false);
    this.open(f, m);
    this.show(m.id);
  }

  // Out of the list, until the next search.
  dismiss(f, m) {
    const r = this.result;
    if (!r) return;
    const rows = this.rows(), at = rows.findIndex((row) => row.key === (m ? m.id : fileKey(f.path)));
    if (m) f.matches = f.matches.filter((o) => o !== m);
    const gone = m ? 1 : f.matches.length;
    if (!m || !f.matches.length) { r.files = r.files.filter((o) => o !== f); this.folded.delete(f.path); }
    r.count -= gone;
    r.revision = ++this.revision;
    this.hot = null;
    // The cursor stays where the row was.
    const left = this.rows();
    if (this.cursor && !left.some((row) => row.key === this.cursor)) this.cursor = left[Math.min(Math.max(0, at), left.length - 1)]?.key ?? null;
  }

  // What a replace would write: [{ path, edits }], for one match, one file, or every file.
  plan(path, id) {
    const out = [];
    for (const f of this.result?.files ?? []) {
      if (path && f.path !== path) continue;
      const edits = f.matches.filter((m) => (!id || m.id === id) && m.start >= 0 && typeof m.to === "string");
      if (edits.length) out.push({ path: f.path, edits });
    }
    return out;
  }

  // Replaces one match (`path`, `id`), the matches listed of one file (`path`), or all listed.
  replace(path, id, cx) {
    if (!this.canReplace()) return;
    const r = this.result, plan = this.plan(path, id);
    if (!plan.length) return notify({ title: "Nothing to replace", body: "What these matches become is not known here" });
    // While it runs there is nothing to take back: not the replace before it either.
    const project = this.ctx.key;
    this.undos.delete(project);
    this.busy = "Replacing…";
    this.remember();
    cx.notify();
    cx.spawn(async (cx) => {
      const done = await ops.replace(r.root, r.on, plan, (n) => { if (plan.length > 1) { this.busy = `Replacing… ${num(n)} of ${num(plan.length)}`; cx.notify(); } });
      this.busy = null;
      const n = done.changed.reduce((sum, f) => sum + f.count, 0);
      if (n) {
        const size = done.changed.reduce((sum, f) => sum + f.before.length + f.after.length, 0);
        if (size <= UNDO_MOST) {
          let total = size;
          for (const entry of this.undos.values()) total += entry.size;
          for (const [key, entry] of this.undos) {
            if (total <= UNDO_MOST) break;
            this.undos.delete(key);
            total -= entry.size;
          }
          this.undos.set(project, { on: r.on, files: done.changed, count: n, size });
        }
        notify({ title: `Replaced ${count(n, "match", "matches")}`, body: `in ${done.changed.length === 1 ? `“${ops.base(done.changed[0].path)}”` : count(done.changed.length, "file", "files")}${this.undos.has(project) ? "" : " · too much text to undo from here"}` });
      }
      this.report(done.missed, "left as it was", "left as they were");
      if (!n && !done.missed.length) notify({ title: "Nothing was replaced", body: "The replacement is the same text" });
      this.go(cx);
      cx.notify();
    });
  }

  // The files a replace or its undo could not write, in one toast.
  report(missed, one, many) {
    if (!missed.length) return;
    notify({
      title: missed.length === 1 ? `“${ops.base(missed[0].path)}” was ${one}` : `${count(missed.length, "file", "files")} were ${many}`,
      body: missed.length === 1 ? `It ${missed[0].why}` : `“${ops.base(missed[0].path)}” ${missed[0].why}, and ${count(missed.length - 1, "other", "others")}`,
      level: "warning",
    });
  }

  // Every match listed: asked about first (confirm.js).
  askAll() {
    if (!this.canReplace()) return;
    const r = this.result, plan = this.plan(), n = plan.reduce((sum, f) => sum + f.edits.length, 0);
    if (!n) return notify({ title: "Nothing to replace", body: "What these matches become is not known here" });
    const becomes = r.o.to ? `“${clip(r.o.query)}” becomes “${clip(r.o.to)}”.` : `“${clip(r.o.query)}” is deleted.`;
    openOverlay({ mod: MOD, kind: "dialog", frame: "none", width: 440, height: 196, props: { confirm: {
      title: `Replace ${count(n, "match", "matches")} in ${count(plan.length, "file", "files")}?`,
      detail: `${becomes} The files are written at once.${r.capped ? " Only the matches listed are replaced: there are more." : ""} Undo is available while the original and replaced text fit in memory.`,
      button: "Replace",
      request: { op: "replace-all", ...this.target(r) },
    } } });
  }

  // Takes the last replace back, once.
  unreplace(cx) {
    this.place(cx);
    const project = this.ctx?.key, u = this.undos.get(project);
    if (!u || this.busy) return;
    this.undos.delete(project);
    this.busy = "Undoing…";
    cx.notify();
    cx.spawn(async (cx) => {
      const done = await ops.restore(u.on, u.files);
      this.busy = null;
      if (done.restored) notify({ title: `Put ${count(done.restored, "file", "files")} back`, body: "as before the replace" });
      this.report(done.missed, "not put back", "not put back");
      this.go(cx);
      cx.notify();
    });
  }

  target(r) {
    return { panel: this.panelId, revision: r.revision, root: r.root, on: r.on ?? null };
  }

  // The menu is this mod again, as a popup (menu.js).
  menu(f, m) {
    const r = this.result;
    if (!r) return;
    this.cursor = m ? m.id : fileKey(f.path);
    const replace = this.canReplace() && this.plan(f.path, m?.id).length > 0;
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 236, height: 530, props: { menu: {
      ...this.target(r), path: f.path, id: m?.id ?? null, line: m?.line ?? null, text: m?.full ?? null, replace,
    } } });
  }

  // Runs what the menu or the dialog asked for (ops.js).
  act(q, cx) {
    this.place(cx);
    const r = this.result;
    if (!r || q.panel !== this.panelId || q.revision !== r.revision ||
        q.root !== r.root || q.on !== r.on || r.want !== this.want()) return;
    if (q.op === "replace-all") return this.replace(null, null, cx);
    const f = r.files.find((o) => o.path === q.path), m = q.id ? f?.matches.find((o) => o.id === q.id) : null;
    if (!f || (q.id && !m)) return;
    if (q.op === "open") this.open(f, m);
    else if (q.op === "dismiss") this.dismiss(f, m);
    else if (q.op === "replace") this.replace(f.path, m?.id ?? null, cx);
    else if (q.op === "app" && q.root === r.root && !q.on && !r.on) cx.spawn(async () => {
      const done = await external.open(q.app, {
        path: ops.under(r.root, f.path), repo: r.repo ? r.root : null, on: r.on,
        line: m?.line, column: m ? Math.max(0, m.start) + 1 : null,
      });
      if (done.error) notify({ title: done.title, body: done.error, level: "error" });
    });
  }

  // The keyboard goes back to the pane: the editor's text, or the terminal. From a field, the
  // field gives it up (`blur()`) and Herdr hands it to the focused pane, a terminal block too.
  // The editor wants its text to have it, which only it can do; and the list is no field.
  leave() {
    const f = focused(), pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    const field = this.field ? this.inputs()[this.field] : null;
    if (pane?.mod === EDITOR) run(`${EDITOR}.focus`);
    else if (field) field.blur();
    else if (pane) run("pane.focus", { pane: pane.pane });
  }

  // A key command (keys.json).
  command(name, cx) {
    if (name === "open") return this.focusQuery(cx);
    if (name === "next") return this.step(1);
    if (name === "prev") return this.step(-1);
    if (name === "undo") return this.unreplace(cx);
    if (name === "older") return this.recall(1, cx);
    if (name === "newer") return this.recall(-1, cx);
    if (name === "list") {
      const rows = this.rows();
      if (!rows.length) return;
      this.handle.focus();
      return this.show(rows.some((r) => r.key === this.cursor) ? this.cursor : rows[0].key);
    }
    if (name === "tab" || name === "back-tab") {
      const shown = ["query", this.opt.replacing && "to", this.opt.details && "include", this.opt.details && "exclude"].filter(Boolean);
      const at = shown.indexOf(this.field), by = name === "tab" ? 1 : -1;
      this.inputs()[shown[(Math.max(0, at) + by + shown.length) % shown.length]].focus();
    }
  }

  // A key went down in the panel and no binding took it. Escape gives the keyboard back to
  // the pane; the rest is for the list, while it has the keyboard.
  key(e, cx) {
    const m = e.modifiers ?? {};
    if (e.key === "escape") {
      this.leave();
      cx.stop_propagation();
      return;
    }
    if (!this.handle.is_focused() || m.control || m.alt) return;
    if (!this.listKey(e.key, m)) return;
    cx.stop_propagation();
    cx.notify();
  }

  // kumi: key()'s list keys as early returns (the nesting limit counts each else-if). True when
  // the key was used.
  listKey(key, m) {
    const rows = this.rows(), at = rows.findIndex((r) => r.key === this.cursor), row = rows[at];
    if (key === "down") {
      if (rows.length) this.show(rows[Math.min(rows.length - 1, at + 1)].key);
      return true;
    }
    if (key === "up") {
      if (at <= 0) this.query.focus(); else this.show(rows[at - 1].key);
      return true;
    }
    if (!row) return false;
    if (key === "enter") {
      if (row.m) this.open(row.f, row.m); else this.fold(row.f, !this.folded.has(row.f.path));
      return true;
    }
    if (key === "left") {
      if (row.m) this.show(fileKey(row.f.path)); else this.fold(row.f, true);
      return true;
    }
    if (key === "right") {
      if (!row.m) this.fold(row.f, false);
      return true;
    }
    if (key !== "backspace" || !m.platform) return false;
    this.dismiss(row.f, row.m);
    return true;
  }

  // A small button with an icon. `o`: { on: it is switched on, off: it can't be used now }.
  icon(t, id, path, tip, action, o = {}) {
    return iconButton(t, id, path, tip, { size: o.size, icon: o.glyph, on: o.on })
      .when(Boolean(o.off), (el) => el.opacity(0.4))
      .on_click((_e, cx) => { cx.stop_propagation(); if (!o.off) action(cx); cx.notify(); });
  }

  // kumi: one with a word on it, in the search field: a switch of the search.
  letters(t, id, text, tip, name) {
    const z = sizes(), on = this.opt[name];
    return h_flex().id(id).h(small()).min_w(small()).px(3).flex_none().items_center().justify_center().cursor_pointer()
      .font_family(monoFont()).text_size(z.mono).font_medium().text_color(on ? t.foreground : t.dim)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.raised).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); this.flip(name, cx); cx.notify(); })
      .child(text);
  }

  // A switch of the search: it runs again at once, and the keyboard stays in the field.
  flip(name, cx) {
    this.opt[name] = !this.opt[name];
    this.keep();
    this.query.focus();
    this.go(cx);
  }

  // kumi: a field's frame, its mark in a column of its own; what follows the text comes after.
  box(t, name, mark) {
    const z = sizes(), bad = name === "query" && Boolean(this.error?.pattern);
    return field(t, this.field === name).id(`ps-box-${name}`).pr(3).gap(3).when(bad, (el) => el.border_color(t.blocked))
      .child(h_flex().w(13).mr(5).flex_none().justify_center().text_color(t.dim).font_family(monoFont()).text_size(z.mono).child(mark))
      .child(Input.new(this.inputs()[name]).flex_1().min_w(0).h_full().text_size(z.text - 1).text_color(t.foreground));
  }

  form(t) {
    const o = this.opt, z = sizes(), size = small();
    const can = this.canReplace() && this.result.count > 0;
    const mark = (path) => svg(path).size(13).flex_none();
    return v_flex().id("ps-form").flex_none().px(8).gap(z.compact ? 3 : 4)
      .child(this.box(t, "query", mark(ICON.search))
        .child(this.letters(t, "ps-cs", "Aa", "Match case", "cs"))
        .child(this.letters(t, "ps-word", "ab", "Match whole words", "word"))
        .child(this.letters(t, "ps-regex", ".*", "Regular expression", "regex"))
        .child(this.icon(t, "ps-replacing", ICON.replace, o.replacing ? "Hide the replace row" : "Replace", (cx) => {
          o.replacing = !o.replacing;
          this.keep();
          if (o.replacing) this.to.focus(); else this.query.focus();
          this.go(cx);
        }, { size, glyph: 12, on: o.replacing })))
      .when(o.replacing, (el) => el.child(this.box(t, "to", mark(ICON.replace))
        .child(this.icon(t, "ps-all", ICON.all, can ? "Replace all" : "Replace all: when the search is done", () => this.askAll(), { size, glyph: 13, off: !can }))))
      .when(o.details, (el) => el
        .child(this.box(t, "include", "+"))
        .child(this.box(t, "exclude", "−"))
        .child(h_flex().id("ps-ignored").h(z.row - 4).px(9).gap(8).items_center().cursor_pointer().text_size(z.text - 1.5).text_color(o.ignored ? t.foreground : t.muted)
          .hover((s) => s.text_color(t.foreground))
          .tooltip("Also search what git ignores: node_modules, build output")
          .on_click((_e, cx) => { this.flip("ignored", cx); cx.notify(); })
          .child(div().flex_1().min_w(0).truncate().child("Search ignored files too"))
          .child(toggle(t, o.ignored))));
  }

  // One line under the fields: what the list is, or why there is none.
  status(t) {
    const c = this.ctx, o = this.opt, query = this.query.value();
    const undo = this.undos.get(c?.key);
    const waiting = Boolean(this.running) || (Boolean(c?.auto) && Boolean(query) && !this.fresh() && !this.error);
    const { text, color } = this.statusLine(t, query, waiting), z = sizes();
    return h_flex().id("ps-status").h(z.row).flex_none().pl(z.pad).pr(z.pad - 4).gap(z.gap).items_center()
      .child(div().id("ps-said").flex_1().min_w(0).truncate().text_size(z.text - 2).text_color(color).tooltip(text).child(text))
      .when(Boolean(undo) && !this.busy, (el) => el.child(button(t, "Undo replace").id("ps-undo").tooltip(`Put back the ${count(undo.count, "match", "matches")} last replaced`)
        .on_click((_e, cx) => { cx.stop_propagation(); this.unreplace(cx); cx.notify(); })))
      .child(this.icon(t, "ps-details", ICON.more, o.details ? "Hide the filters" : "Filter the files searched", (cx) => {
        o.details = !o.details;
        this.keep();
        if (o.details) this.include.focus(); else this.query.focus();
        this.go(cx);
      }, { on: o.details, size: small(), glyph: 12 }));
  }

  // kumi: status()'s line as early returns (the nesting limit counts each else-if): { text, color }.
  statusLine(t, query, waiting) {
    const r = this.result, c = this.ctx;
    if (!c) return { text: this.placed ? "No folder to search" : "", color: t.dim };
    if (this.busy) return { text: this.busy, color: t.dim };
    if (this.error && !waiting) return { text: this.error.pattern ? `Not a pattern: ${this.error.text}` : this.error.text, color: t.blocked };
    if (!query) return { text: `In ${c.on ? `${c.on}: ` : ""}${c.name}`, color: t.dim };
    if (!r) return { text: waiting ? "Searching…" : "Press ↩ to search", color: t.dim };
    let text = !r.count ? "No results" : `${count(r.count, "result", "results")} in ${count(r.files.length, "file", "files")}`;
    if (r.capped) text += " · there are more";
    if (waiting) text += " · searching…"; else if (!this.fresh()) text += " · ↩ to search again";
    return { text, color: t.dim };
  }

  // A row's own buttons, shown while the pointer is on it.
  tools(t, f, m, can) {
    const id = m ? m.id : fileKey(f.path), size = sizes().compact ? 15 : 20;
    return h_flex().flex_none().items_center()
      .when(can, (el) => el.child(this.icon(t, `ps-r-${id}`, ICON.replace, m ? "Replace" : "Replace in this file", (cx) => this.replace(f.path, m?.id ?? null, cx), { size, glyph: 12 })))
      .child(this.icon(t, `ps-x-${id}`, ICON.x, "Dismiss", () => this.dismiss(f, m), { size, glyph: 12 }));
  }

  // `s`: what every row needs. { root, on, replace: the list can be replaced now, mono, z, line:
  // the width of the line numbers }
  row(t, row, s) {
    const { f, m, key } = row, hot = this.hot === key, on = this.cursor === key, z = s.z;
    const base = (el) => el.relative().flex_none().items_center().cursor_pointer().pl(z.pad).pr(z.pad - 4).gap(8)
      .when(on, (el) => el.bg(t.selected).child(rail(t.accent)))
      .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
      // Herdr's file drag: the name follows the pointer, and a terminal takes it as a path.
      .drag_paths([ops.under(s.root, f.path)], { on: s.on })
      .on_hover((hovered, cx) => {
        if (hovered ? this.hot === key : this.hot !== key) return;
        this.hot = hovered ? key : null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => { this.menu(f, m); cx.notify(); });
    if (!m) return this.fileRow(t, f, s, base, { key, hot, on });
    const becomes = s.replace && m.start >= 0 && typeof m.to === "string", p = search.pieces(m);
    // The line in its column, then the match: what is found (or what it becomes) stands out.
    return base(h_flex().id(`ps-m-${m.id}`).h(z.compact ? 18 : 24).font_family(s.mono).text_size(z.mono))
      .on_click((_e, cx) => { this.open(f, m); cx.notify(); })
      .child(div().w(s.line).flex_none().text_right().text_color(on ? t.muted : t.dim).child(String(m.line)))
      .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_color(t.muted)
        .child(div().flex_none().child(p.before))
        .child(div().flex_none().text_color(t.foreground)
          .when(becomes, (el) => el.bg(veil(t.ansi1, "40")).line_through())
          .when(!becomes, (el) => el.bg(veil(t.accent, "4d")))
          .child(p.shown))
        .when(becomes && m.to !== "", (el) => el.child(div().flex_none().bg(veil(t.ansi2, "40")).text_color(t.foreground).child(clip(m.to.replace(/[\t\r\n]/g, " "), 120))))
        .child(div().flex_1().min_w(0).truncate().child(p.after)))
      .when(hot, (el) => el.child(this.tools(t, f, m, becomes)));
  }

  // kumi: a file's row, over its matches: its name, its folder and how many there are.
  fileRow(t, f, s, base, { key, hot, on }) {
    const z = s.z, folded = this.folded.has(f.path), quiet = on ? t.muted : t.dim;
    const count = div().flex_none().h(z.plate).min_w(z.plate).px(4).mr(4).flex().items_center().justify_center().border(1).border_color(on ? t.dim : t.raised)
      .font_family(s.mono).text_size(z.compact ? 9 : 10).font_semibold().text_color(quiet).child(num(f.matches.length));
    return base(h_flex().id(`ps-f-${f.path}`).h(z.row))
      .on_click((_e, cx) => { this.fold(f, !folded); this.cursor = key; cx.notify(); })
      .child(svg(folded ? ICON.right : ICON.down).size(11).flex_none().text_color(on ? t.muted : meta(t)))
      .child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(ops.base(f.path)))
      .child(div().flex_1().min_w(0).truncate().font_family(s.mono).text_size(z.mono - 0.5).text_color(quiet).child(ops.parent(f.path)))
      .child(hot ? this.tools(t, f, null, s.replace && f.matches.some((o) => o.start >= 0 && typeof o.to === "string")) : count);
  }

  // Scrolled to within a screen of the end, the next PAGE rows are drawn, as "Show more" does.
  // The handle tells of the last layout: a page is added only once one has the rows of the page
  // before (its height is no longer `grown`), else one wheel turn would add several.
  reach(cx) {
    const s = this.scroll, high = s.content_size().height, view = s.viewport_size().height;
    if (!high || !view || high === this.grown || s.offset().y + view < high - view) return;
    if (this.rows().length <= this.limit) return;
    this.limit += PAGE; this.grown = high;
    cx.notify();
  }

  // kumi: the width of the line numbers' column, for the largest one listed; read once a search.
  lineWidth() {
    const r = this.result, z = sizes();
    if (r && this.widest?.revision !== r.revision) {
      let most = 0;
      for (const f of r.files) for (const m of f.matches) most = Math.max(most, m.line);
      this.widest = { revision: r.revision, digits: String(most).length };
    }
    return Math.max(z.compact ? 22 : 26, Math.ceil((r ? this.widest.digits : 1) * z.mono * 0.62));
  }

  // kumi: a window's pixels (on_size_change) in the mod's own.
  own(px) { return px / (Number(settings()?.zoom) || 1); }

  // kumi: over an empty list: nothing found, or no folder; else what to do, as a line of text.
  nothing(t) {
    const c = this.ctx, r = this.result, z = sizes();
    const width = this.own(this.width ?? 368), height = this.own(this.high ?? 0);
    let why = "What git ignores is left out";
    if (r?.o.include || r?.o.exclude) why = "In the files the filters let through";
    else if (r?.o.ignored) why = "Ignored files searched too";
    if (r && !r.count && this.fresh()) return emptyState(t, "No matches", why, width, height);
    if (!c && this.placed) return emptyState(t, "No folder", "Open a terminal in the project to search", width, height);
    if (r || this.query.value() || !c) return null;
    return div().absolute().left(0).right(0).top(8).px(z.pad).text_size(z.text - 1.5).text_color(t.dim).child(c.auto
      ? "Type to search every file of the project. What git ignores is left out."
      : "Type, then press ↩ to search this folder: it is not in a repository.");
  }

  list(t) {
    const r = this.result, rows = this.rows(), z = sizes(), over = this.nothing(t);
    const s = { root: r?.root, on: r?.on ?? null, replace: this.canReplace(), mono: monoFont(), z, line: this.lineWidth() };
    return v_flex().flex_1().min_h(0).relative()
      .on_size_change((size, cx) => { if (Math.abs(size.height - (this.high ?? 0)) > 4) { this.high = size.height; cx.notify(); } })
      .child(v_flex().id("ps-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        // The wheel, and the release of the scrollbar dragged, near the end: more rows.
        .on_scroll_wheel((_e, cx) => this.reach(cx))
        .on_mouse_up("left", (_e, cx) => this.reach(cx))
        .children(rows.slice(0, this.limit).map((row) => this.row(t, row, s)))
        .when(rows.length > this.limit, (el) => el.child(h_flex().id("ps-more").h(z.row).flex_none().px(z.pad).items_center().cursor_pointer().text_size(z.text - 1.5).text_color(t.accent)
          .hover((st) => st.bg(t.hover))
          // A page, not two: the list's own release (reach()) is not to add one as well.
          .on_click((_e, cx) => { cx.stop_propagation(); this.limit += PAGE; this.grown = this.scroll.content_size().height; cx.notify(); })
          .child(`Show more (${num(rows.length - this.limit)} rows not shown)`))))
      .children(over ? [over] : []);
  }

  // kumi: the title, the project's name and what acts on the whole list; a window's (an overlay)
  // on a plate, as Kumi's other windows.
  head(t) {
    const z = sizes(), r = this.result, c = this.ctx, floating = Boolean(props()?.overlay);
    const all = Boolean(r?.files.length) && r.files.every((f) => this.folded.has(f.path));
    const icons = h_flex().flex_none().items_center()
      .child(this.icon(t, "ps-refresh", ICON.refresh, "Search again", (cx) => this.go(cx), { off: !this.query.value() || !c }))
      .child(this.icon(t, "ps-fold", all ? ICON.expand : ICON.collapse, all ? "Expand all" : "Collapse all", () => {
        this.folded = all ? new Set() : new Set(r.files.map((f) => f.path));
      }, { off: !r?.files.length }))
      .child(this.icon(t, "ps-clear", ICON.x, "Clear the search", (cx) => { this.query.set_value(""); this.query.focus(); this.keep(); this.go(cx); }, { off: !this.query.value() }))
      .when(Boolean(this.back?.stack && this.back.child), (el) => el.child(this.icon(t, "ps-back", ICON.files, "Back to Files", () => run("layout.select", { stack: this.back.stack, child: this.back.child }))));
    const name = div().id("ps-project").min_w(0).truncate().font_family(monoFont()).text_size(z.mono).text_color(t.dim).tooltip(projectName(c)).child(projectName(c));
    return (floating ? popHead : secHead)(t, "Search", c ? [name, icons] : [icons]);
  }

  render(cx) {
    fieldKeys.watch(MOD, cx);
    // kumi: menu.js's and confirm.js's render() take no argument.
    if (this.other) return this.other.render();
    if (this.keysOnly) return div();
    this.place(cx);
    this.asked(cx);
    // A menu or a dialog left something to do. Taken in a task: only one copy gets it.
    if (ops.waiting(this.panelId)) this.after(cx, async (cx) => { const q = ops.take(this.panelId); if (q) this.act(q, cx); cx.notify(); });
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), z = sizes();
    const floating = Boolean(props()?.overlay);
    return v_flex().id("project-search").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(z.text)
      .bg(floating ? t.popover : t.chrome).when(floating, (el) => el.border_1().border_color(t.raised))
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => { if (Math.abs(size.width - (this.width ?? 0)) > 4) { this.width = size.width; cx.notify(); } })
      .child(this.head(t))
      .child(this.form(t))
      .child(this.status(t))
      .child(tableHead(t, [div().w(this.lineWidth()).flex_none().child(th(t, "Line")), th(t, "Match")]))
      .child(this.list(t))
      .child(keyHints(t, KEYS, this.own(this.width ?? 368)));
  }
}
