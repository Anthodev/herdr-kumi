// The preview part: one file, shown by the viewer for its kind (viewers/), opened
// by kumi-files in a tab or a split. props: { file: absolute path, on: machine or null }.
// A local file reloads when it changes on disk, keeping the viewer's Raw or zoom.
// The header: Back (after following a link), the name and folder (a click copies
// the name or the full path) and its size, the viewer's own controls, and the ⋯ menu.
// As the floating window (props.float, opened by kumi-files): Open in tab and Close
// beside them, Esc closes, and only the header's free part drags the window.
// kumi: its chrome is Kumi's Console look (eva.js), sized by the density: the head is a plate with
// the file's kind, and the floating window has a square frame of its own (it is opened with
// `frame: "none"`) and its keys in a line at the bottom.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, theme, notify, watchFolder, shared, setShared, exec, run, panes, focused, closeOverlay, nextCommand, window as app } from "herdr";
import { viewerFor, basename, extension } from "./kinds.js";
import { key } from "./cache-key.js";
import { dirname, native, localPath, changedFile, normalize } from "./paths.js";
import { VIEWERS } from "./viewers/index.js";
import { openMenu } from "./menu.js";
import { Browser, browserAvailable } from "./browser.js";
import { iconButton, rawOn, gapInk, GAP } from "./viewers/controls.js";
import { button, floatingBackground, heading, hints, iconButton as bareIcon, label as caps, meta, monoFont, sizes, unzoom } from "./eva.js";
import { MOVED, FLOAT, openTab, timerOf, newToken, fresh, answered, startFile, floatMoved, releasesFloat } from "./open-file.js";
import { formatSize } from "./size.js";
import { programs } from "./programs.js";
import { systemHere } from "./host.js";

// How often a file whose folder can't be watched is looked at (watch).
const POLL = 3000;
// What each copy shows, written on the "state" command under "tab:<file>" or "float:<file>"
// (scripts/smoke.sh reads it). One record per kind and file: two shown tab copies of the same
// file would share one; the smoke test shows one at a time.
const DEBUG = "kumi-preview.debug";
// The language of Raw, per viewer that has one (as each viewer's rawToggle names it).
const RAW = { markdown: "markdown", json: "json", table: "text" };
// kumi: the keys that copy a viewer's selection in the floating window (key()): Ctrl+C, Cmd+C
// on macOS (Herdr spells the platform key cmd), and Ctrl+Shift+C as in Herdr's terminals.
const COPY = new Set(["ctrl-c", "cmd-c", "ctrl-shift-c"]);
// kumi: what the head calls each viewer's files, and the widths under which it leaves out the
// window's title, then the folder, then the size.
const KINDS = { markdown: "Markdown", json: "JSON", table: "Table", image: "Image", pdf: "PDF" };
const TITLE_FROM = 760, FOLDER_FROM = 600, SIZE_FROM = 440;

export class Preview {
  browser = new Browser();

  init(_props, cx) {
    const { file, on = null, float = null, overlay = null, token = null } = props() ?? {};
    this.on = on;
    // A tab opened by openTab: its token, under which it tells MOVED what it shows.
    this.token = token;
    // The floating window's copy: its token, and a handle so Esc reaches it once clicked.
    this.float = float && overlay ? float : null;
    if (this.float) this.handle = cx.focus_handle();
    this.system = systemHere(on);
    this.history = [];
    this.size = { width: 900, height: 700 };
    // A copy that starts again (a restart, the mod reloaded) shows the file it showed, not the one
    // it opened with: a tab's MOVED, the window's FLOAT. So OPEN and FLOAT stay right about it.
    const start = startFile({ file, token, float: this.float }, shared(FLOAT), shared(MOVED));
    this.show(start && localPath(start, this.system), cx);
    // A window that starts again (the mod reloaded) writes FLOAT back if it is gone, and marks it
    // with this copy, so the copy before, closing late, leaves it alone. Not over a newer window.
    // Starting proves it is there: the record drops a probe a panel copy may have left (fresh).
    // FLOAT outlives the window, so a panel copy starting while it is set asks (`probe`); this
    // copy answers from a timer, which ends with the window. It writes only when asked.
    if (this.float) {
      this.copy = newToken();
      const f = /** @type {any} */ (shared(FLOAT));
      if (!f || f.token === this.float) setShared(FLOAT, { ...fresh(f), id: overlay, file: this.file, on, token: this.float, copy: this.copy });
      cx.timer.every(500, () => {
        const next = answered(shared(FLOAT), this.float, this.copy);
        if (next) setShared(FLOAT, next);
      });
    }
    this.commands(cx);
  }

