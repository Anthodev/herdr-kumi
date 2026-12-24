// The four formats of a note's text field, and Enter in a list. Each takes the text and the
// selection and answers an edit, or null: put `text` between `from` and `to`, then select `start` to
// `end`. Pure: tests/notes-format.test.mjs runs it.
import { LIST, linesOf, nextLead } from "./markdown.js";

/** @typedef {{ start: number, end: number }} Range */
/** @typedef {{ from: number, to: number, text: string, start: number, end: number }} Edit */

const lineStart = (/** @type {string} */ text, /** @type {number} */ at) => text.lastIndexOf("\n", at - 1) + 1;
const lineEnd = (/** @type {string} */ text, /** @type {number} */ at) => {
  const end = text.indexOf("\n", at);
  return end < 0 ? text.length : end;
};
/** @returns {Edit} */
const edit = (/** @type {number} */ from, /** @type {number} */ to, /** @type {string} */ text, start = from + text.length, end = start) => ({ from, to, text, start, end });
const within = (/** @type {number} */ low, /** @type {number} */ x, /** @type {number} */ high) => Math.max(low, Math.min(high, x));

/** The marked run (`**…**`, `` `…` ``) around a selection held in one line. @param {string} text @param {Range} sel @param {string} mark */
function runAround(text, { start: from, end: to }, mark) {
  const start = lineStart(text, from), line = text.slice(start, lineEnd(text, from));
  for (const m of line.matchAll(mark === "`" ? /`([^`]*)`/g : /\*\*(.*?)\*\*/g)) {
    const a = start + m.index, b = a + m[0].length, inside = from !== to || (a < from && from < b);
    if (a <= from && to <= b && inside) return { a, b, inner: m[1] };
  }
  return null;
}

/** The fence around an offset: its first and last lines, and what they hold. @param {string} text @param {number} at */
function fenceAround(text, at) {
  const lines = linesOf(text);
  let open = -1;
  for (let i = 0; i < lines.length; i++) {
    const { mark, at: start, text: line } = lines[i];
    if (mark && open < 0) { open = i; continue; }
    if (open < 0 || !(mark || i === lines.length - 1)) continue;
    const to = start + line.length, end = mark ? i : i + 1;
    if (at >= lines[open].at && at <= to) return { from: lines[open].at, to, inner: lines.slice(open + 1, end).map(l => l.text).join("\n") };
    open = -1;
  }
  return null;
}

/** @param {string} text @param {Range} sel @param {string} mark @returns {Edit} */
function inline(text, sel, mark) {
  const n = mark.length, run = runAround(text, sel, mark);
  let { start: from, end: to } = sel;
  if (run) {
    const last = run.a + run.inner.length;
    return edit(run.a, run.b, run.inner, within(run.a, from - n, last), within(run.a, to - n, last));
  }
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  const chosen = text.slice(from, to);
  if (!chosen.includes("\n")) return edit(from, to, mark + chosen + mark, from + n, to + n);
  const marked = chosen.split("\n").map(line => {
    const lead = LIST.exec(line)?.[0] ?? "", rest = line.slice(lead.length);
    return rest.trim() ? lead + mark + rest + mark : line;
  }).join("\n");
  return edit(from, to, marked, from, from + marked.length);
}

/** In a line, a code span; over several, a fence. @param {string} text @param {Range} sel @returns {Edit} */
function code(text, sel) {
  const { start: from, end: to } = sel, fence = fenceAround(text, from);
  if (fence) return edit(fence.from, fence.to, fence.inner, fence.from, fence.from + fence.inner.length);
  if (!text.slice(from, to).includes("\n")) return inline(text, sel, "`");
  const a = lineStart(text, from), b = lineEnd(text, text[to - 1] === "\n" ? to - 1 : to), inner = text.slice(a, b);
  return edit(a, b, `\`\`\`\n${inner}\n\`\`\``, a + 4, a + 4 + inner.length);
}

/** @param {string} text @param {Range} sel @param {boolean} task @returns {Edit} */
function list(text, { start: from, end: to }, task) {
  const a = lineStart(text, from), b = lineEnd(text, to > from && text[to - 1] === "\n" ? to - 1 : to);
  const lines = text.slice(a, b).split("\n"), several = lines.length > 1;
  const isOne = (/** @type {string} */ line) => { const m = LIST.exec(line); return m !== null && Boolean(m[3]) === task; };
  const already = lines.filter(l => !several || l.trim()).every(isOne);
  const lead = task ? "- [ ] " : "- ", next = lines.map(line => {
    if (several && !line.trim()) return line;
    const m = LIST.exec(line), indent = m?.[1] ?? "", rest = line.slice(m?.[0].length ?? 0);
    return already ? indent + rest : indent + lead + rest;
  }).join("\n");
  if (several) return edit(a, b, next, a, a + next.length);
  const shift = next.length - (b - a), moved = (/** @type {number} */ x) => within(a, x + shift, a + next.length);
  return edit(a, b, next, moved(from), moved(to));
}

/** @type {Record<string, (text: string, sel: Range) => Edit>} */
export const FORMATS = {
  bold: (text, sel) => inline(text, sel, "**"),
  code,
  list: (text, sel) => list(text, sel, false),
  tasks: (text, sel) => list(text, sel, true),
};

/** Which formats the cursor is in. @param {string} text @param {Range} sel @returns {Record<string, boolean>} */
export function formatsAt(text, sel) {
  const fence = fenceAround(text, sel.start) !== null;
  const item = LIST.exec(text.slice(lineStart(text, sel.start), lineEnd(text, sel.start)));
  return {
    bold: !fence && runAround(text, sel, "**") !== null,
    code: fence || runAround(text, sel, "`") !== null,
    list: !fence && item !== null && !item[3],
    tasks: !fence && Boolean(item?.[3]),
  };
}

/** Enter: the next item of a list, out of it from an empty one, else a new line. @param {string} text @param {Range} sel @returns {Edit} */
export function enter(text, { start: from, end: to }) {
  const start = lineStart(text, from), line = text.slice(start, lineEnd(text, from)), m = LIST.exec(line);
  if (!m || from < start + m[0].length || fenceAround(text, from)) return edit(from, to, "\n");
  if (!line.slice(m[0].length).trim()) return edit(start, start + line.length, "");
  return edit(from, to, `\n${nextLead(m)}`);
}
