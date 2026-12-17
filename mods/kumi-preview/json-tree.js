// A JSON value as the rows of a collapsible tree. A node's path is a JSON
// Pointer ("" the root, "/a/0" a's first item); `expanded` holds the open ones.
// Pure (no Herdr imports); this repo has no tests for it yet.

const pointer = (path, key) => `${path}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
// kumi: early returns and a plural helper rather than nested ternaries (summary, rowText too).
function kindOf(v) {
  if (v === null) return "null";
  return Array.isArray(v) ? "array" : typeof v;
}
const isContainer = (v) => v !== null && typeof v === "object";
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function summary(v) {
  return Array.isArray(v) ? `[ ${plural(v.length, "item")} ]` : `{ ${plural(Object.keys(v).length, "key")} }`;
}

function rowText(v) {
  if (isContainer(v)) return summary(v);
  return typeof v === "string" ? JSON.stringify(v) : String(v);
}

/** [{ path, depth, key, kind, text, open }] for every visible node, in order. */
export function flatten(value, expanded) {
  const rows = [];
  const walk = (v, path, depth, key) => {
    const container = isContainer(v), open = container && expanded.has(path);
    rows.push({ path, depth, key, kind: kindOf(v), open, text: rowText(v) });
    if (open) for (const [k, child] of Object.entries(v)) walk(child, pointer(path, k), depth + 1, Array.isArray(v) ? Number(k) : k);
  };
  walk(value, "", 0, null);
  return rows;
}

/** The paths of every container down to `depth` levels below the root (Infinity: all). */
export function containers(value, depth = Infinity) {
  const out = new Set();
  const walk = (v, path, d) => {
    if (!isContainer(v) || d > depth) return;
    out.add(path);
    for (const [k, child] of Object.entries(v)) walk(child, pointer(path, k), d + 1);
  };
  walk(value, "", 0);
  return out;
}

// kumi: one step of valueAt, through the value's own members only (a pointer names the
// document's members, never what an object inherits), folded rather than reassigned in a loop.
function child(v, part) {
  if (v === null || typeof v !== "object") return undefined;
  const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
  return Object.hasOwn(v, key) ? v[key] : undefined;
}

/** The value a JSON Pointer names inside `value`, or undefined. */
export function valueAt(value, path) {
  return path.split("/").slice(1).reduce(child, value);
}

/** Alt-click: opens `path` and every container under it, or closes them all when it was open. */
export function toggleDeep(value, expanded, path) {
  const out = new Set(expanded), opening = !expanded.has(path);
  for (const sub of containers(valueAt(value, path))) {
    const full = path + sub;
    if (opening) out.add(full); else out.delete(full);
  }
  return out;
}