  // Commands for scripts (scripts/smoke.sh): every shown copy gets them (keys bind none).
  // "to-tab": the floating window presses Open in tab. "raw": Raw on, where the viewer has it.
  // "state": the copy writes what it shows to shared DEBUG, under its kind and file: how often
  // it loaded, Raw, and the text's length and hash, so a script sees a reload without a picture,
  // and when (`at`), so it can tell a fresh record from an old one.
  commands(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const state = this.state, raw = RAW[viewerFor(this.file ?? "")];
        if (c === "to-tab") { if (this.float) this.toTab(cx); }
        else if (c === "raw" && state && raw && typeof state.text === "string") rawOn(state, raw);
        else if (c === "state" && this.file) {
          const text = typeof state?.text === "string" ? state.text : null;
          setShared(DEBUG, { .../** @type {object} */ (shared(DEBUG) ?? {}), [`${this.float ? "float" : "tab"}:${this.file}`]: {
            float: Boolean(this.float), loads: this.loads ?? 0, raw: Boolean(state?.raw),
            length: text?.length ?? null, hash: text == null ? null : key(text), error: this.error, at: Date.now() } });
        }
        cx.notify();
      }
    });
  }

  env() {
    return { file: this.file, on: this.on, anchor: this.anchor, size: this.size, navigate: (file, cx, anchor) => this.navigate(file, cx, anchor),
      // A field or editor that takes the keyboard on a press says so (viewers/text.js keepsKeys):
      // the window's press handler, which runs after it, then leaves the keyboard there.
      ownsKeys: () => { this.childKeys = true; } };
  }

  // reload: the same file changed on disk; the old view stays until the new one is ready.
  show(file, cx, reload) {
    const previous = reload ? this.state : null;
    if (!reload) { this.release(); this.bytes = null; }
    this.file = file; this.error = null;
    if (!file) { this.error = "No file to show"; return; }
    if (!reload) this.watch(cx);
    const viewer = this.viewer = VIEWERS[viewerFor(file)];
    const env = this.env(), loading = this.loading = {};
    cx.spawn(async (cx) => {
      const r = await exec(...programs(this.system).bytes(file), { on: this.on }).catch(() => null);
      if (this.loading === loading) { this.bytes = r?.code === 0 ? Number(r.stdout.trim()) : null; cx.notify(); }
    });
    cx.spawn(async (cx) => {
      try {
        const state = await viewer.load(file, env, previous);
        if (this.loading !== loading) { viewer.release?.(state); return; }
        this.release();
        this.state = state;
        this.loads = (this.loads ?? 0) + 1;
        viewer.start?.(state, env, cx);
      } catch (/** @type {any} */ e) { if (this.loading === loading) { this.release(); this.error = String(e?.message ?? e); } }
      finally { cx.notify(); }
    });
  }

  // A local file reloads on a change in its folder. The watch reports a folder reached through
  // a link (/tmp is /private/tmp on macOS) resolved, so the file's resolved name counts too. A
  // watch that rejects (on Linux, a tree above 4096 folders) gives way to a look every POLL ms.
  // A watch Herdr reclaimed (it keeps 64 at most) answers with no paths: the file is read once
  // and the look every POLL ms takes over, rather than a new watch that would reclaim another
  // one's. `watching` changes before this copy's own cancel(), so that answer ends the loop.
  watch(cx) {
    this.watching = null;
    this.poll?.cancel(); this.poll = null;
    // The folder of the file shown before is no longer watched (a FolderWatch's cancel(), Herdr 0.1.16).
    this.watchPending?.cancel(); this.watchPending = null;
    if (this.on) return;
    const file = this.file, token = this.watching = {};
    cx.spawn(async (cx) => {
      const real = await this.realFile(file);
      let reclaimed = false;
      try {
        while (this.watching === token) {
          const pending = this.watchPending = watchFolder(dirname(file));
          const changed = await pending;
          if (this.watching !== token) return;
          if (!changed?.length) { reclaimed = true; break; }
          if (changedFile(changed, file, real)) this.show(file, cx, true);
        }
      } catch { /* rejected: the look every POLL ms */ }
      if (this.watching === token) await this.pollFile(file, token, cx, reclaimed);
    });
  }

  // `file` with its folder's links resolved, or null where that is the same or can't be told.
  async realFile(file) {
    const command = programs(this.system).realDir?.(dirname(file));
    const r = command && await exec(...command).catch(() => null);
    const dir = r?.code === 0 ? r.stdout.replace(/\n$/, "") : "";
    return dir && dir !== dirname(file) ? normalize(`${dir}/${basename(file)}`) : null;
  }

  // The watch's stand-in: the file's revision (modification time and size), looked at every POLL ms.
  // reload: read the file once too (a reclaimed watch may have missed a change), after the first
  // look, so a save between the two is still seen.
  async pollFile(file, token, cx, reload) {
    const stamp = () => exec(...programs(this.system).stamp(file)).then((r) => r.code === 0 ? r.stdout.trim() : null, () => null);
    let last = await stamp(), busy = false;
    if (this.watching !== token) return;
    if (reload) this.show(file, cx, true);
    this.poll = cx.timer.every(POLL, (cx) => {
      if (busy || this.watching !== token) return;
      busy = true;
      cx.spawn(async (cx) => {
        const now = await stamp();
        busy = false;
        if (this.watching !== token) return;
        if (now !== last) this.show(file, cx, true);
        last = now;
      });
    });
  }

  navigate(file, cx, anchor) {
    this.history.push(this.file);
    this.anchor = anchor;
    this.show(file, cx);
    this.moved();
    cx.notify();
  }

  back(cx) {
    const file = this.history.pop();
    if (file) { this.anchor = null; this.show(file, cx); this.moved(); cx.notify(); }
  }

  // Tells kumi-files what this preview shows now, so it isn't reused for the file it opened with:
  // a tab under its own token (one without, opened elsewhere, is in no OPEN entry). The floating
  // window updates FLOAT's file instead, while FLOAT still names it, so the panel's floats() sees it.
  moved() {
    if (this.float) {
      const next = floatMoved(shared(FLOAT), this.float, this.file);
      if (next) setShared(FLOAT, next);
    } else if (this.token) setShared(MOVED, { .../** @type {object} */ (shared(MOVED) ?? {}), [this.token]: this.file });
  }

  release() {
    if (this.state) this.viewer?.release?.(this.state);
    this.state = null;
  }

  close() {
    this.watching = null; this.poll?.cancel(); this.watchPending?.cancel(); this.release();
    // The window is gone: kumi-files learns there is none, unless another one (opened again
    // in its place) or a later copy of this one (the mod reloaded) already took FLOAT.
    if (releasesFloat(shared(FLOAT), this.float, this.copy)) setShared(FLOAT, null);
  }

  // From the floating window to a tab: the pane already showing the file comes to the front,
  // else a new tab in the space in front, recorded (shared OPEN) as kumi-files records its
  // own. The window's timers end when it closes, so it stays until the record is settled (at
  // most five looks, 200ms apart); the tab itself opens at once.
  toTab(cx) {
    const file = this.file, on = this.on, overlay = props()?.overlay;
    if (!file || this.tabRequested) return;
    this.tabRequested = true;
    openTab({ panes, run, shared, setShared }, file, on, timerOf(cx), () => closeOverlay(overlay), focused()?.space ?? null);
  }

  // The name or the folder, which a click copies: the name, or the file's full path.
  copier(id, label, what, t) {
    const text = what === "name" ? basename(this.file ?? "") : native(this.file ?? "", this.system);
    return div().id(id).min_w(0).truncate().cursor_pointer().hover((s) => s.text_color(t.accent))
      .tooltip(what === "name" ? "Copy the file name" : "Copy the full path")
      .on_click((_e, cx) => {
        cx.write_to_clipboard(text);
        notify({ title: what === "name" ? "File name copied to the clipboard" : "Path copied to the clipboard", body: text, level: "success", timeout: 4000 });
      }).child(label);
  }

  // A window control: like iconButton, with the click's cx (Open in tab waits on a timer).
  windowButton(id, icon, tip, action, t) {
    return bareIcon(t, `kumi-preview-${id}`, iconPath(icon), tip).on_click((_e, cx) => action(cx));
  }

  // kumi: the floating window's Copy button. A drag cannot select rendered Markdown there (see
  // key()), so it copies what is selected (the views' report, or Raw's editor), else the whole
  // text the viewer shows. Its icon is Lucide's copy (ISC), kept in this mod's folder (copy.svg).
  copyButton(t) {
    return this.windowButton("copy", "copy", "Copy the selection, or the whole file", (cx) => this.copyShown(cx), t);
  }

  /** What the Copy button copies, and its name: the selection, else the whole text; null if none. */
  copyContent() {
    const state = this.state;
    if (!state) return null;
    const selected = this.viewer?.copyText?.(state) ?? editorSelection(state);
    if (selected) return { text: selected, what: "Selection" };
    if (typeof state.text === "string") return { text: state.text, what: "File" };
    return null;
  }

  copyShown(cx) {
    const content = this.copyContent();
    if (!content) return;
    cx.write_to_clipboard(content.text);
    notify({ title: `${content.what} copied to the clipboard`, body: basename(this.file ?? ""), level: "success", timeout: 4000 });
  }

  // kumi: keep the preview in place, even when the browser can't start.
  browserButton(t) {
    const { file, on, state } = this, tab = focused()?.tab;
    const current = () => {
      if (this.state !== state || this.file !== file || this.tabRequested) return false;
      if (!this.float) return focused()?.tab === tab;
      return releasesFloat(shared(FLOAT), this.float, this.copy);
    };
    return button(t, "Open in Browser").id("kumi-preview-browser")
      .tooltip("Open the saved HTML file and its project assets in your browser")
      .on_click((e, cx) => { if (!(e.click_count > 1)) this.browser.open(cx, file, on, current); });
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme()), env = this.env(), viewer = this.viewer, state = this.state, float = Boolean(this.float);
    // In the window a press drags it unless stopped: the controls and the body stop it, and give
    // the window the keyboard (for Esc) unless a field or editor in them just took it.
    const still = (el) => float ? el.on_mouse_down("left", (_e, cx) => {
      if (!this.childKeys) this.handle.focus();
      this.childKeys = false; cx.stop_propagation();
    }) : el;
    // In the window the name and folder are plain text, part of what drags it.
    const label = (id, text, what) => float ? div().id(id).min_w(0).truncate().child(text) : this.copier(id, text, what, t);
    const s = sizes(), wide = unzoom(this.size.width), small = s.text - 1.5;
    return v_flex().id("kumi-preview").size_full()
      .when(float, (el) => el.track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)).border(1).border_color(t.raised))
      .min_h(0).bg(float ? floatingBackground(t) : t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(float ? s.popup : s.head).flex_none().pl(s.pad + 2).pr(s.pad - 4).gap(8).items_center().bg(t.chrome).border_b(GAP).border_color(gapInk(t))
        // A press on its free part drags the window and gives it the keyboard, for Esc.
        .when(float, (el) => el.on_mouse_down("left", () => { this.childKeys = false; this.handle.focus(); }))
        .when(this.history.length > 0, (el) => el.child(still(button(t, "←").id("kumi-preview-back").tooltip(`Back to ${basename(this.history.at(-1))}`).on_click((_e, cx) => this.back(cx)))))
        .when(float && wide >= TITLE_FROM, (el) => el.child(heading(t, "Preview", { height: 17 })))
        .child(h_flex().flex_1().min_w(0).gap(8).items_center().overflow_hidden()
          // The name gives way last: the folder shrinks first, then goes.
          .child(label("kumi-preview-name", basename(this.file ?? ""), "name").flex_shrink(1).max_w(320).text_size(s.text).font_semibold())
          .when(Boolean(this.file), (el) => el.child(caps(KINDS[viewerFor(this.file)] ?? extension(this.file), meta(t), s.label - 1)))
          .when(Boolean(this.file) && wide >= FOLDER_FROM, (el) => el.child(label("kumi-preview-path", native(dirname(this.file), this.system), "path").flex_shrink(30).text_size(small).text_color(t.dim)))
          .when(this.bytes != null && wide >= SIZE_FROM, (el) => el.child(div().flex_none().font_family(monoFont()).text_size(s.mono - 0.5).text_color(t.dim).child(formatSize(this.bytes))))
          .child(div().flex_1()))
        .child(still(h_flex().id("kumi-preview-controls").flex_none().gap(s.compact ? 2 : 4).items_center())
          .when(Boolean(state && viewer?.toolbar), (el) => el.child(viewer.toolbar(state, env)))
          .when(Boolean(state && browserAvailable(this.file)), (el) => el.child(this.browserButton(t)))
          .when(Boolean(this.file), (el) => el.child(iconButton("more", "more", "Open in editor, reveal, copy the path…", false, () => openMenu(this.file, this.on))))
          .when(float && typeof state?.text === "string", (el) => el.child(this.copyButton(t)))
          .when(float && Boolean(this.file), (el) => el.child(this.windowButton("to-tab", "to-tab", "Open in a tab", (cx) => this.toTab(cx), t)))
          .when(float, (el) => el.child(this.windowButton("close", "close", "Close (Esc)", () => closeOverlay(props()?.overlay), t)))))
      // kumi: twice over on Glass, so what is under the window doesn't show through the text.
      .child(still(v_flex().id("kumi-preview-body")).flex_1().min_h(0).when(float, (el) => el.bg(t.background)).on_size_change((size, cx) => { this.size = size; cx.notify(); })
        .child(state ? viewer.render(state, env) : this.placeholder(t)))
      .when(float, (el) => el.child(still(hints(t, this.keysHere()).id("kumi-preview-keys")).bg(t.chrome)));
  }

  // kumi: the keys the floating window answers (key()), for the line at its bottom.
  keysHere() {
    /** @type {[string, string][]} */ const keys = [["Esc", "close"]];
    // Rendered Markdown, or a read-only editor (Raw, or any text file).
    if (this.state && (this.viewer.copyText || this.state.raw || this.viewer === VIEWERS.code)) {
      keys.push([app()?.platform === "macos" ? "⌘C" : "Ctrl C", "copy the selection"]);
    }
    return keys;
  }

  // kumi: out of render()'s nested ternary.
  placeholder(t) {
    const s = sizes(), page = v_flex().flex_1().min_h(0).items_center().justify_center().text_size(s.text - 1);
    if (!this.error) return page.text_color(t.dim).child("Loading…");
    return page.child(v_flex().max_w(440).mx(12).px(16).py(s.compact ? 8 : 12).gap(6).bg(t.chrome)
      .child(heading(t, "Error", { color: t.blocked, height: 17 })).child(div().min_w(0).text_color(t.muted).child(this.error)));
  }

  // The floating window's keys, which reach it while it or a field in it holds the keyboard. Esc
  // closes it. kumi: Ctrl+C copies the viewer's selection (viewers/markdown.js copyText). A press
  // in this window stops at the body (still(), so the window stays put) or at Herdr's window,
  // which stops it to move the window: both before gpui-base's text-selection layer, painted
  // first and so the last to hear a press, which would hand the keyboard to the Markdown view.
  // The window keeps the keyboard and copies what the views reported (on_selection_change).
  key(e, cx) {
    if (e.keystroke === "escape") { closeOverlay(props()?.overlay); cx.stop_propagation(); return; }
    if (!COPY.has(e.keystroke)) return;
    const text = this.state ? this.viewer?.copyText?.(this.state) : null;
    if (!text) return;
    cx.write_to_clipboard(text);
    cx.stop_propagation();
  }
}

/** A window button's icon: this mod's `<name>.svg`, or a path from the app folder. */
const iconPath = (icon) => (icon.includes("/") ? icon : `mods/kumi-preview/${icon}.svg`);

/** The text selected in Raw's read-only editor, or null at a plain cursor or out of Raw. */
function editorSelection(state) {
  if (!state.raw || !state.editor) return null;
  const { start, end } = state.editor.selected_range();
  return end > start ? state.editor.value().slice(start, end) : null;
}
