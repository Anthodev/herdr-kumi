const TAB_BUDGET = 110;
const GAP = 6;
const SEGMENT_GAP = 2;
const SEGMENT_PADDING = 4;
export const TOOL_ICON_WIDTH = 24;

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

function toolbarWidth(count, buttons, overflow, editor) {
  let segment = overflow ? morePanelWidth(overflow) : 0;
  if (count) segment += SEGMENT_PADDING + buttons + SEGMENT_GAP * (count - 1 + Number(overflow > 0));
  return editor + segment + (editor && segment ? GAP : 0);
}

/** @template T @param {T[]} panels @param {number} tabRoom @param {number} editorLabelWidth
 * @param {boolean} preferLabels @param {(panel: T) => number} labelWidth */
export function panelToolbar(panels, tabRoom, editorLabelWidth, preferLabels, labelWidth) {
  const budget = tabRoom - TAB_BUDGET;
  const labels = toolbarWidth(panels.length, panels.reduce((sum, p) => sum + labelWidth(p), 0), 0, editorLabelWidth);
  if (preferLabels && labels <= budget) return { labels: true, width: labels, visible: panels, overflow: [] };

  const editor = editorLabelWidth ? TOOL_ICON_WIDTH : 0;
  for (let count = panels.length; count > 0; count--) {
    const width = toolbarWidth(count, count * TOOL_ICON_WIDTH, panels.length - count, editor);
    if (width <= budget) return { labels: false, width, visible: panels.slice(0, count), overflow: panels.slice(count) };
  }
  return { labels: false, width: toolbarWidth(0, 0, panels.length, editor), visible: [], overflow: panels };
}
