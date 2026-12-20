export function glassBase(name) {
  return name.replace(/-(?:100|[1-9]?\d)$/, "");
}

export function showGlassOpacity({ linux, current }, glassThemes) {
  if (!linux) return false;
  const base = glassBase(current);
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

/** Glass Dark's alphas over Mocha, tinted with its text instead of white.
 * @param {Record<string, string>} colors
 */
export function glassCatppuccin(colors) {
  const tint = colors.foreground;
  return {
    ...colors,
    ...glassSurfaces(colors, 0xc2, 0xa6),
    canvas: "#00000000",
    surface: tint + "12",
    raised: tint + "24",
    hover: tint + "0d",
    selected: tint + "1a",
    border: tint + "17",
    input: tint + "2e",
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
