import assert from "node:assert/strict";
import { test } from "node:test";

import * as spacesMark from "../mods/kumi-spaces/space-mark.js";
import * as sideMark from "../mods/kumi-side/space-mark.js";

const { normalizeMarks: normalizeMarksSpaces, markOf: markOfSpaces, validEmoji: validEmojiSpaces } = spacesMark;
const {
  SPACE_MARKS_KEY, editStateFor, markOf, normalizeMark, normalizeMarks, planSpaceEdit,
  validEmoji, validMarkIcon, withMark, withoutMark,
} = sideMark;

const ICON = "mods/kumi-side/icons/lucide/rocket.svg";
const ICON2 = "mods/kumi-side/icons/lucide/git-branch.svg";
const auto = { id: "s1", name: "api", named: false };
const named = { id: "s1", name: "Old name", named: true };

test("the shared key is space.marks, the same in both mods", () => {
  assert.equal(SPACE_MARKS_KEY, "space.marks");
  assert.equal(spacesMark.SPACE_MARKS_KEY, "space.marks");
});

test("validEmoji accepts one whole emoji and rejects anything else", () => {
  for (const ok of ["🚀", "✨", "🇫🇷", "1️⃣", "👨‍👩‍👧", "👍🏽", "❤️"]) {
    assert.equal(validEmoji(ok), true, ok);
    assert.equal(validEmojiSpaces(ok), true, `spaces copy: ${ok}`);
  }
  for (const bad of ["", "a", "ab", "🚀🚀", "🚀x", "x🚀", " rocket ", 3, null, undefined]) {
    assert.equal(validEmoji(bad), false, String(bad));
    assert.equal(validEmojiSpaces(bad), false, `spaces copy: ${String(bad)}`);
  }
});

test("validMarkIcon accepts only a vendored Lucide path", () => {
  assert.equal(validMarkIcon(ICON), true);
  assert.equal(validMarkIcon(ICON2), true);
  for (const bad of ["", "mods/workspace-chrome/plus.svg", "mods/kumi-side/icons/lucide/Rocket.svg",
    "mods/kumi-side/icons/lucide/../rocket.svg", "kumi/icons/lucide/rocket.svg", 3, null, undefined]) {
    assert.equal(validMarkIcon(bad), false, String(bad));
    assert.equal(spacesMark.validMarkIcon(bad), false, `spaces copy: ${String(bad)}`);
  }
});

test("normalizeMark keeps one marker: a valid emoji wins over a valid icon", () => {
  assert.deepEqual(normalizeMark({ emoji: "🚀", icon: ICON }), { emoji: "🚀" });
  assert.deepEqual(normalizeMark({ emoji: "nope", icon: ICON }), { icon: ICON });
  assert.deepEqual(normalizeMark({ emoji: "🚀" }), { emoji: "🚀" });
  assert.deepEqual(normalizeMark({ icon: ICON }), { icon: ICON });
  assert.equal(normalizeMark({}), null);
  assert.equal(normalizeMark({ emoji: "nope" }), null);
  assert.equal(normalizeMark("🚀"), null);
  assert.equal(normalizeMark(null), null);
  assert.equal(normalizeMark([]), null);
});

test("normalizeMarks drops corrupt data and never mutates its input", () => {
  assert.deepEqual(normalizeMarks(null), {});
  assert.deepEqual(normalizeMarks("x"), {});
  assert.deepEqual(normalizeMarks([["s1", { emoji: "🚀" }]]), {});
  const raw = { s1: { emoji: "🚀" }, s2: { icon: ICON }, s3: { emoji: "bad" }, s4: null, s5: "x" };
  const frozen = JSON.stringify(raw);
  assert.deepEqual(normalizeMarks(raw), { s1: { emoji: "🚀" }, s2: { icon: ICON } });
  assert.equal(JSON.stringify(raw), frozen, "the input is untouched");
});

test("both mods read the same marks from the same stored value", () => {
  const fixtures = [
    null, {}, { s1: { emoji: "🚀" } }, { s1: { icon: ICON } },
    { s1: { emoji: "🚀", icon: ICON } }, { s1: { emoji: "bad", icon: ICON } },
    { s1: { emoji: "bad" } }, { other: { emoji: "✨" } }, "junk", 7,
  ];
  for (const raw of fixtures) {
    assert.deepEqual(normalizeMarksSpaces(raw), normalizeMarks(raw), String(JSON.stringify(raw)));
    assert.deepEqual(markOfSpaces(raw, "s1"), markOf(raw, "s1"), String(JSON.stringify(raw)));
  }
  assert.equal(markOf({ s1: { emoji: "🚀" } }, ""), null);
  assert.equal(markOf(null, "s1"), null);
});

