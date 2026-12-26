// kumi: where each agent works in its repository, for the line under its name: the jj bookmark or
// the git branch, and the jj workspace or git worktree when it isn't the main one.
// kumi-spaces looks every few seconds (lookWhere) and publishes the result in shared(AGENT_WHERE),
// `{ terminal address: { text, tip, repo } }`, for kumi-agents. `repo` is the repository's key, the JSON of
// [machine, its common git folder], as main.js keys a space's: two places on one branch name can be
// in two repositories.
//
// - jj first: a colocated repository (jj and git in one folder) leaves git on a detached HEAD, so
//   only jj tells the bookmark. The bookmarks of the nearest bookmarked ancestors of `@`; none:
//   `@` and its change id. A workspace other than `default` is named. Read with
//   `--ignore-working-copy`, so a look never snapshots nor writes.
// - git otherwise: the branch (`@` and the short hash when detached); a linked worktree is named
//   by its folder.
// The folder is the agent's process folder (else its pane's). An agent on another machine is
// looked at there (exec's `on`).

import { agents, exec, hc, panes, terminals } from "herdr";

export const AGENT_WHERE = "kumi-spaces.agentWhere";

// A place's answer is kept this long; looks in between reuse it.
const WHERE_MS = 10_000;

const basename = (p) => p.replace(/\/+$/, "").replace(/^.*\//, "") || p;

// One sh run per place: "jj", the repository's folder (its default workspace's, else this one's),
// workspace, bookmarks, change id, common dir; or "git", top, common dir, branch ("@ <hash>" when detached);
// or nothing (no repository, or the folder is gone).
const SCRIPT = `
cd "$1" 2>/dev/null || exit 1
J="jj --no-pager --color=never --ignore-working-copy"
if command -v jj >/dev/null 2>&1 && root=$($J root 2>/dev/null); then
  ws=$($J workspace list -T 'if(current_workspace, name ++ "\\n")' 2>/dev/null | head -n 1)
  main=$($J workspace list -T 'if(name == "default", root ++ "\\n")' 2>/dev/null | head -n 1)
  [ -n "$main" ] || main=$root
  bm=$($J log -r 'heads(::@ & bookmarks())' --no-graph -T 'local_bookmarks.map(|b| b.name()).join(" ") ++ " "' 2>/dev/null)
  ch=$($J log -r @ --no-graph -T 'change_id.shortest(8)' 2>/dev/null)
  common=$(git -C "$main" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
  printf 'jj\\n%s\\n%s\\n%s\\n%s\\n%s\\n' "$main" "$ws" "$bm" "$ch" "$common"
  exit 0
fi
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 1
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
br=$(git symbolic-ref --short -q HEAD 2>/dev/null) || br="@ $(git rev-parse --short HEAD 2>/dev/null)"
printf 'git\\n%s\\n%s\\n%s\\n' "$top" "$common" "$br"
`;

// The line and its tooltip from the parts the script printed; null when there is nothing to say.
const shown = (parts, tip) => {
  const text = parts.filter(Boolean).join(" · ");
  return text ? { text, tip: tip.filter(Boolean).join(" · ") } : null;
};

// jj: the workspace unless `default`; the bookmarks (two at most), else `@` and the change id.
function jjPlace(root, workspace, bookmarks, change) {
  const marks = [...new Set(bookmarks.split(/\s+/).filter(Boolean))];
  const tree = workspace && workspace !== "default" ? workspace : null;
  let mark = change ? `@ ${change}` : null;
  if (marks.length) mark = marks.length > 2 ? `${marks.slice(0, 2).join(", ")}, …` : marks.join(", ");
  const what = marks.length ? `bookmark ${marks.join(", ")}` : `change ${change}`;
  return shown([tree, mark], [`jj ${basename(root)}`, tree && `workspace ${tree}`, what]);
}

// git: a linked worktree (its git folder isn't `<top>/.git`) by its folder; the branch.
function gitPlace(top, common, branch) {
  const linked = Boolean(common) && common !== `${top}/.git`;
  const tree = linked ? basename(top) : null;
  const repo = linked ? basename(common.replace(/\/\.git$/, "")) : basename(top);
  const what = branch.startsWith("@ ") ? `detached at ${branch.slice(2)}` : `branch ${branch}`;
  return shown([tree, branch], [`git ${repo}`, tree && `worktree ${tree}`, branch && what]);
}

/** The common git folder in what the script printed, "" without one. @param {string} stdout */
export function repoOf(stdout) {
  const lines = stdout.split("\n").map((l) => l.trim());
  return lines[lines[0] === "jj" ? 5 : 2] ?? "";
}

/** What the script printed, as the line's text and its tooltip; null: no repository.
 *  @param {string} stdout @returns {{ text: string, tip: string } | null} */
export function parseWhere(stdout) {
  const [vcs, top = "", a = "", b = "", c = ""] = stdout.split("\n").map((l) => l.trim());
  if (vcs === "jj") return jjPlace(top, a, b, c);
  if (vcs === "git") return gitPlace(top, a, b);
  return null;
}

// An agent's process folder: terminals()' foreground, else `hc get`'s.
async function foreground(address, byAddress) {
  const fg = byAddress[address]?.foreground;
  if (fg) return fg;
  const r = await hc(["get", address, "--json"]).catch(() => null);
  try { return JSON.parse(r.stdout).foreground ?? null; } catch { return null; }
}

// An agent's place: its machine (null here), its folder and their key; null without a folder.
/** @returns {Promise<{ on: string | null, cwd: string, key: string } | null>} */
async function placeOf(a, byAddress, paneCwd) {
  const fg = await foreground(a.address, byAddress);
  const cwd = fg?.cwd || paneCwd.get(a.pane) || null;
  if (!cwd) return null;
  const on = a.address.includes("/") ? a.address.split("/")[0] : null;
  return { on, cwd, key: `${on ?? ""}\u0000${cwd}` };
}

// One place looked at: the script's answer, or null (no repository, the folder gone, no machine).
/** @returns {Promise<Place | null>} */
async function lookAt(p) {
  const r = await exec("sh", ["-c", SCRIPT, "sh", p.cwd], { on: p.on, timeout: 5000 }).catch(() => null);
  const at = r && r.code === 0 ? parseWhere(r.stdout) : null;
  return at && { ...at, repo: JSON.stringify([p.on, repoOf(r.stdout)]) };
}

/** @typedef {{ text: string, tip: string, repo: string }} Place */
/** `{ terminal address: { text, tip, repo } }` for the agents working in a repository. `memo` is the
 *  caller's, kept between looks: each place's last answer and when it came.
 *  @param {Record<string, { at: number, value: Place | null }>} memo
 *  @returns {Promise<Record<string, Place>>} */
export async function lookWhere(memo) {
  const byAddress = Object.fromEntries(terminals().map((t) => [t.address, t]));
  const paneCwd = new Map(panes().map((p) => [p.pane, p.cwd]));
  const list = agents();
  const places = await Promise.all(list.map((a) => placeOf(a, byAddress, paneCwd)));
  const now = Date.now();
  const fresh = (p) => memo[p.key] && now - memo[p.key].at < WHERE_MS;
  const due = new Map(places.filter((p) => p && !fresh(p)).map((p) => [p.key, p]));
  await Promise.all([...due.values()].map(async (p) => { memo[p.key] = { at: Date.now(), value: await lookAt(p) }; }));
  const used = new Set(places.filter(Boolean).map((p) => p.key));
  for (const k of Object.keys(memo)) if (!used.has(k)) delete memo[k];
  /** @type {Record<string, Place>} */
  const out = {};
  list.forEach((a, i) => {
    const value = places[i] && memo[places[i].key]?.value;
    if (value) out[a.address] = value;
  });
  return out;
}
