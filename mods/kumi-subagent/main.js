// kumi-subagent: inspects a sub-agent's conversation in a floating window (with a button to
// promote it to a dedicated tab), supporting Pi (@tintinweb/pi-subagents and pi-jar), Claude Code,
// and OMP transcripts.
import { View } from "gpui-kit";
import { ScrollHandle, v_flex } from "gpui-base";
import {
  agents, checking, closeOverlay, focused, notify, panes, props, run, setShared, shared, spaces, terminals, theme, watchFolder,
} from "herdr";
import { floatingBackground, unzoom } from "./eva.js";
import { parseTranscript } from "./subagent-transcript.js";
import { PiStop } from "./pi-stop.js";
import { dirnameOf, liveKid, loadTranscript, underHome } from "./resolve.js";
import { renderEntries, renderHeader, renderMeta } from "./render.js";

const TABS_KEY = "kumi-subagent.tabs";
const POLL_MS = 1500;
const KILL_ARM_MS = 4000;
// Under this width the header keeps the agent's name and the actions, not the window's title.
const ROOMY = 620;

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
    this.piStop = this.float && this.address.startsWith("pi:") ? new PiStop(this) : null;
    this.killArmed = null;
    this.killTimer = null;
    this.width = Infinity; // the window's pixels, before the first layout: as wide as it can be

    if (!this.float && this.address) {
      const own = panes().find((x) => x.mod === "kumi-subagent" && x.focused);
      if (own) recordTabPane(this.address, own.pane);
    }

    if (checking()) return;
    this.piStop?.sync(cx);
    this.refresh(cx);
    this.poll = cx.timer.every(POLL_MS, (cx) => this.tick(cx));
  }

  close() {
    this.closed = true;
    this.piStop?.close();
    this.parentTimer?.cancel?.();
    this.watchingDir = null;
    this.disarmKill();
    this.poll?.cancel?.();
    this.scroll?.release?.();
  }

  focusSelf() {
    this.handle?.focus();
  }

  // A parked terminal still exists in terminals(), but has no pane to focus.
  parentTarget() {
    const root = this.root;
    if (!root || root === this.address) return null;
    const all = panes() ?? [];
    let pane = all.find((p) => p.terminal === root);
    if (!pane) {
      const agent = (agents() ?? []).find((a) => a.address === root);
      if (!agent?.pane) return null;
      pane = all.find((p) => !p.terminal && p.pane === agent.pane && p.tab === agent.tab);
    }
    if (!pane?.pane || !pane.tab) return null;
    for (const space of spaces() ?? []) {
      const tab = space.tabs.find((t) => t.id === pane.tab);
      if (space.id && tab) return { pane: pane.pane, tab, space };
    }
    return null;
  }

  /** @param {any} cx */
  goParent(cx) {
    this.disarmKill();
    if (this.parentTimer || this.closed) return;
    const warn = (cx) => {
      notify({
        title: "Cannot focus parent",
        body: this.root ? `No focused parent pane for ${this.root}` : "This sub-agent has no parent agent",
        level: "warning", timeout: 4500,
      });
      cx.notify();
    };
    const target = this.parentTarget();
    if (!target) return warn(cx);
    const { space, tab, pane } = target;
    try {
      if (!space.active) run("space.select", { id: space.id });
      if (!tab.active) run("tab.select", { id: tab.id });
      run("pane.focus", { pane });
    } catch { return warn(cx); }

    // run() returns null before the commands take effect.
    let tries = 6;
    const verify = (cx) => {
      this.parentTimer = null;
      if (this.closed) return;
      const current = focused();
      if (this.parentTarget()?.pane !== pane) return warn(cx);
      if (current?.space === space.id && current.tab === tab.id && current.pane === pane) {
        if (this.float) this.closeWindow();
        return;
      }
      if (--tries === 0) return warn(cx);
      this.parentTimer = cx.timer.after(100, verify);
    };
    this.parentTimer = cx.timer.after(100, verify);
  }

  /** Pi requires an active detached task. For core terminals, only their own
   *  row proves liveness: the proc-kids snapshot doesn't include them.
   *  @returns {{ address: string | null, reason: string }} */
  killState() {
    const addr = this.address;
    if (!addr || addr === this.root) return { address: null, reason: "No sub-agent terminal to stop" };
    if (addr.startsWith("pi:")) {
      if (this.piStop?.available()) return { address: addr, reason: "" };
      const reason = this.piStop?.pending ? "Waiting for Pi to confirm the stop" : "No active detached task with Pi stop enabled";
      return { address: null, reason };
    }
    if (addr.startsWith("proc:") || addr.startsWith("file:")) {
      return { address: null, reason: "No stop command for this sub-agent" };
    }
    const t = (terminals() ?? []).find((x) => x?.address === addr);
    if (!t) {
      const reason = this.status === "done" ? "Sub-agent already finished" : "Sub-agent terminal not found";
      return { address: null, reason };
    }
    if (t.state !== "live") return { address: null, reason: "Sub-agent terminal is not live" };
    if (typeof this.root !== "string" || !this.root || t.parent !== this.root) {
      return { address: null, reason: "Cannot verify the sub-agent's parent" };
    }
    return { address: addr, reason: "" };
  }

  /** @returns {string | null} the address an armed confirmation belongs to, if it is this agent's */
  killArmedFor() {
    return this.killArmed && this.killArmed === this.address ? this.killArmed : null;
  }

  disarmKill() {
    this.killArmed = null;
    this.killTimer?.cancel?.();
    this.killTimer = null;
  }

  /** @param {string} addr @param {any} cx */
  armKill(addr, cx) {
    this.killArmed = addr;
    this.killTimer?.cancel?.();
    this.killTimer = cx.timer.after(KILL_ARM_MS, (/** @type {any} */ cx) => {
      if (this.killArmed === addr) {
        this.killArmed = null;
        this.killTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  /** Two explicit clicks stop the displayed sub-agent: the first only arms, keyed to its
   *  address so a confirmation can never fire for a different agent. `run` acknowledges
   *  nothing, so the toast says stopping, never stopped. @param {any} cx */
  requestKill(cx) {
    const state = this.killState();
    if (!state.address) {
      this.disarmKill();
      notify({ title: "Cannot stop this sub-agent", body: state.reason, level: "warning", timeout: 4500 });
      cx.notify();
      return;
    }
    if (this.killArmed !== state.address) {
      this.armKill(state.address, cx);
      return;
    }
    this.disarmKill();
    if (state.address.startsWith("pi:")) {
      this.piStop.send(cx);
      return;
    }
    run("terminal.kill", { terminal: state.address });
    notify({ title: `Stopping ${this.name}`, body: state.address, level: "warning", timeout: 4000 });
    cx.notify();
  }

  closeWindow() {
    this.disarmKill();
    if (this.overlay) closeOverlay(this.overlay);
  }

  /** @param {any} cx */
  toggleThinking(cx) {
    this.disarmKill();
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
    this.disarmKill();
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
    if (!underHome(dir) || dir === this.watchingDir) return;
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
    this.piStop?.sync(cx);
    const changed = this.syncLive();
    if (this.status !== "done" || changed || !this.lastRaw) {
      this.refresh(cx);
      return;
    }
    if (this.piStop?.pending) return;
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
          root: this.root,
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

  get roomy() { return unzoom(this.width) >= ROOMY; }

  render() {
    const t = /** @type {Record<string, import("gpui-kit").Color>} */ (theme());
    return v_flex().id("kumi-subagent").size_full().min_h(0)
      .bg(this.float ? floatingBackground(t) : t.background).text_color(t.foreground)
      .when(this.float, (el) => el.border_1().border_color(t.raised))
      .on_size_change(({ width }, cx) => {
        const before = this.roomy;
        this.width = width;
        if (this.roomy !== before) cx.notify();
      })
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
