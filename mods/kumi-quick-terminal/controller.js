// The quick terminal's state machine, kept apart from the view so node --test can drive it
// with a fake Herdr (tests/quick-terminal.test.mjs). main.js wires the real host functions.
//
// One local shell per (space id, tab id). Only a new shell takes the focused pane's cwd.
// Parking removes the starter pane, not the process; a dialog attaches by exact terminal
// address and hiding it closes only that exact overlay. The owner ledger outlives the
// layout copy, but overlay ids and queued presses do not.
//
// A starter pane can publish its address before terminals() lists it. Keep the starter
// through both the asynchronous park and snapshot gaps. terminalRows() only describes
// views; it cannot tell a parked shell from an exited one.

const MOD = "kumi-quick-terminal";
const POLL_MS = 100;
const CREATE_TRIES = 100;
const PARK_TRIES = 100;
const SETTLE_MS = 50;
const SETTLE_TRIES = 10;

function terminalAt(host, address) {
  return host.terminals().find((t) => t.address === address);
}

/** "dead" includes an address now occupied by a different process. */
function terminalState(terminal, created = null) {
  if (!terminal) return null;
  if (terminal.state === "finished") return "dead";
  if (created !== null) {
    if (!Number.isSafeInteger(terminal.created_ms)) return null;
    if (terminal.created_ms !== created) return "dead";
  }
  if (terminal.state === "live") return "live";
  if (terminal.exit_code != null || terminal.finished_ms != null) return "dead";
  return null;
}

// This is an exact read against the app's local core, not a refresh of its UI
// inventory. Never let hc interpret a name, a flag or a remote address.
export async function lookupLocalTerminal(exec, address) {
  if (typeof address !== "string" || address !== address.trim()) return null;
  if (!/^t[1-9][0-9bcdfghjkmnpqrstvwxyz]{0,6}$/.test(address)) return null;
  try {
    const reply = await exec("hc", ["get", address, "--json"], { on: null, timeout: 2000 });
    if (reply.code === 3 && JSON.parse(reply.stderr)?.error?.kind === "not_found") return "missing";
    if (reply.code !== 0) return null;
    const terminal = JSON.parse(reply.stdout);
    if (terminal?.address !== address || !Number.isSafeInteger(terminal.created_ms)) return null;
    if (terminal.state === "live" || terminal.state === "finished") return terminal;
  } catch {
    // A missing executable, timeout, malformed reply or failed connection is
    // unknown. None authorizes launching a replacement.
  }
  return null;
}

/** Whether the core still holds a live terminal at `address`. */
export function liveTerminal(host, address) {
  return terminalState(terminalAt(host, address)) === "live";
}

/**
 * The dialog's frame: a square EVA column whose border and background (`frame`, read from
 * theme() and sizes() by the caller) surround the header block and the native terminal.
 * @param {{ background: string, border: string, head: number }} frame
 * @param {string} address
 */
export function dialogLayout(frame, address) {
  return {
    id: MOD,
    type: "column",
    background: frame.background,
    radius: 0,
    border: { width: 1, color: frame.border },
    gap: 0,
    resizable: false,
    children: [
      { type: "block", size: { px: frame.head }, content: { mod: MOD, props: { part: "head" } } },
      { type: "block", content: { terminal: address } },
    ],
  };
}

/** Polls `seen` until it returns a value or the tries run out; the last reading wins either way. */
async function waitFor(host, seen, tries, ms) {
  for (let i = 0; i < tries; i++) {
    const value = seen();
    if (value) return value;
    await host.sleep(ms);
  }
  return seen();
}

function sameTab(a, b) {
  return Boolean(a && b && a.space === b.space && a.tab === b.tab);
}

function activeTab(spaces) {
  const space = spaces.find((s) => s.active);
  const tab = space?.tabs.find((t) => t.active);
  if (!tab) return null;
  return { space: space.id, tab: tab.id, machine: space.machine, folder: space.folder };
}

function localTabExists(spaces, owner) {
  return spaces.some((space) => space.id === owner.space && !space.machine &&
    space.tabs.some((tab) => tab.id === owner.tab));
}

/** The saved ledger contains only addresses created by this mod, never discovered parked shells. */
function loadOwners(saved) {
  if (!Array.isArray(saved)) return [];
  return saved.filter((entry) => entry && typeof entry.space === "string" && typeof entry.tab === "string" &&
    (typeof entry.name === "string" || typeof entry.address === "string"));
}

class QuickTerminal {
  constructor(host) {
    this.host = host;
    this.overlay = null;
    this.counter = 0;
    this.chain = Promise.resolve();
    this.disposed = false;
  }

  snapshot() {
    const owner = this.owner(activeTab(this.host.spaces()));
    return { terminal: owner?.address ?? null, overlay: this.overlay?.id ?? null };
  }

  owner(origin) {
    return loadOwners(this.host.load()).find((entry) => sameTab(entry, origin));
  }

