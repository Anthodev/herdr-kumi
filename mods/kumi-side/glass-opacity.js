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

/** Glass Dark's alphas over Mocha, tinted with its text instead of white.
 * @param {Record<string, string>} colors
 */
export function glassCatppuccin(colors) {
  const tint = colors.foreground;
  return {
    ...colors,
    background: colors.background + "c2",
    chrome: colors.chrome + "a6",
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
  const alpha = Math.round(opacity * 255 / 100).toString(16).padStart(2, "0");
  const { colors } = theme;
  return {
    ...theme,
    colors: {
      ...colors,
      background: colors.background.slice(0, 7) + alpha,
      chrome: colors.chrome.slice(0, 7) + alpha,
    },
  };
}
