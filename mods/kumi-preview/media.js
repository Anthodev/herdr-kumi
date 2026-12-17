// Pictures for image(), which reads only from the Herdr home: a local file is
// copied into data/kumi-preview/, named by its path and modification time; a
// web image, once the person asked, is downloaded there (https only, 5 MB,
// 10 s, image types only). Each is measured: sips on macOS, `file` on Linux, WPF on
// Windows, the SVG's own width/height or viewBox.
import { exec } from "herdr";
import { extension } from "./kinds.js";
import { svgSize } from "./svg-size.js";
import { imageExtension } from "./mime.js";
import { programs, pictureSize } from "./programs.js";
import { readText } from "./viewers/text.js";
import { key, downloadKey } from "./cache-key.js";
import { systemHere, cacheDir } from "./host.js";

// The cache as this computer's programs reach it (host.js), and those programs.
const here = () => programs(systemHere(null));

// Size in pixels of a cached picture, by its name in data/kumi-preview/.
async function measure(name) {
  const file = `${await cacheDir()}/${name}`;
  if (name.endsWith(".svg")) return svgSize(await readText(file));
  return pictureSize((await exec(...here().size(file))).stdout);
}

async function picture(name) {
  const size = await measure(name);
  if (!(size.width > 0 && size.height > 0)) throw new Error("This image format can't be shown");
  return { path: `data/kumi-preview/${name}`, ...size };
}

/** Resolves { path (for image()), width, height } for a local picture. */
export async function stageImage(file) {
  const r = await exec(...here().stage(file, await cacheDir(), key(file), extension(file)));
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot read this image");
  return picture(r.stdout.trim());
}

/** The same for a web image: downloaded, then kept only when it is an image. Each download
 *  has names of its own: two previews fetching the same URL would overwrite each other's file. */
export async function fetchImage(url) {
  const k = downloadKey(url, Date.now(), Math.random()), dir = await cacheDir();
  const r = await exec(...here().fetch(url, dir, k));
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Download failed");
  const ext = imageExtension(r.stdout.trim()), tmp = `${dir}/${k}.download`;
  if (!ext) { await exec(...here().remove(tmp)); throw new Error(`Not an image (${r.stdout.trim()})`); }
  const kept = `${dir}/${k}.${ext}`;
  await exec(...here().move(tmp, kept));
  return picture(`${k}.${ext}`).catch(async (e) => { await exec(...here().remove(kept)); throw e; });
}

/** Drops cached pages and pictures older than two weeks. Await it before staging or rendering:
 *  with that, and the scripts in programs.js touching a cache hit, a prune rarely takes what was
 *  just picked. Not never: one running at the same time may have chosen the file before the touch. */
export function pruneCache() {
  return cacheDir().then((dir) => exec(...here().prune(dir))).catch(() => null);
}
