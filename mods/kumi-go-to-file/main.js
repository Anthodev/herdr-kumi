// Go to a file of the project by its name: a popup, like Herdr's own "Go to…" for tabs.
// keys.json opens it (`mod.open:kumi-go-to-file`, and the same key closes it again).
//
// The project is the repository the focused pane is in, else its folder: what the Files and
// the Search panels show. Ripgrep lists files on the project's own machine (ops.js).
// What is typed is looked for in the list here (match.js):
// words in any order, in the name first, then in the folders, then as letters in order.
// "name:12" goes to a line. A project with more files than are listed (match.MOST) is asked
// for the files that match instead, each time the typing stops.
//
// Another machine's first answer is a sample, so that opening the popup never waits for a
// long list over a slow link. Over a fast one the whole list follows (`fill()`) and is searched
// here like a local one; otherwise that machine is asked, as for a project too big to list.
//
// The file opens in the tab's editor (the `kumi-file-editor` mod), a pane split in beside the
// focused one when the tab has none yet. With nothing typed the files opened lately from here
// come first.
//
// Props, for a test window: { root, on } pins the folder whose project is listed, whatever pane
// has the focus, and leaves the keyboard where it is; { query } is what the field says at first.
//
// Key commands (keys.json, section `mod:kumi-go-to-file > Input`): up, down. The field binds those
// keys and passes nothing on, so they come as commands; Enter is the field's own `submit`.
//
// kumi: Kumi's clone of Herdr Power Tools' `go-to-file` (4201bca). Its own name and the editor's
// are the clones' (`kumi-go-to-file`, `kumi-file-editor`); the shared keys keep theirs
// (`file-editor.open`, `file-editor.shown`, ops.js's `go-to-file.recent`). JSDoc types (a theme
// color, a rejection's reason) are for `tsc` only.
// kumi: the Console look (eva.js): a plate for the title, square rows, the folder at the right. The
// list keeps its height, so that the popup doesn't jump while typing.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, theme, props, closeOverlay, run, notify, shared, setShared, nextCommand, checking } from "herdr";
import * as match from "./match.js";
import * as ops from "./ops.js";
import * as fieldKeys from "./fieldkeys.js";
import { hints, kanji, keyCap, label, monoFont, popHead, sizes, triangle } from "./eva.js";
import { modLive, offNotice } from "./mod-switches.js";

// The mod that shows a file, one pane a tab, and what it reads in shared state (its header).
const MOD = "kumi-go-to-file";
const EDITOR = "kumi-file-editor", OPEN = "file-editor.open", SHOWN = "file-editor.shown";
// How many rows show before the list scrolls.
const TALL = 10;
// How long after the last key the machine is asked, when the project is not listed whole.
const TYPE_AFTER = 180;
// The field may not be drawn yet when the popup opens: it is given the keyboard again.
const REFOCUS = 600;

const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const queryKey = (q) => q.terms.join(" ");

// kumi: where()'s machine and render()'s project name as functions rather than nested ternaries.
// A terminal block of the layout is no pane: its machine is in its address.
function machineOf(f, space) {
  if (f && f.pane === null) return f.terminal?.includes("/") ? f.terminal.split("/")[0] : null;
  return space?.machine;
}

function projectName(root, on) {
  if (!root) return "";
  return `${root.split("/").pop() || root}${on ? ` on ${on}` : ""}`;
}

// A space as one that is not dropped: a name is drawn in pieces, and a piece would lose the
// spaces at its ends.
const hard = (text) => text.replace(/ /g, " ");

