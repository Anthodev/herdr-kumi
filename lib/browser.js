// Kumi's HTML helper discovers the project and reads remote files itself.
// Only its token URL for the saved file goes to the browser, never a draft.
import { appHome, exec, notify, shared, window } from "herdr";

export const htmlHelper = () => `${appHome()}/mods/kumi-file-editor/html-preview.py`;
export const isHtml = path => /\.html?$/i.test(path);
export const browserAvailable = file => isHtml(file) && shared("names.hidden") !== true;

// Python's quote() path and token_urlsafe(24), on an ephemeral loopback port.
function previewUrl(stdout) {
  const url = stdout.trim();
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/([A-Za-z0-9._~%/-]+)\?__herdr_preview=[A-Za-z0-9_-]{32}$/.exec(url);
  if (!match || Number(match[1]) > 65535 || !isHtml(match[2])) return null;
  for (const part of match[2].split("/")) {
    const name = decodeURIComponent(part);
    if (!name || name === "." || name === ".." || /[/\\\0]/.test(name)) return null;
  }
  return url;
}

export class Browser {
  opening = false;

  /** @param {import("gpui-kit").Context} cx @param {string} file
   * @param {string | null} on @param {() => boolean} current */
  open(cx, file, on, current) {
    const allowed = () => browserAvailable(file) && window()?.visible !== false && current();
    if (this.opening || !allowed()) return;
    this.opening = true;
    cx.spawn(async cx => {
      try {
        if (!allowed()) return;
        const r = await exec("python3", [htmlHelper(), "browser", file, on ?? ""], { timeout: 12000 });
        const url = r.code === 0 && previewUrl(r.stdout);
        if (!url) throw new Error("Invalid HTML preview");
        if (allowed()) cx.open_url(url);
      } catch {
        if (allowed()) notify({ title: "Couldn't open in browser", body: "Check that python3 is installed and the saved file is available.", level: "warning" });
      } finally {
        this.opening = false;
      }
    });
  }
}
