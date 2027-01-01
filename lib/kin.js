// One snapshot per draw. Finished terminals still link their surviving children to
// the family; only live rows get a place (and a connector) in the tree.
/** @param {readonly any[]} all */
export function liveKin(all) {
  const links = new Map(), live = new Map();
  for (const t of all) {
    if (!t?.address || live.has(t.address)) continue;
    links.set(t.address, t.parent);
    if (t.state === "live") live.set(t.address, t);
  }

  // Resolve each chain once, from the top down. A loop ends the chain, not the draw.
  const parentOf = new Map(), resolved = new Map();
  for (const address of live.keys()) {
    const path = [];
    let up = address;
    while (up && links.has(up) && !resolved.has(up)) {
      path.push(up);
      resolved.set(up, null);
      up = links.get(up);
    }
    if (resolved.has(up)) up = resolved.get(up);
    while (path.length) {
      const id = path.pop();
      if (live.has(id)) {
        parentOf.set(id, up);
        up = id;
      }
      resolved.set(id, up);
    }
  }

  /** @param {string} address @param {{ has(id: string): boolean }} listed */
  function ownerOf(address, listed) {
    let up = parentOf.get(address);
    while (up && !listed.has(up)) up = parentOf.get(up);
    return up;
  }

  const children = new Map(), trees = new Map();
  /** @param {string} address @returns {{ t: any, lines: string[] }[]} */
  function tree(address) {
    if (!children.size) {
      for (const [id, t] of live) {
        const parent = parentOf.get(id);
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent).push(t);
      }
    }
    if (trees.has(address)) return trees.get(address);
    const out = [];
    const stack = [{ kids: children.get(address) ?? [], at: 0, lead: [] }];
    while (stack.length) {
      const row = stack.at(-1);
      if (row.at === row.kids.length) { stack.pop(); continue; }
      const t = row.kids[row.at++], last = row.at === row.kids.length;
      out.push({ t, lines: [...row.lead, last ? "└" : "├"] });
      const kids = children.get(t.address);
      if (kids) stack.push({ kids, at: 0, lead: [...row.lead, last ? "" : "│"] });
    }
    trees.set(address, out);
    return out;
  }

  return { live, ownerOf, tree };
}
