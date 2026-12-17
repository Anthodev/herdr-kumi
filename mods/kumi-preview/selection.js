// kumi: the rendered Markdown views' selections, for the floating window's Ctrl+C (preview.js
// key()). There the window, not the view, holds the keyboard, so each view's settled selection
// (on_selection_change) is kept here by view id, and the window copies them.
// Pure (no Herdr imports), so tests/kumi-preview.test.mjs runs it in node.

/** Keeps view `id`'s settled selection in `selected` (a Map), or drops it when cleared. */
export function remember(selected, id, selection) {
  if (selection?.text) selected.set(id, selection.text);
  else selected.delete(id);
}

/** Drops the selections of views no longer drawn; `ids`: the views drawn now. */
export function keepShown(selected, ids) {
  for (const id of selected.keys()) if (!ids.includes(id)) selected.delete(id);
}

/** Forgets every reported selection when the views are drawn anew (a jump to a heading, a round
 * trip through Raw): they lose their highlight without reporting a cleared selection. */
export function forgetOnRedraw(state) {
  const view = state.raw ? "raw" : `from:${state.from ?? ""}`;
  if (state.view === view) return;
  state.selected.clear();
  state.view = view;
}

/** The text selected in views `ids`, in their order, a blank line between two; null if none. */
export function selectedText(selected, ids) {
  const parts = ids.map((id) => selected.get(id)).filter(Boolean);
  return parts.length ? parts.join("\n\n") : null;
}
