// What the updater tells: the new keys a release brings, the conflict report and an agent's task, the
// commands a checkout it can't move runs by hand, the errors `herdr-app status` holds about Kumi's mods,
// and the names of its folders. Pure: updater.js reads and writes.
import { REPO, tagRefspec } from "./release.js";

/** `kumi/update/<id>`: the journal's folder name, `<UTC time to the ms>-<from>-<to>`, sortable by time. */
export function journalId(from, to, at) {
  return `${at.toISOString().replace(/[-:]/g, "")}-${from}-${to}`;
}

/** A journalId: what the updater may list, read and remove under kumi/update/. */
export const JOURNAL_ID = /^\d{8}T\d{6}\.\d{3}Z-\d+\.\d+\.\d+-\d+\.\d+\.\d+$/;

/** `kumi/backups/<name>` of an update (install.js keeps its own `<date>/` folders there). */
export function backupName(from, to, at) {
  return `${at.toISOString().slice(0, 10)}-update-${from}-${to}`;
}

const UPDATE_BACKUP = /^(\d{4}-\d{2}-\d{2})-update-(\d+\.\d+\.\d+-\d+\.\d+\.\d+)(-\d+)?$/;

/** An update backup's name once moved to herdr-app-backups/ (`<date>-kumi-update-<from>-<to>`), else null. */
export function archivedBackupName(name) {
  const match = UPDATE_BACKUP.exec(name);
  return match ? `${match[1]}-kumi-update-${match[2]}${match[3] ?? ""}` : null;
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function actionText(action) {
  return typeof action === "string" ? action : JSON.stringify(action);
}

function bindings(keys) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const [section, entries] of Object.entries(keys ?? {})) {
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) continue;
    for (const [key, action] of Object.entries(entries)) found.set(`${section}\n${key}`, actionText(action));
  }
  return found;
}

/**
 * The keys install/keys.json gains (or rebinds) from `oldText` to `newText`, minus those the person's
 * keys.json (`userText`) already binds the same way, in the new file's order. Nothing when the old list
 * is unreadable: every key would look new.
 * @returns {{ section: string, key: string, action: string }[]}
 */
export function newKeys(oldText, newText, userText = null) {
  const before = parseObject(oldText);
  const after = parseObject(newText);
  if (!before || !after) return [];
  const old = bindings(before);
  const mine = bindings(parseObject(userText));
  return [...bindings(after)]
    .filter(([id, action]) => old.get(id) !== action && mine.get(id) !== action)
    .map(([id, action]) => {
      const [section, key] = id.split("\n");
      return { section, key, action };
    });
}

/**
 * The errors of `herdr-app status` (its JSON) that name one of Kumi's mods, minus `skip` (mods the
 * update removes); null when the status is unreadable.
 * @param {string} statusText
 * @param {Iterable<string>} [skip]
 * @returns {string[] | null}
 */
export function kumiErrors(statusText, skip = []) {
  const status = parseObject(statusText);
  if (!status || !Array.isArray(status.errors)) return null;
  const skipped = new Set(skip);
  return status.errors.map(error => (typeof error === "string" ? error : JSON.stringify(error)))
    .filter(error => {
      const mods = error.match(/\bkumi-[a-z0-9-]*[a-z0-9]/g) ?? [];
      return mods.some(mod => !skipped.has(mod));
    });
}