export default class GoToFile extends View {
  init(_props, cx) {
    // Kept: after an `await`, props() may answer for another copy.
    const p = props() ?? {};
    this.overlay = p.overlay;
    // kumi: switched off, or without the Editor, its key still opens it: it says so and closes, with
    // nothing read or drawn.
    this.off = !checking() && !modLive(shared, "gotofile");
    if (this.off) {
      cx.timer.after(0, () => this.refuse());
      return;
    }
    this.pin = typeof p.root === "string" && p.root ? { cwd: p.root, on: p.on ?? null } : null;
    this.rows = []; this.total = 0; this.at = 0; this.turn = 0;
    // `ix`: the project's list. `pool`: what is looked in, the list or the machine's last answer.
    this.ix = null; this.pool = null; this.cut = false; this.more = false;
    this.poolKey = null; this.typedKey = null; this.filling = false;
    this.error = null; this.loading = false; this.asking = false; this.again = false;
    this.lately = []; this.late = new Set();
    this.input = InputState.new({ placeholder: "Go to a file…" });
    this.input.on("change", (_e, cx) => { this.typed(cx); cx.notify(); });
    this.input.on("submit", () => this.pick(this.rows[this.at]));
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    // Up and Down in the field (keys.json, `mod:kumi-go-to-file > Input`): see fieldkeys.js.
    fieldKeys.bind(MOD, cx);
    if (typeof p.query === "string") this.input.set_value(p.query);
    if (!this.pin) this.input.focus();
    if (checking()) return;
    // The field may not be drawn yet when the popup opens: it is given the keyboard again.
    if (!this.pin) cx.timer.after(REFOCUS, () => this.input.focus());
    this.from = this.where();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "up" || c === "down") { this.move(c === "up" ? -1 : 1); cx.notify(); }
      }
    });
    this.load(cx);
  }

  // Where the popup was opened from: the tab and its focused pane, and the folder to find the
  // project by. A mod pane (the editor) is in no folder: then it is the folder of the tab's
  // terminal that the file shown is under, else that file's own, else the tab's first terminal's.
  where() {
    const f = focused(), space = spaces().find((s) => s.active);
    const tab = f?.tab ?? null, here = tab ? panes().filter((p) => p.tab === tab) : [];
    const pane = f?.pane ? here.find((p) => p.pane === f.pane) : null;
    const on = machineOf(f, space) ?? null;
    const shown = tab ? shared(SHOWN)?.[tab] : null;
    const file = shown?.path && (shown.on ?? null) === on ? shown.path : null;
    let cwd = pane?.mod ? null : pane?.cwd || f?.cwd || null;
    if (pane?.mod) {
      const terminals = here.filter((p) => !p.mod && p.cwd);
      const around = file ? terminals.filter((p) => file.startsWith(`${p.cwd.replace(/\/+$/, "")}/`)).sort((a, b) => b.cwd.length - a.cwd.length)[0] : null;
      cwd = around?.cwd ?? (file ? file.slice(0, file.lastIndexOf("/")) || "/" : terminals[0]?.cwd ?? null);
    }
    if (this.pin) return { tab, pane: f?.pane ?? null, ...this.pin, file: null };
    return { tab, pane: f?.pane ?? null, cwd: cwd || space?.folder || null, on, file };
  }

  load(cx) {
    const { cwd, on } = this.from;
    if (!cwd) { this.error = "There is no folder here to list"; return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      let got;
      try { got = await ops.list(cwd, on); } catch (e) { got = { error: String(/** @type {any} */ (e)?.message ?? e) }; }
      this.loading = false;
      if (got.error) this.error = got.error;
      else {
        this.root = got.root; this.on = on; this.cut = got.cut;
        this.project = ops.key(got.root, on);
        this.lately = ops.recent(this.project); this.late = new Set(this.lately);
        this.ix = this.pool = match.index(got.paths);
        // The file the editor shows, as the list names it.
        const file = this.from.file;
        const top = ops.under(got.root, "");
        this.current = file?.startsWith(top) ? file.slice(top.length) : null;
        this.show();
        if (got.fill) this.fill(cx, cwd, on);
        // Typed while the files were read.
        if (this.cut && match.parse(this.input.value()).terms.length) this.ask(cx);
      }
      cx.notify();
    });
  }

  // The link to the project's machine is fast (ops.worth()): the whole list takes the sample's
  // place, and what is typed is then looked for here at every key, as on this computer. The
  // machine is not asked meanwhile: its answer would wait behind the list. A list that does
  // not come leaves the sample, and the machine is asked after all.
  fill(cx, cwd, on) {
    this.filling = true;
    cx.spawn(async (cx) => {
      let got;
      try { got = await ops.list(cwd, on, [], true); } catch (e) { got = { error: String(/** @type {any} */ (e)?.message ?? e) }; }
      this.filling = false;
      if (!got.error && !got.cut) {
        this.ix = this.pool = match.index(got.paths); this.poolKey = null;
        this.cut = this.more = false; this.error = null;
        this.show();
        this.at = Math.min(this.at, Math.max(0, this.rows.length - 1));
      } else if (match.parse(this.input.value()).terms.length) this.ask(cx);
      cx.notify();
    });
  }

  // The rows for what the field says now, from what is at hand.
  show() {
    const q = match.parse(this.input.value());
    // With nothing typed it is the project's own list, also while an answer for words is at hand.
    // The machine's last answer stays while the next is awaited, as what is looked in: one more
    // letter narrows it at once, where the list would show its few matches, or none.
    const ix = q.terms.length && this.cut && this.poolKey != null ? this.pool : this.ix;
    this.rows = []; this.total = 0;
    if (!ix) return;
    const row = (path, pieces) => {
      const b = path.lastIndexOf("/") + 1;
      return { path, dir: b ? path.slice(0, b - 1) : "", pieces: pieces ?? [{ text: path.slice(b), hit: false }], late: this.late.has(path) };
    };
    if (q.terms.length) {
      const found = match.rank(ix, q.terms, match.SHOWN, this.late);
      this.rows = found.rows.map((i) => row(ix.paths[i], match.pieces(ix, i, q.terms)));
      this.total = found.total;
      return;
    }
    // Nothing typed: the files opened lately, then the first ones by name. A line alone (":12")
    // is a line of the file the editor shows, so that one comes first; otherwise it is the one
    // file there is no need to go to.
    const known = (p) => !this.cut ? ix.paths.includes(p) : true;
    const first = q.line && this.current ? [this.current] : [];
    const lately = this.lately.filter((p) => p !== this.current && known(p));
    const head = [...first, ...lately], seen = new Set(head);
    for (let i = 0; i < ix.paths.length && head.length < match.SHOWN; i++) if (!seen.has(ix.paths[i])) head.push(ix.paths[i]);
    this.rows = head.map((p) => row(p));
    this.total = ix.paths.length;
  }

  typed(cx) {
    this.at = 0;
    this.scroll.scroll_to_item(0);
    this.show();
    if (!this.ix || !this.cut) return;
    const key = queryKey(match.parse(this.input.value()));
    // Changing just the destination line or column doesn't need another search.
    if (key === this.typedKey) return;
    this.typedKey = key;
    this.error = null;
    const turn = ++this.turn;
    cx.timer.after(TYPE_AFTER, (cx) => { if (turn === this.turn) this.ask(cx); });
  }

  // The project has more files than are listed: its machine is asked for those that match what
  // the field says. One answer at a time; asked again meanwhile, the next starts when it ends.
  ask(cx) {
    const q = match.parse(this.input.value());
    const key = queryKey(q);
    this.typedKey = key;
    if (!this.cut || this.filling || !key || this.poolKey === key) return;
    if (this.asking) { this.again = true; return; }
    this.asking = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let got;
      try { got = await ops.list(this.root, this.on, q.terms); } catch (e) { got = { error: String(/** @type {any} */ (e)?.message ?? e) }; }
      this.asking = false;
      const current = queryKey(match.parse(this.input.value()));
      // The whole list may have come meanwhile (fill()): the answer is then of no use.
      if (current === key && this.cut) {
        this.error = got.error ?? null;
        if (!got.error) { this.pool = match.index(got.paths); this.poolKey = key; this.more = got.cut; }
        this.show();
        this.at = Math.min(this.at, Math.max(0, this.rows.length - 1));
      }
      const again = this.again;
      this.again = false;
      if (again && current !== key) this.ask(cx);
      cx.notify();
    });
  }

  move(by) {
    const n = this.rows.length;
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.scroll.scroll_to_item(this.at);
  }

  close() {
    closeOverlay(this.overlay);
  }

  refuse() {
    notify(offNotice(shared, "gotofile"));
    this.close();
  }

  // Opens the file in the tab's editor, which takes it from shared state (and the line to go
  // to: the editor selects what a search found, here nothing, at the line's start or column).
  pick(r) {
    const { tab } = this.from ?? {};
    if (!r || !tab || !this.root || this.gone) return;
    const here = panes().filter((p) => p.tab === tab), editor = here.find((p) => p.mod === EDITOR);
    const beside = here.find((p) => p.pane === this.from.pane) ?? here.find((p) => p.focused) ?? here[0];
    if (!editor && !beside) return;
    // kumi: switched off while it was open.
    if (!editor && !modLive(shared, "gotofile")) return this.refuse();
    const q = match.parse(this.input.value()), column = Math.max(0, (q.column ?? 1) - 1);
    // Enter may come twice, as the field's `submit` and as a key.
    this.gone = true;
    this.close();
    ops.remember(this.project, r.path);
    setShared(OPEN, {
      tab, path: ops.under(this.root, r.path), on: this.on ?? null, at: Date.now(),
      select: q.line ? { line: q.line, start: column, end: column } : null,
    });
    if (editor) run("pane.focus", { pane: editor.pane });
    else run("pane.split", { pane: beside.pane, direction: "right", mod: EDITOR, props: { tab } });
  }

  // What the line under the list says.
  status(q) {
    if (this.error) return this.error;
    if (this.loading) return "Reading the files…";
    if (!this.ix) return "";
    const where = this.on ?? "this computer";
    if (!q.terms.length) {
      if (!this.cut) return count(this.total, "file", "files");
      if (this.filling) return "Reading the files…";
      return this.on ? `Showing a sample from ${where}. Type to search all files.` : `More than ${num(match.MOST)} files: type to have ${where} look for one`;
    }
    // Also before the machine is asked: what shows is from its last answer, or from the list.
    if (this.cut && (this.asking || this.poolKey !== queryKey(q))) return "Looking…";
    if (this.cut && this.more && this.poolKey === queryKey(q)) return `Many matches on ${where}. Type more to narrow them.`;
    if (!this.rows.length) return "No file matches";
    return this.total > this.rows.length ? `The best ${num(this.rows.length)} of ${count(this.total, "match", "matches")}` : count(this.total, "match", "matches");
  }

  row(t, s, r, i) {
    const on = i === this.at, quiet = on ? t.muted : t.dim;
    return h_flex()
      .id(`gtf-${i}`)
      .flex_none()
      .h(s.row + 2)
      .pl(s.pad)
      .pr(s.pad + 2)
      .gap(s.compact ? 7 : 9)
      .items_center()
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .hover((st) => st.bg(on ? t.selected : t.hover))
      .on_click(() => this.pick(r))
      .child(div().flex_none().w(7).when(on, (el) => el.child(triangle(t.accent))))
      .child(h_flex().flex_none().max_w(360).overflow_hidden().text_size(s.text - 0.5).text_color(t.foreground)
        .children(r.pieces.map((p) => div().flex_none().whitespace_nowrap().when(p.hit, (d) => d.text_color(t.accent).font_semibold()).child(hard(p.text)))))
      .child(h_flex().flex_1().min_w(0).justify_end()
        .child(div().min_w(0).truncate().font_family(monoFont()).text_size(s.mono - 0.5).text_color(quiet).child(r.dir)))
      .when(r.late, (el) => el.child(label("Recent", quiet, s.label - 1)));
  }

  // kumi: no row to show: nothing found, said large; or what the list waits for.
  empty(t, s, q, says) {
    const none = q.terms.length > 0 && this.ix && !this.error && !this.loading && !this.asking;
    const text = none ? "No match" : says;
    const word = none ? kanji(text, t.dim, 30) : null;
    const ink = this.error ? t.blocked : t.dim;
    return v_flex().size_full().px(s.pad + 2).items_center().justify_center().gap(12)
      .children([word].filter(Boolean))
      .child(none ? label(text, t.muted, s.label) : div().text_size(s.label + 1).text_color(ink).child(text));
  }

  render(cx) {
    if (this.off) return div();
    fieldKeys.watch(MOD, cx);
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), rows = this.rows, q = match.parse(this.input.value());
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    // names: a project's folder and its machine are names.
    const name = shared("names.hidden") === true ? "" : projectName(this.root, this.on);
    const says = this.status(q), s = sizes();
    return v_flex()
      .id("go-to-file")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .bg(t.popover)
      .border(1)
      .border_color(t.raised)
      .shadow_lg()
      .text_size(s.label + 1)
      // For a key no binding took. The rest count only with the keyboard on the popup itself:
      // Enter in the field comes here too, after its `submit`.
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (!this.handle.is_focused()) return;
        if (e.key === "down") this.move(1);
        else if (e.key === "up") this.move(-1);
        else if (e.key === "enter") this.pick(rows[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(popHead(t, "Go to file", [
        div().min_w(0).truncate().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim).child(name),
        div().id("gtf-esc").flex_none().cursor_pointer().tooltip("Close").on_click(() => this.close()).child(keyCap(t, "ESC")),
      ]))
      .child(h_flex().h(s.compact ? 32 : 42).flex_none().px(s.pad + 4).gap(10).items_center().border_b(1).border_color(t.raised)
        .child(triangle(t.accent))
        .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(s.text + 1).text_color(t.foreground))
        .when(Boolean(q.line), (el) => el.child(label(`line ${num(q.line)}`, t.accent, s.label - 1))))
      .child(div().h(TALL * (s.row + 2)).flex_shrink(1).min_h(0)
        .when(!rows.length, (el) => el.child(this.empty(t, s, q, says)))
        .when(rows.length > 0, (el) => el.child(v_flex().id("gtf-list").size_full().overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map((r, i) => this.row(t, s, r, i))))))
      .child(h_flex().flex_none().w_full()
        .child(hints(t, [["↑↓", "choose"], ["Enter", "open"], ["name:12", "go to a line"]]).flex_1().min_w(0))
        .child(div().flex_none().max_w("55%").h(s.compact ? 20 : 24).px(s.pad + 2).flex().items_center().border_t(1).border_color(t.border)
          .child(div().min_w(0).truncate().text_size(s.label).text_color(this.error ? t.blocked : t.muted).child(rows.length ? says : ""))));
  }
}
