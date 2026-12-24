// When a task is due: "2026-12-25" (that day) or "2026-12-25T09:00", in local time. Pure: every
// function takes the present as a Date, tests/notes-due.test.mjs gives it a fixed one.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MIN = 60000, DAY = 86400000;
// Past this many days a row shows the month and the year.
const HALF_YEAR = 180;

const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
const three = (/** @type {string} */ name) => name.slice(0, 3);

/** @param {Date} date */
export const dayOf = date => `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
/** The day part of a due as numbers. @param {string} due */
const parts = due => due.slice(0, 10).split("-").map(Number);
/** The start of a due's day. @param {string} due */
export function dateOf(due) {
  const [y, m, d] = parts(due);
  return new Date(y, m - 1, d);
}
/** Its time, "" when it has none. @param {string | null | undefined} due */
export const timeOf = due => due?.slice(11) ?? "";
/** @param {string} day @param {string} time */
export const withTime = (day, time) => (time ? `${day}T${time}` : day);

/**
 * "14", "930", "1430", "14:30", "14h30" as "14:30"; "" for nothing, null for no time at all.
 * @param {string} text @returns {string | null}
 */
export function parseTime(text) {
  const typed = text.trim();
  if (!typed) return "";
  const m = /^(\d{1,2})(?:[:h.]?(\d{2})|h)?$/i.exec(typed);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2] ?? "00"}`;
}

/** @param {unknown} due @returns {due is string} */
export function isDue(due) {
  return typeof due === "string" && /^\d{4}-\d\d-\d\d(T([01]\d|2[0-3]):[0-5]\d)?$/.test(due) && dayOf(dateOf(due)) === due.slice(0, 10);
}

/** The moment a due with a time is reached; one that a clock change skips comes with the hour that replaces it. @param {string} due */
export function momentOf(due) {
  const [y, m, d] = parts(due), [h, min] = timeOf(due).split(":").map(Number);
  return new Date(y, m - 1, d, h || 0, min || 0).getTime();
}

/** @param {string} day @param {number} by */
export function addDays(day, by) {
  const [y, m, d] = parts(day);
  return dayOf(new Date(y, m - 1, d + by));
}

/** The same day of another month, or that month's last. @param {string} day @param {number} by */
export function addMonths(day, by) {
  const [y, m, d] = parts(day), last = new Date(y, m + by, 0).getDate();
  return dayOf(new Date(y, m - 1 + by, Math.min(d, last)));
}

/** Always one to come, never today. @param {Date} now */
export const nextMonday = now => addDays(dayOf(now), 7 - (now.getDay() + 6) % 7);

/** How many days from today to a due's day. @param {string} due @param {Date} now */
export function daysTo(due, now) {
  const [y, m, d] = parts(due);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
}

/** Past its minute, or past its day when it has no time. @param {string} due @param {Date} now */
export function isLate(due, now) {
  return timeOf(due) ? now.getTime() >= momentOf(due) + MIN : daysTo(due, now) < 0;
}

/**
 * What its color says: "late", "now" (today), "soon" (within six days), "" for later.
 * @param {string} due @param {Date} now @returns {"late" | "now" | "soon" | ""}
 */
export function dueState(due, now) {
  if (isLate(due, now)) return "late";
  const days = daysTo(due, now);
  if (days <= 0) return "now";
  return days < 7 ? "soon" : "";
}

const hour = (/** @type {string} */ due) => timeOf(due).replace(/^0/, "");
const yearOf = (/** @type {Date} */ date, /** @type {Date} */ now) => (date.getFullYear() === now.getFullYear() ? "" : ` ${date.getFullYear()}`);
const andTime = (/** @type {string} */ due) => (timeOf(due) ? `, ${hour(due)}` : "");

/** The day of a due in a row. @param {number} days from today @param {Date} date */
function shortDay(days, date) {
  if (days === 0) return "TODAY";
  if (days === 1) return "TOM";
  if (days > 1 && days < 7) return three(WEEKDAYS[date.getDay()]).toUpperCase();
  return `${date.getDate()} ${three(MONTHS[date.getMonth()]).toUpperCase()}`;
}

/**
 * A due in a row: the time today, else the day; `times` adds the time to the days to come.
 * @param {string} due @param {Date} now @param {boolean} [times]
 */
export function dueShort(due, now, times = false) {
  const date = dateOf(due), days = daysTo(due, now), time = hour(due);
  if (days === 0 && time) return time;
  if (Math.abs(days) > HALF_YEAR) return `${three(MONTHS[date.getMonth()]).toUpperCase()} ${date.getFullYear()}`;
  const day = shortDay(days, date);
  return times && days > 0 && time ? `${day} ${time}` : day;
}

/** "Fri 25 Dec, 9:00", with its year when it isn't this one. @param {string} due @param {Date} now */
export function dueMedium(due, now) {
  const date = dateOf(due);
  return `${three(WEEKDAYS[date.getDay()])} ${date.getDate()} ${three(MONTHS[date.getMonth()])}${yearOf(date, now)}${andTime(due)}`;
}

/** @param {string} day */
export function dayLong(day) {
  const date = dateOf(day);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** @param {string} due @param {Date} now */
export const dueLong = (due, now) => `${dayLong(due)}${andTime(due)}${isLate(due, now) ? ", late" : ""}`;

/** "December 2026". @param {string} day */
export function monthName(day) {
  const date = dateOf(day);
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** The six weeks of a month's grid, from a Monday. @param {string} day */
export function monthGrid(day) {
  const first = `${day.slice(0, 8)}01`, start = addDays(first, -((dateOf(first).getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** How long ago, for a done task: "<1M", "4M", "2H", "3D". @param {number | null} at @param {number} now */
export function agoShort(at, now) {
  if (at === null) return "";
  const minutes = Math.floor(Math.max(0, now - at) / MIN);
  if (minutes < 1) return "<1M";
  if (minutes < 60) return `${minutes}M`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)}H` : `${Math.floor(minutes / 1440)}D`;
}

/** A stretch of time in words: "4 min", "2 h", "1 h 20 min", "3 days". @param {number} ms */
export function span(ms) {
  const minutes = Math.max(1, Math.round(ms / MIN));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`;
  const days = Math.round(minutes / 1440);
  return days === 1 ? "1 day" : `${days} days`;
}
