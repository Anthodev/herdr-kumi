// OpenCode Go: GET /inference/go/v1/usage (helpers/opencode-go-usage.sh).
import { makeWindow, okReport, errorReport, toEpoch, jsonLines } from "../lib/report.js";

const SOURCE = "OpenCode Go API";
const HOUR = 3600;
const DAY = 24 * HOUR;
const METERS = [
  { key: "rolling", short: "5h", long: "5-hour", durationSec: 5 * HOUR },
  { key: "weekly", short: "wk", long: "Weekly", durationSec: 7 * DAY },
  { key: "monthly", short: "mo", long: "Monthly", durationSec: 30 * DAY },
];

export function parse(text, now) {
  const lines = jsonLines(text);
  const http = lines.find((m) => m.http != null)?.http ?? 0;
  const body = lines.find((m) => m.usage || m.error) ?? {};
  if (http === 401) return errorReport(SOURCE, "OpenCode Go key refused", now);
  if (body.error) return errorReport(SOURCE, String(body.error.message ?? `HTTP ${http}`), now);
  if (!body.usage) return errorReport(SOURCE, http ? `HTTP ${http}` : "No reply from OpenCode Go", now);
  const windows = METERS.filter((m) => body.usage[m.key]?.percent != null).map((m) => {
    const u = body.usage[m.key];
    return makeWindow({ id: m.key, short: m.short, long: m.long, percent: u.percent, resetsAt: toEpoch(u.resetsAt), durationSec: m.durationSec });
  });
  return windows.length ? okReport(SOURCE, now, windows, "Go") : errorReport(SOURCE, "No meters in OpenCode Go reply", now);
}

export default {
  id: "opencode-go",
  name: "OpenCode Go",
  icon: "icons/opencode.svg",
  tint: true,
  helper: "helpers/opencode-go-usage.sh",
  parse,
};
