// CSV and TSV: the delimiter, the rows (quotes per RFC 4180), and column widths.
// Pure (no Herdr imports), so tests/delimited.test.mjs runs it in node.

/** Tab for .tsv; for .csv, a semicolon when the first record has more of them than commas,
 *  counting only those outside quoted cells (a quoted cell may also span lines). */
export function delimiterOf(ext, text) {
  if (ext === "tsv") return "\t";
  // kumi: early continues rather than an else-if chain (the nesting limit); parseDelimited too.
  let semicolons = 0, commas = 0, quoted = false;
  for (const c of text) {
    if (c === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (c === "\n" || c === "\r") break;
    if (c === ";") semicolons++;
    if (c === ",") commas++;
  }
  return semicolons > commas ? ";" : ",";
}

/** Rows of cells, at most `limit` rows; `truncated` when there were more. */
export function parseDelimited(text, delimiter, limit = Infinity) {
  // `open`: the current record has begun (a quoted empty cell leaves `cell` and `row` empty).
  const s = { rows: [], row: [], cell: "", quoted: false, open: false };
  let i = 0;
  for (; i < text.length && s.rows.length < limit; i++) i += step(s, text, i, delimiter);
  if (s.rows.length < limit && s.open) endRecord(s);
  return { rows: s.rows, truncated: i < text.length };
}

function endRecord(s) { s.row.push(s.cell); s.rows.push(s.row); s.row = []; s.cell = ""; s.open = false; }

// parseDelimited's character text[i]: answers how many more characters it took ("" in a quoted
// cell, \r\n).
function step(s, text, i, delimiter) {
  const c = text[i];
  if (c !== "\n" && c !== "\r") s.open = true;
  if (s.quoted) return quotedStep(s, c, text[i + 1]);
  if (c === '"' && s.cell === "") { s.quoted = true; return 0; }
  if (c === delimiter) { s.row.push(s.cell); s.cell = ""; return 0; }
  if (c === "\n" || c === "\r") { endRecord(s); return c === "\r" && text[i + 1] === "\n" ? 1 : 0; }
  s.cell += c;
  return 0;
}

function quotedStep(s, c, next) {
  if (c === '"' && next === '"') { s.cell += '"'; return 1; }
  if (c === '"') s.quoted = false;
  else s.cell += c;
  return 0;
}

/** Pixel widths per column, one for each column of any row, from the longest cell among the
 *  first `sample` rows: a column only later rows have gets the narrowest width. */
export function columnWidths(rows, { sample = 200, char = 7.5, min = 48, max = 360 } = {}) {
  let count = 0;
  for (const row of rows) count = Math.max(count, row.length);
  const widths = Array.from({ length: count }, () => 0);
  for (const row of rows.slice(0, sample)) row.forEach((cell, c) => { widths[c] = Math.max(widths[c], cell.length); });
  return widths.map((n) => Math.round(Math.min(max, Math.max(min, n * char + 20))));
}
