// Prefer a recognizable prompt or reply. Never fall back to the last
// arbitrary line (often the user's draft, a tool result or a status bar).
const role = /^(?:codex|assistant|claude(?: code)?)\s*$/i;
const prompt = /^(?:\?\s+|(?:Would you like to|Do you want to|Allow (?:this|command))\b)/i;
const stop = /^(?:[›❯>$⎿●•]|[─━]{3}|user$|Worked for |[0-9]+[.)] |[✢✳✻✶✽])/i;
const tool = /^(?:Ran |Explored\b|Edited |Added \d+ files?|Called |(?:Bash|Read|Write|Edit|Update|Search|Grep|Glob|Agent|Task|Tool|WebFetch)\(|.*esc to interrupt)/i;

export function excerpt(text) {
  const clean = text?.replace(/\s+/g, " ").trim() || "";
  return clean.length <= 160 ? clean : clean.slice(0, 159).trimEnd() + "…";
}

export function screenMessage(screen, blocked) {
  const lines = screen.trimEnd().split(/\r?\n/).slice(-100).map(line => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (/^user$/i.test(line)) return "";
    const question = blocked && prompt.test(line);
    if (!question && !role.test(line) && !/^[●•]\s/.test(line)) continue;
    const start = role.test(line) ? "" : line.replace(/^[●•?]\s+/, "");
    if (tool.test(start)) continue;
    const words = [start];
    for (const next of lines.slice(i + 1)) {
      if (!next && question) continue;
      if (question && next.startsWith("$ ")) { words.push(next); break; }
      if (!next || stop.test(next) || role.test(next) || prompt.test(next)) break;
      words.push(next);
    }
    const result = excerpt(words.join(" "));
    if (result) return result;
  }
  return "";
}

// kumi: the end of a screen as it stands, for the preview: no blank lines at its ends, one at most
// between two others.
const LINES = 24;
export function screenLines(screen) {
  const lines = screen.trimEnd().split(/\r?\n/).map(line => line.trimEnd());
  const kept = lines.filter((line, i) => line || lines[i - 1]).slice(-LINES);
  return kept[0] === "" ? kept.slice(1) : kept;
}

// The view issues one read after arrow movement settles. An old answer must
// never appear under a different selection or after Hide Names is enabled.
// kumi: `a` is an agent, or `{ address }` for a plain terminal, whose screen shows alone.
export class Preview {
  update(a, cx, read) {
    const key = a && JSON.stringify([a.address, a.status, a.since, a.seq, a.report?.msg]);
    if (this.key === key) return;
    this.key = key;
    this.text = excerpt(a?.report?.msg);
    this.lines = [];
    const turn = this.turn = (this.turn || 0) + 1;
    this.loading = Boolean(a);
    if (!this.loading) return;
    cx.spawn(async cx => {
      await cx.sleep(100);
      if (turn !== this.turn) return;
      let screen = "";
      try {
        screen = await read(a.address);
      } catch {} // No screen, e.g. a machine went away.
      if (turn !== this.turn) return;
      if (!this.text && a.status) this.text = screenMessage(screen, a.status === "blocked");
      this.lines = screenLines(screen);
      this.loading = false;
      cx.notify();
    });
  }
}
