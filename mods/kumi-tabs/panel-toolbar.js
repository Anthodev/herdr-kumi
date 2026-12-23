const TAB_BUDGET = 110;
/** The canvas between two cells of the top row. */
export const CELL_GAP = 2;
/** An icon's cell, in Normal density. */
export const TOOL_ICON_WIDTH = 36;

/**
 * kumi: whether a panel entry (panel-settings.js' panelEntries) may get a button: chosen, and its mod
 * installed. A builtin whose mod folder is missing (GitLab without gitlab-reviews) gets none, so no
 * click selects or shows a block whose mod Herdr cannot load.
 * @param {{ enabled: boolean, installed: boolean }} entry
 */
export function panelHasButton(entry) {
  return entry.enabled === true && entry.installed === true;
}

export function panelBecameUnavailable(previous, available, id) {
  return previous?.includes(id) === true && !available.includes(id);
}

/** @param {number} count */
export function morePanelWidth(count) {
  return 36 + Math.max(0, String(count).length - 2) * 8;
}

/** @param {number} count */
export function moreTabsWidth(count) {
  return 30 + String(count).length * 8;
}

/**
 * The most the shown tab may take of the tabs' room: the chips of the tabs scrolled out on either
 * side stay clear of it, down to a width that still names it.
 * @param {number} room @param {number} index of the shown tab @param {number} count of tabs
 */
export function shownTabWidth(room, index, count) {
  if (!Number.isFinite(room)) return room;
  const before = index > 0 ? moreTabsWidth(index) + CELL_GAP : 0;
  const after = index < count - 1 ? moreTabsWidth(count - 1 - index) + CELL_GAP : 0;
  return Math.max(0, Math.min(room, 92), room - before - after);
}

/** @param {number[]} cells */
const rowWidth = cells => cells.reduce((sum, w) => sum + w, 0) + CELL_GAP * Math.max(0, cells.length - 1);

/**
 * The cells that fit: the Editor's (`editorLabelWidth` 0: none), then the panels in order, those
 * left out behind one more cell.
 * @template T @param {T[]} panels @param {number} tabRoom @param {number} editorLabelWidth
 * @param {boolean} preferLabels @param {(panel: T) => number} labelWidth @param {number} [cell] an icon's cell
 */
export function panelToolbar(panels, tabRoom, editorLabelWidth, preferLabels, labelWidth, cell = TOOL_ICON_WIDTH) {
  const budget = tabRoom - TAB_BUDGET;
  const labels = rowWidth([...(editorLabelWidth ? [editorLabelWidth] : []), ...panels.map(labelWidth)]);
  if (preferLabels && labels <= budget) return { labels: true, width: labels, visible: panels, overflow: [] };

  const editor = editorLabelWidth ? [cell] : [];
  const widthOf = (/** @type {number} */ count) => {
    const left = panels.length - count;
    return rowWidth([...editor, ...Array(count).fill(cell), ...(left ? [morePanelWidth(left)] : [])]);
  };
  let count = panels.length;
  while (count > 0 && widthOf(count) > budget) count--;
  return { labels: false, width: widthOf(count), visible: panels.slice(0, count), overflow: panels.slice(count) };
}
