// The Pi extension owns the mailbox. A snapshot only advertises where to look;
// never derive a writable path from a transcript, pid or unvalidated session id.
// Herdr exposes "crypto" but cannot resolve "node:crypto".
// pi-lens-ignore: enforce-node-protocol-js
import { createHash, randomBytes } from "crypto";
import { home, notify, readTextFile, terminals, writeTextFile } from "herdr";
import { liveKid } from "./resolve.js";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const TOKEN = /^[a-f0-9]{32}$/;

function parse(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}

async function readSlot(path) {
  const raw = await readTextFile(path);
  if (!raw || raw.length > 256) return null;
  const slot = parse(raw);
  if (typeof slot?.nonce !== "string" || !TOKEN.test(slot.nonce) || slot.address !== undefined) return null;
  return { ...slot, raw };
}

function live(view) {
  const kid = liveKid(view.address);
  return kid?.root === view.root && kid.tool === "pi" && kid.state === "live" &&
    kid.output === view.output && (kid.status === "idle" || kid.status === "working") &&
    terminals().some((t) => t.address === view.root && t.state === "live");
}

async function targetFor(view) {
  const { address, root, output } = view;
  if (typeof root !== "string" || !ID.test(root) || !live(view)) return null;
  const dir = `${home()}/.cache/herdr-roundup/context/pi`;
  const raw = await readTextFile(`${dir}/${root}.json`);
  if (!raw) return null;
  const snapshot = parse(raw);
  const session = snapshot?.session;
  if (snapshot?.v !== 1 || snapshot.terminal !== root || typeof session !== "string" || !ID.test(session) ||
      !Array.isArray(snapshot.subagents)) return null;
  const matches = snapshot.subagents.filter((k) => address === `pi:${root}:${k?.id}`);
  const kid = matches[0];
  if (matches.length !== 1 || typeof kid.id !== "string" || !ID.test(kid.id) || !kid.stop || kid.parent ||
      (kid.status !== "working" && kid.status !== "idle") || kid.output !== output ||
      !output?.endsWith(`/${session}/tasks/${kid.id}.output`)) return null;
  const { channel, startedAt } = kid.stop;
  if (typeof channel !== "string" || !TOKEN.test(channel) || !Number.isSafeInteger(startedAt)) return null;
  const path = `${dir}/.stop-${channel}/request`;
  const slot = await readSlot(path);
  if (!slot) return null;
  return { path, expected: slot.raw, nonce: slot.nonce, session, address, startedAt };
}

export class PiStop {
  constructor(view) {
    this.view = view;
    this.output = view.output;
    this.target = null;
    this.pending = null;
    this.reading = false;
  }

  available() {
    return this.target && this.target.address === this.view.address &&
      this.output === this.view.output && live(this.view);
  }

  // Reuse the transcript tick, including after the row disappears while stop settles.
  sync(cx) {
    if (this.reading || this.view.closed) return;
    const pending = this.pending;
    if (pending && !pending.reply) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try {
        if (pending) {
          const slot = await readSlot(pending.path);
          if (slot?.reply === pending.reply) this.finish(pending, slot.result, cx);
          return;
        }
        const target = await targetFor(this.view).catch(() => null);
        if (this.pending || this.view.closed || JSON.stringify(this.target) === JSON.stringify(target)) return;
        this.target = target;
        this.view.disarmKill();
        cx.notify();
      } catch {
        if (pending) this.finish(pending, "unconfirmed", cx);
      } finally { this.reading = false; }
    });
  }

  send(cx) {
    const target = this.target;
    this.target = null;
    this.pending = target;
    const at = Date.now();
    this.timer = cx.timer.after(8500, (cx) => this.finish(target, "unconfirmed", cx));
    cx.spawn(async (cx) => {
      try {
        const current = await targetFor(this.view);
        if (this.pending !== target || this.view.closed) return;
        if (JSON.stringify(current) !== JSON.stringify(target) || !live(this.view) || Date.now() - at > 4000) {
          this.finish(target, "rejected", cx);
          return;
        }
        const { path, expected, nonce, session, address, startedAt } = target;
        const requestId = randomBytes(16).toString("hex");
        const raw = JSON.stringify({ nonce, requestId, session, address, startedAt, at });
        const reply = createHash("sha256").update(raw).digest("hex");
        await writeTextFile(path, raw, expected);
        target.reply = reply;
      } catch { this.finish(target, "rejected", cx); }
    });
    cx.notify();
  }

  finish(target, result, cx) {
    if (this.pending !== target || this.view.closed) return;
    this.close();
    const settled = result === "settled";
    let title = "Pi stop not confirmed";
    if (settled) title = "Pi sub-agent stopped";
    if (result === "rejected") title = "Pi stop unavailable or refused";
    notify({ title, body: target.address, level: settled ? "success" : "warning", timeout: 4500 });
    cx.notify();
  }

  close() {
    this.timer?.cancel?.();
    this.pending = null;
  }
}
