// What the context menu and the keys do with a path: open it in its app, show it in the
// Finder, copy it, or type "@path" into the tab's agent.
//
// Adapted from cybertron288/herdr-mods `filetree` (MIT, (c) 2026 cybertron288).
// See THIRD_PARTY_NOTICES.md.
import { agents, exec, focused, notify, panes, run, settings, window } from "herdr";
import { psQuote } from "./disk-rules.js";
import { hostSystem } from "./paths.js";
import { relTo } from "./tree.js";

// With WSL (Herdr 0.1.19) the path is Linux's and Windows opens it: Explorer, through WSL's
// interop, with the path in Windows' form (\\wsl.localhost\… or C:\…). Explorer ends with 1 even
// when it did what it was asked: whether the file is there is told beforehand. `$2` is "/select,"
// for Reveal, as its own argument (see revealExternal).
export const WSL_EXPLORER = `
command -v explorer.exe >/dev/null || { echo "Windows can't be reached from WSL: is its interop off?" >&2; exit 1; }
[ -e "$1" ] || { echo "This file is gone" >&2; exit 1; }
w=$(wslpath -w "$1") || exit 1
if [ -n "$2" ]; then explorer.exe "$2" "$w"; else explorer.exe "$w"; fi
exit 0`;
const wsl = () => hostSystem(window()?.platform, settings()?.wsl) === "wsl";

/** kumi: the program that opens a file, per system, as early returns rather than nested ternaries.
 *  @returns {[string, string[]]} */
function opener(abs) {
  const platform = window()?.platform;
  if (wsl()) return ["sh", ["-c", WSL_EXPLORER, "open", abs]];
  if (platform === "macos") return ["open", ["--", abs]];
  if (platform === "windows") return ["powershell", ["-NoProfile", "-Command", `Invoke-Item -LiteralPath ${psQuote(abs)}`]];
  return ["xdg-open", [abs]];
}

// This computer only.
export async function openExternal(abs) {
  const [program, args] = opener(abs);
  const r = await exec(program, args);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "No app opens this file");
}

// This computer only.
export async function revealExternal(abs) {
  const platform = window()?.platform;
  if (wsl()) {
    const r = await exec("sh", ["-c", WSL_EXPLORER, "reveal", abs, "/select,"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot show this file");
    return;
  }
  // Explorer ends with 1 even when it showed the file: on Windows, a path that is gone is
  // what can be told beforehand.
  if (platform === "windows") {
    const r = await exec("powershell", ["-NoProfile", "-Command", `if (-not (Test-Path -LiteralPath ${psQuote(abs)})) { exit 1 }`]);
    if (r.code !== 0) throw new Error("Cannot show this file: it is gone");
    // "/select," and the path as two arguments: as one, the quotes exec puts around a path
    // with a space enclose the switch too, and Explorer opens its default folder instead.
    await exec("explorer.exe", ["/select,", abs.split("/").join("\\")]);
    return;
  }
  const r = platform === "macos" ? await exec("open", ["-R", "--", abs]) : await exec("xdg-open", [abs.replace(/\/[^/]*$/, "") || "/"]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot show this file");
}

export function copy(cx, text) {
  cx.write_to_clipboard(text);
  notify({ title: "Copied", body: text, level: "info", timeout: 3500 });
}

// Types "@path " into the agent of the shown tab: through the clipboard (terminal.paste is
// the only way to type into a terminal), which is put back a moment later when it still
// holds the path: what the user copied meanwhile stays. Only text can be put back; other
// content (an image) is gone, and the clipboard is emptied rather than left with the path.
// The agent's pane takes the keyboard so a question can follow. The path is relative to the
// agent's folder when it lies inside it.
export function sendToAgent(cx, abs) {
  const f = focused(), fp = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const inTab = agents().filter((a) => a.tab === f?.tab);
  const address = (fp?.status && fp.terminal) || (inTab.find((a) => a.focused) ?? inTab[0])?.address;
  if (!address) { notify({ title: "No agent in this tab", body: "Start one, then send the path again", level: "warning", timeout: 4500 }); return; }
  const cwd = panes().find((p) => p.terminal === address)?.cwd;
  const rel = relTo(cwd, abs), path = rel || abs;
  const text = `@${/\s/.test(path) ? `"${path}"` : path} `;
  const before = cx.read_from_clipboard();
  cx.write_to_clipboard(text);
  run("pane.focus", { terminal: address });
  run("terminal.paste");
  cx.timer.after(600, (cx) => { if (cx.read_from_clipboard() === text) cx.write_to_clipboard(before ?? ""); });
}
