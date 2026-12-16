// Antigravity (pi-antigravity-acp-provider): agy's `/usage` reply (helpers/antigravity-usage.sh).
// The "Quota Limits" section lists model groups, each with remaining percents:
//   - **Gemini Models**
//     - **Five Hour Limit Remaining:** 95% remaining (resets Dec 16, 2026, 23:12 UTC)
// The parsing follows the provider's src/acp/usage-quota.ts.
import { makeWindow, okReport, errorReport, toEpoch, jsonLines } from "../lib/report.js";

const SOURCE = "agy /usage";
const HOUR = 3600;
const GROUP = /^- \*\*(.+)\*\*$/;
const BUCKET = /^ {2}- \*\*(.+?):\*\* (\d+)% remaining(?: \(resets (.+)\))?$/;
const RESET = /^(\w{3}) (\d{1,2}), (\d{4}), (\d{2}):(\d{2}) UTC$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function resetEpoch(text) {
  const m = RESET.exec(text ?? "");
  if (!m || !MONTHS.includes(m[1])) return null;
  return toEpoch(Date.UTC(Number(m[3]), MONTHS.indexOf(m[1]), Number(m[2]), Number(m[4]), Number(m[5])) / 1000);
}

// "Claude and GPT models" → "Claude": the bar's label stays short.
const shortName = (group) => group.replace(/\s+models?$/i, "").split(/\s+/)[0];

const KINDS = [
  { match: /five hour/i, slot: "5h", long: "5-hour", durationSec: 5 * HOUR },
  { match: /weekly/i, slot: "wk", long: "Weekly", durationSec: 7 * 24 * HOUR },
];

function bucketWindow(group, label, percent, reset) {
  const kind = KINDS.find((k) => k.match.test(label)) ?? { slot: label, long: label, durationSec: null };
  return makeWindow({
    id: `${group}:${kind.slot}`,
    short: `${shortName(group)} ${kind.slot}`,
    long: `${group} · ${kind.long}`,
    percent: 100 - Number(percent),
    resetsAt: resetEpoch(reset),
    durationSec: kind.durationSec,
  });
}

export function parse(text, now) {
  const reply = jsonLines(text).find((m) => typeof m.usage === "string")?.usage;
  if (reply == null) return errorReport(SOURCE, "No reply from agy", now);
  const section = /^### Quota Limits$([\s\S]*?)(?=^### |(?![\s\S]))/m.exec(reply)?.[1] ?? "";
  const windows = [];
  let group = null;
  for (const line of section.split("\n")) {
    const g = GROUP.exec(line);
    if (g) {
      group = g[1];
      continue;
    }
    const b = BUCKET.exec(line);
    if (b && group) windows.push(bucketWindow(group, b[1], b[2], b[3]));
  }
  return windows.length ? okReport(SOURCE, now, windows) : errorReport(SOURCE, "No quota in agy's /usage reply", now);
}

export default {
  id: "antigravity",
  name: "Antigravity",
  icon: "icons/antigravity.svg",
  helper: "helpers/antigravity-usage.sh",
  parse,
};
