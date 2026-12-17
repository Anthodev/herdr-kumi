// kumi: the Panels dialog's icon grid, pure so the Node tests run it: each choice's search words,
// the filter (each word of the query starts a word of the icon's name or of Lucide's tags), and
// the virtual list's lines (a group's head, then its cells in rows).
import { LUCIDE_ICONS } from "./panel-settings.js";

const LUCIDE_NAME = /^[a-z0-9-]+$/;

/**
 * A cell of the grid: choosing it stores `path` ("" clears the choice); it draws `shown` (null:
 * the panel's initial); `name` is its tooltip; `hay` holds its words, each after a space.
 * @typedef {{ path: string, shown: string | null, name: string, hay: string }} IconChoice
 * @typedef {{ key: string, title: string, cells: IconChoice[] }} IconGroup
 * @typedef {{ key: string, head?: string, count?: number, cells?: IconChoice[] }} GridLine
 */

function haystack(choiceName, words) {
  const own = choiceName.toLowerCase();
  return ` ${own} ${own.split(/[-_.\s]+/).join(" ")} ${words.toLowerCase()} `;
}

/** A path's file name, without `.svg`. */
export function iconFileName(path) {
  const file = path.slice(path.lastIndexOf("/") + 1);
  if (file.endsWith(".svg")) return file.slice(0, -".svg".length);
  return file;
}

/** A mod's svg, named and found by its file name. @returns {IconChoice} */
export function fileChoice(path) {
  const choiceName = iconFileName(path);
  return { path, shown: path, name: choiceName, hay: haystack(choiceName, "") };
}

/** The cell that clears the choice: the mod's own icon ("Default"), else its initial ("Initial"). @returns {IconChoice} */
export function resetChoice(modIcon) {
  const choiceName = modIcon ? "Default" : "Initial";
  return { path: "", shown: modIcon || null, name: choiceName, hay: haystack(choiceName, "") };
}

/**
 * Lucide's `index.json` (`[{ n, t }]`) as choices, entries with an unsafe name left out; null when
 * the text is not such a list.
 * @returns {IconChoice[] | null}
 */
export function lucideChoices(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const choices = [];
  for (const entry of list) {
    if (typeof entry?.n !== "string" || !LUCIDE_NAME.test(entry.n)) continue;
    const path = `${LUCIDE_ICONS}/${entry.n}.svg`;
    const words = typeof entry.t === "string" ? entry.t : "";
    choices.push({ path, shown: path, name: entry.n, hay: haystack(entry.n, words) });
  }
  return choices;
}

/** The query's words, in lower case. */
export function queryWords(query) {
  return String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * The groups with only the cells matching every word of the query, empty groups left out.
 * @param {IconGroup[]} groups
 * @returns {IconGroup[]}
 */
export function filterGroups(groups, query) {
  const words = queryWords(query);
  const shown = [];
  for (const group of groups) {
    const cells = group.cells.filter(cell => words.every(word => cell.hay.includes(` ${word}`)));
    if (cells.length > 0) shown.push({ ...group, cells });
  }
  return shown;
}

/** How many `cell` px cells, `gap` px apart, fit in `width` px: at least one. */
export function gridColumns(width, cell, gap) {
  return Math.max(1, Math.floor((width + gap) / (cell + gap)));
}

/**
 * The virtual list's lines: each group's head, then its cells in rows of `columns`. A row's key
 * names its group and first cell, so a click still finds the row it was on.
 * @param {IconGroup[]} groups
 * @returns {GridLine[]}
 */
export function gridLines(groups, columns) {
  const lines = [];
  for (const group of groups) {
    lines.push({ key: `${group.key}:head`, head: group.title, count: group.cells.length });
    for (let at = 0; at < group.cells.length; at += columns) {
      const cells = group.cells.slice(at, at + columns);
      lines.push({ key: `${group.key}:${cells[0].path}`, cells });
    }
  }
  return lines;
}

/** The column at `x` px from the rows' left edge; -1 in a gap or past the last column. */
export function columnAt(x, cell, gap, columns) {
  if (!Number.isFinite(x) || x < 0) return -1;
  const column = Math.floor(x / (cell + gap));
  if (column >= columns || x - column * (cell + gap) >= cell) return -1;
  return column;
}
