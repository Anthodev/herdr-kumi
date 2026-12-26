// kumi: the layout's own options in the settings window: density, gaps and kanji on the Appearance
// page, the Sidebar page, the Notes page. Each is written to settings.json (`layouts.<layout>.<option>`).
import { layout, layoutOptions, shared } from "herdr";
import { openSettingsWindow, sizes, sizesOf } from "./eva.js";
import { KEEP_DONE, MOST_TASKS, keepDone } from "./notes-keep.js";
import { GLASS_LAYOUT, HOME_LAYOUT } from "./settings-look.js";
import { group, note, segmentsRow, switchRow, tilesRow } from "./settings-parts.js";
import { picto } from "./settings-pictos.js";
import { editSettings, fitWidths } from "./settings-resume.js";

/** @typedef {import("./settings-parts.js").Draw} Draw */
/** @typedef {{ key: string, name: string, text: string, choices: [string, string][] }} Option */

/** @type {Option[]} */
const LAYOUT = [
  { key: "density", name: "Density", text: "Row heights and bar sizes", choices: [["normal", "Normal"], ["compact", "Compact"]] },
  { key: "pane_gaps", name: "Pane gaps", text: "Between panes and around the work area", choices: [["off", "Off"], ["4", "4"], ["8", "8"], ["12", "12"]] },
];
/** @type {{ title: string, options: Option[] }[]} */
const SIDEBAR = [
  { title: "Spaces", options: [
    { key: "space_marks", name: "Space marks", text: "What stands before a space's name", choices: [["color", "Color"], ["letter", "Letter"]] },
    { key: "helpers", name: "Sub-agents", text: "How they start under their agent; your own folds are kept", choices: [["show", "Show"], ["folded", "Folded"]] },
  ] },
  { title: "Git", options: [
    { key: "git_line", name: "Git line", text: "Branch beside the name, or under it with the folder beside", choices: [["inline", "Inline"], ["below", "Below"]] },
    { key: "inline_place", name: "Beside name", text: "What follows the space's name", choices: [["branch", "Branch"], ["folder", "Folder"]] },
  ] },
  { title: "Top buttons", options: [
    { key: "sidebar_button", name: "Sidebar button", text: "What a click on it does", choices: [["rail", "Rail"], ["hide", "Hide"]] },
    { key: "sidebar_icon_order", name: "Button order", text: "Settings first, or the sidebar button", choices: [["default", "Default"], ["reverse", "Reverse"]] },
  ] },
];

/** Whether the shown layout has an option: one of another's would change nothing. @param {string} key */
const declared = key => key in (/** @type {{ options?: Record<string, unknown> }} */ (layout() ?? {}).options ?? {});

/** The layouts an option is written for: Kumi and its Glass twin share their options. */
function optionLayouts() {
  const name = String(shared("layout") ?? HOME_LAYOUT);
  if (name === HOME_LAYOUT || name === GLASS_LAYOUT) return [HOME_LAYOUT, GLASS_LAYOUT];
  return [name];
}

/** @param {string} key @param {string | boolean} value @param {import("gpui-kit").Context} cx */
function setOption(key, value, cx) {
  const density = key === "density" && value !== layoutOptions().density;
  if (density) fitWidths(sizes(), sizesOf(value));
  cx.spawn(async cx => {
    await editSettings(data => {
      data.layouts = data.layouts ?? {};
      for (const name of optionLayouts()) data.layouts[name] = { ...data.layouts[name], [key]: value };
    });
    // A window keeps the size it opened with: this one opens again, at the new density's.
    if (density) openSettingsWindow({ tab: "appearance", density: value });
    else cx.notify();
  });
}

/** @param {Draw} v @param {Option} o */
function optionRow(v, o) {
  const options = layoutOptions();
  // Below, the folder goes beside the name and the branch under it: nothing is left to choose.
  const off = o.key === "inline_place" && options.git_line === "below";
  return tilesRow(v, {
    key: o.key, name: o.name, text: off ? "Below, the folder and the branch both show" : o.text, off,
    value: String(options[o.key] ?? o.choices[0][0]),
    choices: o.choices.map(([value, text]) => ({ value, text, art: ink => picto(v, o.key, value, ink) })),
    choose: (value, cx) => setOption(o.key, value, cx),
  });
}

/** @param {Draw} v @param {Option[]} options */
const optionRows = (v, options) => options.filter(o => declared(o.key)).map(o => optionRow(v, o));

/** The Appearance page's last group. @param {Draw} v */
export function layoutGroups(v) {
  const rows = optionRows(v, LAYOUT), on = layoutOptions().kanji !== false;
  if (declared("kanji")) {
    rows.push(switchRow(v, { id: "layout-kanji", name: "Kanji", text: "Japanese titles beside the labels", on, click: cx => setOption("kanji", !on, cx) }));
  }
  return rows.length ? [group(v, "Layout", rows)] : [];
}

/** @param {Draw} v */
export function sidebarGroups(v) {
  return SIDEBAR.map(({ title, options }) => ({ title, rows: optionRows(v, options) })).filter(({ rows }) => rows.length > 0)
    .map(({ title, rows }, i) => group(v, title, rows, { first: i === 0 }));
}

/** @type {[string, string][]} */
const REMINDERS = [["off", "Off"], ["5", "5 min"], ["15", "15 min"], ["30", "30 min"], ["60", "1 h"], ["1440", "1 day"]];

/** The Notes page. @param {Draw} v */
export function notesGroups(v) {
  const { notes_keep_done: keep, notes_time: time, notes_reminder: lead } = layoutOptions(), rows = [];
  if (declared("notes_keep_done")) {
    rows.push(segmentsRow(v, { key: "notes_keep_done", name: "Delete done tasks after", text: "For good, in every list",
      value: keepDone(keep)[0], choices: KEEP_DONE, choose: (value, cx) => setOption("notes_keep_done", value, cx) }),
    note(v, `${MOST_TASKS} tasks at most: past that, the oldest done ones are deleted first. Tasks left are never deleted.`).pb(v.s.compact ? 4 : 8));
  }
  if (declared("notes_time")) {
    rows.push(switchRow(v, { id: "notes-time", name: "Time on later days", text: "TOM 9:00 in the list, instead of TOM", on: time === true, click: cx => setOption("notes_time", time !== true, cx) }));
  }
  if (declared("notes_reminder")) {
    rows.push(segmentsRow(v, { key: "notes_reminder", name: "Reminder before a due time", text: "One more, besides the one at the time. A date alone has none",
      value: String(lead ?? "off"), choices: REMINDERS, choose: (value, cx) => setOption("notes_reminder", value, cx) }));
  }
  return rows.length ? [group(v, "Notes", rows, { first: true })] : [];
}
