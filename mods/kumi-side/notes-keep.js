// kumi: source for how long Notes keeps done tasks: kumi-notes applies it, kumi-side's settings say it.
// Edit here, then run scripts/sync-eva.sh. The layouts' `notes_keep_done` option has the same choices
// (tests/gallery-layout.test.mjs compares them).

/** Past this many tasks, all lists together, the oldest done ones go before their time. */
export const MOST_TASKS = 500;

/** The choices, in days. @type {[string, string][]} */
export const KEEP_DONE = [["7", "1 week"], ["14", "2 weeks"], ["21", "3 weeks"], ["30", "1 month"]];

/** The choice an option's value stands for: anything unknown is the first. @param {unknown} option */
export const keepDone = option => KEEP_DONE.find(([days]) => days === String(option)) ?? KEEP_DONE[0];

/** The days asked for; none when the option can't be read: what is deleted doesn't come back. @param {unknown} option */
export const daysKept = option => Number(KEEP_DONE.find(([days]) => days === String(option))?.[0] ?? Infinity);
