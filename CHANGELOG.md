# Changelog

All notable changes to this layout. A release's notes are its section below, taken from the tagged
commit by `scripts/release-notes.mjs`: write the section, then tag.

## [Unreleased]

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
