// kumi: source for the synced Glass palettes. Edit here, then run scripts/sync-eva.sh.
export function glassBase(name) {
  return name.replace(/-(?:100|[1-9]?\d)$/, "");
}

export function showGlassOpacity({ linux, current }, glassThemes) {
  if (!linux) return false;
  const base = glassBase(current).replace(/^(kumi-glass-(?:dark|light))-accent$/, "$1");
  return glassThemes.some(entry => entry.theme === base);
}

/** @param {unknown} value */
export function glassOpacity(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

export function parseGlassOpacity(text) {
  const value = text.trim();
  return /^\d{1,3}$/.test(value) ? glassOpacity(Number(value)) : null;
}

function withAlpha(color, alpha) {
  return color.slice(0, 7) + alpha.toString(16).padStart(2, "0");
}

function glassSurfaces(colors, alpha, chromeAlpha = alpha) {
  // Popovers retain 15% of the background's transparency.
  const popoverAlpha = Math.round(255 - (255 - alpha) * 0.15);
  return {
    background: withAlpha(colors.background, alpha),
    chrome: withAlpha(colors.chrome, chromeAlpha),
    popover: withAlpha(colors.popover ?? colors.background, popoverAlpha),
  };
}

/** Glass over Mocha: its lines and quiet fills tinted with its text, its selection with the accent.
 * @param {Record<string, string>} colors
 */
export function glassCatppuccin(colors) {
  const tint = colors.foreground;
  return {
    ...colors,
    ...glassSurfaces(colors, 0xd1, 0xc7),
    canvas: "#00000000",
    surface: tint + "12",
    raised: tint + "2e",
    hover: colors.accent + "12",
    selected: colors.accent + "24",
    border: tint + "1f",
    input: tint + "38",
    // Lighter than on Mocha's own surfaces: the desktop shows through.
    muted: "#b9c0da",
    dim: "#949ab3",
    idle: "#949ab3",
    unknown: "#949ab3",
  };
}

/** @param {{ colors: Record<string, string> }} theme */
export function withGlassOpacity(theme, opacity) {
  const alpha = Math.round(opacity * 255 / 100);
  return {
    ...theme,
    colors: { ...theme.colors, ...glassSurfaces(theme.colors, alpha) },
  };
}
