// kumi: the Mods page as text: its groups, what each row says, the question a switch asks when it
// touches another mod, and the shared values its answer gives. Pure, so tests/mods-list.test.mjs runs
// it in node. What needs what is in mod-switches.js.
import { FEATURES, featureOf, modSwitches, withModSwitch } from "./mod-switches.js";
import { normalizePanelSettings } from "./panel-settings.js";
import { withPanelShown } from "./panel-lines.js";

/** The raw `kumi.mods` and `kumi.panelSettings`. @typedef {{ mods: unknown, panels: unknown }} Choices */
/** @typedef {import("./mod-switches.js").Feature} Feature */
/**
 * `at`: its place in Kumi's window (settings-mods.js draws it); `on`: what it does; `off`: what there is
 * without it; `keys`: its shortcut, as in keys.json.
 * @typedef {{ id: string, at: string, on: string, off: string, keys?: string }} ModText
 */

/** @type {readonly { title: string, mods: ModText[] }[]} */
export const MOD_GROUPS = Object.freeze([
  { title: "Side panels", mods: [
    { id: "files", at: "panel", on: "The project's tree and its changes", off: "No Files button in the tab bar" },
    { id: "search", at: "panel", keys: "alt-shift-f", on: "Find and replace across the project", off: "No Search button, no shortcut" },
    { id: "sessions", at: "panel", on: "Past agent sessions, to resume or fork", off: "No Sessions button in the tab bar" },
    { id: "notes", at: "panel", on: "Your tasks, by space or global, and their reminders", off: "No Notes button, no reminders; your tasks are kept" },
  ] },
  { title: "Always on screen", mods: [
    { id: "agents", at: "agents", on: "Every agent and its last hour, at the sidebar's foot", off: "Spaces take the sidebar's full height" },
    { id: "quota", at: "quota", on: "What is left of your agents' limits", off: "No quota in the status bar, nothing fetched" },
    { id: "stats", at: "stats", on: "CPU, RAM, disk and temperature", off: "No figures in the status bar, nothing measured" },
  ] },
  { title: "Files and links", mods: [
    { id: "editor", at: "editor", keys: "alt-shift-e", on: "Edits files in a pane beside your terminal", off: "Files open in Preview, to read only" },
    { id: "preview", at: "preview", on: "Reads a file in a tab or a floating window", off: "Files open in the Editor only" },
    { id: "links", at: "links", on: "Ctrl-click a path in a terminal to edit it", off: "Herdr opens the path itself" },
  ] },
  { title: "On demand", mods: [
    { id: "goto", at: "palette", keys: "alt-shift-g", on: "Jumps to a space, a tab or an agent", off: "No shortcut" },
    { id: "gotofile", at: "palette", keys: "alt-shift-o", on: "Opens a file by its name", off: "No shortcut" },
    { id: "quick", at: "dialog", keys: "alt-shift-t", on: "A shell over the tab, kept running", off: "No shortcut" },
    { id: "subagent", at: "float", on: "Reads a sub-agent's conversation as it runs", off: "Clicking a sub-agent goes to its agent" },
  ] },
  { title: "In place of Herdr's own", mods: [
    { id: "panemenu", at: "menu", on: "The right-click menu of a terminal", off: "Herdr's own menu" },
    { id: "toast", at: "toast", on: "Notifications in Kumi's look", off: "Herdr's own, which show names even when hidden" },
  ] },
]);

/** The mods the layout stands on: no switch, a line at the page's end says so. */
export const CORE_MODS = Object.freeze(["kumi-side", "kumi-tabs", "kumi-spaces", "kumi-pane", "kumi-hide-names", "kumi-new"]);

const VIEWERS = ["editor", "preview"];

