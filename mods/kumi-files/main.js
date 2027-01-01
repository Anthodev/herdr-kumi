// From Herdr Roundup's roundup-files 0.12.0; see licenses/.
// kumi: in a Jujutsu repo the state comes from jj (jj.js): the bookmarks and change id of `@`
// on the branch row, each path's status against its parent.
// kumi-files: the side panel's file browser. The focused pane's folder as a tree with
// Symbols icons and git state (each path's status, folders' counts, +/− lines, a branch
// row), a switch between all files and the changed ones, search across folders not yet
// opened, keyboard navigation, a context menu, and bounded read-only previews. A click on a
// file selects it, a double-click opens it in the tab's editor (kumi: the `kumi-file-editor` mod;
// upstream showed the preview's floating window), a Cmd-double-click (Ctrl off macOS) or
// Enter in a preview tab of its own; Space opens and closes the floating window.
//
// Modified from Herdr's shipped `files` mod (Apache-2.0): adapted from 0.1.13; Herdr's mod was
// unchanged in 0.1.14, the version mod.json's cloned_from names. Parts follow
// cybertron288/herdr-mods `filetree` (MIT, (c) 2026 cybertron288), itself a port of
// claude-code-filetree (MIT, (c) 2026 Kurt Buhler): rows from a virtual list, search tree,
// keys, the context menu as a popup of this mod. See THIRD_PARTY_NOTICES.md.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input, Scrollbar, Popup, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { appHome, spaces, panes, focused, layout, readTextFile, watchFolder, theme, settings, window, props, notify, openOverlay, closeOverlay, shared, setShared, nextCommand, run } from "herdr";
import { newPace, due, changed as changeDue, started, ended } from "./pace.js";
import { iconFor } from "./icon.js";
import { Browser, browserAvailable } from "./browser.js";
import { listDir, buildIndex, diskSearch, kinds, prunedName, realPath, homeOf } from "./disk.js";
import { INDEX_PATHS } from "./disk-rules.js";
import { listFiles, emptyGit, NEW, MODIFIED, DELETED } from "./git.js";
// kumi: the working copy's state from jj in a jj workspace, else from git.
import { readVcs } from "./jj.js";
import { openExternal, revealExternal, copy, sendToAgent } from "./actions.js";
import { dirOf, baseOf, ancestors, join } from "./tree.js";
import { diskRows, hitRows, changedRows, rowStatus } from "./rows.js";
import { match, cursorAfter, outdated, classify, applyRecheck, STALE_AGE } from "./search.js";
import { location } from "./location.js";
import { menuItems, menuHeight, keyMenuAt, menuKey, moveIndex, clickAction, scriptRel } from "./input.js";
import { listNote, footerLines, linkTip, statusColor, changeColors, gitReason, noRepo, GIT_FAILED } from "./panel-text.js";
// A copy of kumi-preview's: how it opens and which pane already shows a file.
// kumi: previews open in kumi-preview (Kumi's clone of roundup-preview), under its own shared
// keys (kumi-preview.*); open-file.js and paths.js must match its copies.
import { FLOAT, openTab, timerOf, floatSpec, newToken, isOpen, unanswered, placed, floatShows } from "./open-file.js";

// kumi: the Console look (eva.js): sizes after the `density` option, the head's label and kanji,
// square shapes, the selection as `selected` with its rail, numbers in the terminal font.
import { field, iconButton, label, meta, mix, monoFont, rail, secHead, segment, segments, sizes, tableHead, th } from "./eva.js";
import { emptyState, keyHints } from "./panel-parts.js";
import { modLive, offNotice } from "./mod-switches.js";

// kumi: the clone's name. Colors and shared values are typed below for `tsc`.
const NAME = "kumi-files";
const ICON = (name) => `mods/${NAME}/${name}.svg`;
// kumi: a reversed copy (the runtime's lib has no toReversed()).
const reversed = (list) => list.map((_, i) => list[list.length - 1 - i]);
// How many folders keep their open folders, cursor and preview while another one shows.
const SAVED = 50;
// How long ↑ ↓ rest on a row before the floating window follows to it.
const FOLLOW_MS = 150;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml", jsonc: "json", svelte: "html", vue: "html", htm: "html", sh: "bash", zsh: "bash" };
const VIEWS = [["all", "All"], ["changed", "Changed"]];
// What search in All reads: git's files (without ignored ones; the disk outside a repo and in
// an ignored folder) or the disk (everything but the pruned folders).
const SOURCES = ["git", "disk"];
// Shared: what the context menu (a popup copy of this mod) asks the panel to do. `from` names
// the panel copy that opened it: every shown copy reads the request, only that one runs it.
const REQUEST = `${NAME}.request`;
// kumi: the mod a double-click opens a file in; it takes the file from shared `file-editor.open`.
const EDITOR = "kumi-file-editor";

const message = (e) => String(e?.message ?? e);
// kumi: what input.js needs of the density: a row's and a menu entry's height, the indent per
// level, the padding before a row's chevron.
const geometry = () => {
  const z = sizes();
  return { row: z.row, item: z.row, indent: z.indent, pad: z.pad, foot: 0 };
};
// kumi: a button's box inside the field.
const small = () => (sizes().compact ? 14 : 20);
// kumi: an ink on `selected` is `muted` at least, never `dim`; a state's leans toward the text's.
const faint = (t, selected) => (selected ? t.muted : t.dim);
const inkOn = (t, color, selected) => (selected ? mix(color, t.foreground, 0.28) : color);
// kumi: the columns after the name: the lines changed (or a folder's paths), the status letter.
const LINES = 62, STATUS = 14;
/** @type {[string, string][]} */
const KEYS = [["Space", "look"], ["Enter", "open"], ["/", "search"], ["⇧F10", "menu"]];
/** @type {[string, string][]} */
const FILE_KEYS = [["Esc", "back to the files"]];

// The last terminal folder shown per space, with its machine (location.js).
const lastRoot = new Map();

// kumi: a hidden panel keeps its tasks. Files can be in either stack.
function filesShown(node) {
  if (!node || node.hidden) return false;
  if (node.content?.mod === NAME) return true;
  const children = node.children ?? [];
  if (node.type !== "stack") return children.some(filesShown);
  return filesShown(children.find(c => !c.hidden && c.id === node.active) ?? children.find(c => !c.hidden));
}

const unavailable = row => row.dir || row.gone || row.broken || row.blocked;

export default class Files extends View {
  browser = new Browser();

  close() { this.closed = true; }

