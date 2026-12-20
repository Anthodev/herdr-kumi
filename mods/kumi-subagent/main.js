// kumi-subagent: inspects a sub-agent's conversation in a floating window (with a button to
// promote it to a dedicated tab), supporting Pi (@tintinweb/pi-subagents and pi-jar), Claude Code,
// and OMP transcripts.
import { View } from "gpui-kit";
import { ScrollHandle, v_flex } from "gpui-base";
import {
  checking, closeOverlay, focused, home, notify, panes, props, run, setShared, shared, spaces, theme, watchFolder,
} from "herdr";
import { floatingBackground } from "./eva.js";
import { parseTranscript } from "./subagent-transcript.js";
import { dirnameOf, liveKid, loadTranscript } from "./resolve.js";
import { renderEntries, renderHeader, renderMeta } from "./render.js";

const TABS_KEY = "kumi-subagent.tabs";
const POLL_MS = 1500;

/** @param {string} address */
function openTabPane(address) {
  const map = /** @type {Record<string, string>} */ (shared(TABS_KEY) ?? {});
  const id = map[address];
  if (!id) return null;
  return panes().some((p) => p.pane === id) ? id : null;
}

/** @param {string} address @param {string | null} paneId */
function recordTabPane(address, paneId) {
  const alive = new Set(panes().map((p) => p.pane));
  const next = {};
  for (const [k, v] of Object.entries(/** @type {Record<string, string>} */ (shared(TABS_KEY) ?? {}))) {
    if (k !== address && alive.has(v)) next[k] = v;
  }
  if (paneId) next[address] = paneId;
  setShared(TABS_KEY, next);
}

/** @param {string | null} root */
function spaceOf(root) {
  if (root) {
    const pane = panes().find((p) => p.terminal === root);
    if (pane) {
      const sp = spaces().find((s) => s.tabs.some((tab) => tab.id === pane.tab));
      if (sp) return sp.id;
    }
  }
  return focused()?.space ?? null;
}

export default class SubagentView extends View {
  /** @param {any} _props @param {any} cx */
  init(_props, cx) {
    const p = props() ?? {};
    this.overlay = typeof p.overlay === "string" ? p.overlay : null;
    this.float = Boolean(this.overlay);
    this.address = String(p.address ?? "");
    this.name = String(p.name || p.agentType || p.address || "Subagent");
    this.root = p.root ?? p.parent ?? null;
    this.tool = p.tool ?? p.program?.key ?? null;
    this.program = p.program ?? null;
    this.agentType = p.agentType ?? null;
    this.file = p.file ?? null;
    this.output = p.output ?? null;
    this.pid = Number.isFinite(p.pid) ? Number(p.pid) : null;
    this.worktree = p.worktree ?? null;
    this.status = p.status ?? "working";
    this.resolvedPath = this.file || this.output || null;
    this.parsed = parseTranscript(null);
    this.lastRaw = null;
    this.showThinking = false;
    this.expanded = new Set();
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.loading = false;
    this.watchingDir = null;
    this.closed = false;
    this.tabRequested = false;

    if (!this.float && this.address) {
      const own = panes().find((x) => x.mod === "kumi-subagent" && x.focused);
      if (own) recordTabPane(this.address, own.pane);
    }

    if (checking()) return;
    this.refresh(cx);
    this.poll = cx.timer.every(POLL_MS, (cx) => this.tick(cx));
  }

  close() {
    this.closed = true;
    this.watchingDir = null;
    this.poll?.cancel?.();
    this.scroll?.release?.();
  }

  focusSelf() {
    this.handle?.focus();
  }

  focusParent() {
    if (this.root) run("pane.focus", { terminal: this.root });
  }

  closeWindow() {
    if (this.overlay) closeOverlay(this.overlay);
  }

  /** @param {any} cx */
  toggleThinking(cx) {
    this.showThinking = !this.showThinking;
    cx.notify();
  }

  /** @param {number} index @param {any} cx */
  toggleTool(index, cx) {
    if (this.expanded.has(index)) this.expanded.delete(index);
    else this.expanded.add(index);
    cx.notify();
  }

  /** @param {any} cx */
  copyPath(cx) {
    if (!this.resolvedPath) return;
    cx.write_to_clipboard(this.resolvedPath);
    notify({ title: "Transcript path copied", body: this.resolvedPath, level: "success", timeout: 3700 });
  }

  visibleCount() {
    return this.parsed.entries.filter((/** @type {any} */ e) => this.showThinking || e.kind !== "thinking").length;
  }

  atBottom() {
    try {
      const vp = this.scroll.viewport_size();
      const content = this.scroll.content_size();
      if (!vp?.height || !content?.height) return true;
      return this.scroll.offset().y + vp.height >= content.height - 24;
    } catch {
      return true;
    }
  }

