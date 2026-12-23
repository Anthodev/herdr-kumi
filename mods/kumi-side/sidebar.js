import { layout, layoutOptions, run, setShared, shared, window } from "herdr";

export const SIDEBAR = { id: "sidebar" };
export const DEFAULT_SIDEBAR_WIDTH = 268;
export const expanded = width => typeof width === "number" && width >= 160;
export const railWidth = () => window()?.platform === "macos" ? 76 : 44;
export const sidebarMode = () => layoutOptions().sidebar_button === "hide" ? "hide" : "rail";
// The top bar's Layout and fold buttons, in the chosen order: Layout first, or swapped.
export const orderedTopButtons = (layoutButton, toggleButton) =>
  layoutOptions().sidebar_icon_order === "reverse" ? [toggleButton, layoutButton] : [layoutButton, toggleButton];
export const sidebarWidthKey = (name = shared("layout")) => JSON.stringify(["sidebar.width", name]);
export const resizeSidebar = px => run("layout.resize", { ...SIDEBAR, px });
// The space before the tabs and the status row, for a sidebar beside them: hidden with it.
export const INSETS = [{ id: "tabs-inset" }, { id: "status-inset" }];
export const hideSidebar = () => { for (const node of [SIDEBAR, ...INSETS]) run("layout.hide", node); };
export const showSidebar = () => { for (const node of [SIDEBAR, ...INSETS]) run("layout.show", node); };

export function rememberWidth(root, sidebar) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  const source = root?.cloned_from?.name;
  const inherited = [
    sidebar.size?.px,
    source ? shared(sidebarWidthKey(source)) : null,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function toggleSidebar() {
  const root = layout();
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    // kumi: if/else, not nested ternaries.
    let next = DEFAULT_SIDEBAR_WIDTH;
    if (expanded(width)) next = width;
    else if (expanded(remembered)) next = Number(remembered);
    resizeSidebar(next);
    if (sidebar.hidden) showSidebar();
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (sidebarMode() === "hide") hideSidebar();
  else resizeSidebar(railWidth());
}
