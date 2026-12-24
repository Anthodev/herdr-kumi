// Where the tasks are kept, through Herdr: store.js's I/O. Only <appHome>/kumi/notes/ is touched.
import { appHome, notify, readTextFile, setShared, shared, writeTextFile } from "herdr";
import * as fs from "fs/promises";

/** Tells the other copies that the file changed: `n` grows, `by` is the copy that wrote. */
export const REV = "kumi.notes.rev";
const MIB = 1048576;
const folder = () => `${appHome()}/kumi/notes`;
const file = () => `${folder()}/notes.json`;

/** What any copy of this Herdr last saw in the file: they all share this module. */
const seen = { text: /** @type {string | null} */ (null) };

/** Why Herdr couldn't read the file: too long, not text, or something that may pass. @param {any} e */
async function reasonOf(e) {
  const message = String(e?.message ?? e), bytes = await fs.readFile(file()).catch(() => null);
  if (bytes !== null && bytes.length > MIB) return { kind: "big", message };
  return /utf-?8/i.test(message) ? { kind: "text", message } : e;
}

async function read() {
  try { return await readTextFile(file()); } catch (e) { throw await reasonOf(e); }
}

/** @param {string} kind */
function stem(kind) {
  const d = new Date(), two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `notes.${kind}-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

/** Another copy of the mod may have kept it a moment ago. @param {string} text @param {string} kind */
async function isKept(text, kind) {
  for (const name of await fs.readdir(folder())) {
    if (name.startsWith(`notes.${kind}-`) && await readTextFile(`${folder()}/${name}`).catch(() => null) === text) return true;
  }
  return false;
}

/** The file stays where it is: what replaces it is written against this text. @param {string} text @param {string} kind */
async function keep(text, kind) {
  if (await isKept(text, kind)) return null;
  const first = stem(kind);
  for (let n = 1, name = `${first}.json`; ; n++, name = `${first}-${n}.json`) {
    try {
      await writeTextFile(`${folder()}/${name}`, text, null);
      return name;
    } catch (e) {
      // Taken by another copy just now, or not writable at all.
      if (await isKept(text, kind)) return null;
      if (n > 5) throw e;
    }
  }
}

/** Bytes that aren't text can't be written against: they are copied, checked, then the file goes. */
async function moveBytes() {
  const bytes = await fs.readFile(file()), name = `${stem("corrupt")}.json`;
  await fs.writeFile(`${folder()}/${name}`, bytes);
  const copy = await fs.readFile(`${folder()}/${name}`);
  if (copy.length !== bytes.length || copy.some((b, i) => b !== bytes[i])) throw new Error("the copy differs");
  await fs.unlink(file());
  return name;
}

const NOTICES = {
  corrupt: { title: "Your tasks' file could not be read", body: "Kept as" },
  original: { title: "Something in your tasks' file was wrong", body: "Mended. The file as it was is" },
};

/** @param {string} by the copy's own name @returns {import("./store.js").Io} */
export const diskFor = by => ({
  read,
  seen,
  write: (text, expected) => writeTextFile(file(), text, expected),
  setAside: (text, kind) => (text === null ? moveBytes() : keep(text, kind)),
  tell(what, name) {
    if (what === "written") setShared(REV, { n: (Number(/** @type {any} */ (shared(REV))?.n) || 0) + 1, by });
    else notify({ title: NOTICES[what].title, body: `${NOTICES[what].body} ${name}, in kumi/notes`, level: "warning", timeout: 20000 });
  },
});
