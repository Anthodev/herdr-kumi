// mods/kumi-notes/due.js: reading a time, and how a due is said, on a fixed clock.
process.env.TZ = "Europe/Paris";
import assert from "node:assert/strict";
import test from "node:test";
import * as due from "../mods/kumi-notes/due.js";

// A Thursday.
const NOW = new Date(2026, 11, 24, 14, 30, 20);

test("a time is read as people type it", () => {
  const said = { "": "", "  ": "", 14: "14:00", 9: "09:00", 930: "09:30", 1430: "14:30", "14:30": "14:30", "14h30": "14:30", "14h": "14:00", "9.05": "09:05", " 8:15 ": "08:15", "0:00": "00:00" };
  for (const [typed, time] of Object.entries(said)) assert.equal(due.parseTime(typed), time, typed);
  for (const typed of ["24", "12:60", "abc", "14:3", "1:2:3", "-1", "14:", "99999"]) assert.equal(due.parseTime(typed), null, typed);
});

test("a due is a real day, with or without a time", () => {
  for (const ok of ["2026-12-24", "2028-02-29", "2026-12-24T00:00", "2026-12-24T23:59"]) assert.equal(due.isDue(ok), true, ok);
  for (const no of [null, 5, "", "2026-02-29", "2026-13-01", "2026-12-24T24:00", "2026-12-24T9:00", "2026-12-24 09:00", "24/12/2026"]) assert.equal(due.isDue(no), false, String(no));
});

test("days and months move over their ends", () => {
  assert.equal(due.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(due.addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(due.addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(due.addMonths("2026-12-31", 2), "2027-02-28");
  assert.equal(due.addMonths("2027-03-31", -1), "2027-02-28");
  assert.equal(due.nextMonday(NOW), "2026-12-28");
  assert.equal(due.nextMonday(new Date(2026, 11, 28, 8)), "2027-01-04", "on a Monday, the next one");
  assert.equal(due.nextMonday(new Date(2026, 11, 27, 8)), "2026-12-28", "on a Sunday, tomorrow");
});

test("a month is six weeks from a Monday", () => {
  const days = due.monthGrid("2026-12-24");
  assert.equal(days.length, 42);
  assert.equal(days[0], "2026-11-30");
  assert.equal(days[41], "2027-01-10");
  assert.equal(due.monthGrid("2027-02-01")[0], "2027-02-01");
  assert.equal(due.monthName("2026-12-24"), "December 2026");
});

test("clock changes neither skip a day nor lose a time", () => {
  const eve = new Date(2026, 2, 28, 23, 30);
  assert.equal(due.daysTo("2026-03-29", eve), 1);
  assert.equal(due.daysTo("2026-03-30", eve), 2);
  assert.equal(due.addDays("2026-03-28", 1), "2026-03-29");
  assert.equal(due.addDays("2026-10-24", 1), "2026-10-25");
  // 2:30 doesn't exist that night: the reminder comes at 3:30.
  assert.equal(due.momentOf("2026-03-29T02:30"), new Date(2026, 2, 29, 3, 30).getTime());
  assert.equal(due.momentOf("2026-03-29T09:00") - due.momentOf("2026-03-28T09:00"), 23 * 3600000);
  assert.equal(due.momentOf("2026-10-25T09:00") - due.momentOf("2026-10-24T09:00"), 25 * 3600000);
});

test("how near a due is", () => {
  const state = { "2026-12-23": "late", "2026-12-24T14:29": "late", "2026-12-24T14:30": "now", "2026-12-24": "now", "2026-12-24T18:00": "now",
    "2026-12-25": "soon", "2026-12-30T09:00": "soon", "2026-12-31": "", "2027-06-01": "" };
  for (const [day, says] of Object.entries(state)) assert.equal(due.dueState(day, NOW), says, day);
  assert.equal(due.isLate("2026-12-24", new Date(2026, 11, 25, 0, 0)), true, "a day without a time is late the next one");
});

test("a due in a row stays short", () => {
  const said = { "2026-12-24T09:05": "9:05", "2026-12-24T18:00": "18:00", "2026-12-24": "TODAY", "2026-12-25T09:00": "TOM", "2026-12-28": "MON",
    "2026-12-30": "WED", "2026-12-31": "31 DEC", "2027-01-12": "12 JAN", "2026-12-22": "22 DEC", "2027-09-02T10:00": "SEP 2027", "2026-05-01": "MAY 2026" };
  for (const [day, text] of Object.entries(said)) assert.equal(due.dueShort(day, NOW), text, day);
});

test("the option adds the time to the days to come only", () => {
  const said = { "2026-12-25T09:00": "TOM 9:00", "2026-12-28T10:30": "MON 10:30", "2027-01-17T10:00": "17 JAN 10:00", "2026-12-25": "TOM",
    "2026-12-22T09:00": "22 DEC", "2026-12-24T18:00": "18:00", "2027-09-02T10:00": "SEP 2027" };
  for (const [day, text] of Object.entries(said)) assert.equal(due.dueShort(day, NOW, true), text, day);
});

test("the open task says all of it", () => {
  assert.equal(due.dueMedium("2026-12-25T09:00", NOW), "Fri 25 Dec, 9:00");
  assert.equal(due.dueMedium("2027-01-12", NOW), "Tue 12 Jan 2027");
  assert.equal(due.dueLong("2026-12-22", NOW), "Tuesday 22 December 2026, late");
  assert.equal(due.dueLong("2026-12-25T09:00", NOW), "Friday 25 December 2026, 9:00");
});

test("ages and stretches of time", () => {
  const at = NOW.getTime(), min = 60000;
  const ages = [[0, "<1M"], [59 * min, "59M"], [60 * min, "1H"], [47 * 60 * min, "1D"], [-5 * min, "<1M"]];
  for (const [ms, text] of ages) assert.equal(due.agoShort(at - ms, at), text);
  assert.equal(due.agoShort(null, at), "");
  const spans = [[20000, "1 min"], [15 * min, "15 min"], [60 * min, "1 h"], [80 * min, "1 h 20 min"], [1440 * min, "1 day"], [3 * 1440 * min, "3 days"]];
  for (const [ms, text] of spans) assert.equal(due.span(ms), text);
});
