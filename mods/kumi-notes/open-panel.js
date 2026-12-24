// What a click on a reminder opens: which list, and the layout commands that show Notes, whichever
// half of the side panel it lives in. Pure:
// tests/notes-open-panel.test.mjs runs it.
import { GLOBAL, inGroup, itemOf } from "./items.js";

/** The two halves' stacks, and what is hidden for each (lib/panel-settings.js says why). @type {[string, string][]} */
const ROOMS = [["panel-body", "panel-upper"], ["panel-body-2", "panel-body-2"]];
const PANEL = "panel", CHILD = "notes";

/** @param {any} node @param {string} id @returns {any} */
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
  return null;
}
const holds = (/** @type {any} */ stack) => Boolean(stack?.children?.some((/** @type {any} */ child) => child.id === CHILD));

/** Empty when the layout has no Notes. A closed side panel opens on Notes alone. @param {any} root */
export function openCommands(root) {
  const mine = ROOMS.find(([stack]) => holds(find(root, stack)));
  if (!mine) return [];
  const [stack, room] = mine, closed = Boolean(find(root, PANEL)?.hidden);
  const others = ROOMS.filter(([id, box]) => id !== stack && find(root, id)?.children?.length && !(find(root, box) ?? {}).hidden);
  return [
    { name: "layout.select", args: { stack, child: CHILD } },
    ...[...new Set([stack, room])].filter(id => find(root, id)?.hidden).map(id => ({ name: "layout.show", args: { id } })),
    ...(closed ? others.map(([, id]) => ({ name: "layout.hide", args: { id } })) : []),
    { name: "layout.show", args: { id: PANEL } },
  ];
}

/**
 * The list a reminder's click goes to. None when the task is gone, or when its space can't be shown:
 * `away`, its name (its machine is offline, or still loading).
 * @param {import("./items.js").Data} data @param {string} command "show:<task>" or "list:<list>" @param {{ id: string }[]} spaces @param {(id: string) => boolean} isClosed
 * @returns {{ id: string | null, list: string | null, away: string | null }}
 */
export function targetOf(data, command, spaces, isClosed) {
  const what = command.slice(5), item = command.startsWith("show:") ? itemOf(data, what) : null;
  if (item === undefined) return { id: null, list: null, away: null };
  let list = item ? item.home ?? GLOBAL : what;
  if (item ? inGroup(item, isClosed) : isClosed(list)) list = GLOBAL;
  const id = item?.id ?? null;
  if (list === GLOBAL || spaces.some(s => s.id === list)) return { id, list, away: null };
  // It stands in Global too: it is shown there.
  return item?.global ? { id, list: GLOBAL, away: null } : { id, list: null, away: data.spaces[list]?.name || "Its space" };
}
