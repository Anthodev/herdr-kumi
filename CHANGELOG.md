# Changelog

All notable changes to this layout. A release's notes are its section below, taken from the tagged
commit by `scripts/release-notes.mjs`: write the section, then tag.

## [Unreleased]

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
