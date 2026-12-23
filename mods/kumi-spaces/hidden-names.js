// The names the Spaces and Agents lists draw: the real ones, or made up while shared `names.hidden`
// is on, each with the alias the tabs, pane headers, Go To and toasts give it (alias.js, the mod's
// own copy). Only what is drawn goes through here: ids, order, commands, copies and shared state
// keep the real value. Pure: tests/hidden-names.test.mjs runs it.
import * as alias from "./alias.js";
import { clean } from "./pane-label.js";

/** @typedef {{ text: string, tip: string }} Where agent-where.js's */
/**
 * @typedef {object} Names
 * @property {(name: string) => string} project a space, a repository, a worktree
 * @property {(name: string) => string} branch
 * @property {(name: string | null) => string | null} machine null: this computer
 * @property {(text: string, ...plain: (string | undefined)[]) => string} title an agent's, a sub-agent's or a tab's; `plain`: what stays, its program
 * @property {(label: string, pane: any, space: string) => string} pane paneLabel()'s answer
 * @property {(text: string, cwd: string, space: string) => string} path `text`: the folder as drawn
 * @property {(text: string, cwd: string) => string} folder a folder's last part
 * @property {(at: Where | null) => Where | null} where
 * @property {(text: string) => string} error
 */

const same = (/** @type {any} */ x) => x;
/** @type {Names} */
const REAL = { project: same, branch: same, machine: same, title: same, pane: same, path: same, folder: same, where: same, error: same };

// "a, b, …" (two jj bookmarks at most) or "@ <change or commit>", which tells the repository.
/** @param {string} name */
function branches(name) {
  if (!name) return name;
  if (name.startsWith("@")) return "@ …";
  return name.split(", ").map((b) => (b === "…" ? b : alias.branch(b))).join(", ");
}

/** @type {Record<string, (name: string) => string>} */
const TIP = {
  jj: alias.project, git: alias.project, workspace: alias.project, worktree: alias.project,
  branch: branches, bookmark: branches, change: () => "…", "detached at": () => "…",
};

// A part of the tooltip this doesn't know is dropped: it could be a name.
/** @param {string} tip */
const whereTip = (tip) => tip.split(" · ").flatMap((part) => {
  const [, what, name] = /^(jj|git|workspace|worktree|branch|bookmark|change|detached at) (.+)$/.exec(part) ?? [];
  return what ? [`${what} ${TIP[what](name)}`] : [];
}).join(" · ");

/** @param {string} text */
function whereText(text) {
  const at = text.lastIndexOf(" · ");
  const mark = branches(text.slice(at < 0 ? 0 : at + 3));
  return at < 0 ? mark : `${alias.project(text.slice(0, at))} · ${mark}`;
}

/** @param {string} home @returns {Names} */
function madeUp(home) {
  /** @type {Names["title"]} */
  const title = (text, ...plain) => text && alias.label(clean(text), ...plain);
  return {
    title,
    project: (name) => name && alias.project(name),
    branch: branches,
    machine: (name) => name && alias.machine(name),
    pane(label, p, space) {
      const folder = p.name == null && p.terminal && !p.status && p.program?.shell && !p.program.agent && p.cwd;
      return folder ? alias.path(p.cwd, home, space) : title(label, p.program?.name, p.mod);
    },
    path: (text, cwd, space) => text && alias.path(cwd, home, space),
    folder: (text, cwd) => text && alias.path(cwd, home).replace(/^~\//, ""),
    where: (at) => at && { text: whereText(at.text), tip: whereTip(at.tip) },
    // It quotes hosts and folders.
    error: (text) => text && "Couldn't connect.",
  };
}

/** @param {boolean} hidden @param {() => string} [home] @returns {Names} */
export const namesFor = (hidden, home = () => "") => (hidden ? madeUp(home()) : REAL);