  remember(origin, shell) {
    const owners = loadOwners(this.host.load()).filter((entry) => !sameTab(entry, origin));
    if (shell) owners.push({ space: origin.space, tab: origin.tab, ...shell });
    this.host.save(owners);
  }

  enqueue(work) {
    const next = this.chain.then(() => {
      if (!this.disposed) return work();
    }).catch(() => {
      if (!this.disposed) this.warn("Something went wrong — try Alt+Shift+T again.", "error");
    });
    this.chain = next;
    return next;
  }

  /** Capture the active tab and its cwd when the key is received, not after prior work settles. */
  toggle() {
    const origin = activeTab(this.host.spaces());
    if (origin && !origin.machine) this.capturePane(origin);
    return this.enqueue(() => this.step(origin));
  }

  capturePane(origin) {
    const focus = this.host.focused();
    // Overlay focus can leave every model pane unfocused. Retain the origin pane
    // of our dialog and read its current cwd, never the dialog terminal's cwd.
    const panes = this.host.panes().filter((p) => p.tab === origin.tab);
    const previous = sameTab(this.overlay?.owner, origin) ? this.overlay.pane : null;
    let pane = focus?.pane && sameTab(focus, origin) ? focus : null;
    pane ??= panes.find((p) => p.focused) ?? panes.find((p) => p.pane === previous);
    if (!pane && panes.length === 1) pane = panes[0];
    origin.pane = pane?.pane ?? null;
    if (pane?.cwd) origin.folder = pane.cwd;
  }

  warn(body, level = "warning") {
    this.host.notify({ title: "Quick terminal", body, level });
  }

  needsRefresh() {
    const spaces = this.host.spaces();
    if (!this.host.ready()) return false;
    return (this.overlay && !sameTab(this.overlay.owner, activeTab(spaces))) ||
      loadOwners(this.host.load()).some((owner) => !localTabExists(spaces, owner));
  }

  refresh() {
    return this.enqueue(() => this.prune());
  }

  prune() {
    if (!this.host.ready()) return;
    const spaces = this.host.spaces();
    if (this.overlay && !sameTab(this.overlay.owner, activeTab(spaces))) this.closeDialog();
    // Closing a tab only releases ownership. A detached shell may be busy and
    // remains recoverable from Herdr; even an unfinished starter is not killed.
    const owners = loadOwners(this.host.load());
    const kept = owners.filter((owner) => localTabExists(spaces, owner));
    if (owners.length !== kept.length) this.host.save(kept);
  }

  async step(origin) {
    this.prune();
    if (!origin) {
      this.warn("It needs a focused local pane.");
      return;
    }
    if (origin.machine) {
      this.warn(`It opens in a local space only — this pane is on ${origin.machine}.`);
      return;
    }
    if (!this.hasOrigin(origin)) return;
    let shell = this.owner(origin);
    if (shell?.address && !shell.name) {
      if (await this.reconcile(shell)) return;
      if (!this.hasOrigin(origin)) {
        if (!this.disposed) this.prune();
        return;
      }
      shell = this.owner(origin);
    }
    if (!shell) shell = this.start(origin);
    if (shell.name) shell = await this.finishStart(origin, shell);
    if (this.disposed) return;
    this.prune();
    if (shell && this.host.ready() && sameTab(origin, activeTab(this.host.spaces()))) {
      this.openDialog(shell, origin.pane);
    }
  }

  hasOrigin(origin) {
    return !this.disposed && this.host.ready() && localTabExists(this.host.spaces(), origin);
  }

  // Returns true for a press that hid a dialog. A brief snapshot gap is not an exit,
  // and a just-opened view may not have published rows yet.
  async reconcile(shell) {
    const address = shell.address;
    const overlay = this.overlay;
    const shown = sameTab(overlay?.owner, shell);
    let state;
    const settled = await waitFor(this.host, () => {
      state = terminalState(terminalAt(this.host, address), shell.created);
      if (state === "live" && shown && this.host.terminalRows(address, 0, 0) === null) return null;
      return state;
    }, SETTLE_TRIES, SETTLE_MS);
    if (!this.hasOrigin(shell)) return true;
    if (state === null) {
      const probe = await this.host.lookupTerminal(address);
      if (!this.hasOrigin(shell)) return true;
      state = probe === "missing" ? "dead" : terminalState(probe, shell.created);
    }
    const visible = shown && (settled === "live" || this.host.terminalRows(address, 0, 0) !== null);
    if (shown) this.closeDialog();
    if (state === "dead") this.remember(shell, null);
    if (state === null) this.warn("Herdr could not verify this shell. Retry after the core reconnects.");
    return state === null || (state === "live" && visible);
  }

  closeDialog() {
    const overlay = this.overlay;
    this.overlay = null;
    if (overlay) this.host.closeOverlay(overlay.id);
  }

