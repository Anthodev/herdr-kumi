// kumi: Jujutsu. In a jj repo the working copy's state comes from jj: a colocated repo leaves
// git on a detached HEAD, and a repo that isn't colocated has no .git for git to read. What jj
// ignores still comes from git (jj reads the same .gitignore files and has no command that
// lists them), run on the git repo jj keeps its commits in.
//
// The read snapshots the working copy, as `jj status` does: without it jj wouldn't see an
// edit until another jj command ran. It writes under .jj (and .git when colocated) only when a
// file changed; search.js keeps those writes from starting the next read.
import { exec } from "herdr";
import { kinds } from "./disk.js";
import { emptyGit, parseIgnored, parseForced } from "./git-parse.js";
import { JJ_REVSET, JJ_TEMPLATE, parseJj } from "./jj-parse.js";
import { runGit, ignoresRoot, readGit } from "./git.js";

const PLAIN = ["--no-pager", "--color=never"];
const QUIET = [...PLAIN, "--ignore-working-copy"];
// Machines where no jj started: not asked again until Herdr restarts.
const without = new Set();
const MAYBE_DIRS = 2000;

const line = (r) => (r?.code === 0 ? r.stdout.split(/\r?\n/)[0] : "");

// Where root's jj workspace is: { jj: true, top, pre, prefix }, null outside one or without jj.
// pre: the git arguments that read jj's git repo from this workspace ([] when it has none);
// prefix: root below top, "dir/" as git says it.
export async function findJj(root, on) {
  const key = on ?? "";
  if (without.has(key)) return null;
  let top;
  try { top = line(await exec("jj", [...QUIET, "root"], { cwd: root, on })); } catch { without.add(key); return null; }
  if (!top) return null;
  const gitDir = line(await exec("jj", [...QUIET, "git", "root"], { cwd: root, on }).catch(() => null));
  const pre = gitDir ? [`--git-dir=${gitDir}`, `--work-tree=${top}`] : [];
  const asked = pre.length ? await runGit(["rev-parse", "--show-prefix"], root, on, pre).catch(() => null) : null;
  return { jj: true, top, pre, prefix: asked?.code === 0 ? line(asked) : below(top, root) };
}

// Without git to ask: root below top by their names (a root reached through a link isn't).
function below(top, root) {
  const base = top.replace(/[\\/]+$/, "");
  if (!root.startsWith(base) || root.length <= base.length) return "";
  return `${root.slice(base.length).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")}/`;
}

// A working copy another workspace's command left stale fails to snapshot: read as it was.
async function log(root, on) {
  const args = ["log", "--no-graph", "-r", JJ_REVSET, "-T", JJ_TEMPLATE];
  const r = await exec("jj", [...PLAIN, ...args], { cwd: root, on }).catch(() => null);
  if (r?.code === 0) return r;
  return exec("jj", [...QUIET, ...args], { cwd: root, on }).catch(() => null);
}

// The working copy's state at root: from jj in a jj workspace, else from git. `base`: where
// the repo is, from an earlier read ({ jj, top, prefix, pre }); the caller drops it when
// `.git` or `.jj` in root comes or goes.
export async function readVcs(root, on, base) {
  if (base && !base.jj) return readGit(root, on, base);
  const where = base ?? await findJj(root, on);
  const out = where ? await readJj(root, on, where) : null;
  if (out) return out;
  // jj couldn't answer with what an earlier read found: look again before asking git.
  return base ? readVcs(root, on) : readGit(root, on);
}

// What readGit answers (git.js), read from jj. Null when jj can't answer here: the caller
// asks git then.
async function readJj(root, on, where) {
  const out = /** @type {any} */ (emptyGit(true));
  out.repo = true; out.jj = true; out.top = where.top; out.prefix = where.prefix; out.pre = where.pre;
  const git = (args) => (where.pre.length ? runGit(args, root, on, where.pre).catch(() => null) : null);
  const [r, ignoredList, forcedList, ignored] = await Promise.all([
    log(root, on),
    git(["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory", "--", "."]),
    git(["ls-files", "-z", "--cached", "--ignored", "--exclude-standard", "--", "."]),
    where.pre.length ? ignoresRoot(root, on, where.pre) : null,
  ]);
  if (r?.code !== 0 || !parseJj(r.stdout, out)) return null;
  if (ignored) out.rootIgnored = true;
  else if (ignoredList?.code === 0) parseIgnored(ignoredList.stdout, out);
  if (forcedList?.code === 0) parseForced(forcedList.stdout, out);
  // Only a colocated repo ignores jj's own folder.
  if (!out.prefix && !out.rootIgnored) out.ignored.add(".jj");
  const maybe = [...out.maybeDirs].slice(0, MAYBE_DIRS);
  if (maybe.length) {
    const found = await kinds(root, maybe, on).catch(() => null);
    for (const rel of found ? maybe : []) if (found.get(rel) === "d") out.links.add(rel);
  }
  return out;
}