test("markOf reads only the requested own entry, never the prototype chain", () => {
  for (const lookup of [markOf, markOfSpaces]) {
    const inherited = Object.create({ s1: { emoji: "🚀" } });
    inherited.s2 = { emoji: "✨" };
    assert.equal(lookup(inherited, "s1"), null, "an inherited marker reads as none");
    assert.deepEqual(lookup(inherited, "s2"), { emoji: "✨" });
    assert.equal(lookup({}, "toString"), null);
    assert.equal(lookup({}, "constructor"), null);
    assert.equal(lookup({}, "__proto__"), null);
    const bare = Object.assign(Object.create(null), { s1: { emoji: "🚀" } });
    assert.deepEqual(lookup(bare, "s1"), { emoji: "🚀" }, "a null-prototype stored value still reads");
    const protoRaw = {};
    Object.defineProperty(protoRaw, "__proto__", { enumerable: true, value: { emoji: "🚀" } });
    assert.deepEqual(lookup(protoRaw, "__proto__"), { emoji: "🚀" }, "an own __proto__ entry still reads");
  }
  let reads = 0;
  const raw = { s1: { emoji: "🚀" } };
  for (let i = 0; i < 50; i++) {
    Object.defineProperty(raw, `x${i}`, { enumerable: true, get() { reads++; return { emoji: "✨" }; } });
  }
  assert.deepEqual(markOf(raw, "s1"), { emoji: "🚀" });
  assert.deepEqual(markOfSpaces(raw, "s1"), { emoji: "🚀" });
  assert.equal(reads, 0, "no other entry is normalized (no quadratic re-read)");
});

test("withMark stores one kind at a time and withoutMark removes the entry", () => {
  const start = { s1: { emoji: "🚀" }, s2: { icon: ICON } };
  assert.deepEqual(withMark(start, "s1", { icon: ICON2 }), { s1: { icon: ICON2 }, s2: { icon: ICON } });
  assert.deepEqual(withMark(start, "s3", { emoji: "✨" }), { ...start, s3: { emoji: "✨" } });
  assert.deepEqual(withMark(start, "s1", null), { s2: { icon: ICON } });
  assert.deepEqual(withMark(start, "", { emoji: "✨" }), start, "no id, no change");
  assert.deepEqual(withMark(start, "s1", { emoji: "bad" }), { s2: { icon: ICON } }, "an invalid mark clears");
  assert.deepEqual(withoutMark(start, "s1"), { s2: { icon: ICON } });
  assert.deepEqual(withoutMark(start, "missing"), start);
  assert.deepEqual(start, { s1: { emoji: "🚀" }, s2: { icon: ICON } }, "the input is untouched");
});

test("editStateFor starts from the space's name and stored marker", () => {
  assert.deepEqual(editStateFor(named, { s1: { icon: ICON } }),
    { nameValue: "Old name", mode: "icon", emojiValue: "", iconPath: ICON });
  assert.deepEqual(editStateFor(auto, { s1: { emoji: "🚀" } }),
    { nameValue: "", mode: "emoji", emojiValue: "🚀", iconPath: null });
  assert.deepEqual(editStateFor(auto, null),
    { nameValue: "", mode: "none", emojiValue: "", iconPath: null });
  assert.deepEqual(editStateFor(named, { s1: { emoji: "bad" } }),
    { nameValue: "Old name", mode: "none", emojiValue: "", iconPath: null });
});

test("changing only the marker of an automatic space does not rename it", () => {
  const plan = planSpaceEdit({ marks: {}, space: auto, name: "", mode: "emoji", emoji: "🚀", icon: null });
  assert.deepEqual(plan, { ok: true, rename: null, marks: { s1: { emoji: "🚀" } }, markChanged: true });
});

test("an unchanged name is not renamed again, named or not", () => {
  const kept = planSpaceEdit({ marks: { s1: { emoji: "🚀" } }, space: named, name: "Old name", mode: "emoji", emoji: "🚀", icon: null });
  assert.deepEqual(kept, { ok: true, rename: null, marks: { s1: { emoji: "🚀" } }, markChanged: false });
  const autoKept = planSpaceEdit({ marks: {}, space: auto, name: "  ", mode: "none", emoji: "", icon: null });
  assert.deepEqual(autoKept, { ok: true, rename: null, marks: {}, markChanged: false });
});

test("clearing a named space's name restores its automatic name", () => {
  const plan = planSpaceEdit({ marks: {}, space: named, name: "", mode: "none", emoji: "", icon: null });
  assert.equal(plan.ok, true);
  assert.equal(plan.rename, "");
});

test("a new name is trimmed and renamed; typing the automatic label freezes it explicitly", () => {
  const plan = planSpaceEdit({ marks: {}, space: named, name: "  New name  ", mode: "none", emoji: "", icon: null });
  assert.equal(plan.rename, "New name");
  const frozen = planSpaceEdit({ marks: {}, space: auto, name: "api", mode: "none", emoji: "", icon: null });
  assert.equal(frozen.rename, "api");
});

