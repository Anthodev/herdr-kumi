// The system for a file here or on `on` (platform.js, systemOf), read from Herdr: its platform,
// and with WSL (Herdr 0.1.19) the distribution's name. And where pictures and PDF pages are cached
// as this system's programs reach it: the Herdr home, which stays on Windows with WSL, so Linux
// programs get it in Linux's form (/mnt/c/…).
import { appHome, exec, settings, window } from "herdr";
import { systemOf } from "./platform.js";

export const systemHere = (on) => systemOf(window()?.platform, on, settings()?.wsl);

let wslHome = null;
/** data/kumi-preview in the Herdr home, for this computer's programs. image() takes it as
 *  `data/kumi-preview/<name>` on every system. */
export async function cacheDir() {
  const app = appHome();
  if (systemHere(null) !== "wsl") return `${app.split("\\").join("/")}/data/kumi-preview`;
  if (wslHome?.app !== app) {
    const r = await exec("wslpath", ["-u", app]);
    if (r.code !== 0 || !r.stdout.trim().startsWith("/")) throw new Error(r.stderr.trim() || "WSL can't reach the Herdr home");
    wslHome = { app, linux: r.stdout.trim().replace(/\/+$/, "") };
  }
  return `${wslHome.linux}/data/kumi-preview`;
}
