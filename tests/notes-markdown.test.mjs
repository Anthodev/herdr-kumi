// mods/kumi-notes/markdown.js and format.js: the steps of a note, its text field's formats.
import assert from "node:assert/strict";
import test from "node:test";
import * as md from "../mods/kumi-notes/markdown.js";
import { FORMATS, enter, formatsAt } from "../mods/kumi-notes/format.js";

const BODY = "Un fichier **par pays**.\n\n- [x] Lire l'encodage\n- [ ] Rejeter une ligne\n  - [ ] sous-étape\n\nPour vérifier :\n```\n- [ ] pas une étape\n```";

test("steps are found with their place, not in a fence", () => {
  const steps = md.stepsOf(BODY);
  assert.deepEqual(steps.map(s => [s.text, s.done, s.indent]), [["Lire l'encodage", true, 0], ["Rejeter une ligne", false, 0], ["sous-étape", false, 2]]);
  for (const s of steps) assert.equal(BODY.slice(s.from, s.to), s.text);
  assert.equal(md.stepCount(BODY), "1/3");
  assert.equal(md.stepCount("- une puce\n[ ] rien"), "");
  assert.equal(md.stepsOf("- [ ]").length, 1, "an empty step whose space an editor trimmed");
});

test("a note is drawn in its order, text and steps apart", () => {
  const blocks = md.blocksOf(BODY);
  assert.deepEqual(blocks.map(b => b.kind), ["text", "step", "step", "step", "text"]);
  assert.equal(BODY.slice(blocks[4].from, blocks[4].to), blocks[4].text);
  assert.deepEqual(md.blocksOf("\n\n"), []);
  assert.equal(md.blocksOf("- [ ] a\n    detail\n      more")[1].text, "detail\n  more", "not code because it is indented");
});

test("ticking a step changes one character", () => {
  const step = md.stepsOf(BODY)[1], next = md.tickStep(BODY, step.at);
  assert.equal(next.length, BODY.length);
  assert.equal(md.stepCount(next), "2/3");
  assert.equal(md.tickStep(next, step.at), BODY);
  assert.equal(md.tickStep(BODY, 1), BODY, "no step there any more");
});

test("a step is written, added and removed alone", () => {
  const first = md.stepsOf(BODY)[0].at;
  assert.match(md.writeStep(BODY, first, "Lire\nles lignes"), /- \[x\] Lire les lignes\n- \[ \] Rejeter/);
  const more = md.addStep(BODY, first);
  assert.equal(md.stepAt(more.body, more.at).text, "");
  assert.match(more.body, /encodage\n- \[ \] \n- \[ \] Rejeter/);
  const gone = md.withoutEmpty(more.body, more.at);
  assert.equal(gone.body, BODY);
  assert.equal(gone.moved(more.body.indexOf("Rejeter")), BODY.indexOf("Rejeter"));
  assert.deepEqual(md.addStep("", null), { body: "- [ ] ", at: 0 });
  assert.equal(md.withoutEmpty("- [ ] ", 0).body, "");
  assert.equal(md.addStep("Du texte\n", null).body, "Du texte\n\n- [ ] ");
  assert.equal(md.withoutEmpty(BODY, first).body, BODY, "one that says something stays");
  assert.match(md.addStep("1. [ ] un", 0).body, /\n2\. \[ \] $/);
});

test("an image becomes a link: nothing is fetched", () => {
  assert.equal(md.withoutImages("a ![plan](https://x.y/a.png) b ![r][1]"), "a !\u200b[plan](https://x.y/a.png) b !\u200b[r][1]");
  // Whatever stands around it, and escaped or not: which form makes an image is Markdown's to know.
  for (const text of ["![a[b]c](http://t/x)", "![a\\]b](http://t/x)", "![a\nb](http://t/x)", "![logo]\n\n[logo]: http://t/x", "``` a`b\n![a](http://t/x)", "\\![a](http://t/x)", "!![a](http://t/x)", "![![a](b)](c)"]) {
    assert.ok(!md.withoutImages(text).includes("!["), text);
    assert.ok(!md.oneLine(text.replaceAll("\n", " ")).includes("!["), text);
  }
  assert.equal(md.oneLine("# pas un titre"), "\\# pas un titre");
  assert.equal(md.oneLine("1. pas une liste"), "1\\. pas une liste");
  assert.equal(md.oneLine("**gras** et `code`"), "**gras** et `code`");
});

/** `|` marks the selection. */
function on(text) {
  const start = text.indexOf("|"), last = text.lastIndexOf("|"), plain = text.replaceAll("|", "");
  return [plain, { start, end: last > start ? last - 1 : start }];
}
function apply(marked, act) {
  const [text, sel] = on(marked), e = act(text, sel), out = text.slice(0, e.from) + e.text + text.slice(e.to);
  return e.start === e.end ? `${out.slice(0, e.start)}|${out.slice(e.start)}` : `${out.slice(0, e.start)}|${out.slice(e.start, e.end)}|${out.slice(e.end)}`;
}

test("formats go on and off", () => {
  assert.equal(apply("un |mot| ici", FORMATS.bold), "un **|mot|** ici");
  assert.equal(apply("un **|mot|** ici", FORMATS.bold), "un |mot| ici");
  assert.equal(apply("un | mot | ici", FORMATS.bold), "un  **|mot|**  ici");
  assert.equal(apply("|", FORMATS.bold), "**|**");
  assert.equal(apply("un `mo|t`", FORMATS.code), "un mo|t");
  assert.equal(apply("|a\nb|", FORMATS.code), "```\n|a\nb|\n```");
  assert.equal(apply("```\n|a\nb\n```", FORMATS.code), "|a\nb|");
  assert.equal(apply("|a\n\nb|", FORMATS.list), "|- a\n\n- b|");
  assert.equal(apply("|- a\n- b|", FORMATS.list), "|a\nb|");
  assert.equal(apply("- a|", FORMATS.tasks), "- [ ] a|");
  assert.equal(apply("|- [ ] a\n- b|", FORMATS.bold), "|- [ ] **a**\n- **b**|");
});

test("the buttons say what the cursor is in", () => {
  const at = marked => Object.entries(formatsAt(...on(marked))).filter(([, yes]) => yes).map(([name]) => name).join();
  assert.equal(at("a **b|c** d"), "bold");
  assert.equal(at("- [ ] a|"), "tasks");
  assert.equal(at("- `a|b`"), "code,list");
  assert.equal(at("```\n- a|\n```"), "code");
  assert.equal(at("```\na\n```\nb|"), "");
});

test("Enter goes on with a list, and out of it", () => {
  assert.equal(apply("- [x] a|", enter), "- [x] a\n- [ ] |");
  assert.equal(apply("  2. a|b", enter), "  2. a\n  3. |b");
  assert.equal(apply("- a\n- |", enter), "- a\n|");
  assert.equal(apply("plain|", enter), "plain\n|");
  assert.equal(apply("```\n- a|\n```", enter), "```\n- a\n|\n```");
});
