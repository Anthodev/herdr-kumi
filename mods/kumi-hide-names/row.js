// kumi: what the left part of the status bar shows for its width, and whom its plate goes to.
// Pure: no Herdr imports.

// Rough widths of a character, for its font size: upper-case labels in the interface's font, and
// the terminal's font. Over rather than under, so that nothing is clipped.
const CAPS = 0.74, SPACE = 0.32, MONO = 0.64;

function plateWords(needs) {
  if (!needs) return "All clear";
  return needs === 1 ? "1 needs you" : `${needs} need you`;
}

/** The agent that has needed you longest, after the one in front when several do. */
export function longestWaiting(agents, front) {
  const waiting = agents.filter(a => a.status === "blocked").sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
  return waiting[(waiting.findIndex(a => a.address === front) + 1) % waiting.length] ?? null;
}

/**
 * What shows in `width` px. In this order, what is said elsewhere too gives way: the word
 * "commands", this computer's name (its icon stays), a long branch's end, the number of agents, the
 * branch, then the plate's words ("2 need you" becomes "2"). The palette's key stays: it is a button.
 */
export function fitRow(width, { s, needs, key, branch, machine, remote }) {
  const caps = text => [...text].reduce((sum, c) => sum + (c === " " ? SPACE : CAPS), 0) * s.label;
  const pad = 2 * (s.compact ? 8 : 9) + 2;
  const words = plateWords(needs);
  const plate = 74 + (needs ? 0 : 6);
  const all = { words, commands: true, machine: true, key: Boolean(key), count: true, branch: Boolean(branch) };
  const need = show => plate + caps(show.words)
    + (show.count ? pad + caps("Agents") + 24 : 0)
    + pad + 13 + (show.machine ? 6 + Math.min(110, caps(machine)) : 0)
    + (show.branch ? 31 + Math.min(72, branch.length * MONO * s.mono) : 0)
    + (show.key || show.commands ? pad : 0) + (show.key ? key.length * MONO * s.mono : 0) + (show.commands ? 7 + caps("Commands") : 0);
  /** @type {Partial<typeof all>[]} */
  const steps = [{ commands: false }, ...(remote ? [] : [{ machine: false }]), { count: false }, { machine: false }, { branch: false },
    ...(needs ? [{ words: String(needs) }] : []), { key: false }];
  // Without a key the word is all there is to click.
  if (!key) steps.push(steps.shift());
  let show = all;
  for (const step of steps) {
    if (need(show) <= (width || Infinity)) break;
    show = { ...show, ...step };
  }
  return show;
}
