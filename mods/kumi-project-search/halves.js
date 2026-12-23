// kumi: the layout commands that open and close Search in its half of the side panel, as values
// (tests/search-halves.test.mjs runs this in node). A layout with one stack gets upstream's own commands.

/**
 * What the key-only copy shows (see main.js): Search in its stack, in the side panel.
 * @typedef {{ stack?: string, child?: string, panel?: string }} Show
 */

function find(node, id) {
  if (!node || !id) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
  return null;
}

const command = (name, args) => ({ name, args });

// The halves' stacks, and what is hidden for each: the upper one's column (lib/panel-settings.js says why).
const ROOMS = new Map([["panel-body", "panel-upper"], ["panel-body-2", "panel-body-2"]]);

const roomOf = (/** @type {any} */ root, /** @type {string | undefined} */ stack) => find(root, ROOMS.get(stack)) ?? find(root, stack);

/** The side panel's other half, when it shows something. @param {any} root @param {Show} show */
function othersShown(root, { stack, panel }) {
  const column = find(root, panel);
  return [...ROOMS.keys()].filter(id => id !== stack && find(column, id)?.children?.length)
    .map(id => roomOf(column, id)).filter(room => !room.hidden);
}

/** Whether a stack holds a child: `back`'s Files, unless it lives in the other half. @param {any} root @param {Show | null} at */
export function holdsChild(root, at) {
  return Boolean(at?.child && find(root, at.stack)?.children?.some(child => child.id === at.child));
}

/** @param {any} root @param {Show} show */
export function isShown(root, show) {
  const stack = find(root, show.stack);
  return stack?.active === show.child && !stack.hidden && !roomOf(root, show.stack).hidden && !find(root, show.panel)?.hidden;
}

/** Search in its half. A closed side panel opens on it alone. @param {any} root @param {Show | undefined} show */
export function openCommands(root, show) {
  const commands = [];
  if (show?.stack && show.child) {
    commands.push(command("layout.select", { stack: show.stack, child: show.child }));
    for (const node of new Set([find(root, show.stack), roomOf(root, show.stack)])) if (node?.hidden) commands.push(command("layout.show", { id: node.id }));
  }
  if (!show?.panel) return commands;
  const others = find(root, show.panel)?.hidden ? othersShown(root, show) : [];
  return [...commands, ...others.map(({ id }) => command("layout.hide", { id })), command("layout.show", { id: show.panel })];
}

/** Back to Files in the same half, else that half closes, and the side panel with its last one. @param {any} root @param {Show} show */
export function closeCommands(root, show) {
  const back = find(find(root, show.stack), show.child)?.content?.props?.back;
  if (holdsChild(root, back)) return [command("layout.select", { stack: back.stack, child: back.child })];
  if (holdsChild(root, { stack: show.stack, child: "files" })) return [command("layout.select", { stack: show.stack, child: "files" })];
  if (!show.panel) return [];
  return [command("layout.hide", { id: othersShown(root, show).length ? roomOf(root, show.stack).id : show.panel })];
}
