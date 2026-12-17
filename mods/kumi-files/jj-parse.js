// kumi: what jj says about the working copy, without running jj: the template readJj (jj.js)
// asks with, and the parser that fills the same record git's parsers fill (git-parse.js
// emptyGit), so the panel draws either. No `herdr` import, so node can run it.
import { NEW, MODIFIED, DELETED, mark, addLines } from "./git-parse.js";

// `@`, and the nearest bookmarked commits at or below it (they name the line of work, as in
// kumi-spaces' agent-where.js: a colocated repo leaves git on a detached HEAD).
export const JJ_REVSET = "@ | heads(::@ & bookmarks())";

// One JSON object per commit and line. The files, the conflicts and the line counts only for
// `@`: they are what the working copy changes against its parent.
const WC = (text) => `if(current_working_copy, ${text}, "")`;
export const JJ_TEMPLATE = [
  `"{\\"wc\\":" ++ json(current_working_copy)`,
  `",\\"change\\":" ++ json(change_id.shortest(8))`,
  `",\\"bookmarks\\":[" ++ local_bookmarks.map(|b| json(b.name())).join(",") ++ "]"`,
  `",\\"files\\":[" ++ ${WC(`self.diff().files().map(|f| json({"path" => f.path(), "source" => f.source().path(), "status" => f.status_char(), "conflict" => f.target().conflict(), "type" => f.target().file_type()})).join(",")`)} ++ "]"`,
  `",\\"conflicts\\":[" ++ ${WC(`self.conflicted_files().map(|f| json(f.path())).join(",")`)} ++ "]"`,
  `",\\"stat\\":[" ++ ${WC(`self.diff().stat().files().map(|f| json({"path" => f.path(), "add" => f.lines_added(), "del" => f.lines_removed()})).join(",")`)} ++ "]}\\n"`,
].join(" ++ ");

const LETTERS = ["A", "C", "R", "D", "M"];
const CHANGES = { A: NEW, C: NEW, R: NEW, D: DELETED };

function commits(stdout) {
  const out = [];
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a line that isn't the template's: a warning */ }
  }
  return out;
}

// The row's name for the line of work: the bookmarks on `@`, else the nearest below it (two at
// most), else "@". `change`: the change id of `@`, shown after it.
function branchOf(wc, others) {
  const near = others.flatMap((c) => c.bookmarks ?? []);
  const names = wc.bookmarks?.length ? wc.bookmarks : near;
  const id = wc.change ?? {};
  return { head: names.slice(0, 2).join(" ") || "@", detached: false, upstream: "", ahead: 0, behind: 0, gone: false, change: `${id.prefix ?? ""}${id.rest ?? ""}` };
}

// Fills `git` (its prefix set) from a JJ_TEMPLATE run. False when the answer has no `@`.
// jj tracks every file it doesn't ignore: a new file is A (there is no "untracked"), and a
// rename comes as its new path, R, with the old one deleted (as git's --no-renames lists it).
export function parseJj(stdout, git) {
  const all = commits(stdout), wc = all.find((c) => c.wc);
  if (!wc) return false;
  git.branch = branchOf(wc, all.filter((c) => !c.wc));
  const map = (p) => (p.startsWith(git.prefix) ? p.slice(git.prefix.length) : null);
  const seen = new Set();
  const put = (rel, letter, change) => { if (!rel || seen.has(rel)) return; seen.add(rel); git.records++; mark(git, rel, letter, change); };
  for (const f of wc.files ?? []) {
    const rel = map(f.path), from = f.status === "R" && f.source !== f.path ? map(f.source) : null;
    if (from) { put(from, "D", DELETED); git.gone.add(from); }
    if (!rel) continue;
    if (f.status === "D") git.gone.add(rel);
    // Only the disk tells a link to a folder from one to a file (readJj).
    if (f.type === "symlink") git.maybeDirs.add(rel);
    if (f.conflict) put(rel, "U", MODIFIED);
    else put(rel, LETTERS.includes(f.status) ? f.status : "M", CHANGES[f.status] ?? MODIFIED);
  }
  // A conflict `@` inherited and didn't touch isn't in its diff.
  for (const p of wc.conflicts ?? []) put(map(p), "U", MODIFIED);
  for (const s of wc.stat ?? []) { const rel = map(s.path); if (rel) addLines(git, rel, Number(s.add) || 0, Number(s.del) || 0); }
  return true;
}
