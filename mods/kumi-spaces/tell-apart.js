// kumi: what tells apart prompts that open alike, for the agents' titles (session-titles.js): several
// started from one template would otherwise all bear its first sentence. Pure, so
// tests/tell-apart.test.mjs runs it.

/** Fewer words in common are a coincidence ("Fix the…"), not a template. */
const ALIKE = 3;

/** @typedef {{ word: string, at: number }} Word */
/** @param {string} text @returns {Word[]} */
const wordsOf = text => [...text.matchAll(/\S+/g)].map(m => ({ word: m[0], at: m.index }));

/** How many words two prompts share from their start. @param {Word[]} a @param {Word[]} b */
function shared(a, b) {
  const most = Math.min(a.length, b.length);
  let n = 0;
  while (n < most && a[n].word === b[n].word) n++;
  return n;
}

/**
 * Where a prompt leaves the others it opens like, in words; 0 when it opens like none, or when another
 * holds all of it. One that only goes on where another stops doesn't differ from it: what is left ("in
 * Safari") would say less than the whole.
 * @param {Word[]} own @param {Word[][]} others
 */
function leaves(own, others) {
  const common = others.map(other => ({ n: shared(own, other), length: other.length })).filter(x => x.n >= ALIKE);
  if (common.some(x => x.n === own.length)) return 0;
  return Math.max(0, ...common.filter(x => x.n < x.length).map(x => x.n));
}

/** A separator is one only before a space: "./src", ".env" and "-v" keep theirs. */
const SEPARATOR = /^(?:[:;,.–—-]+\s+)+/;
/** What is left of a prompt says too little under this many characters ("3"): the last shared words come with it. */
const SHORT = 8;

/** A prompt from its word `from`, or from a little before. @param {string} text @param {Word[]} words @param {number} from */
function partOf(text, words, from) {
  const rest = text.slice(words[from].at), line = rest.replace(SEPARATOR, "").split("\n")[0].trim();
  let start = from, size = line.length;
  while (start > 0 && size < SHORT) size += words[--start].word.length + 1;
  return `${words.slice(start, from).map(x => `${x.word} `).join("")}${rest}`.replace(SEPARATOR, "");
}

/** A title with its first letter in upper case, unless its first word is a path, a file or a name of its own ("feature-a"). @param {string} title */
export function capitalized(title) {
  const first = title.split(/\s/)[0].replace(/[.,;:!?…]+$/, "");
  return /[/._\d-]/.test(first) ? title : title.replace(/^\p{Ll}/u, c => c.toUpperCase());
}

/**
 * The part of each prompt that differs from the ones it opens like, line breaks kept; a prompt that has
 * none is left out.
 * @param {Record<string, string>} prompts by key @returns {Record<string, string>}
 */
export function tellApart(prompts) {
  const all = Object.entries(prompts).map(([key, text]) => ({ key, text, words: wordsOf(text) }));
  /** @type {Record<string, string>} */
  const out = {};
  for (const { key, text, words } of all) {
    const from = leaves(words, all.filter(x => x.key !== key).map(x => x.words));
    if (from > 0) out[key] = partOf(text, words, from);
  }
  return out;
}