/** A path as one shell word. */
export function shellWord(text) {
  return /^[\w./@%+=:,-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

// apply.sh's touch_links: a touched link reloads its mod or theme (Herdr's hot reload doesn't follow links),
// kumi-tabs last. No single quote: it runs as sh -c '…', the same in sh, bash, zsh and fish.
const RELOAD = 'for l in "$1"/mods/kumi-* "$1"/themes/*.json; do if [ -L "$l" ] && [ "$l" != "$1/mods/kumi-tabs" ]; ' +
  'then touch -h "$l"; fi; done; touch -h "$1/mods/kumi-tabs"';

/**
 * The commands that update a checkout the updater won't move (a branch, local edits, commits ahead),
 * or a note for an install it doesn't know. `home`: the Herdr home link.sh links into and the reload touches.
 * Comments stand on their own lines: zsh reads a trailing `# …` as arguments unless interactivecomments is set.
 * @param {{ mode: string, checkout: string | null }} install
 */
export function manualCommands(install, version, home, gitUrl = `https://github.com/${REPO}.git`) {
  const tag = `v${version}`;
  if (install.mode !== "checkout" || !install.checkout) {
    return [
      `Kumi ${version} can't be installed automatically here (mods/kumi-tabs is neither a copy with`,
      "install/manifest.txt nor a link into a git checkout). Reinstall it from",
      `https://github.com/${REPO}/releases/tag/${tag} as the README's Install describes.`,
    ].join("\n");
  }
  const at = shellWord(home);
  return [
    `cd ${shellWord(install.checkout)}`,
    `git fetch --no-tags ${gitUrl} ${tagRefspec(version)}`,
    `# On a branch, "git merge ${tag}" keeps it instead of this checkout.`,
    `git checkout ${tag}`,
    `HERDR_APP_HOME=${at} sh link.sh`,
    "# Reloads Kumi's mods (or restart Herdr).",
    `sh -c '${RELOAD}' sh ${at}`,
  ].join("\n");
}

/** What finishes or undoes a swap apply.sh left midway, in a terminal (apply.sh prints the same). */
export function resumeCommand(dir) {
  return `sh ${shellWord(`${dir}/apply.sh`)} resume ${shellWord(dir)}`;
}

/**
 * conflicts/REPORT.md: what stopped the update and where each side of each file is.
 * @param {{ from: string, to: string, dir: string, home: string, conflicts: { path: string, kind: string }[],
 *   sides: Map<string, string[]> }} report
 */
export function conflictReport({ from, to, dir, home, conflicts, sides }) {
  const rows = conflicts.map(({ path, kind }) => {
    const copies = (sides.get(path) ?? []).map(side => `\`conflicts/${path}.${side}\``).join(", ");
    return `| \`${path}\` | ${kind} | ${copies || "-"} |`;
  });
  return [
    `# Kumi update ${from} → ${to}: conflicts with local edits`,
    "",
    `The update stopped before changing anything: ${conflicts.length} file(s) under \`${home}/mods\` were edited`,
    "here and changed by the release in a way `git merge-file` can't combine.",
    "",
    `Copies are in \`${dir}/\`: \`.local\` (the installed file), \`.base\` (as ${from} shipped it), \`.new\``,
    `(as ${to} ships it) and \`.merged\` (git merge-file's attempt, with conflict markers).`,
    "",
    "| File | Kind | Copies |",
    "|---|---|---|",
    ...rows,
    "",
    "Kinds: merge (edited on both sides), merge-failed (could not be merged), binary, added-both,",
    "deleted-upstream (edited here, removed by the release), deleted-locally (removed here, changed by the release).",
    "",
  ].join("\n");
}

/** The first message of the agent \"Ask an agent\" starts. */
export function agentTask({ from, to, report, home }) {
  return [
    `Kumi (a Herdr layout) stopped its update from ${from} to ${to}: some files under ${home}/mods/kumi-*`,
    `were edited locally and also changed by the release. Nothing was changed. Read ${report}: it lists each`,
    "file with copies of its local, base, new and merged versions.",
    "",
    "Help me keep my edits: for each file, explain what I changed and what the release changed. Then either",
    "1. tell me to run \"Kumi: Replace my edits\" from Herdr's command palette (it backs my edits up, installs",
    "   the release), and afterwards",
    "   re-apply the parts of my edits that still make sense to the new files; or",
    `2. if I prefer, edit the local files in ${home}/mods so they merge cleanly, then I run \"Kumi: Update\" again.`,
    "Don't move or delete mod folders yourself.",
  ].join("\n");
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 (the GitHub blob API's content, line breaks allowed) → bytes. */
export function decodeBase64(text) {
  const clean = String(text).replace(/\s+/g, "");
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error("Not base64");
  const padding = clean.endsWith("==") ? 2 : Number(clean.endsWith("="));
  const bytes = new Uint8Array((clean.length / 4) * 3 - padding);
  let at = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].reduce((sum, k) => sum * 64 + Math.max(0, BASE64.indexOf(clean[i + k])), 0);
    for (const shift of [16, 8, 0]) {
      if (at < bytes.length) bytes[at++] = (n >> shift) & 255;
    }
  }
  return bytes;
}