  init(_props, cx) {
    this.menu = props()?.menu ?? null;
    if (this.menu) return;
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem("prefs") ?? "{}"); } catch {}
    this.view = VIEWS.some(([v]) => v === prefs.view) ? prefs.view : "all";
    this.source = SOURCES.includes(prefs.source) ? prefs.source : "git";
    this.saved = new Map();
    this.width = 368; this.measuredWidth = null; this.query = ""; this.hits = null; this.searchSeq = 0; this.shown = [];
    this.seenRequest = /** @type {any} */ (shared(REQUEST))?.n ?? 0;
    this.hasEditor = null;
    // A floating window can outlive this copy's start (the mod reloaded); one gone with a restart,
    // a layout switch or a crash leaves FLOAT behind, as FLOAT is saved: askFloat tells them apart.
    if (shared(FLOAT)) this.askFloat(cx);
    this.input = InputState.new({ placeholder: "Search files" });
    // Only a change of the text searches: reset() empties the field while drawing, where
    // search's notify would be refused, and has emptied this.query already.
    this.input.on("change", (_e, cx) => { const v = this.input.value(); if (v !== this.query) this.search(v, cx); });
    this.input.on("submit", (_e, cx) => {
      const r = this.shown.find((x) => x.rel === this.cursor) ?? this.shown[0];
      // A file opens in a kumi-preview tab: the list takes the keyboard back from the field, so
      // the panel's keys (Space, Esc, arrows) apply when it comes back.
      if (r && !r.dir) this.handle.focus();
      this.activate(r, cx);
    });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.reset(null, null);
    // Read again when pace.js says so: every 10 s in front, slower after a slow read, not behind
    // another app.
    cx.timer.every(1000, (cx) => {
      if (!due(this.pace, window()?.active !== false, Date.now(), Boolean(this.watched))) return;
      this.refresh(cx);
      // A known file or folder changed while no other change came after it: the hits may still
      // list it (a folder's hold normally reads it again before this).
      if (this.index && (this.index.dirty || this.index.stale) && outdated(this.index, Date.now())) this.searchAgain(cx);
    });
    // Commands (keys.json: "kumi-files.<command>"). "focus" also comes from Herdr: pane.go
    // moved onto this panel (mod.json "focusable"), or a popup over it closed.
    cx.spawn(async (cx) => {
      for (;;) {
        this.command(await nextCommand(), cx);
        cx.notify();
      }
    });
  }

  // kumi: one command, as early returns (the nesting limit counts each else-if).
  command(c, cx) {
    if (c === "focus") { this.handle.focus(); return; }
    if (c === "search") { this.closePreview(); this.input.focus(); return; }
    if (c.startsWith("view:")) { this.setView(c.slice(5), cx); return; }
    if (c.startsWith("source:")) { this.setSource(c.slice(7), cx); return; }
    if (c === "menu") { const r = this.shown.find((x) => x.rel === this.cursor); if (r && !this.file) this.openKeyMenu(r); return; }
    // For scripts (scripts/smoke.sh), with a path below the shown folder: what Enter on a
    // file does (its tab in kumi-preview) and what a double-click does (the floating window).
    // Every shown panel gets them: a script shows one panel, already on the right folder.
    if (c.startsWith("tab:") || c.startsWith("float:")) this.scriptOpen(c, cx);
  }

  // tab:<rel> / float:<rel>: a path the panel's folder has (input.js scriptRel), with the cursor
  // on it as the context menu's REQUEST does. Without a folder yet, or for any other path, nothing.
  scriptOpen(c, cx) {
    const tab = c.startsWith("tab:"), rel = scriptRel(c.slice(tab ? 4 : 6));
    if (!this.root || rel === null) return;
    this.cursor = rel;
    if (tab) this.openPreview(rel, cx);
    else this.openLook(rel, cx);
  }

  setView(view, cx) {
    if (view === this.view || !VIEWS.some(([v]) => v === view)) return;
    this.view = view;
    this.savePrefs();
    this.hits = null; this.searchSeq++;
    if (this.query.trim()) this.search(this.query, cx);
    this.scrollTo = this.cursor || null;
    cx.notify();
  }

  // The index of the other source is read on the next search (ensureIndex compares sources);
  // a search typed already reruns. The old index stays until then: the hits shown still need
  // its folders.
  setSource(source, cx) {
    if (source === this.source || !SOURCES.includes(source)) return;
    this.source = source;
    this.savePrefs();
    if (this.query.trim() && this.view === "all") this.search(this.query, cx);
    cx.notify();
  }

  savePrefs() {
    try { localStorage.setItem("prefs", JSON.stringify({ view: this.view, source: this.source })); } catch {}
  }

  // ── the folder shown ─────────────────────────────────────────────────────────────────
  // Each folder keeps its open folders, cursor and preview while another one shows: the last
  // SAVED of them (the Map's order is the order they were left in).
  reset(root, on) {
    this.uid = newToken();
    if (this.ctx?.root) {
      this.saved.delete(this.ctx.key);
      this.saved.set(this.ctx.key, { folders: this.folders, shut: this.shut, cursor: this.cursor, file: this.file });
      if (this.saved.size > SAVED) this.saved.delete(this.saved.keys().next().value);
    }
    const key = JSON.stringify([root, on]), s = this.saved.get(key);
    // noDisk: buildIndex can't read the disk here (Windows; found out later: no sh).
    // base: where the repo is (readGit); drops: how often a `.git` change dropped it.
    // real: root with links resolved, as the watch reports it (watch). failed: the last index
    // build that failed, kept while git's answer is the same one (ensureIndex).
    this.ctx = { key, root, on, noDisk: !diskSearch(on), base: null, drops: 0, real: undefined, failed: null }; this.root = root; this.on = on;
    this.kmenu = null;
    this.entries = new Map(); this.folders = new Set(s?.folders); this.shut = new Set(s?.shut); this.pending = new Set();
    // searchSeq++: a search still running for the folder before ends without a word here.
    this.cursor = s?.cursor ?? ""; this.git = emptyGit(); this.index = null; this.indexing = null; this.hits = null; this.searchError = null;
    this.searchSeq++; this.searching = false;
    this.error = null; this.limited = false; this.loading = false; this.watched = null;
    // The folder shown before is no longer watched (a FolderWatch's cancel(), Herdr 0.1.16).
    this.watchPending?.cancel(); this.watchPending = null;
    this.pace = newPace(Date.now(), this.pace?.front ?? null);
    this.scrollTo = this.cursor || null;
    if (this.query) { this.query = ""; this.input?.set_value(""); }
    this.closePreview();
    return s?.file ?? null;
  }

  current(ctx) { return this.ctx === ctx; }

  sync(cx) {
    const { cwd, on } = location({ spaces, panes, focused }, lastRoot);
    if (cwd === this.root && on === this.on) return;
    const file = this.reset(cwd, on);
    this.refresh(cx);
    if (file) this.showInRender(file, cx);
  }

  refresh(cx) {
    if (!this.root) return;
    // A read asked for while one runs (the timer, the watch) waits as a change for pace.js: once the
    // hold this read ends with is over, not at once after it.
    if (this.loading) { this.pace.dirty = true; return; }
    const ctx = this.ctx, pace = this.pace, began = Date.now();
    this.loading = true;
    started(pace, began);
    // A `.git` change during this read (changed() counts them) leaves its repo unremembered.
    const drops = ctx.drops;
    cx.spawn(async (cx) => {
      try {
        // The open folders and git at once; a folder that fails closes, the root fails all.
        const [more, git] = await Promise.all([
          Promise.all(["", ...this.folders].map((path) => this.loadFolder(path, ctx).catch((e) => {
            if (!path) throw e;
            if (this.current(ctx)) { this.folders.delete(path); this.entries.delete(path); }
            return false;
          }))),
          readVcs(ctx.root, ctx.on, ctx.base),
        ]);
        if (!this.current(ctx)) return;
        // Where the repo is: rev-parse runs once per folder shown (readGit's `base`).
        // Not after a failed status: the next read asks rev-parse again, rather than status twice.
        if (ctx.drops === drops) ctx.base = git.repo && !git.failed ? { jj: git.jj, top: git.top, prefix: git.prefix, pre: git.pre } : null;
        const limited = more.some(Boolean), prev = this.git;
        this.git = git; this.limited = limited; this.error = null;
        if (git.known && (!prev.known || prev.repo !== git.repo || prev.jj !== git.jj || prev.rootIgnored !== git.rootIgnored)) this.regit(cx);
        this.watch(cx);
      } catch (e) { if (this.current(ctx)) { this.error = message(e); this.git = emptyGit(true); this.entries = new Map(); } }
      finally {
        if (this.current(ctx)) {
          this.loading = false;
          ended(pace, Date.now() - began, Date.now());
        }
        cx.notify();
      }
    });
  }

  // Git's answer about the shown folder changed (a repo made or removed, the folder now ignored
  // or no longer), or came for the first time: an index for search from git, or one being
  // built, may have been read from the wrong source (git's files or the disk): it is read again.
  // Not when its source differs from what git says (ensureIndex reads the disk where git can't
  // list): that would read it again on every refresh.
  regit(cx) {
    if (this.indexing?.source === "git") this.indexing.regit = true;
    const i = this.index;
    if (i?.source === "git") { i.stale = true; i.at = 0; this.searchAgain(cx); }
  }

  // Lists one folder; answers whether it held more than PER_FOLDER.
  async loadFolder(path, ctx) {
    const { entries, more } = await listDir(join(ctx.root, path), ctx.on);
    if (!this.current(ctx) || (path && !this.folders.has(path))) return false;
    this.entries.set(path, entries);
    return more;
  }

  // Local folders refresh when something under them changes; other machines on the timer.
  // A folder reached through a link (/tmp, a linked project) is reported resolved: changed()
  // places paths against both.
  watch(cx) {
    if (this.on || this.watched === this.root) return;
    const ctx = this.ctx, root = this.root;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        if (ctx.real === undefined) ctx.real = await realPath(root).catch(() => null);
        while (this.current(ctx)) {
          const pending = this.watchPending = watchFolder(root);
          const paths = await pending;
          if (!this.current(ctx)) return;
          if (paths?.length) { this.changed(paths, cx); continue; }
          // No paths, and not reset()'s cancel (that changed ctx): a watch Herdr reclaimed (it keeps
          // 64 at most). Watching again at once would reclaim another one's and start a ring, so the
          // panel's next timed read (pace.js) watches again. What changed meanwhile may be a `.git`
          // (rev-parse again) or anything the search's index lists (read again before searching),
          // the one being built included (`regit`: it comes out stale).
          this.watched = null;
          ctx.base = null; ctx.drops++;
          if (this.index) this.index.stale = true;
          if (this.indexing) this.indexing.regit = true;
          return;
        }
      } catch { if (this.current(ctx)) this.watched = null; }
    });
  }

  // A batch of the folder watch (search.js's classify has the rules): the index goes stale
  // (read again once STALE_AGE old, reindex), dirty (once DIRTY_AGE old) or checks paths on
  // their own (recheck); the tree refreshes unless the batch changed nothing it shows. Only
  // the .git in the shown folder is watched: in a worktree (.git is a file there), below a
  // repo's top folder and for a global excludes file, the index catches such a change only
  // once it is INDEX_AGE old.
  changed(paths, cx) {
    const index = this.index;
    const { shown, drops, recheck } = classify(paths, { root: this.root, real: this.ctx.real, home: homeOf(this.on), git: this.git, folders: this.folders, index, job: this.indexing });
    if (drops) { this.ctx.base = null; this.ctx.drops += drops; } // a repo made or removed here: rev-parse again
    if (recheck.length) this.recheck(index, recheck, cx);
    if (index) this.reindex(index, cx);
    // Behind another app, or right after a slow read, the change waits for the timer (pace.js).
    if (shown && changeDue(this.pace, window()?.active !== false, Date.now())) this.refresh(cx);
  }

  // Reads the index again when it is due. A stale one younger than STALE_AGE is read once
  // that has passed (one hold per index), so a build making folders costs one read per 3 s.
  reindex(index, cx) {
    if (outdated(index, Date.now())) { this.searchAgain(cx); return; }
    if (!index.stale || index.held) return;
    index.held = true;
    cx.timer.after(STALE_AGE - (Date.now() - index.at), (cx) => { if (this.index === index && outdated(index, Date.now())) this.searchAgain(cx); });
  }

  // Reads what rels are now and puts that into the index: a new file goes in (from git, with
  // what git lists below a new folder and the folders above), one it took in this way and
  // that is gone comes out. A new folder from the disk, or a failed read, reads the index again;
  // a folder named like a pruned one is left out, as the index leaves it out.
  // One read at a time per index, so a later batch's answer never comes in before an earlier one's.
  recheck(index, rels, cx) {
    for (const rel of rels) index.pending.add(rel);
    if (index.checking) return;
    index.checking = true;
    const ctx = this.ctx;
    cx.spawn(async (cx) => {
      let moved = false;
      try {
        while (index.pending.size && !index.stale && this.current(ctx) && this.index === index) {
          const next = [...index.pending];
          index.pending.clear();
          const r = await this.recheckOnce(index, next, ctx);
          if (r === "stale") index.stale = true;
          else if (r === "moved") moved = true;
        }
      } finally { index.checking = false; index.pending.clear(); }
      if (!this.current(ctx) || this.index !== index) return;
      if (index.stale) this.reindex(index, cx);
      else if (moved) this.searchAgain(cx);
    });
  }

  // One read for recheck: "stale" when the index has to be read again, "moved" when it
  // changed, else "same".
  async recheckOnce(index, rels, ctx) {
    let files = [], dirs = [];
    try {
      if (index.from === "git") {
        const r = await listFiles(ctx.root, ctx.on, INDEX_PATHS, rels, undefined, this.git.pre);
        if (!r || !r.full) return "stale";
        files = [...r.files]; dirs = [...r.dirs];
      } else {
        for (const [rel, kind] of await kinds(ctx.root, rels, ctx.on)) {
          if (kind === "d" && prunedName(ctx.root, rel, ctx.on)) continue;
          if (kind === "d") return "stale";
          files.push(rel);
        }
      }
    } catch { return "stale"; }
    if (!this.current(ctx) || this.index !== index || index.stale) return "same";
    return applyRecheck(index, rels, files, dirs);
  }

  // A search rerun in the background: the list keeps its scroll unless the cursor's row went.
  searchAgain(cx) { if (this.query.trim() && this.view === "all") this.search(this.query, cx, true); }

  toggle(r, cx) {
    if (!r?.dir || r.gone) return;
    if (this.hits) { this.reveal(r.rel, true, cx); return; }
    // Changed: a folder git lists file by file folds; an untracked one or a submodule opens
    // from disk. A search there opens every folder: nothing to fold until it is cleared.
    if (this.view === "changed" && !r.disk) {
      if (this.query.trim()) return;
      if (this.shut.has(r.rel)) this.shut.delete(r.rel); else this.shut.add(r.rel);
    } else if (this.folders.has(r.rel)) {
      for (const f of this.folders) if (f === r.rel || f.startsWith(r.rel + "/")) { this.folders.delete(f); this.entries.delete(f); }
    } else this.open([r.rel], cx, null, false); // a row shown: its folders are open already (in Changed, git's)
    cx.notify();
  }

  // Opens folders (and, with parents, their folders) and loads what they hold.
  open(paths, cx, then, parents = true) {
    const ctx = this.ctx, todo = [];
    for (const p of paths) for (const d of parents ? [...reversed(ancestors(p)), p] : [p]) if (d && !this.folders.has(d)) { this.folders.add(d); todo.push(d); }
    cx.spawn(async (cx) => {
      // All at once: each is its own read (on another machine, its own round trip).
      await Promise.all(todo.map(async (d) => {
        if (!this.current(ctx) || this.entries.has(d) || this.pending.has(d)) return;
        this.pending.add(d);
        try { if (await this.loadFolder(d, ctx)) this.limited = true; }
        catch (e) {
          if (!this.current(ctx)) return;
          this.folders.delete(d);
          notify({ title: "Cannot open this folder", body: `${d}: ${message(e)}`, level: "warning", timeout: 4500 });
        }
        finally { if (this.current(ctx)) this.pending.delete(d); }
      }));
      if (this.current(ctx)) then?.();
      cx.notify();
    });
  }

  // Shows rel in the tree without a search: its folders open, the cursor on it.
  reveal(rel, openIt, cx) {
    if (this.query) this.clearSearch(cx);
    this.cursor = rel;
    this.open(openIt ? [rel] : ancestors(rel), cx, () => { this.scrollTo = rel; });
  }

  // ── search ───────────────────────────────────────────────────────────────────────────
  // All: every path below the folder, from an index (git ls-files or find). Changed: git's paths.
  search(query, cx, quiet = false) {
    this.query = query;
    const q = query.trim().toLowerCase(), seq = ++this.searchSeq;
    if (!q || this.view !== "all") { this.hits = null; this.searching = false; this.scrollTo = this.cursor || null; cx.notify(); return; }
    const ctx = this.ctx;
    this.searching = true; this.searchError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const index = await this.ensureIndex(ctx);
        if (seq !== this.searchSeq || !this.current(ctx)) return;
        // index.lower: index.all in lower case, made once per index, not per keystroke.
        this.hits = match(index, q);
        const { cursor, scroll } = cursorAfter(this.hits, this.cursor, quiet);
        this.cursor = cursor;
        if (scroll) this.scrollTo = cursor;
      } catch (e) { if (seq === this.searchSeq && this.current(ctx)) { this.hits = []; this.searchError = message(e); } }
      finally { if (seq === this.searchSeq) this.searching = false; cx.notify(); }
    });
  }

  // What search in All reads here: the choice, but git's files where the disk can't be read.
  searchSource() { return this.ctx.noDisk ? "git" : this.source; }

  // One index build per source at a time; searches typed meanwhile wait for it. `from`: what
  // it was read from ("disk" also when git was asked for outside a repo or in a folder it
  // ignores). Where the disk can't be read, git's files; where git has none either, an error
  // that says why. A build that failed isn't tried again on the next keystroke: its error
  // stands until git answers again (the next refresh: a watch batch or the 10s timer).
  // Where git has said it has no files here (no repo, no git, root ignored), it isn't asked.
  ensureIndex(ctx) {
    const i = this.index, source = this.searchSource(), f = ctx.failed;
    if (i && i.source === source && !outdated(i, Date.now())) return Promise.resolve(i);
    if (f && f.source === source && f.git === this.git) return Promise.reject(f.error);
    if (this.indexing?.source !== source) {
      const job = { source };
      job.promise = this.readIndex(ctx, job, source)
        .catch((e) => { if (this.current(ctx) && this.indexing === job) ctx.failed = { source, git: this.git, error: e }; throw e; })
        .finally(() => { if (this.current(ctx) && this.indexing === job) this.indexing = null; });
      this.indexing = job;
    }
    return this.indexing.promise;
  }

  // kumi: ensureIndex()'s build, as a method (the complexity limit).
  async readIndex(ctx, job, source) {
    const g = this.git, ignored = g.known && g.repo ? g.rootIgnored : undefined;
    const files = () => (g.known && (!g.repo || g.rootIgnored) ? null : listFiles(ctx.root, ctx.on, INDEX_PATHS, undefined, ignored, g.pre));
    let fromGit = source === "git" ? await files() : null, built = /** @type {any} */ (fromGit);
    if (!built) {
      try { built = await buildIndex(ctx.root, ctx.on); }
      catch (/** @type {any} */ e) {
        if (!e?.noIndex) throw e;
        ctx.noDisk = true;
        if (source === "disk") built = fromGit = await files();
        if (!built) throw new Error(this.current(ctx) && gitReason(this.git) ? `${gitReason(this.git)} · ${e.message}` : e.message);
      }
    }
    const index = { dirs: built.dirs, all: built.all, lower: built.all.map((rel) => rel.toLowerCase()), full: built.full, cut: built.cut, files: built.all.length - built.dirs.size, source: ctx.noDisk ? "git" : source, from: fromGit ? "git" : "disk", known: new Set(built.all), added: new Set(), pending: new Set(), checking: false, at: Date.now(), stale: false, held: false, dirty: Boolean(fromGit ? job.changedGit : job.changedDisk) };
    // Git's answer changed during the build (regit): the next search, or the timer, reads it again.
    if (job.regit) { index.stale = true; index.at = 0; }
    // Only the latest build: an older one (the source switched away and back meanwhile) may
    // finish last, and would replace a newer index with what it read before.
    if (this.current(ctx) && this.indexing === job && this.searchSource() === index.source) this.index = index;
    return index;
  }

  clearSearch(cx) {
    this.query = ""; this.hits = null; this.searchSeq++; this.searching = false; this.searchError = null;
    this.input.set_value("");
    this.scrollTo = this.cursor || null;
    cx.notify();
  }

  // ── rows ─────────────────────────────────────────────────────────────────────────────
  // The rows shown (rows.js); changedCut: Changed left paths out.
  rows() {
    const q = this.query.trim().toLowerCase();
    this.changedCut = false;
    if (this.error) return []; // the folder failed to load: only the error shows
    const tree = { entries: this.entries, folders: this.folders, shut: this.shut };
    if (this.view === "changed") { const { rows, cut } = changedRows(this.git, q, tree); this.changedCut = cut; return rows; }
    if (this.hits) return hitRows(this.hits, this.index?.dirs ?? new Set(), this.git.gone);
    return diskRows(tree);
  }

  // ── preview ──────────────────────────────────────────────────────────────────────────
  closePreview() {
    this.code?.release();
    this.code = null; this.file = null; this.fileError = null;
  }

  // inRender: called while drawing (a request from the menu, a folder shown again), where
  // notify is refused.
  // kumi: two entries rather than a flag: show() redraws when the file is read, showInRender() doesn't.
  show(rel, cx) { this.load(rel, cx, (cx) => cx.notify()); }
  showInRender(rel, cx) { this.load(rel, cx, null); }
  load(rel, cx, done) {
    this.closePreview();
    this.file = rel;
    const ctx = this.ctx;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(join(ctx.root, rel), { on: ctx.on });
        if (this.file !== rel || !this.current(ctx)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        // Two loads of the same file (closed and opened again meanwhile): keep one editor.
        this.code?.release();
        const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), name = baseOf(rel), ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === rel && this.current(ctx)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
    if (done) done(cx);
  }

  // A click on a row, `n` the presses in a row, `tab` with Cmd (Ctrl off macOS) held. A folder
  // opens or closes on the first; a file gets the cursor (and the floating window, when it is
  // open, follows), the second opens it in the tab's editor. With `tab` the first only
  // selects and the second opens a preview tab (either closes the window if it shows that file).
  // input.js's clickAction decides.
  click(r, n, cx, tab = false) {
    if (!r) return;
    this.cursor = r.rel;
    // kumi: the steps as a table rather than an else-if chain (the nesting limit).
    const steps = {
      activate: () => this.activate(r, cx),
      follow: () => this.follow(cx),
      stopFollow: () => this.stopFollow(),
      closeFloat: () => this.closeFloat(),
      openPreview: () => this.openPreview(r.rel, cx),
      openEditor: () => { cx.spawn(async () => this.openEditor(r.rel)); },
    };
    for (const step of clickAction(r, n, tab, (rel) => this.floats(rel))) if (Object.hasOwn(steps, step)) steps[step]();
  }

  // kumi: a quick look: the floating window, or the tab's editor while Preview is off.
  openLook(rel, cx) {
    if (modLive(shared, "preview")) this.openFloat(rel);
    else cx.spawn(async () => this.openEditor(rel));
  }

  // ── floating preview ─────────────────────────────────────────────────────────────────
  // One window for the whole app (one key): opening it again replaces it where it was. FLOAT
  // names it; the window's own copy clears FLOAT when it closes (× , Esc, Open in tab).
  openFloat(rel) {
    this.stopFollow();
    const file = join(this.root, rel), on = this.on ?? null;
    // The new token goes in first: a window copy that starts inside openOverlay writes its record
    // (its `copy`, by which it answers a probe) only over its own token, and keeps it then.
    const token = newToken(), record = { file, on, token };
    setShared(FLOAT, record);
    const id = openOverlay(/** @type {import("herdr").OverlaySpec} */ (floatSpec(record)));
    setShared(FLOAT, placed(shared(FLOAT), { ...record, id }));
  }

  // Whether the window FLOAT names is still there, asked once at start: mods can't list overlays.
  // A fresh probe, always (an answer may be saved from the last run); the window's copy answers
  // from a timer within 500ms. Until then isOpen() is false: nothing follows the cursor. Unanswered
  // after 1500ms, FLOAT goes, unless a newer probe (another panel copy) or window took it since.
  askFloat(cx) {
    const probe = newToken();
    setShared(FLOAT, { .../** @type {any} */ (shared(FLOAT)), probe });
    cx.timer.after(1500, () => { if (unanswered(shared(FLOAT), probe)) setShared(FLOAT, null); });
  }

  closeFloat() {
    this.stopFollow();
    const f = /** @type {any} */ (shared(FLOAT));
    if (!f) return;
    setShared(FLOAT, null);
    try { closeOverlay(f.id); } catch {}
  }

  // The window shows `rel` of this folder now.
  floats(rel) {
    return floatShows(shared(FLOAT), join(this.root, rel), this.on);
  }

  // While the window is open it follows the cursor, as Quick Look follows the selection. From
  // the keyboard (`wait` ms) only where the cursor stops: holding ↓ would open the window on
  // every row, and a PDF renders each time. The timer checks the cursor and FLOAT again when it
  // fires; opening or closing the window, or a click, cancels it.
  // kumi: a window left open once Preview is off stays on its file.
  follow(cx, wait = 0) {
    this.stopFollow();
    if (!modLive(shared, "preview")) return;
    const now = () => {
      const r = this.shown.find((x) => x.rel === this.cursor);
      if (isOpen(shared(FLOAT)) && r && !r.dir && !r.gone && !this.floats(r.rel)) this.openFloat(r.rel);
    };
    if (!wait || !isOpen(shared(FLOAT))) { now(); return; }
    this.following = cx.timer.after(wait, () => { this.following = null; now(); });
  }

  stopFollow() {
    this.following?.cancel();
    this.following = null;
  }

  // Enter, a click on a folder: a file opens in kumi-preview's tab, a folder opens or closes;
  // neither when it is gone.
  activate(r, cx) {
    if (!r) return;
    this.cursor = r.rel;
    if (r.gone) notify({ title: r.dir ? "Deleted folder" : "Deleted file", body: `${r.rel} is no longer on disk`, level: "info", timeout: 4000 });
    else if (r.dir) this.toggle(r, cx);
    else this.openPreview(r.rel, cx);
  }

  // A file in kumi-preview: the pane already showing it comes to the front, else a new tab,
  // recorded (shared OPEN) so the next click on the file finds it (open-file.js's openTab).
  // kumi: the tab's editor while Preview is off.
  openPreview(rel, cx) {
    if (!modLive(shared, "preview")) { cx.spawn(async () => this.openEditor(rel)); return; }
    openTab({ panes, run, shared, setShared }, join(this.root, rel), this.on ?? null, timerOf(cx));
  }

  // kumi: a file in the shown tab's editor, as go-to-file and editor-links open it: the request
  // in shared state, then the tab's editor pane focused, or one split in beside the focused
  // pane. Without the kumi-file-editor mod, or with it off, the floating window as upstream.
  async openEditor(rel) {
    const path = join(this.root, rel), on = this.on ?? null, tab = focused()?.tab;
    this.hasEditor ??= await readTextFile(`${appHome()}/mods/${EDITOR}/mod.json`).then((text) => text != null, () => false);
    const here = panes().filter((p) => p.tab === tab), editor = here.find((p) => p.mod === EDITOR);
    const beside = here.find((p) => p.focused) ?? here[0];
    if (!this.hasEditor || !modLive(shared, "editor") || (!editor && !beside)) {
      if (modLive(shared, "preview")) this.openFloat(rel);
      else notify(offNotice(shared, "preview"));
      return;
    }
    setShared("file-editor.open", { tab, path, on, at: Date.now(), select: null });
    if (editor) run("pane.focus", { pane: editor.pane });
    else run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR, props: { tab } });
  }

  // ── context menu ─────────────────────────────────────────────────────────────────────
  // The context menu's entries for one path, in groups (input.js).
  items(m) { return menuItems(m, window()?.platform === "macos"); }

  canBrowse(row) {
    if (!row || unavailable(row) || !browserAvailable(row.rel) || this.git?.gone.has(row.rel)) return false;
    // Search and Changed can omit a broken link's status even when we know it.
    const listing = this.entries?.get(dirOf(row.rel));
    if (!listing) return true;
    const entry = listing.find(e => e.name === baseOf(row.rel));
    return entry ? !unavailable(entry) : Boolean(this.limited);
  }

  menuOf(r) {
    return { from: this.uid, space: focused()?.space, root: this.root, on: this.on, rel: r.rel, abs: join(this.root, r.rel), dir: r.dir, gone: r.gone, local: !this.on,
      browser: this.canBrowse(r), editor: modLive(shared, "editor"), preview: modLive(shared, "preview") };
  }

  // A right-click: the menu as a popup of this mod, at the pointer.
  openMenu(r) {
    const m = this.menuOf(r);
    // kumi: its own square frame, 1px each side.
    openOverlay({ mod: NAME, kind: "popup", frame: "none", width: 228, height: menuHeight(this.items(m), sizes().row) + 2, props: { menu: m } });
  }

  // The Menu key, Shift-F10, the `menu` command: the panel draws the menu itself, pinned below
  // the selected row (keyMenu), so it opens there and not at the pointer. ↑ ↓ pick, Enter runs.
  openKeyMenu(r) {
    const at = this.shown.findIndex((x) => x.rel === r.rel);
    if (at < 0) return;
    const m = this.menuOf(r);
    this.kmenu = { m, items: this.items(m).flat(), at: 0, row: at, depth: r.depth };
    this.scroll.scroll_to_item(at, "center");
    this.handle.focus();
  }

  closeKeyMenu() { this.kmenu = null; }

  // What the keyboard menu runs: here, in the panel.
  runKeyMenu(id, cx) {
    const m = this.kmenu?.m;
    this.kmenu = null;
    if (!m) return;
    if (id === "copy-rel") copy(cx, m.rel);
    else if (id === "copy-abs") copy(cx, m.abs);
    else this.request({ action: id, rel: m.rel, space: m.space }, cx);
    cx.notify();
  }

  // Where the keyboard menu hangs in the list's box (input.js). Null before the list was measured.
  // (A virtual list's rows can't hold the menu: they take no click handlers.)
  keyMenuAt(n) { return keyMenuAt(this.kmenu, n, this.listHeight, this.zoom(), geometry()); }

  // on_size_change measures in the window's pixels, which Herdr's zoom makes larger than the
  // mod's: settings() has the zoom (Herdr's picker divides the same way).
  zoom() { return Number(settings()?.zoom) || 1; }

  // A 1px point the keyboard menu's surface hangs from.
  keyMenuPin(t, at) {
    return Popup.new("rf-kmenu", div()).absolute().top(at.top).left(at.left).size(1).anchor(at.up ? "bottom_left" : "top_left")
      .content(this.keyMenu(t, at.up));
  }

  // The keyboard menu's surface.
  keyMenu(t, up) {
    return this.menuList(t, this.kmenu.m, this.kmenu.at, "rf-kmenu", (id, cx) => this.runKeyMenu(id, cx))
      .w(228).when(up, (el) => el.mb(2)).when(!up, (el) => el.mt(2)).border_1().border_color(t.raised).bg(t.popover).shadow_lg()
      .on_mouse_down_out((_e, cx) => { if (this.kmenu) { this.closeKeyMenu(); cx.notify(); } });
  }

  // The menu's entries in groups; `at`: the one the keyboard is on (-1: none).
  menuList(t, m, at, prefix, pick) {
    let n = 0;
    const z = sizes();
    const item = (/** @type {string[]} */ [id, label]) => {
      const on = n++ === at;
      return div().id(`${prefix}-${id}`).relative().h(z.row).px(z.pad).flex().items_center().cursor_pointer().text_size(z.text - 1)
        .when(on, (el) => el.bg(t.selected).child(rail(t.accent))).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => pick(id, cx)).child(label);
    };
    return v_flex().py(5).text_color(t.foreground)
      .children(this.items(m).flatMap((g, i) => [...(i ? [div().h(1).my(4).bg(t.border)] : []), ...g.map(item)]));
  }

  openInBrowser({ rel, space }, cx) {
    const { ctx, root, on } = this;
    this.browser.open(cx, join(root, rel), on, () => {
      if (this.closed || !this.current(ctx) || this.file || this.error || focused()?.space !== space || !filesShown(layout())) return false;
      return this.canBrowse(this.shown.find(r => r.rel === rel));
    });
  }

  // What the menu asked for, run by the panel: its tasks outlive the closed popup.
  request(req, cx) {
    if (req.action === "browser") return this.openInBrowser(req, cx);
    const abs = join(this.root, req.rel);
    if (req.action === "preview") { this.cursor = req.rel; this.showInRender(req.rel, cx); return; }
    if (req.action === "edit") { this.cursor = req.rel; cx.spawn(async () => this.openEditor(req.rel)); return; }
    if (req.action === "float") { this.cursor = req.rel; cx.spawn(async (cx) => this.openLook(req.rel, cx)); return; }
    if (req.action === "tab") { this.cursor = req.rel; cx.spawn(async (cx) => this.openPreview(req.rel, cx)); return; }
    cx.spawn(async (cx) => {
      try {
        if (req.action === "open") await openExternal(abs);
        else if (req.action === "reveal") await revealExternal(abs);
        else if (req.action === "send") sendToAgent(cx, abs);
      } catch (e) { notify({ title: "Could not open the file", body: message(e), level: "error", timeout: 5500 }); }
    });
  }

  // The right-click menu, drawn by its popup copy: the panel runs what needs it.
  renderMenu() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), m = this.menu;
    return this.menuList(t, m, -1, "rf-menu", (id, cx) => {
      closeOverlay(props().overlay);
      if (id === "copy-rel") copy(cx, m.rel);
      else if (id === "copy-abs") copy(cx, m.abs);
      else setShared(REQUEST, { n: Date.now(), action: id, from: m.from, space: m.space, root: m.root, on: m.on, rel: m.rel });
    }).id("rf-menu").size_full().border_1().border_color(t.raised).bg(t.popover ?? t.surface);
  }

  // ── keyboard ─────────────────────────────────────────────────────────────────────────
  move(rows, delta, cx) {
    if (!rows.length) return;
    const next = moveIndex(rows.length, rows.findIndex((r) => r.rel === this.cursor), delta);
    this.cursor = rows[next].rel;
    this.scroll.scroll_to_item(next);
    this.follow(cx, FOLLOW_MS);
  }

  // kumi: key() split by what has the keyboard (the complexity and nesting limits); each part
  // answers whether it took the key.
  key(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    if (!this.takeKey(e, cx)) return;
    cx.stop_propagation(); cx.notify();
  }

  takeKey(e, cx) {
    const k = e.key;
    if (this.kmenu) return this.menuKeyDown(k, e, cx);
    if (this.typing) return this.typingKey(k, cx);
    if (this.file) return this.fileKey(k);
    return this.moveKey(k, cx) || this.listKey(k, e, cx);
  }

  menuKeyDown(k, e, cx) {
    const km = this.kmenu, next = menuKey(km.at, km.items.length, k, e.modifiers?.shift);
    if (next.at !== undefined) km.at = next.at;
    else if (next.run !== undefined) this.runKeyMenu(km.items[next.run][0], cx);
    else if (next.close) this.closeKeyMenu();
    return true;
  }

  typingKey(k, cx) {
    if (k === "escape") { if (this.query) this.clearSearch(cx); else this.handle.focus(); return true; }
    if (k === "down" || k === "up") { this.move(this.shown, k === "down" ? 1 : -1, cx); return true; }
    return false;
  }

  fileKey(k) {
    if (k !== "escape" && k !== "left" && k !== "backspace") return false;
    this.closePreview();
    return true;
  }

  moveKey(k, cx) {
    const rows = this.shown, by = { up: -1, down: 1, pageup: -10, pagedown: 10, home: -rows.length, end: rows.length };
    if (!Object.hasOwn(by, k)) return false;
    this.move(rows, by[k], cx);
    return true;
  }

  listKey(k, e, cx) {
    const cur = this.shown.find((r) => r.rel === this.cursor);
    if (k === "/") { this.input.focus(); return true; }
    if (k === "escape" && isOpen(shared(FLOAT))) { this.closeFloat(); return true; }
    if (k === "escape" && this.query) { this.clearSearch(cx); return true; }
    if (!cur) return false;
    return this.rowKey(k, e, cur, cx);
  }

  rowKey(k, e, cur, cx) {
    if (k === "right") { if (cur.dir && !cur.open) this.toggle(cur, cx); else if (cur.dir) this.move(this.shown, 1, cx); return true; }
    if (k === "left") { this.leftKey(cur, cx); return true; }
    if (k === "space" && !cur.dir && !cur.gone) { if (this.floats(cur.rel)) this.closeFloat(); else this.openLook(cur.rel, cx); return true; }
    if (k === "enter" || k === "space") { this.activate(cur, cx); return true; }
    if (k === "menu" || (k === "f10" && e.modifiers?.shift)) { this.openKeyMenu(cur); return true; }
    return false;
  }

  leftKey(cur, cx) {
    const rows = this.shown;
    if (cur.dir && cur.open && !this.hits && !(this.view === "changed" && this.query.trim())) { this.toggle(cur, cx); return; }
    const at = rows.findIndex((r) => r.rel === dirOf(cur.rel));
    if (dirOf(cur.rel) && at >= 0) { this.cursor = rows[at].rel; this.scroll.scroll_to_item(at); }
  }

  // ── drawing ──────────────────────────────────────────────────────────────────────────
  // kumi: a table's row: the name (a folder's in bold, a changed one in the full ink), then its
  // lines and its status, in the columns columns() names.
  // A folder shows its paths' counts instead of a status, or its own when it has none (new to git).
  row(r, t) {
    const z = sizes(), g = this.git, rel = r.rel, mono = monoFont(), icon = z.compact ? 14 : 16;
    const { status, ignored } = rowStatus(g, rel);
    const lines = g.diff.get(rel), counts = r.dir ? g.counts.get(rel) : null, selected = rel === this.cursor;
    const showLines = Boolean(lines?.[0] || lines?.[1]) && (!r.dir || this.width >= 360);
    const chevron = ICON(r.open ? "chevron-down" : "chevron-right"), quiet = faint(t, selected);
    const color = status ? inkOn(t, statusColor(t, status), selected) : quiet;
    let ink = r.dir || status || selected ? t.foreground : t.muted;
    if (ignored || r.broken) ink = quiet;
    const chevronInk = selected ? t.muted : meta(t);
    return h_flex().id(`rf-row-${rel}`).relative().h(z.row).flex_none().pl(z.pad + r.depth * z.indent).pr(z.pad).gap(z.gap).items_center().cursor_pointer()
      .when(selected, (el) => el.bg(t.selected).child(rail(t.accent))).when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .child(r.dir ? svg(chevron).size(11).flex_none().text_color(chevronInk) : div().w(11).flex_none())
      .child(image(iconFor(rel, r.dir, r.open)).size(icon).flex_none().when(ignored || r.gone || r.broken, (el) => el.opacity(0.5)))
      // The name takes what it needs and shrinks first; the room left goes after it, so a
      // link's arrow stays right behind the name.
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(div().flex_shrink_1().min_w(0).truncate().text_color(ink).when(r.dir, (el) => el.font_semibold())
          .when(r.gone, (el) => el.line_through()).when(r.link != null, (el) => el.italic()).child(r.name))
        // A link: its name in italics and an arrow after it, red when it points nowhere; its
        // target on hover. Herdr ships Geist upright only, and gpui doesn't slant a font that
        // has no italic: fonts/Geist-Italic.ttf is that italic.
        .when(r.link != null, (el) => el.child(div().id(`rf-link-${rel}`).flex_none().tooltip(linkTip(r))
          .child(svg(ICON("link")).size(14).text_color(r.broken ? t.ansi1 : t.accent)))))
      .child(h_flex().flex_none().min_w(LINES).justify_end().gap(z.gap).items_center()
        .when(Boolean(counts), (el) => el.children(this.tally(t, counts, selected)))
        .when(showLines, (el) => el.children(this.delta(t, lines, z.mono - 0.5, selected))))
      .child(div().w(STATUS).flex_none().text_right().font_family(mono).text_size(z.mono).font_semibold().text_color(color).child(counts ? "" : status ?? ""));
  }

  // kumi: the names of the rows' columns.
  columns(t) {
    const right = (/** @type {number} */ w, /** @type {string} */ text) => div().flex_none().w(w).flex().justify_end().child(th(t, text));
    return tableHead(t, [div().flex_1().min_w(0).child(th(t, "Name")), right(LINES, "Lines"), right(STATUS, "St")]).gap(sizes().gap);
  }

  // kumi: a folder's new, modified and deleted paths, each a square cell and its number.
  tally(t, counts, selected = false) {
    const z = sizes(), colors = changeColors(t).map((c) => inkOn(t, c, selected));
    return counts.map((n, i) => (n
      ? h_flex().flex_none().gap(3).items_center().font_family(monoFont()).text_size(z.mono - 0.5).text_color(colors[i]).child(div().size(5).bg(colors[i])).child(String(n))
      : null)).filter(Boolean);
  }

  // kumi: +added −removed lines, in the terminal font.
  delta(t, lines, size, selected = false) {
    const part = (n, sign, color) => (n ? div().flex_none().font_family(monoFont()).text_size(size).text_color(inkOn(t, color, selected)).child(`${sign}${n}`) : null);
    return [part(lines?.[0], "+", t.ansi2), part(lines?.[1], "−", t.ansi1)].filter(Boolean);
  }

  // The branch, ↑ ahead ↓ behind its upstream, the paths and the lines changed, over a bar of
  // modified, new and deleted paths. Always as high, git or not, so nothing below moves when git
  // answers.
  // kumi: one row and its bar, as wide as the panel; the paths' numbers sit in the row.
  summary(t) {
    const z = sizes(), g = this.git, b = g.branch;
    const row = h_flex().h(z.row).flex_none().px(z.pad).gap(z.gap).items_center().text_size(z.text - 1.5);
    const box = (/** @type {import("gpui-kit").NativeElement} */ bar) => v_flex().flex_none().child(row).child(bar.h(4).flex_none().mx(z.pad).mb(z.compact ? 6 : 9));
    const none = div().bg(t.raised);
    if (!g.known) { row.text_color(t.dim).child(this.root ? "Reading git…" : ""); return box(none); }
    const branch = svg(ICON("branch")).size(12).flex_none().text_color(meta(t));
    if (!g.repo || g.failed) { row.text_color(t.dim).child(branch).child(div().min_w(0).truncate().child(g.failed ? GIT_FAILED : noRepo(g))); return box(none); }
    const c = g.counts.get("") ?? [0, 0, 0], total = c[0] + c[1] + c[2], colors = changeColors(t);
    const num = (text) => div().flex_none().font_family(monoFont()).text_size(z.mono).text_color(t.muted).child(text);
    const head = b?.detached ? "HEAD (detached)" : b?.head ?? "…";
    row.child(branch)
      .child(div().id("rf-branch").min_w(0).truncate().font_family(monoFont()).text_size(z.mono).font_medium().tooltip(head).child(head))
      // kumi: in a jj repo, the change id of `@` after its bookmarks.
      .when(Boolean(b?.change), (el) => el.child(num(b.change)))
      .when(Boolean(b?.ahead), (el) => el.child(num(`↑${b.ahead}`)))
      .when(Boolean(b?.behind), (el) => el.child(num(`↓${b.behind}`)))
      .when(Boolean(b?.gone), (el) => el.child(label("upstream gone", t.dim, z.label - 1)))
      .child(div().flex_1())
      .when(!total, (el) => el.child(label("clean", t.dim, z.label - 1)))
      .children(this.tally(t, c)).children(this.delta(t, g.diff.get("") ?? [0, 0], z.mono));
    if (!total) return box(none);
    const parts = [MODIFIED, NEW, DELETED].filter((i) => c[i] > 0);
    return box(h_flex().gap(2).children(parts.map((i) => div().h(4).flex_basis(0).flex_grow(c[i]).min_w(3).bg(colors[i]))));
  }

  // kumi: the head: FILES and its kanji in the accent, the folder's name in the terminal font, the
  // views as a segmented choice.
  header(t) {
    const z = sizes(), mono = monoFont();
    if (this.file) return h_flex().h(z.sec).flex_none().pl(z.pad - 4).pr(z.pad).gap(z.gap).items_center()
      .child(iconButton(t, "rf-back", ICON("chevron-left"), "Back to the files (Esc)")
        .on_click((_e, cx) => { this.closePreview(); this.handle.focus(); cx.notify(); }))
      .child(image(iconFor(this.file, false, false)).size(z.compact ? 14 : 16).flex_none())
      .child(div().flex_1().min_w(0).truncate().font_family(mono).text_size(z.mono).child(this.file));
    const changed = this.git.records;
    const views = segments(t, VIEWS.map(([id, text]) => {
      const on = this.view === id;
      return segment(t, text, on).id(`rf-view-${id}`).gap(5)
        .on_click((_e, cx) => this.setView(id, cx))
        .when(id === "changed" && changed > 0, (el) => el.child(div().font_family(mono).font_normal().text_color(on ? t.muted : t.dim).child(String(changed))));
    }));
    const folder = this.root?.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || this.root || "";
    // Under 320 px its first letters only would show.
    const name = this.width < 320 ? [] : [div().id("rf-folder").min_w(0).truncate().font_family(mono).text_size(z.mono).text_color(t.dim).tooltip(folder).child(folder)];
    return secHead(t, "Files", [...name, views]);
  }

  // In the search field, inside a repo, not in a folder git ignores and where the disk can be
  // read: whether All searches git's files (lit) or the disk.
  sourceToggle(t) {
    const git = this.source === "git";
    return iconButton(t, "rf-source", ICON("branch"), git ? "Searching git's files, without ignored ones. Click to search the disk" : "Searching the disk. Click to search git's files only",
      { on: git, size: small(), icon: sizes().compact ? 10 : 12 }).on_click((_e, cx) => this.setSource(git ? "disk" : "git", cx));
  }

  render(cx) {
    if (this.menu) return this.renderMenu();
    this.sync(cx);
    this.takeRequest(cx);
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    // The panel's width in the mod's pixels, for the rows' +N −N and the branch row's bar.
    if (this.measuredWidth) this.width = this.measuredWidth / this.zoom();
    const z = sizes();
    const root = v_flex().id(NAME).size_full().min_h(0).overflow_hidden().bg(t.chrome).text_color(t.foreground).text_size(z.text)
      .track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => { if (Math.abs(size.width - (this.measuredWidth ?? 0)) > 4) { this.measuredWidth = size.width; cx.notify(); } })
      .child(this.header(t));
    if (this.file) {
      // The terminal's font and size (Herdr's files 0.1.17), on the Editor: a change shows in an open file.
      const font = /** @type {any} */ (settings());
      return root.child(this.code ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0).bg(t.background)
        : div().flex_1().p(z.pad).text_color(t.dim).child(this.fileError || "Loading file…"))
        .child(keyHints(t, FILE_KEYS, this.width));
    }
    const rows = this.shown = this.rows();
    // The keyboard menu goes when its row moves or goes.
    if (this.kmenu && rows[this.kmenu.row]?.rel !== this.kmenu.m.rel) this.closeKeyMenu();
    const pin = this.kmenu ? this.keyMenuAt(rows.length) : null;
    this.settleScroll(rows);
    const note = listNote({ error: this.error, root: this.root, view: this.view, git: this.git, query: this.query, searching: this.searching, hits: this.hits, searchError: this.searchError, index: this.index, loading: this.loading }, rows);
    const more = footerLines({ limited: this.limited, hits: this.hits, view: this.view, changedCut: this.changedCut, index: this.index });
    return root
      .child(this.summary(t))
      .child(this.searchField(t, pin))
      .child(this.columns(t))
      .child(this.list(t, rows, note, pin))
      .when(more.length > 0, (el) => el.child(div().flex_none().px(z.pad).py(4).border_t(1).border_color(t.border).font_family(monoFont()).text_size(z.label).text_color(t.dim).child(more.join(" · "))))
      .child(keyHints(t, KEYS, this.width));
  }

  // kumi: render() split for the complexity limit: the menu's request, the pending scroll, the
  // search field and the list.
  takeRequest(cx) {
    const req = /** @type {any} */ (shared(REQUEST));
    if (!req || req.n === this.seenRequest) return;
    this.seenRequest = req.n;
    // Only the copy that opened the menu, and only while it still shows the same folder.
    if (req.from === this.uid && req.root === this.root && (req.on ?? null) === (this.on ?? null)) this.request(req, cx);
  }

  settleScroll(rows) {
    if (this.scrollTo === null || this.scrollTo === undefined) return;
    const at = rows.findIndex((r) => r.rel === this.scrollTo);
    if (at >= 0) { this.scroll.scroll_to_item(at, "center"); this.scrollTo = null; }
    else if (!this.pending.size && !this.loading) this.scrollTo = null;
  }

  searchField(t, pin) {
    // kumi: eva.js's square field, its line in the accent while typing.
    const z = sizes();
    return field(t, this.typing).id("rf-search").mx(8).mb(z.compact ? 5 : 8).pr(3)
      .child(svg(ICON("search")).size(13).flex_none().text_color(t.dim))
      .child(Input.new(this.input).flex_1().h_full().text_size(z.text - 1.5).text_color(t.foreground))
      .when(Boolean(this.query), (el) => el.child(iconButton(t, "rf-clear", ICON("x"), "Clear the search (Esc)", { size: small(), icon: z.compact ? 10 : 11 })
        .on_click((_e, cx) => this.clearSearch(cx))))
      .when(this.view === "all" && this.git.repo && !this.git.rootIgnored && !this.ctx.noDisk, (el) => el.child(this.sourceToggle(t)))
      // Before the list was measured, the keyboard menu hangs below the search field.
      .when(Boolean(this.kmenu) && !pin, (el) => el.relative().child(this.keyMenuPin(t, { top: z.row, left: 8 })));
  }

  // kumi: over an empty list: an error or a read under way as a line of text, else what is missing
  // on its field ("No matches · ignored files left out": the second part is why).
  noteOver(t, note) {
    const z = sizes(), failed = Boolean(this.error || (this.hits && this.searchError));
    const line = failed || note.endsWith("…");
    if (line) return div().absolute().top(8).left(0).right(0).px(z.pad).text_size(z.text - 1.5).text_color(failed ? t.blocked : t.dim).child(note);
    const [title, why = ""] = note.split(" · ");
    return emptyState(t, title, why.charAt(0).toUpperCase() + why.slice(1), this.width, (this.listHeight ?? 0) / this.zoom());
  }

  list(t, rows, note, pin) {
    const z = sizes();
    return div().id("rf-list").flex_1().min_h(0).relative()
      // How many presses in a row: a row's click (on_item_click) doesn't say.
      // And whether Cmd (Ctrl off macOS; `platform` is the Windows key there) was held.
      .on_mouse_down("left", (e) => {
        this.clicks = e.click_count ?? 1;
        this.tabClick = Boolean(window()?.platform === "macos" ? e.modifiers?.platform : e.modifiers?.control);
      })
      // Scrolling would take the keyboard menu's row away from under it.
      .on_scroll_wheel((_e, cx) => { if (this.kmenu) { this.closeKeyMenu(); cx.notify(); } })
      .on_size_change((size, cx) => { if (Math.abs(size.height - (this.listHeight ?? 0)) > 1) { this.listHeight = size.height; cx.notify(); } })
      .child(v_virtual_list("rf-rows", rows.length, z.row, (i) => rows[i]?.rel ?? String(i), (range) =>
        rows.slice(range.start, range.end).map((r) => this.row(r, t))).track_scroll(this.scroll).size_full()
        .on_item_click((rel, cx) => {
          const n = this.clicks ?? 1, tab = Boolean(this.tabClick);
          this.clicks = 1; this.tabClick = false; this.handle.focus();
          this.click(this.shown.find((r) => r.rel === rel), n, cx, tab); cx.notify();
        })
        .on_item_secondary_click((rel, _e, cx) => { const r = this.shown.find((x) => x.rel === rel); if (!r) return; this.cursor = rel; this.openMenu(r); cx.notify(); }))
      .child(Scrollbar.vertical("rf-rows").viewport_from_layout().absolute().inset_0())
      .when(Boolean(note), (el) => el.child(this.noteOver(t, note)))
      .when(Boolean(pin), (el) => el.child(this.keyMenuPin(t, pin)));
  }
}
