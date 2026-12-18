// The updater's programs: each step is one `sh -c` with its paths as arguments, never pasted into the shell
// code. Herdr's fs can't rename, copy, chmod or hash (crypto.subtle panics), and fetch damages binaries, so
// curl, tar, sha256sum, git, cp, mv and rm do it. Linux first; macOS falls back where a tool differs
// (shasum, no setsid, no /proc).

/**
 * @typedef {{ code: number, stdout: string, stderr: string }} ExecResult
 * @typedef {(command: string, args?: string[], options?: { cwd?: string, timeout?: number }) => Promise<ExecResult>} Exec
 */

export class ShellError extends Error { }

const SHORT_MS = 30_000;
/** Downloads, hashing ~3,000 files and git fetch. */
export const LONG_MS = 300_000;
// Git variables a caller's environment may hold would point git elsewhere (apply.sh's git_env unsets the same).
const GIT_VARS = Object.freeze(["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_NAMESPACE"]);
const GIT = ["env", ...GIT_VARS.flatMap(name => ["-u", name]), "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "git"];
/** GIT for a shell script: the variable names are constants, safe to paste. */
const GIT_SH = `env ${GIT_VARS.map(name => `-u ${name}`).join(" ")} GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 git`;

/** @param {Exec} exec @param {string} script @param {string[]} [args] */
export function sh(exec, script, args = [], { cwd = undefined, timeout = SHORT_MS } = {}) {
  return exec("sh", ["-c", script, "sh", ...args], cwd ? { cwd, timeout } : { timeout });
}

function failure(what, result) {
  const detail = (result.stderr || result.stdout || "").trim().split("\n").slice(-3).join(" ").slice(0, 400);
  return new ShellError(`${what} failed (exit ${result.code})${detail ? `: ${detail}` : ""}`);
}

/** Runs `script`; its stdout, or a ShellError naming `what`. @param {Exec} exec */
export async function shOk(exec, what, script, args = [], options = {}) {
  const result = await sh(exec, script, args, options);
  if (result.code !== 0) throw failure(what, result);
  return result.stdout;
}

/** @param {string} text */
export function lines(text) {
  return text.split("\n").filter(line => line !== "");
}

/** `git` with a clean git environment. @param {Exec} exec @param {string[]} args */
export function git(exec, args, timeout = SHORT_MS) {
  return exec(GIT[0], [...GIT.slice(1), ...args], { timeout });
}

/** The physical path of a folder, or null when it isn't one. @param {Exec} exec */
export async function physical(exec, path) {
  const result = await sh(exec, 'cd -P -- "$1" 2>/dev/null && pwd -P', [path]);
  return result.code === 0 ? result.stdout.trim() || null : null;
}

/** Whether `path` is a symbolic link. @param {Exec} exec */
export async function isLink(exec, path) {
  const result = await sh(exec, '[ -L "$1" ]', [path]);
  return result.code === 0;
}

/** The `kumi-*` entries of `mods` that are links. @param {Exec} exec */
export async function linkedMods(exec, mods) {
  const out = await shOk(exec, "Listing mods",
    'for m in "$1"/kumi-*; do if [ -L "$m" ]; then printf "%s\\n" "${m##*/}"; fi; done', [mods]);
  return lines(out);
}

/** The regular files among `paths`. @param {Exec} exec @param {string[]} paths */
export async function existingFiles(exec, paths) {
  if (!paths.length) return new Set();
  const out = await shOk(exec, "Looking for files", 'for f do if [ -f "$f" ]; then printf "%s\\n" "$f"; fi; done', paths);
  return new Set(lines(out));
}

/** rm -rf of folders the updater owns (its journal and work folders). @param {Exec} exec @param {string[]} paths */
export async function removeAll(exec, paths) {
  if (paths.length) await shOk(exec, "Removing work files", 'rm -rf -- "$@"', paths, { timeout: LONG_MS });
}

/** @param {Exec} exec @param {string[]} paths */
export async function makeDirs(exec, paths) {
  if (paths.length) await shOk(exec, "Creating folders", 'mkdir -p -- "$@"', paths);
}

/** Removes the empty folders under `path` and `path` itself when empty. @param {Exec} exec */
export async function pruneEmpty(exec, path) {
  await sh(exec, 'if [ -d "$1" ]; then find "$1" -depth -type d -empty -exec rmdir {} \\; 2>/dev/null; fi; exit 0', [path]);
}

/** Moves `from` to `to`, never over an existing path (then `to-2`, `to-3`…); the path used. @param {Exec} exec */
export async function moveAside(exec, from, to) {
  const out = await shOk(exec, "Moving a backup", [
    'dest=$2; n=1',
    'while [ -e "$dest" ] || [ -L "$dest" ]; do n=$((n + 1)); dest="$2-$n"; done',
    'mkdir -p -- "${dest%/*}" && mv -- "$1" "$dest" && printf "%s\\n" "$dest"',
  ].join("\n"), [from, to]);
  return out.trim();
}

/**
 * Files (not links or folders) under `cwd`/`root`, relative to `cwd`, sorted. `pattern`: find's -path.
 * @param {Exec} exec
 */
export async function listFiles(exec, cwd, root, pattern = "*") {
  const out = await shOk(exec, "Listing files", 'find "$1" -mindepth 1 -path "$2" -type f | LC_ALL=C sort', [root, pattern],
    { cwd, timeout: LONG_MS });
  return lines(out);
}

// One git process for every file when git is there (its SHA-256 blob ids are the manifest's), else the
// same id by hand: sha256("blob <size>\0" + content). One id per line, in the list's order.
const HASH = [
  'list=$1; gd=$2',
  'if command -v git >/dev/null 2>&1; then',
  '  if [ -d "$gd" ] || git init -q --bare --object-format=sha256 "$gd" >/dev/null 2>&1; then',
  '    if git --git-dir="$gd" hash-object --no-filters --stdin-paths < "$list" > "$list.ids" 2>/dev/null; then',
  '      cat "$list.ids"; exit 0',
  '    fi',
  '  fi',
  'fi',
  'sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi; }',
  'while IFS= read -r f; do',
  '  n=$(($(wc -c < "$f"))) || exit 1',
  '  h=$({ printf "blob %d\\0" "$n"; cat "$f"; } | sum) || exit 1',
  '  printf "%s\\n" "${h%% *}"',
  'done < "$list"',
].join("\n");

/**
 * Blob ids of `paths` (relative to `cwd`) → Map path → id. `scratch`: a folder of the updater's for the
 * list and git's throwaway object store.
 * @returns {Promise<Map<string, string>>}
 * @param {Exec} exec
 * @param {(path: string, text: string) => Promise<unknown>} writeFile
 * @param {string[]} paths
 */
export async function hashFiles(exec, writeFile, cwd, paths, scratch, name = "hash") {
  if (!paths.length) return new Map();
  const list = `${scratch}/${name}.list`;
  await writeFile(list, paths.map(path => `${path}\n`).join(""));
  const out = lines(await shOk(exec, "Hashing files", HASH, [list, `${scratch}/hasher.git`], { cwd, timeout: LONG_MS }));
  if (out.length !== paths.length || !out.every(id => /^[0-9a-f]{64}$/.test(id))) {
    throw new ShellError(`Hashing files gave ${out.length} ids for ${paths.length} files`);
  }
  return new Map(paths.map((path, index) => [path, out[index]]));
}

/** The text files among `paths` (relative to `cwd`): no NUL byte, as git tells text from binary. @param {Exec} exec */
export async function textFiles(exec, cwd, paths) {
  if (!paths.length) return new Set();
  const out = await shOk(exec, "Reading files", [
    'for f do',
    '  if [ "$(LC_ALL=C tr -d "\\000" < "$f" | wc -c)" -eq "$(wc -c < "$f")" ]; then echo text; else echo binary; fi',
    'done',
  ].join("\n"), paths, { cwd, timeout: LONG_MS });
  const kinds = lines(out);
  return new Set(paths.filter((_, index) => kinds[index] === "text"));
}

/** @param {Exec} exec @returns {Promise<{ sha256: string, size: number }>} */
export async function fileDigest(exec, path) {
  const out = await shOk(exec, "Hashing the archive", [
    'if command -v sha256sum >/dev/null 2>&1; then h=$(sha256sum < "$1"); else h=$(shasum -a 256 < "$1"); fi || exit 1',
    'printf "%s %s\\n" "${h%% *}" "$(($(wc -c < "$1")))"',
  ].join("\n"), [path], { timeout: LONG_MS });
  const [sha256, size] = out.trim().split(" ");
  return { sha256, size: Number(size) };
}

/**
 * curl to `file`: https only (redirects too) from GitHub, plain http from a loopback test source, which
 * may not redirect at all (it would leave 127.0.0.1); 50 MB at most.
 * @param {Exec} exec
 * @param {"github" | "loopback"} kind
 */
export async function download(exec, url, file, kind) {
  const loopback = kind === "loopback";
  const proto = loopback ? "=http" : "=https";
  // 50: curl's own default.
  const redirects = loopback ? "0" : "50";
  await shOk(exec, `Downloading ${url}`, [
    'mkdir -p -- "${2%/*}" || exit 1',
    'curl -fsSL --proto "$3" --proto-redir "$3" --max-redirs "$4" --max-filesize 50M --connect-timeout 20 -o "$2.part" -- "$1" &&',
    '  mv -f -- "$2.part" "$2"',
  ].join("\n"), [url, file, proto, redirects], { timeout: LONG_MS });
}

/** `tar -tzvf` in the C locale, for blob.js parseTarListing. @param {Exec} exec */
export function tarListing(exec, archive) {
  return shOk(exec, "Listing the archive", 'LC_ALL=C tar -tzvf "$1"', [archive], { timeout: LONG_MS });
}

/**
 * Extracts `members` of `archive` (herdr-kumi/…) into `into`, a fresh folder. A member missing from the
 * archive isn't an error: the caller checks what came out.
 * @param {Exec} exec @param {string[]} members
 */
export async function extract(exec, archive, into, members) {
  await shOk(exec, "Extracting the archive", [
    'a=$1; d=$2; shift 2',
    'rm -rf -- "$d" && mkdir -p -- "$d" || exit 1',
    'tar -xzf "$a" -C "$d" --no-same-owner -- "$@" 2>/dev/null; exit 0',
  ].join("\n"), [archive, into, ...members], { timeout: LONG_MS });
}

// Each line: source TAB destination TAB mode ("755", "644" or empty to keep the copy's).
const COPY = [
  'tab=$(printf "\\t")',
  'while IFS=$tab read -r src dst mode; do',
  '  mkdir -p -- "${dst%/*}" && cp -p -- "$src" "$dst" || exit 1',
  '  if [ -n "$mode" ]; then chmod -- "$mode" "$dst" || exit 1; fi',
  'done < "$1"',
].join("\n");

/**
 * Copies files with cp -p (exec bits kept), then chmod to `mode` when given.
 * @param {Exec} exec
 * @param {(path: string, text: string) => Promise<unknown>} writeFile
 * @param {{ from: string, to: string, mode?: string }[]} copies
 */
export async function copyFiles(exec, writeFile, copies, list) {
  if (!copies.length) return;
  await writeFile(list, copies.map(({ from, to, mode }) => `${from}\t${to}\t${mode ?? ""}\n`).join(""));
  await shOk(exec, "Copying files", COPY, [list], { timeout: LONG_MS });
}

/**
 * `git merge-file -p local base new > out`: its exit status (plan.js mergeOutcome), 1 (a conflict) without git.
 * @param {Exec} exec
 */
export async function mergeFile(exec, local, base, next, out) {
  const result = await sh(exec, [
    'command -v git >/dev/null 2>&1 || exit 1',
    'mkdir -p -- "${4%/*}" || exit 255',
    'git merge-file -p -L local -L base -L new -- "$1" "$2" "$3" > "$4"',
  ].join("\n"), [local, base, next, out], { timeout: LONG_MS });
  return result.code;
}

/** Whether the PID in `pidFile` is a live apply.sh (its command line, not only kill -0: PIDs get reused). @param {Exec} exec */
export async function applyRunning(exec, pidFile) {
  const result = await sh(exec, [
    'pid=$(cat -- "$1" 2>/dev/null) || exit 1',
    'case $pid in ""|*[!0-9]*) exit 1 ;; esac',
    'kill -0 "$pid" 2>/dev/null || exit 1',
    'ps -o args= -p "$pid" 2>/dev/null | grep -q "apply\\.sh"',
  ].join("\n"), [pidFile]);
  return result.code === 0;
}

/** Written by the updater (never downloaded): runs apply.sh and records how it ended in `exit`. */
export const LAUNCHER = [
  "#!/bin/sh",
  "# Written by kumi-tabs' updater: runs apply.sh away from kumi-tabs, which the swap reloads,",
  "# and records how it ended (\"<command> <status>\") in <journal-dir>/exit.",
  "cd / || exit 1",
  'rm -f -- "$2/exit"',
  'sh "$2/apply.sh" "$1" "$2" </dev/null >>"$2/launch.log" 2>&1',
  'printf "%s %s\\n" "$1" "$?" > "$2/exit.tmp" && mv -f -- "$2/exit.tmp" "$2/exit"',
  "",
].join("\n");

/**
 * Starts `<dir>/launch.sh <command> <dir>` in its own session and returns at once: the swap outlives
 * kumi-tabs' reload and exec's timeout.
 * @param {Exec} exec
 */
export async function launch(exec, dir, command) {
  await shOk(exec, `Starting apply.sh ${command}`, [
    'if command -v setsid >/dev/null 2>&1; then',
    '  setsid sh "$1" "$2" "$3" </dev/null >/dev/null 2>&1 &',
    'else',
    '  nohup sh "$1" "$2" "$3" </dev/null >/dev/null 2>&1 &',
    'fi',
  ].join("\n"), [`${dir}/launch.sh`, command, dir]);
}

/** The PID of the process exec runs programs for (Herdr), or 0. @param {Exec} exec */
export async function hostPid(exec) {
  const result = await sh(exec, 'printf "%s\\n" "$PPID"');
  const pid = Number(result.stdout.trim());
  return result.code === 0 && Number.isSafeInteger(pid) && pid > 1 ? pid : 0;
}

/** Whether a process `pid` runs (kill -0). @param {Exec} exec */
export async function pidAlive(exec, pid) {
  const result = await sh(exec, 'kill -0 "$1" 2>/dev/null', [String(pid)]);
  return result.code === 0;
}

/**
 * The running Herdr's binary (its /proc exe on Linux, its ps command path elsewhere), else `herdr-app` on
 * PATH; null when none.
 * @param {Exec} exec
 */
export async function locateHerdrApp(exec) {
  const result = await sh(exec, [
    'for p in "$(readlink "/proc/$PPID/exe" 2>/dev/null)" "$(ps -o comm= -p "$PPID" 2>/dev/null)"; do',
    '  case $p in */herdr-app) if [ -x "$p" ]; then printf "%s\\n" "$p"; exit 0; fi ;; esac',
    'done',
    'command -v herdr-app',
  ].join("\n"));
  return result.code === 0 ? result.stdout.trim() || null : null;
}

/**
 * A checkout's git state: its top folder (physical), whether HEAD is on a branch, tracked files edited,
 * HEAD and the commit of tag `v<version>`.
 * @param {Exec} exec
 * @returns {Promise<{ top: string | null, branch: boolean, dirty: boolean, head: string, tag: string }>}
 */
export async function checkoutState(exec, checkout, version) {
  const out = await shOk(exec, "Reading the checkout", [
    'K=$1; V=$2',
    `g() { ${GIT_SH} -C "$K" "$@"; }`,
    'top=$(g rev-parse --show-toplevel 2>/dev/null) || { echo "top"; exit 0; }',
    'printf "top %s\\n" "$(cd -P -- "$top" && pwd -P)"',
    'if g symbolic-ref -q HEAD >/dev/null 2>&1; then echo branch; fi',
    'if [ -n "$(g status --porcelain --untracked-files=no 2>/dev/null)" ]; then echo dirty; fi',
    'printf "head %s\\n" "$(g rev-parse --verify -q HEAD 2>/dev/null)"',
    'printf "tag %s\\n" "$(g rev-parse --verify -q "refs/tags/v$V^{commit}" 2>/dev/null)"',
  ].join("\n"), [checkout, version]);
  const found = new Map(lines(out).map(line => [line.split(" ")[0], line.slice(line.indexOf(" ") + 1)]));
  const value = key => (found.has(key) && found.get(key) !== key ? found.get(key).trim() : "");
  return { top: value("top") || null, branch: found.has("branch"), dirty: found.has("dirty"), head: value("head"), tag: value("tag") };
}