  openDialog(shell, pane) {
    this.closeDialog();
    const id = this.host.openOverlay({
      kind: "dialog",
      modal: true,
      width: 0.7,
      height: 0.7,
      frame: "none",
      layout: dialogLayout(this.host.frame(), shell.address),
    });
    this.overlay = { id, owner: shell, pane };
  }

  dispose() {
    this.disposed = true;
    this.closeDialog();
  }

  // A starter name no tab in this space carries: tab.new has no return value.
  starterName(spaceId) {
    let name = "";
    do {
      this.counter += 1;
      name = `quick-terminal-${this.counter}-${Math.random().toString(36).slice(2, 7)}`;
    } while (this.host.spaces().some((s) => s.id === spaceId && s.tabs.some((t) => t.name === name)));
    return name;
  }

  start(origin) {
    const name = this.starterName(origin.space);
    const args = { name, space: origin.space, focus: false };
    if (origin.folder) args.folder = origin.folder;
    // Save before dispatch, so a layout switch can still recover the starter.
    this.remember(origin, { name });
    this.host.run("tab.new", args);
    return this.owner(origin);
  }

  starterTab(spaceId, name) {
    const space = this.host.spaces().find((s) => s.id === spaceId);
    return space?.tabs.find((t) => t.named && t.name === name);
  }

  starter(spaceId, name) {
    const tab = this.starterTab(spaceId, name);
    if (!tab) return null;
    const pane = this.host.panes().find((p) => p.tab === tab.id && p.terminal);
    if (!pane) return null;
    return { starterTab: tab.id, starterPane: pane.pane, address: pane.terminal };
  }

  parkedShell(shell, terminal = terminalAt(this.host, shell.address)) {
    const state = terminalState(terminal, shell.created);
    if (state !== "live") return state;
    if (this.host.panes().some((p) => p.terminal === shell.address)) return null;
    return { address: shell.address, created: terminal.created_ms ?? null };
  }

  canRetryPark(shell) {
    return shell.retry &&
      terminalState(terminalAt(this.host, shell.address), shell.created) === "live" &&
      this.host.panes().some((p) => p.tab === shell.starterTab && p.terminal === shell.address);
  }

  async awaitStarter(origin, shell) {
    const seen = () => this.starter(origin.space, shell.name);
    const started = shell.timedOut ? seen() : await waitFor(this.host, seen, CREATE_TRIES, POLL_MS);
    if (!this.hasOrigin(origin)) return null;
    const latest = this.owner(origin);
    if (!latest || latest.name !== shell.name) return null;
    if (latest.address) return latest;
    if (!started) {
      // run("tab.new") does not report its outcome. No inventory snapshot
      // proves this request failed, so preserve the unique name across presses.
      if (!latest.timedOut) this.remember(origin, { ...latest, timedOut: true });
      this.warn(`Still waiting for ${shell.name}. Retry to check it, or use a new tab if it never appears.`);
      return null;
    }
    const created = terminalAt(this.host, started.address)?.created_ms ?? null;
    const parking = { ...shell, ...started, created };
    this.remember(origin, parking);
    this.host.run("terminal.park", { terminal: parking.address });
    return parking;
  }

  async verifyPark(shell) {
    const probe = await this.host.lookupTerminal(shell.address);
    if (probe === "missing" || terminalState(probe, shell.created) === "dead") return "dead";
    // A live core record is not by itself proof that terminal.park landed.
    // Park disables keep, and the original pane must have been removed.
    if (probe?.keep !== false) return null;
    const sameLaunch = shell.starterPane && probe.labels?.["herdr.launch"] === shell.starterPane;
    if (shell.created == null && !sameLaunch) return null;
    return this.parkedShell(shell, probe);
  }

  async finishStart(origin, shell) {
    if (!shell.address) {
      shell = await this.awaitStarter(origin, shell);
      if (!shell || this.disposed) return null;
    } else if (this.canRetryPark(shell)) {
      // A prior full timeout can retry only the same starter address. A layout
      // remount before that timeout just waits on the original park.
      shell = { ...shell, retry: false };
      this.remember(origin, shell);
      this.host.run("terminal.park", { terminal: shell.address });
    }
    let settled = await waitFor(this.host, () => this.parkedShell(shell), PARK_TRIES, POLL_MS);
    if (!this.hasOrigin(origin)) return null;
    if (!settled) {
      settled = await this.verifyPark(shell);
      if (!this.hasOrigin(origin)) return null;
    }
    if (settled && settled !== "dead") {
      this.remember(origin, settled);
      return this.owner(origin);
    }
    if (settled === "dead") this.remember(origin, null);
    else if (!shell.retry) this.remember(origin, { ...shell, retry: true });
    this.warn(settled === "dead" ? "The new shell exited right away — try Alt+Shift+T again." :
      "The shell could not be parked yet — try Alt+Shift+T again.");
    return null;
  }
}

/** The controller for one layout copy; the host supplies Herdr functions and its owner store. */
export function createQuickTerminal(host) {
  return new QuickTerminal(host);
}
