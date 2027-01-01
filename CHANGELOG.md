# Changelog

All notable changes to this layout. A release's notes are its section below, taken from the tagged
commit by `scripts/release-notes.mjs`: write the section, then tag.

## [Unreleased]

## [3.7.0] - 2027-01-01

### Added

- feat(layout): add session scopes, HTML browser actions and safer space controls ([`3e6775c2b629`](https://github.com/Anthodev/herdr-kumi/commit/3e6775c2b629bd098479634875f6f5d6305b79651fec6977aca6c68e52f4f10d))

### Fixed

- fix(layout): guard update recovery, folder access and agent launches ([`28423559f800`](https://github.com/Anthodev/herdr-kumi/commit/28423559f800a69a0453f75db1003c7b02a0b049dee20932e7e0d6b374318398))
- fix(agents): track sub-agent activity, attention and transcripts reliably ([`d24f78198654`](https://github.com/Anthodev/herdr-kumi/commit/d24f7819865498a4de9a8e2e32e1fa95ffd99ce30731601feef0c48525ba92d0))

### Changed

- perf(sidebar): reuse agent trees and space data within each render ([`2958179f6a2a`](https://github.com/Anthodev/herdr-kumi/commit/2958179f6a2a990d914fdb541adc46bf1db8011cbca773199950f444864daa4b))
- chore(release): bump version to 3.7.0

**Full changelog**: [v3.6.0...v3.7.0](https://github.com/Anthodev/herdr-kumi/compare/v3.6.0...v3.7.0)

## [3.6.0] - 2026-12-31

This minor release removes Kumi's built-in Notes mod, `kumi-notes`, in favor of the independent [herdr-notes](https://github.com/Anthodev/herdr-notes) mod. You can import your Kumi notes into herdr-notes.

### Removed

- feat(layout): remove the Notes mod and its reminders ([`f74a8d86896a`](https://github.com/Anthodev/herdr-kumi/commit/f74a8d86896a787bbf92c1643198119b2bd5a0b733a83b743b98a5916a9975f2))

### Fixed

- fix(pi): suppress finish notifications while sub-agents are active ([`ad1afc57fb96`](https://github.com/Anthodev/herdr-kumi/commit/ad1afc57fb963bf0c3eed2e76129fb474bd7d671cbed9b62f9b1770c26f0018b))

### Changed

- chore(release): bump version to 3.6.0

**Full changelog**: [v3.5.3...v3.6.0](https://github.com/Anthodev/herdr-kumi/compare/v3.5.3...v3.6.0)

## [3.5.3] - 2026-12-30

### Fixed

- fix(pi): show each background workflow agent only once ([`c46fda1abf7c`](https://github.com/Anthodev/herdr-kumi/commit/c46fda1abf7ca412fbfed1340b79e64feb693fbbce257c1a8c97cb828485b6f6))

### Changed

- chore(release): bump version to 3.5.3

**Full changelog**: [v3.5.2...v3.5.3](https://github.com/Anthodev/herdr-kumi/compare/v3.5.2...v3.5.3)

## [3.5.2] - 2026-12-30

### Fixed

- fix(pi): show nicobailon sub-agents and their task titles ([`51bfff197762`](https://github.com/Anthodev/herdr-kumi/commit/51bfff197762a10de149df4f0161f8b3efb3c3c07ab93568f9d60f9218783eff))

### Changed

- chore(release): bump version to 3.5.2

**Full changelog**: [v3.5.1...v3.5.2](https://github.com/Anthodev/herdr-kumi/compare/v3.5.1...v3.5.2)

## [3.5.1] - 2026-12-29

### Fixed

- fix(toast): suppress sub-agent completion toasts ([`f413d905d2de`](https://github.com/Anthodev/herdr-kumi/commit/f413d905d2de50de15638880117a6e40186bb8fed44439447fd09239cc58946a))

### Changed

- chore(release): bump version to 3.5.1

**Full changelog**: [v3.5.0...v3.5.1](https://github.com/Anthodev/herdr-kumi/compare/v3.5.0...v3.5.1)

## [3.5.0] - 2026-12-26

### Added

- feat(spaces): tell spaces and tabs apart in a calmer sidebar ([`e9318e36f5d4`](https://github.com/Anthodev/herdr-kumi/commit/e9318e36f5d40150cfb100fb37b3da19b4c8156a73dbfe54f39e4b0b91f3435a))

### Changed

- chore(release): bump version to 3.5.0

**Full changelog**: [v3.4.2...v3.5.0](https://github.com/Anthodev/herdr-kumi/compare/v3.4.2...v3.5.0)

## [3.4.2] - 2026-12-26

### Added

- feat(notes): keep completed tasks visible until the next day ([`fa98b7fbf158`](https://github.com/Anthodev/herdr-kumi/commit/fa98b7fbf158a99beea3ad100b284e020771c56cceddad19b2a6ebc7b08b064f))

### Changed

- chore(release): bump version to 3.4.2

**Full changelog**: [v3.4.1...v3.4.2](https://github.com/Anthodev/herdr-kumi/compare/v3.4.1...v3.4.2)

## [3.4.1] - 2026-12-25

### Fixed

- fix(update): close open applets before an Undo ([`fea6450b5712`](https://github.com/Anthodev/herdr-kumi/commit/fea6450b5712f75b7470e4448e0f256960381b867acd24fdde75a32f035a50d9))

### Changed

- chore(release): bump version to 3.4.1

**Full changelog**: [v3.4.0...v3.4.1](https://github.com/Anthodev/herdr-kumi/compare/v3.4.0...v3.4.1)

## [3.4.0] - 2026-12-25

### Added

- feat(panels): open wide mods as applets ([`7324ee423c1f`](https://github.com/Anthodev/herdr-kumi/commit/7324ee423c1f5cd6daf28e3405ba5d5159382b411f92ffb67533dbd9dff73100))

### Changed

- chore(release): bump version to 3.4.0

**Full changelog**: [v3.3.1...v3.4.0](https://github.com/Anthodev/herdr-kumi/compare/v3.3.1...v3.4.0)

## [3.3.1] - 2026-12-25

### Fixed

- fix(agents): count sub-agents' work in an agent's time ([`6ef0e2589586`](https://github.com/Anthodev/herdr-kumi/commit/6ef0e258958616718c0512aff8598aeb1eb30cb25f960041586b9d3d931eaec0))

### Changed

- chore(release): bump version to 3.3.1

**Full changelog**: [v3.3.0...v3.3.1](https://github.com/Anthodev/herdr-kumi/compare/v3.3.0...v3.3.1)

## [3.3.0] - 2026-12-24

### Highlight: your tasks, beside your spaces

Kumi has a new panel, **Notes**: a todo list you open from the tab bar. Each space has its own tasks, and a Global list holds the rest. The two names at the top of the panel switch between them.

**Tick it from the list.** A click left of a title ticks the task, a click on the title edits it in place, and the right end unfolds it. There you add steps, a note in Markdown or a due date. The date's color says how near it is: green within six days, amber today, red once it's late.

**Get reminded.** A task with a time sends a notification when it comes, and an earlier one too if you ask for it in the settings. Herdr has to be running; what came due while it was closed is told at the next start.

**Your tasks stay yours.** They live in a file of their own, which Kumi's updates and Undo never touch. Close a space and its tasks wait in Global until it returns. Done tasks are deleted for good after a week, or up to a month if you prefer; a task you haven't ticked never is.

The Notes button appears after the update. If you don't need it, turn Notes off in **All settings**, under Mods.

### Added

- feat(notes): add a notes panel with tasks, due times and reminders ([`cef542e700c1`](https://github.com/Anthodev/herdr-kumi/commit/cef542e700c1cbf463d96e06afca9ec5024690b5c4e10a7d9b543aff4095a204))
- feat(subagent): show when each tool call was made in the transcript ([`b19c3c7ac989`](https://github.com/Anthodev/herdr-kumi/commit/b19c3c7ac989700bbdc15910f87404e198f9be602558c4df8c76ca7fbec8edd5))

### Changed

- chore(release): bump version to 3.3.0

**Full changelog**: [v3.2.0...v3.3.0](https://github.com/Anthodev/herdr-kumi/compare/v3.2.0...v3.3.0)

## [3.2.0] - 2026-12-24

### Highlight: a shorter menu, and a window for the settings

The menu at the top of the sidebar had grown long. It now keeps what you reach for often: the panels shown in the tab bar, where you can hide one or choose the half it opens in, and Kumi's updates.

**All settings** opens the rest in a window of its own, with three tabs: Appearance, Sidebar and Mods. You can drag it aside, and each choice applies at once to the layout behind it. Most layout options now come with a small drawing of what they change.

The **Mods** tab is new. It turns off, one by one, the parts of Kumi you don't use. Turning off a mod that others need first tells you which ones go with it, and they come back with it.

Your settings and panels carry over.

### Added

- feat(settings): add a settings window with per-mod switches ([`275c9e98e10e`](https://github.com/Anthodev/herdr-kumi/commit/275c9e98e10eb7c974e75583318b97ec03e7ac419d78ebf02fb2f510234e1de4))

### Fixed

- fix(stats): keep machine figures when the sidebar is hidden ([`f333964bded5`](https://github.com/Anthodev/herdr-kumi/commit/f333964bded581cb063eacc188844eb90cf04699a74d7f17185b7246d1bd7690))

### Changed

- chore(release): bump version to 3.2.0

**Full changelog**: [v3.1.1...v3.2.0](https://github.com/Anthodev/herdr-kumi/compare/v3.1.1...v3.2.0)

## [3.1.1] - 2026-12-24

### Added

- feat(agents): count sub-agents' work in an agent's activity strip ([`3cc7312b0699`](https://github.com/Anthodev/herdr-kumi/commit/3cc7312b06997fa4382968e42038a7976333e1d095b41491c9e50b8509f63faa))

### Changed

- chore(release): bump version to 3.1.1

**Full changelog**: [v3.1.0...v3.1.1](https://github.com/Anthodev/herdr-kumi/compare/v3.1.0...v3.1.1)

## [3.1.0] - 2026-12-24

### Added

- feat(panel): split the side panel in two halves ([`c9cc9e50a71f`](https://github.com/Anthodev/herdr-kumi/commit/c9cc9e50a71f6b797b4bf2aee2ec680e302689c3e5504c30b9851602ef96a59e))

### Changed

- chore(release): bump version to 3.1.0

**Full changelog**: [v3.0.2...v3.1.0](https://github.com/Anthodev/herdr-kumi/compare/v3.0.2...v3.1.0)

## [3.0.2] - 2026-12-23

### Fixed

- fix(update): update a layout whose JSON keys were only reordered ([`969c30d6ec37`](https://github.com/Anthodev/herdr-kumi/commit/969c30d6ec37e1b12c801930302068c72ff5a8167896e0d2ce5bc784a47379d4))

**Full changelog**: [v3.0.1...v3.0.2](https://github.com/Anthodev/herdr-kumi/compare/v3.0.1...v3.0.2)

## [3.0.1] - 2026-12-23

### Features

- feat(spaces): head each space with a band, tinted on the selected one ([`9956a0b4c7ca`](https://github.com/Anthodev/herdr-kumi/commit/9956a0b4c7ca48912992945fbc250701db5494112aa6b8427ab3001eef46d771))

**Full changelog**: [v3.0.0...v3.0.1](https://github.com/Anthodev/herdr-kumi/compare/v3.0.0...v3.0.1)

## [3.0.0] - 2026-12-23

This major release redesigns Kumi's interface. Every screen has been redrawn, from the sidebar to the status bar, so you can see at a glance which agent needs you and where it is.

| Before (2.2.2) | After (3.0.0) |
| --- | --- |
| ![Kumi 2.2.2 with split panes](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v3.0.0/docs/screenshots/before-3.0.png) | ![Kumi 3.0.0 with the same split panes](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v3.0.0/preview.png) |

**Follow the cable.** In the sidebar, each space is now wired to its panes, with one node per tab in the color of its agent's state. From the pane in front, a cable leaves the sidebar, runs through the gap around the work area and plugs into that pane. It turns red when the agent there needs you. A pane alone in its tab, or zoomed, also gets lit corners.

**Read states without reading.** `NEED` and `DONE` are filled plates, `RUN` is outlined and `IDLE` stays quiet. Each agent carries a strip of its last hour, and each tab a small map of its splits. The context gauge marks 80%, and a used-up quota is outlined in red with the time left before its reset. In the status bar, click the number of agents that need you to go to the one that has waited longest.

**Keep your colors.** Catppuccin's 14 accents now work with every theme, Glass included. Dark, Catppuccin and Light each remember their own.

**Share your screen.** Hide Names now covers Spaces and Agents too. Real names still show in some places, such as Files, Search, Sessions, the file editor and the terminals: close them before you share.

Your shortcuts, layout options and panels carry over. If you undo the update, 2.2.2 keeps the new theme colors until you pick the theme again in Layout settings.

### Features

- feat(layout): redesign Kumi's interface ([`d68242cb4880`](https://github.com/Anthodev/herdr-kumi/commit/d68242cb4880cf8072ed6adff87995c309cfc07c11a22242c1718a54155a8199))

### Fixes

- fix(release): leave images out of the notes shown in the app ([`be8b823857b9`](https://github.com/Anthodev/herdr-kumi/commit/be8b823857b9b70c8eb2497d5526018ed0d61ee158b238fa865d094c6f3c6785))
- fix(sidebar): show the installed version after an update ([`65f0051427eb`](https://github.com/Anthodev/herdr-kumi/commit/65f0051427eb2652df3d1861b1684dce5f27f546463e7d560337fd5367f3062f))

### Changed

- docs(readme): refresh screenshots with the new interface ([`e59556ba576b`](https://github.com/Anthodev/herdr-kumi/commit/e59556ba576b3e06e1f59b0645325dd3a832f4cb452e3eb86ceb02f23e36c6eb))
- test(update): make the checkout fixture reliable

**Full changelog**: [v2.2.2...v3.0.0](https://github.com/Anthodev/herdr-kumi/compare/v2.2.2...v3.0.0)

## [2.2.2] - 2026-12-22

### Features

- feat(tabs): support panel-published button icons ([`e982578cb0b0`](https://github.com/Anthodev/herdr-kumi/commit/e982578cb0b068f2902075bb8a68bbb594fe4c57e24fc6a2e48e1153be74d547))

**Full changelog**: [v2.2.1...v2.2.2](https://github.com/Anthodev/herdr-kumi/compare/v2.2.1...v2.2.2)

## [2.2.1] - 2026-12-21

### Fixes

- fix(spaces): detect OMP sessions from open transcripts ([`ae7fb5bd7575`](https://github.com/Anthodev/herdr-kumi/commit/ae7fb5bd7575c441c80165f85f3f5b19b2bf5635474286f55ce0c46af6761b9f))
- fix(subagents): detect pi-jar workers on macOS and Windows ([`b0ea2da77e09`](https://github.com/Anthodev/herdr-kumi/commit/b0ea2da77e09bfc57bfc66be7ada731aa8c60724f5e4d6e869cf3a745eca07d5))
- fix(spaces): detect OMP sessions on macOS ([`ddb9940031a5`](https://github.com/Anthodev/herdr-kumi/commit/ddb9940031a589d2ae5dcc6a8c5952b2a6d5ac4060c5d96300433813ef376e46))

**Full changelog**: [v2.2.0...v2.2.1](https://github.com/Anthodev/herdr-kumi/compare/v2.2.0...v2.2.1)

## [2.2.0] - 2026-12-20

### Features

- feat(layout): add Glass Catppuccin with shared Mocha accents ([`3b371822b14f`](https://github.com/Anthodev/herdr-kumi/commit/3b371822b14f79da8132a3e24ec606f1c5b1e4250eafdf37a257c9fe7de97975))
- feat(subagents): add parent navigation and targeted stop ([`22b8cc31c45d`](https://github.com/Anthodev/herdr-kumi/commit/22b8cc31c45d68ba957423f17ea03d9c4bd8bf67784214e6f1346db7867e102d))
- feat(agents): add automatic and manual sidebar sizing ([`7dd4c6197df1`](https://github.com/Anthodev/herdr-kumi/commit/7dd4c6197df1516aafa7298ad50b9f56bc94b6a40549e06fbf32c6b0a9e04dbf))

### Fixes

- fix(layout): keep Glass opacity visible after setting a custom value ([`91e28fefc9fb`](https://github.com/Anthodev/herdr-kumi/commit/91e28fefc9fb977e4215030018720d6a00bbc218236615714a24f2bdbe2558f3))
- fix(sidebar): match Glass Light lists and footer to adjacent panels ([`907e7db4d201`](https://github.com/Anthodev/herdr-kumi/commit/907e7db4d201e5c9eb0c947749f4a41380bb12dc25d2a05f48f5e275d4e89e89))
- fix(glass): scale floating surface opacity with the theme ([`727a90d5e4d5`](https://github.com/Anthodev/herdr-kumi/commit/727a90d5e4d5d3be274f891d98703208151417a0ae01eeed4e0ac7665d912337))
- fix(spaces): preserve custom markers across reloads ([`a8ad7353e22d`](https://github.com/Anthodev/herdr-kumi/commit/a8ad7353e22d8247fd6f7a749d845573ffbfd71748192f1907ba12c17c1f5ab9))

**Full changelog**: [v2.1.1...v2.2.0](https://github.com/Anthodev/herdr-kumi/compare/v2.1.1...v2.2.0)

## [2.1.1] - 2026-12-19

### Features

- feat(toast): align contextual notifications with Kumi's design language ([`2756d33114d8`](https://github.com/Anthodev/herdr-kumi/commit/2756d33114d868ce9d06022515d7b65fe78f9b6f5b8159f3fda90a6378ac8d3e))
- feat(spaces): add a second row of marker colors ([`008ffd7536e6`](https://github.com/Anthodev/herdr-kumi/commit/008ffd7536e672f17c7f98d40cc96c09881897518675966c36377d3a7b46b3b4))

### Fixes

- fix(toast): use the sidebar's space marker in notifications

**Full changelog**: [v2.1.0...v2.1.1](https://github.com/Anthodev/herdr-kumi/compare/v2.1.0...v2.1.1)

## [2.1.0] - 2026-12-19

### Highlight: custom space markers

Open **Edit space…** and choose a **Marker** to make a space easier to spot in the sidebar. Use an emoji or pick an icon from the searchable grid. Choose **None** to restore the usual marker. Changing the marker leaves the space name unchanged.

### Features

- feat(spaces): add custom space markers ([`1e803d45205b`](https://github.com/Anthodev/herdr-kumi/commit/1e803d45205b704f00ed15c172394b5b7db05e3116dc5475d3e8a94c99b8ce85))
- feat(sidebar): add configurable icon order ([`027d91d31c54`](https://github.com/Anthodev/herdr-kumi/commit/027d91d31c5487cd3a700a4789942d931b761fd4f94517aa5fc8a70ad5b6efce))

**Full changelog**: [v2.0.1...v2.1.0](https://github.com/Anthodev/herdr-kumi/compare/v2.0.1...v2.1.0)

## [2.0.1] - 2026-12-18

This patch fixes Pi sub-agents in Spaces: their polling no longer waits on sidebar scans, and a timed-out read is retried without publishing obsolete results.

### Fixes

- fix(spaces): refresh Pi subagents independently ([`1d41df4d7700`](https://github.com/Anthodev/herdr-kumi/commit/1d41df4d7700bada129096f64491a58cfb6a2089495ef5a84079643d907babc0))
  - Pi polling runs independently of sidebar scans; timed-out reads are retried without publishing obsolete results, and process-backed children are preserved when the shared snapshot is reloaded.

**Full changelog**: [v2.0.0...v2.0.1](https://github.com/Anthodev/herdr-kumi/compare/v2.0.0...v2.0.1)

## [2.0.0] - 2026-12-18

This major release makes Kumi installable from Herdr's gallery and lets it update itself. The gallery copies only the two layouts and the mod folders, so both root layouts now name Herdr's built-in themes and apply on their own, and `kumi-tabs` installs the embedded themes, version and managed markers on its first show. Nine Herdr Power Tools mods are cloned in as `kumi-*`, so they are no longer companions to install; the remaining companions are optional and their blocks stay hidden until the mod folder arrives. `kumi-tabs` now also looks for new Kumi releases on GitHub: it tells you by default, installs a release when you click **Update** (or at the next start in Auto), stops with nothing changed when the release conflicts with your edits, never edits your `keys.json`, and keeps the previous version for **Undo**.

### Features

- feat(install): make a gallery copy self-sufficient
  - Both root layouts (`herdr-kumi`, `herdr-kumi-glass`) name Herdr's built-in `paper` / `graphite` pair, so a copy holding only the layouts and the mods applies instead of being refused for a missing Kumi theme; `kumi-tabs` then writes its embedded themes and `VERSION` from `mods/kumi-tabs/install/`, adopts the copied layout as managed (marker v2), creates the Glass variant when absent, and rewrites the root `theme` to Kumi's themes only once they are listed and only when it changes. A brief built-in-theme flash on the first show is expected.
  - A missing `kumi-*` copy raises one notice, and the palette gains **Kumi: Repair layouts** (`kumi-tabs.repair-layouts`) for gallery installs: it backs up an installed file Kumi didn't write, then rewrites the variant from its base.
- feat(mods): ship nine Herdr Power Tools clones as internal `kumi-*` mods, at `4201bca`
  - `kumi-hide-names`, `kumi-toast-names`, `kumi-pane-menu`, `kumi-machine-stats`, `kumi-project-search`, `kumi-go-to`, `kumi-go-to-file`, `kumi-editor-links` and `kumi-file-editor` replace the companion mods of those names; each folder carries its upstream Apache-2.0 license and notice. Commands become `kumi-<name>.<action>`; shared state keys keep their upstream names, so settings and state carry over.
  - They are trusted code like any mod: project search runs `ripgrep` and rewrites files on replace, the file editor edits files and renders previews with its `python3` helpers, machine stats collects through shell helpers, and Go to File lists the project with `rg`/`git` (see the README's Privacy section).
- feat(panels): ship Lucide's icons inside `kumi-side`
  - The vendored icons move from `icons/lucide/` to `mods/kumi-side/icons/lucide/`, license beside them, so a gallery copy carries them; choices saved at the old `kumi/icons/lucide/<name>.svg` place, or under an upstream mod now cloned as `kumi-*`, are moved to their new path automatically.
- feat(update): self-updater for gallery copies and tagged checkouts
  - `kumi-tabs` reads `kumi-release.json` from the latest GitHub release 60 s after Herdr starts, then every 6 h. Layout settings gain an **Updates** section with the status, **Update**, **Notes**, **Undo** and **Check now**, and the mode: **Notify** (the default, sending one notification per release), **Auto** (downloads in the background, installs at the next start) or **Off**. Until you choose, Kumi is Off while Herdr's own updates are off. The palette gains **Kumi: Check for updates**, **Kumi: Update**, **Kumi: Undo update** and **Kumi: Update notes**.
  - A copy downloads the release archive, checks its SHA-256 and every file against the release's manifest, merges your edits with `git merge-file` and checks each new mod with `herdr-app check`. It then swaps the mod folders, `kumi-tabs` last, and puts the old ones back unless the new code reports no error within 60 s. A checkout left on a release tag fetches the new tag from GitHub, checks its commit and runs `git checkout` and `link.sh`; a checkout on a branch, or with local changes or new commits, gets the commands to run.
  - A conflict with your edits stops the update before it changes anything; the update dialog offers **Replace my edits** (your files backed up), **Ask an agent** (a tab with the conflict report) or **Later**. The new keys of a release are listed there, never written to your `keys.json`. The last update's backup stays in `kumi/backups/` for **Undo**; older ones move to `~/.config/herdr-app-backups/`.
  - The README's Updates section lists the hosts the updater contacts (`github.com`, `release-assets.githubusercontent.com`, `api.github.com`) and the programs it runs.

### Changed

- The **Helpers** layout option is renamed **Sub-agents** and says it only sets how an agent's sub-agent tree starts under its space (open or folded); its `helpers` key is unchanged, so saved choices are kept.
- `./link.sh` installs managed layouts from `mods/kumi-tabs/install/layouts/` (generated by `node scripts/sync-install.mjs`), writes marker v2, migrates a v1 marker and an old layout link with a backup, and removes the former `kumi/base/`, `kumi/icons` and `kumi-version` links into the checkout after recording their targets. Foreign files are left untouched, and `--repair-layouts` only rewrites managed variants.
- Optional companions shrink to `back-and-forward`, `quick-actions` and `copy-indicator`, listed — never installed — by the linker; `gitlab-reviews` is still never suggested. `agent-usage` and `powertools-settings` are no longer suggested. The companions' blocks are hidden until their mod folder is present, so a missing companion no longer makes a cold start fall back to `main`.
- Keybindings keep the same keys, but the actions and sections of the cloned mods are renamed to `kumi-*` in `keys.json`: merge the fragment by hand, and agree on any fusion or replacement with the user first. `alt-shift-u` (`agent-usage`) disappears from the shipped fragment — neither cloned nor a companion, it has no `kumi-*` replacement.
- A release now carries `kumi-release.json` (version, commit, the archive's size and SHA-256, the notes of the last 10 versions) beside `herdr-kumi-vX.Y.Z.tar.gz` and `SHA256SUMS`, and the release workflow moves `main` forward to each stable tag: `main` is the release branch the README clones, `develop` the work branch. `mods/kumi-tabs/install/` gains `manifest.txt`, the blob id of every file under `mods/kumi-*` (regenerated by `node scripts/sync-install.mjs` and checked against `git ls-files -s` in CI), and a copy of `keys.json`.
- The Glass layout shows its translucent surface through its terminals (`terminal_opacity` 0 in the generated layout): the central panel is slightly transparent like the other Glass surfaces, and the Linux Glass opacity setting governs it. The non-Glass layout is unchanged.

### Upgrading

- Run `./link.sh` after updating a checkout. An upstream Power Tools folder left in `mods/` now duplicates its clone in the palette (Hide Names twice): remove the upstream folder yourself once checked — Kumi never removes it for you.
- **Keys, from 1.3.0**: merge the shipped `keys.json` fragment by hand — your file is never rewritten for you, neither by `./link.sh` nor by the updater, which only lists new keys. The renamed Power Tools actions and sections keep their keys, so only the names in your file change: `alt-shift-g` → `mod.open:kumi-go-to`, `alt-shift-o` → `mod.open:kumi-go-to-file`, `alt-shift-f`/`f4`/`shift-f4` → `kumi-project-search.*`, `ctrl-shift-h` → `kumi-hide-names.toggle` (the sections `mod:project-search`, `mod:go-to` and `mod:go-to-file` likewise become `kumi-*`). `alt-shift-u` (`agent-usage`) disappears with no `kumi-*` replacement: delete that binding when you merge the fragment, unless you keep `agent-usage` installed as your own mod.
- Updating to 2.0.0 is still by hand: install the newer gallery copy, or check out the new tag and run `./link.sh`. Later releases come through the updater. To let it move a checkout, leave the checkout on the release tag (`git checkout vX.Y.Z`) instead of a branch.

**Full changelog**: [v1.3.0...v2.0.0](https://github.com/Anthodev/herdr-kumi/compare/v1.3.0...v2.0.0)

## [1.3.0] - 2026-12-17

This release lets you choose **what a space's row shows**: its branch and changes beside its name or on a line under it, with the folder beside the name, from a new Git section in Layout settings. The settings panel also gets lighter: a theme's own settings show only while that theme is chosen. It fixes sub-agents, session titles and live sessions missing for agents started in a space created while Herdr was open, and shows `main` and `master` like any other branch.

### Features

- feat(spaces): add a Git line layout option and keep the space name first ([`a47bfad10ea4`](https://github.com/Anthodev/herdr-kumi/commit/a47bfad10ea4dfcba30b913d33d9fadf1958567be03f81eac7eadea8956064ec))
  - **Git line**: Inline (the default) keeps the branch and changes beside the name; Below puts the folder beside the name and the branch or bookmark with its changes under it, the space's mark, badge and buttons staying on the name's line.
  - The name keeps its width (up to 60%) and what follows it is cut at its start, so a branch's end shows.
- feat(layout): group the Git options and show theme settings with their theme ([`c4b3486bdd4c`](https://github.com/Anthodev/herdr-kumi/commit/c4b3486bdd4c74483f1edf22bb0d81e03aaafb9eff3ac8601c8ab009db14264b))
  - A Git section holds Git line and, while it is inline, **Beside name**: a repo space's branch and changes, or its folder.
  - The Catppuccin accent shows only while Catppuccin is chosen, the Glass opacity only while a Glass theme is.

### Fixes

- fix(spaces,sessions): find sub-agents of agents started by a launcher shell ([`51bbce3ce91b`](https://github.com/Anthodev/herdr-kumi/commit/51bbce3ce91bf0a308da5669f47443d56492108962235784ac200ccd081ca20e)): an agent started in a new space runs under its shell, whose pid Herdr reports; Kumi now finds the agent's own process.
- fix(spaces): show main and master in a space's git line ([`a7c0ef1a8ddb`](https://github.com/Anthodev/herdr-kumi/commit/a7c0ef1a8ddb8e1e7500a45884096f8494e2a67843919cd18540feb8c39e96a1))

**Full changelog**: [v1.2.0...v1.3.0](https://github.com/Anthodev/herdr-kumi/compare/v1.2.0...v1.3.0)

## [1.2.0] - 2026-12-17

This release lets **`kumi-side` integrate external mods as side panels**: any mod you have already installed that has a view can now get its own button in Kumi's tab bar and open in the side panel, next to Files, Search, Sessions and GitLab. You choose these panels, their order and their icons from the Layout panel, without editing the layout JSON by hand. It also brings the file preview into Kumi as **`kumi-preview`**, whose Quick look can now copy text, and fixes the sub-agent tree marks and the branch shown in colocated Jujutsu repos.

### Highlight: external mods as side panels, from `kumi-side`

Until now, putting another mod in the side panel meant editing the layout by hand: adding a block under the `panel-body` stack of `layouts/herdr-kumi.json` (and of the Glass variant), in a file linked from this checkout. In 1.2 there is nothing to edit: open **Layout settings** (the sidebar's top bar, or the palette): a new **Panels** line counts the panels shown and the external mods added, and **Manage…** opens the Panels dialog, where installed mods join Kumi's panels:

- **Add an installed mod as a panel**: the dialog lists the mods with a view found in your `mods/` folder. Check one and Kumi writes the block into the generated layouts itself, normal and Glass; it gets a tab-bar button and opens in the side panel like Kumi's own panels. Mods without a view and Kumi's own mods are not offered; a mod declaring an overlay panel is badged "may not fit"; a choice kept for a mod you removed stays greyed as "not installed".
- **Kumi installs nothing**: it only offers mods already in your `mods/` folder. Mods are trusted code (network, programs, files outside their folder): only add panels for mods you trust.
- **Give it an icon**: an added panel shows the mod's `icon.svg` (or `<mod>.svg`), else its initial. Click its icon in the dialog to choose another: the mod's own SVGs, Kumi's, or one of Lucide's ~2,200 icons (vendored `lucide-static` 1.94.0, ISC), with a search over icon names and tags. Kumi's own panels can change icon the same way.
- **Show, hide and reorder all panels**: external and built-in panels share one list. Check the ones that get a button, and set their order by drag-and-drop or with the arrows; the order is shared by the normal and Glass layouts. Hiding a panel closes it if it is showing; Search keeps its shortcut and command.
- **Tab bar**: `kumi-tabs` follows this order and gathers the buttons that do not fit under a "more" button.
- **Upgrading**: run `./link.sh` after updating. To make room for external panels, the installed layouts become real files generated from bases linked under `kumi/base/` (an old layout link is migrated, with a backup under `~/.config/herdr-app-backups/`), and `icons/` is linked as `kumi/icons`. If Kumi no longer appears after an update, run `./link.sh --repair-layouts`.

### Highlight: `kumi-preview`, the file preview built into Kumi

The preview that `kumi-files` opens (Enter for a tab, Space for the floating Quick look) was Herdr Roundup's `roundup-preview`, a separate companion mod. It is now Kumi's own mod, `kumi-preview`, cloned from it and credited:

- **Copy from Quick look**: copying text from the floating window did not work. Its header now has a **Copy** button: it copies the selection, else the whole file, and a notification says which. In the rendered Markdown, `Ctrl+C` copies the selection too.
- **Selecting in rendered Markdown**: Herdr's floating window takes a drag to move itself, so a drag cannot select rendered Markdown there; a triple-click selects a paragraph. To select freely, switch to **Raw** (drag, then `Ctrl+C`) or open the file in a tab.
- **One companion fewer**: `link.sh` no longer asks for `roundup-preview`. Its shared keys and cache now carry `kumi-preview`'s name, so nothing is shared with Roundup's mods.
- **Upgrading**: run `./link.sh` to link `kumi-preview`. If nothing else uses them, `roundup-preview` and `roundup-files` can then be removed from `~/.config/herdr-app/mods/`.

### Features

- feat(preview): add kumi-preview, Kumi's own file preview, with a Copy button in Quick look ([`1583d0e82590`](https://github.com/Anthodev/herdr-kumi/commit/1583d0e8259022f7b9a34e4a3b1c275e052a73e2c87ddeae2403f34541fd7786))
- feat(panels): make the side panel modular with installed mods and an icon picker ([`99e9eb4539d1`](https://github.com/Anthodev/herdr-kumi/commit/99e9eb4539d1ecff46dbbfc45fddedc1c88994eca5d287a1454ca3cba3784392))

### Fixes

- fix(layout): fit the settings popup to its Panels line, so it no longer scrolls on a tall window ([`85648fd4850e`](https://github.com/Anthodev/herdr-kumi/commit/85648fd4850e0ea2225be2524d5fcca97e39778c7fc01d2b2253f8665761f44c))
- fix(spaces,agents): draw sub-agent tree marks as full-height borders ([`b511660e4b9c`](https://github.com/Anthodev/herdr-kumi/commit/b511660e4b9ccf396881b119a1d458956d8c038128b20e0487e1ef38ba0a8a2f))
- fix(spaces): show the jj bookmark instead of "detached" in colocated repos ([`ba6c73d03631`](https://github.com/Anthodev/herdr-kumi/commit/ba6c73d0363163cfe67fdd26e3ec3253941fccc306fb21894e2abefee4bf5c94))

**Full changelog**: [v1.1.0...v1.2.0](https://github.com/Anthodev/herdr-kumi/compare/v1.1.0...v1.2.0)

## [1.1.0] - 2026-12-17

This release introduces **live sub-agent conversation viewing** through the new `kumi-subagent` mod, and tracks in-process Pi sub-agents from `@tintinweb/pi-subagents` alongside child-process and transcript-based sub-agents.

### Highlight: live sub-agent transcript viewer

Click any terminal-less sub-agent in **Spaces** (`kumi-spaces`) or **Agents** (`kumi-agents`) to open its live conversation in a floating window:

- **Float or tab**: inspect updates without leaving your workspace (`Esc` to close), or click **`TAB`** to promote the conversation into a dedicated, deduplicated tab that keeps a **`PARENT`** button to jump back to the parent terminal.
- **Structured conversation view**: displays prompts, assistant replies, collapsible tool-call cards, optional thinking blocks (`THINK`), metadata (model, message/tool counts, copyable transcript path), and auto-scroll when following the bottom.
- **Multi-agent support**: reads Pi (`@tintinweb/pi-subagents` session files and `.output` streams, plus `pi-jar` / headless Pi child sessions via `pi-context.js` sidecars), Claude Code, and OMP transcripts. Live updates refresh via folder watching (under `$HOME`) and polling.
- **Upgrading**: run `./link.sh` after updating to link `mods/kumi-subagent`, and run `/reload` in already-open Pi sessions so `pi-context.js` reports in-process sub-agents and their transcript paths.

### Features

- feat(subagent): add floating and tabbed transcript viewer ([`e45013a4ac5c`](https://github.com/Anthodev/herdr-kumi/commit/e45013a4ac5cea298e62012d305c5177179574a93306efb4a68e20155e562331))

### Fixes

- fix(spaces,agents): track in-process Pi subagents via pi-context ([`95ed4146a71c`](https://github.com/Anthodev/herdr-kumi/commit/95ed4146a71cc282177b4931a4f29ab579347987a75b4d532b82f14a2c30920f))

**Full changelog**: [v1.0.0...v1.1.0](https://github.com/Anthodev/herdr-kumi/compare/v1.0.0...v1.1.0)

## [1.0.0] - 2026-12-17

First release of Kumi, a compact Herdr App layout for shells and agents, drawn in the style of EVA-UI's Modern variant. Kumi is made of ten mods, all named `kumi-*`. The screenshots below use fictional projects and agents.

### What's in 1.0

- A sidebar that lists your spaces with their panes and sub-agents, and every agent grouped by state.
- Pane headers and tabs showing what each pane runs, its state and an agent's context usage.
- A status bar with AI quotas and machine stats.
- Files and Sessions side panels.
- Dark, Light and Catppuccin Mocha themes (plus Glass Dark and Light, made for macOS), two densities, and a Layout panel to switch them. On Linux, the panel also lets you adjust Glass opacity.
- An installer, `./link.sh`, and a `keys.json` fragment.

### The mods

**Sidebar**

- **`kumi-spaces`**: lists each space with its shells and agents under it. Rows show the session title, the folder, the Git branch or Jujutsu bookmark and the worktree. An agent's row expands into its sub-agent tree, including sub-agents without a terminal (Claude Code's, omp's, and on Linux pi delegation packages). The highlight follows the pane in front.
- **`kumi-agents`**: lists every agent at the foot of the sidebar, grouped by space, then by state: `NEED`, `DONE`, `RUN` and `IDLE`. It is only as tall as its rows. Click an agent to jump to it.
- **`kumi-new`**: the **+** menu of a space. It opens a terminal or starts any installed agent there, even in a space that isn't shown.
- **`kumi-side`**: the sidebar's header and footer, and the Layout panel: theme, Catppuccin accent, density, kanji, pane gaps, sidebar button, space marks and helpers.

![Spaces](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/spaces.png) ![Agents](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/agents.png) ![Sidebar header and footer](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/side.png)

**Panes and tabs**

- **`kumi-tabs`**: the tab bar, with each tab's state, a **+** for a new tab, and the buttons for the editor, Files, search and GitLab panels (and the Jujutsu panel when installed).
- **`kumi-pane`**: the header of each pane: program, folder, branch, state, and an agent's context usage as a meter.

![Tab bar](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/tabs.png)
![Pane headers](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/pane.png)

**Status bar**

- **`kumi-quota`**: Claude Code, Codex, OpenCode Go and Antigravity quotas, each window drawn as cells. Hover for the details and its settings.
- **`kumi-stats`**: CPU, GPU, RAM, disk, power and temperature from Power Tools' `machine-stats`, with its detail card on hover.

![Machine stats](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/stats.png)

**Side panels**

- **`kumi-files`**: a file tree of the focused pane's folder, with Git or Jujutsu state, an All/Changed switch, search, keyboard navigation and a context menu. Double-click opens a file in the editor; Space opens Quick look (`roundup-preview`).
- **`kumi-sessions`**: past agent sessions for the shown space, or all of them. New conversations appear on their own. Resume one in a split or a new tab, or copy its id.

![Files panel](https://raw.githubusercontent.com/Anthodev/herdr-kumi/v1.0.0/docs/screenshots/mods/files.png)

### Added

- Sub-agents an agent runs as child processes, without a terminal (pi delegation packages such as pi-jar), appear under it in the spaces and agents lists. Linux only.
- Claude Code's and omp's sub-agents, which run inside their parent's process, appear under it too, read from their transcripts.

### Changed

- The Files panel is now Kumi's own mod, `kumi-files`, cloned from Herdr Roundup's `roundup-files` 0.12.0. It draws the EVA look, follows the density option, and in a Jujutsu repo reads the working copy's state from `jj` (colocated or not). A double-click on a file opens it in the tab's editor (`file-editor`); Quick look stays on Space and in the menu. `roundup-preview` stays a companion mod.

### Fixed

- An omp agent's session title is found without `--session` on its command line: omp names its sessions folder after the path from the home folder.
