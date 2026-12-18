// An agent's effective state: its own, unless a helper is working. Pure, so
// tests/effective-status.test.mjs runs it in node.

// Agents by urgency, for the sections and the folded summaries across agents.
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
/** @param {any} k @param {Map<string, any>} listed */
export const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  if (s === "error") return "blocked"; // kumi: if, not nested ternaries
  return s === "done" ? "idle" : s;
};

// kumi: the state a row shows. Blocked stays blocked; a working helper makes the parent
// working -- done included: a Pi agent can signal done while its detached child still
// works. A blocked or done helper never pulls an unfolded row out of its own state.
/** @param {string | null} own @param {any[]} subs `kidStatus` of every descendant, depth first */
export function effectiveStatus(own, subs = []) {
  if (own === "blocked") return "blocked";
  if (subs.includes("working")) return "working";
  return own ?? null;
}

// kumi: the urgency `rankOf` sorts by, as before: a blocked helper ranks blocked even
// though the row does not show it. Only the working helper under a done parent is new.
/** @param {string | null} own @param {any[]} subs `kidStatus` of every descendant, depth first */
export function rankStatus(own, subs = []) {
  if (own === "blocked" || subs.includes("blocked")) return "blocked";
  return effectiveStatus(own, subs);
}