test("choosing one marker kind replaces the other; None removes it", () => {
  const withIcon = planSpaceEdit({ marks: { s1: { emoji: "🚀" } }, space: auto, name: "", mode: "icon", emoji: "", icon: ICON });
  assert.deepEqual(withIcon.marks, { s1: { icon: ICON } });
  assert.equal(withIcon.markChanged, true);
  const cleared = planSpaceEdit({ marks: withIcon.marks, space: auto, name: "", mode: "none", emoji: "", icon: null });
  assert.deepEqual(cleared.marks, {});
  assert.equal(cleared.markChanged, true);
  const again = planSpaceEdit({ marks: {}, space: auto, name: "", mode: "none", emoji: "", icon: null });
  assert.equal(again.markChanged, false);
});

test("a marker-only save never clobbers a concurrent rename, and an unchanged long name does not block", () => {
  const concurrent = { id: "s1", name: "Concurrent", named: true };
  const autoOpened = planSpaceEdit({ marks: {}, space: concurrent, initialName: "", name: "", mode: "emoji", emoji: "🚀", icon: null });
  assert.deepEqual(autoOpened, { ok: true, rename: null, marks: { s1: { emoji: "🚀" } }, markChanged: true });
  const namedOpened = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "Old name", mode: "emoji", emoji: "🚀", icon: null });
  assert.equal(namedOpened.rename, null, "the field as opened is not re-applied over a concurrent rename");
  assert.deepEqual(namedOpened.marks, { s1: { emoji: "🚀" } });
  const padded = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "  Old name  ", mode: "emoji", emoji: "🚀", icon: null });
  assert.equal(padded.rename, null, "whitespace-only around the opened name is unchanged");
  const long = "x".repeat(150);
  const longSpace = { id: "s1", name: long, named: true };
  const keptLong = planSpaceEdit({ marks: {}, space: longSpace, initialName: long, name: `  ${long}  `, mode: "emoji", emoji: "🚀", icon: null });
  assert.equal(keptLong.ok, true, "an unchanged over-long name does not block a marker-only save");
  assert.equal(keptLong.rename, null);
  const controlSpace = { id: "s1", name: "a\nb", named: true };
  const keptControl = planSpaceEdit({ marks: {}, space: controlSpace, initialName: "a\nb", name: "a\nb", mode: "emoji", emoji: "🚀", icon: null });
  assert.equal(keptControl.ok, true, "an unchanged legacy name is not re-validated");
  assert.equal(keptControl.rename, null);
});

test("a name changed since opening renames, unless it is already the current name", () => {
  const concurrent = { id: "s1", name: "Concurrent", named: true };
  const mine = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "  Mine  ", mode: "none", emoji: "", icon: null });
  assert.equal(mine.rename, "Mine");
  const already = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "  Concurrent  ", mode: "none", emoji: "", icon: null });
  assert.equal(already.ok, true);
  assert.equal(already.rename, null, "typing the name the space already has needs no rename");
  const frozen = planSpaceEdit({ marks: {}, space: { id: "s1", name: "api", named: true }, initialName: "", name: "api", mode: "none", emoji: "", icon: null });
  assert.equal(frozen.rename, null);
  const cleared = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "", mode: "none", emoji: "", icon: null });
  assert.equal(cleared.rename, "", "clearing a changed field still restores the automatic name");
  const tooLong = planSpaceEdit({ marks: {}, space: concurrent, initialName: "Old name", name: "x".repeat(121), mode: "none", emoji: "", icon: null });
  assert.equal(tooLong.ok, false, "a changed over-long name is still rejected");
});

test("planSpaceEdit rejects a missing space and invalid fields without touching marks", () => {
  const base = { marks: { s1: { emoji: "🚀" } }, space: auto, name: "", mode: "emoji", emoji: "✨", icon: ICON };
  const gone = planSpaceEdit({ ...base, space: null });
  assert.equal(gone.ok, false);
  assert.match(gone.error, /no longer available/);
  assert.equal(planSpaceEdit({ ...base, space: { name: "x" } }).ok, false);

  const badEmoji = planSpaceEdit({ ...base, emoji: "ab" });
  assert.equal(badEmoji.ok, false);
  assert.match(badEmoji.error, /single emoji/);
  assert.equal(planSpaceEdit({ ...base, emoji: "  " }).ok, false, "an empty emoji field");
  assert.equal(planSpaceEdit({ ...base, emoji: " ✨ " }).ok, true, "a pasted emoji is trimmed");

  const noIcon = planSpaceEdit({ ...base, mode: "icon", icon: null });
  assert.equal(noIcon.ok, false);
  assert.match(noIcon.error, /Choose an icon/);
  assert.equal(planSpaceEdit({ ...base, mode: "icon", icon: "mods/workspace-chrome/plus.svg" }).ok, false);

  assert.equal(planSpaceEdit({ ...base, mode: "sparkle" }).ok, false);
  assert.match(planSpaceEdit({ ...base, name: "a\nb" }).error, /control/);
  assert.equal(planSpaceEdit({ ...base, name: "x".repeat(121) }).ok, false);
  assert.equal(planSpaceEdit({ ...base, name: "x".repeat(120) }).ok, true);
  assert.equal(planSpaceEdit({ ...base, name: 3 }).ok, false);
});