  /** Promote the floating window to a dedicated tab (or focus it if already open).
   *  @param {any} cx */
  toTab(cx) {
    if (this.tabRequested) return;
    this.tabRequested = true;
    const existing = this.address ? openTabPane(this.address) : null;
    if (existing) {
      run("pane.focus", { pane: existing });
      this.closeWindow();
      return;
    }
    const before = new Set(panes().map((p) => p.pane));
    const tabName = this.name.length > 28 ? `${this.name.slice(0, 27)}…` : this.name;
    const space = spaceOf(this.root);
    run("tab.new", {
      name: tabName,
      ...(space ? { space } : {}),
      mod: "kumi-subagent",
      props: {
        address: this.address,
        name: this.name,
        root: this.root,
        tool: this.tool,
        program: this.program,
        agentType: this.agentType,
        file: this.resolvedPath || this.file,
        output: this.output,
        pid: this.pid,
        worktree: this.worktree,
        status: this.status,
      },
    });
    const track = (tries, cx) => {
      const created = panes().filter((p) => !before.has(p.pane) && p.mod === "kumi-subagent");
      if (created.length === 1 && this.address) {
        recordTabPane(this.address, created[0].pane);
        this.closeWindow();
        return;
      }
      if (tries > 0) cx.timer.after(150, (cx) => track(tries - 1, cx));
      else this.closeWindow();
    };
    track(5, cx);
  }

  /** Sync live status and newly populated paths from kumi-spaces's PROC_KIDS snapshot. */
  syncLive() {
    if (!this.address) return false;
    const k = liveKid(this.address);
    if (!k) {
      if (this.status === "done") return false;
      this.status = "done";
      return true;
    }
    let changed = false;
    if (k.status && k.status !== this.status) { this.status = k.status; changed = true; }
    if (k.file && k.file !== this.file) { this.file = k.file; changed = true; }
    if (k.output && k.output !== this.output) { this.output = k.output; changed = true; }
    if (k.agentType && !this.agentType) { this.agentType = k.agentType; changed = true; }
    return changed;
  }

  /** Watch the transcript's folder when it sits inside $HOME so updates appear immediately.
   *  @param {string | null} path @param {any} cx */
  ensureWatch(path, cx) {
    const dir = dirnameOf(path);
    const h = home();
    if (!dir || !h || !dir.startsWith(`${h}/`) || dir === this.watchingDir) return;
    this.watchingDir = dir;
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          const changed = await watchFolder(dir);
          if (this.closed || this.watchingDir !== dir || !changed?.length) return;
          this.refresh(cx);
        }
      } catch {
        if (this.watchingDir === dir) this.watchingDir = null;
      }
    });
  }

  /** @param {any} cx */
  tick(cx) {
    const changed = this.syncLive();
    if (this.status !== "done" || changed || !this.lastRaw) {
      this.refresh(cx);
      return;
    }
    this.poll?.cancel?.();
    this.poll = null;
  }

  /** @param {any} cx */
  refresh(cx) {
    if (this.loading || this.closed) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const res = await loadTranscript({
          file: this.file,
          output: this.output,
          pid: this.pid,
          worktree: this.worktree,
        });
        if (this.closed) return;
        const prevCount = this.visibleCount();
        const follow = prevCount === 0 || this.atBottom();
        let dirty = false;
        if (res.path && res.path !== this.resolvedPath) {
          this.resolvedPath = res.path;
          if (!this.file && res.path !== this.output) this.file = res.path;
          dirty = true;
        }
        if (res.text !== null && res.text !== this.lastRaw) {
          this.lastRaw = res.text;
          this.parsed = parseTranscript(res.text, { truncated: res.truncated });
          dirty = true;
        }
        this.ensureWatch(this.resolvedPath, cx);
        if (dirty) {
          const nextCount = this.visibleCount();
          if (follow && nextCount > prevCount) this.scroll.scroll_to_item(nextCount - 1);
          cx.notify();
        }
      } finally {
        this.loading = false;
      }
    });
  }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    return v_flex().id("kumi-subagent").size_full().min_h(0)
      .bg(this.float ? floatingBackground(t) : t.background).text_color(t.foreground)
      .when(this.float, (el) => el.border_1().border_color(t.border))
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "escape" && this.float) { this.closeWindow(); cx.stop_propagation(); }
        else if (e.keystroke === "r") { this.refresh(cx); cx.stop_propagation(); }
      })
      .child(renderHeader(this, t))
      .child(renderMeta(this, t))
      .child(renderEntries(this, t));
  }
}
