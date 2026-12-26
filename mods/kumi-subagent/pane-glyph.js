// kumi: source for the synced program and agent logos. Edit here, then run scripts/sync-eva.sh.
import { div, image, svg } from "gpui-kit";
import { contrast, flat, glyph, glyphColors, sizes } from "./eva.js";

/** @typedef {import("gpui-kit").Color} Color */

// Herdr's table leaves these logos their color (`tint: false`), but each is one shape in one color:
// tinted like the others, they show the state and stand out on their plate.
const ONE_COLOR = new Set(["claude", "amp"]);
// Logos in several colors: what each needs its plate to contrast with. The last three bring a tile
// of their own and read on any plate.
const OWN_INK = Object.freeze({ crush: "#ff6daa", kimi: "#ffffff", antigravity: "#749bff" });
const OWN_TILE = new Set(["codex", "kiro", "pig"]);
const TILE = "#1c1d21";

/**
 * The plate under a logo that keeps its colors: the variant's when the logo reads on it, else the
 * first of the theme's others that does, else the dark tile Herdr draws these logos on. Without a
 * plate it keeps none, unless it would vanish: Kimi's is white, on Light.
 * @param {Record<string, Color>} t @param {any} program @param {Color | null} plate @returns {Color | null}
 */
function plateFor(t, program, plate) {
  if (OWN_TILE.has(program.key)) return plate;
  const ink = OWN_INK[program.key];
  const tile = /** @type {Color} */ (program.tile ?? TILE);
  if (plate === null) return ink && contrast(ink, flat(t.chrome, t.chrome)) < 1.5 ? tile : null;
  if (!ink) return tile;
  return [plate, t.raised, t.solid].find(p => contrast(ink, flat(p, t.chrome)) >= 3) ?? tile;
}

const tints = (/** @type {any} */ p) => Boolean(p?.tint) || ONE_COLOR.has(p?.key);

/**
 * A program's icon alone, null when it has none: tinted with `color` when it takes a tint.
 * @param {import("herdr").Program | undefined} p @param {number} size @param {Color} color
 */
export function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return tints(p) ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

/**
 * The logo of an agent or a program in its square box, the same everywhere in Kumi: 20 px with a
 * 16-px logo, 16 and 12 in Compact. eva.js's `agentVariant()` picks an agent's variant; a shell or
 * another program is always `plain`, whatever is asked: no plate, dim, in a box of the same width.
 * @param {Record<string, Color>} t @param {import("herdr").Program | null | undefined} program
 * @param {import("./eva.js").GlyphVariant} variant
 * @param {{ status?: string | null, size?: number }} [o] `status`: an agent's, when its program isn't known as one; `size`: the box (default `sizes().glyph`)
 */
export function paneGlyph(t, program, variant, o = {}) {
  const s = sizes(), size = o.size ?? s.glyph;
  const shown = program?.agent || o.status ? variant : "plain";
  const { plate, ink } = glyphColors(t, shown);
  const pic = program?.shell ? null : programIcon(program, Math.round(size * s.logo / s.glyph), ink);
  if (pic) {
    const under = tints(program) ? plate : plateFor(t, program, plate);
    return div().flex_none().size(size).flex().items_center().justify_center().when(under !== null, el => el.bg(under)).child(pic);
  }
  let mark = "·";
  if (program?.shell) mark = "$";
  else if (program?.name) mark = [...program.name][0].toUpperCase();
  return glyph(t, mark, size, { variant: shown });
}
