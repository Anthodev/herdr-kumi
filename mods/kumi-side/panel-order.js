/**
 * @param {import("./panel-settings.js").PanelEntry[]} entries
 */
export function arrangePanelSections(entries) {
  const primary = [], other = [];
  for (const entry of entries) {
    if (entry.kind === "builtin" || !entry.installed) primary.push(entry);
    else if (entry.eligible) (entry.enabled ? primary : other).push(entry);
  }
  return { primary, other };
}

export function targetAtGap(from, gap) {
  return gap > from ? gap - 1 : gap;
}

/** @template {{ id: string }} T
 * @param {T[]} items @param {{ id: string }[]} section @param {string} id @param {number} target */
export function movePanelItem(items, section, id, target) {
  const ids = new Set(section.map(entry => entry.id));
  const order = items.filter(item => ids.has(item.id));
  const from = order.findIndex(item => item.id === id);
  if (from < 0 || target < 0 || target >= order.length || from === target) return items;
  const [picked] = order.splice(from, 1);
  order.splice(target, 0, picked);
  let index = 0;
  return items.map(item => ids.has(item.id) ? order[index++] : item);
}
