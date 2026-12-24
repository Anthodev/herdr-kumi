// A note's Markdown: its steps (`- [ ] …`), which the panel draws as rows of their own, and what
// stands between them, which Herdr renders. Every function takes the text and gives back a new one;
// offsets are UTF-16, as a text field's. Pure: tests/notes-markdown.test.mjs runs it.

/** @typedef {{ text: string, at: number, mark: boolean, fenced: boolean }} Line */
/** `at`: where its line starts; `from`, `to`: its text's own. @typedef {{ at: number, from: number, to: number, lead: string, indent: number, done: boolean, text: string }} Step */

/** What starts a list's item: indent, marker, box. */
export const LIST = /^(\s*)([-*+]|\d+[.)]) (\[[ xX]\](?: |$))?/;
const FENCE = /^\s*(```|~~~)/;

/** Lines with their offsets, and whether each is inside a fence (its marks included). @param {string} body @returns {Line[]} */
export function linesOf(body) {
  let at = 0, open = "";
  return body.split("\n").map(text => {
    const found = FENCE.exec(text)?.[1] ?? "", mark = found !== "" && (open === "" || open === found);
    const line = { text, at, mark, fenced: open !== "" || mark };
    if (mark) open = open === "" ? found : "";
    at += text.length + 1;
    return line;
  });
}

/** @param {Line} line @returns {Step | null} */
function stepOf({ text, at, fenced }) {
  const lead = fenced ? null : LIST.exec(text);
  if (!lead?.[3]) return null;
  return { at, from: at + lead[0].length, to: at + text.length, lead: lead[0], indent: lead[1].length, done: /x/i.test(lead[3]), text: text.slice(lead[0].length) };
}

/** @param {string} body */
export const stepsOf = body => linesOf(body).map(stepOf).filter(s => s !== null);

/** "1/3", or "" without a step. @param {string} body */
export function stepCount(body) {
  if (!body.includes("[")) return "";
  const all = stepsOf(body);
  return all.length ? `${all.filter(s => s.done).length}/${all.length}` : "";
}

/**
 * The note in the order it is drawn: its steps, and the Markdown between them.
 * @param {string} body
 * @returns {({ kind: "step", step: Step } | { kind: "text", from: number, to: number, text: string })[]}
 */
export function blocksOf(body) {
  /** @type {ReturnType<typeof blocksOf>} */ const out = [];
  /** @type {Line[]} */ let run = [];
  const flush = () => {
    while (run.length && !run[0].text.trim()) run.shift();
    while (run.length && !run.at(-1).text.trim()) run.pop();
    const last = run.at(-1);
    if (last) out.push({ kind: "text", from: run[0].at, to: last.at + last.text.length, text: outdent(run.map(l => l.text)) });
    run = [];
  };
  for (const line of linesOf(body)) {
    const step = stepOf(line);
    if (step) { flush(); out.push({ kind: "step", step }); } else run.push(line);
  }
  flush();
  return out;
}

/** What stands under a step is often indented like it: on its own, four spaces would make it code. @param {string[]} lines */
function outdent(lines) {
  const by = Math.min(...lines.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  return lines.map(l => l.slice(by)).join("\n");
}

/** An image becomes a link to it: nothing here may be fetched, whatever Herdr does with an image. A mark no one sees parts every `!` from its `[`, code included: which of them make an image takes a whole Markdown parser to tell. @param {string} text */
export const withoutImages = text => text.replaceAll("![", "!\u200b[");

/** A step's text as Markdown of one line: what would start a title, a quote or a list there stays text. @param {string} text */
export const oneLine = text => withoutImages(text.replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+*](?=\s)|\||```|~~~|={2,}|-{2,})/, "$1\\$2").replace(/^(\s*\d+)([.)]\s)/, "$1\\$2"));

/* ---------- changes ---------- */

/** @param {string} body @param {number} at */
export const stepAt = (body, at) => stepsOf(body).find(s => s.at === at) ?? null;

/** @param {string} body @param {number} at */
export function tickStep(body, at) {
  const step = stepAt(body, at);
  if (!step) return body;
  const box = at + step.lead.lastIndexOf("[") + 1;
  return `${body.slice(0, box)}${step.done ? " " : "x"}${body.slice(box + 1)}`;
}

/** @param {string} body @param {number} at @param {string} text */
export function writeStep(body, at, text) {
  const step = stepAt(body, at);
  if (!step) return body;
  return `${body.slice(0, at)}${step.lead.trimEnd()} ${text.replace(/\n/g, " ")}${body.slice(step.to)}`;
}

/** What starts the item after one LIST matched. @param {RegExpExecArray} lead */
export function nextLead(lead) {
  const number = /^(\d+)(.)$/.exec(lead[2]), marker = number ? `${Number(number[1]) + 1}${number[2]}` : lead[2];
  return `${lead[1]}${marker} ${lead[3] ? "[ ] " : ""}`;
}

/** A new empty step under the one at `after`, or at the end of the note; `at`: its line. @param {string} body @param {number | null} after */
export function addStep(body, after) {
  const step = after === null ? null : stepAt(body, after);
  if (!step) {
    const start = body.trim() ? `${body.trimEnd()}\n\n` : "";
    return { body: `${start}- [ ] `, at: start.length };
  }
  const lead = nextLead(/** @type {RegExpExecArray} */ (LIST.exec(step.lead)));
  return { body: `${body.slice(0, step.to)}\n${lead}${body.slice(step.to)}`, at: step.to + 1 };
}

/**
 * The note without the step at `at` when nothing is written in it; `moved`: where an offset of the old one went.
 * @param {string} body @param {number} at @returns {{ body: string, moved: (x: number) => number }}
 */
export function withoutEmpty(body, at) {
  const step = stepAt(body, at);
  if (!step || step.text.trim()) return { body, moved: x => x };
  const start = Math.max(0, at - 1), cut = step.to + (at === 0 ? 1 : 0);
  const next = body.slice(0, start) + body.slice(cut);
  return { body: step.to === body.length ? next.trimEnd() : next, moved: x => (x > at ? x - (cut - start) : x) };
}