/** "Search, Editor links and Go to file". @param {readonly Feature[]} list @param {string} [word] */
export function namesOf(list, word = "and") {
  const names = list.map(({ name }) => name);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

/** @param {Choices} choices */
const switchesOf = choices => modSwitches(choices.mods, choices.panels);

/** @param {ModText} mod @param {ReturnType<typeof modSwitches>} switches @param {Choices} choices */
function rowText(mod, switches, choices) {
  const { id } = mod, on = switches.live(id);
  // Neither Editor nor Preview: what each says without it, that the other opens the files, is no longer true.
  if (VIEWERS.includes(id) && !VIEWERS.some(switches.live)) return "No file opens in Kumi with both off";
  if (!on) return switches.missing(id).length && !switches.isOff(id) ? "Off for now, your choice is kept" : mod.off;
  const hidden = id === "search" && normalizePanelSettings(choices.panels).items.some(item => item.id === id && !item.enabled);
  return hidden ? "Its button is hidden in Panels; the shortcut opens it" : mod.on;
}

/** @param {string} id @param {ReturnType<typeof modSwitches>} switches */
function rowLink(id, switches) {
  const needs = featureOf(id)?.needs;
  if (needs) return `Needs ${namesOf(needs.map(need => /** @type {Feature} */ (featureOf(need))), "or")}`;
  const users = switches.neededBy(id);
  if (!users.length) return "";
  return `${switches.live(id) ? "Needed by" : "Brings back"} ${namesOf(users)}`;
}

/**
 * A row. `waits`: it is on by choice, and off for want of what it needs (`lacks`: that is off, whatever
 * its choice). `goes`: the open question would turn it off.
 * @param {ModText} mod @param {Choices} choices @param {string | null} [asked] the feature whose question is open
 */
export function modRow(mod, choices, asked = null) {
  const switches = switchesOf(choices), { id } = mod, feature = /** @type {Feature} */ (featureOf(id));
  const goes = asked !== null && switches.falls(asked).some(other => other.id === id);
  const lacks = switches.missing(id).length > 0;
  return {
    id, name: feature.name, folders: feature.mods.join(" + "), on: switches.live(id), goes, lacks, waits: lacks && !switches.isOff(id),
    text: goes ? `Turns off with ${featureOf(asked)?.name}` : rowText(mod, switches, choices), link: rowLink(id, switches),
  };
}

/** How many are on, of how many; `chosen`: whether a person switched any off. @param {Choices} choices */
export function modCount(choices) {
  const switches = switchesOf(choices);
  return { on: FEATURES.filter(({ id }) => switches.live(id)).length, total: FEATURES.length, chosen: FEATURES.some(({ id }) => switches.isOff(id)) };
}

/**
 * What switching a feature asks first, null when it touches no other. `answers`: the buttons, the first
 * one filled; `turns`: what each switches, in the order given.
 * @typedef {{ text: string, strong: string, end: string, note: string, answers: { id: string, text: string, turns: [string, boolean][] }[] }} ModQuestion
 * @param {string} id @param {Choices} choices @returns {ModQuestion | null}
 */
export function modQuestion(id, choices) {
  const switches = switchesOf(choices), feature = featureOf(id);
  if (!feature) return null;
  if (switches.live(id)) {
    const down = switches.falls(id);
    if (!down.length) return null;
    return {
      text: "This also turns off ", strong: namesOf(down), end: ".",
      note: `${down.length > 1 ? "They come" : "It comes"} back when you turn ${feature.name} on again.`,
      answers: [{ id: "yes", text: down.length > 1 ? `Turn off all ${down.length + 1}` : "Turn both off", turns: [[id, false]] }],
    };
  }
  const needs = switches.missing(id);
  if (!needs.length) return null;
  // What turning the other one on brings back besides what was asked for.
  const extra = needs.map(need => ({ need, back: switches.neededBy(need.id).filter(other => other.id !== id) })).filter(({ back }) => back.length)
    .map(({ need, back }) => `${need.name} also brings back ${namesOf(back)}.`).join(" ");
  return {
    text: `${feature.name} needs `, strong: namesOf(needs, "or"), end: `, which ${needs.length > 1 ? "are both" : "is"} off.`, note: extra,
    answers: needs.map(need => ({ id: `with-${need.id}`, text: needs.length > 1 ? `Turn on with ${need.name}` : "Turn both on", turns: [[need.id, true], [id, true]] })),
  };
}

/** The shared values with features switched; one that doesn't change stays the same object. @param {Choices} choices @param {[string, boolean][]} turns @returns {Choices} */
export function withTurns(choices, turns) {
  return turns.reduce((now, [id, on]) => {
    if (switchesOf(now).isOff(id) !== on) return now;
    if (featureOf(id)?.panel) return { ...now, panels: withPanelShown(now.panels, [], id, on) };
    return { ...now, mods: withModSwitch(now.mods, id, on) };
  }, choices);
}

/** Everything on. @param {Choices} choices */
export const withAllOn = choices => withTurns(choices, FEATURES.map(({ id }) => [id, true]));
