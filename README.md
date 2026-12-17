<h1 align="center">Kumi</h1>
<p align="center"><b>A compact Herdr App layout for shells and agents.</b><br>
Spaces and panes on the left, quotas and machine stats at the bottom.</p>
<p align="center">
  <a href="VERSION"><img alt="Version 1.2.0" src="https://img.shields.io/badge/version-1.2.0-555"></a>
  <a href="https://herdr.dev/"><img alt="Herdr App" src="https://img.shields.io/badge/Herdr%20app-layout-555"></a>
</p>
<p align="center">
  <a href="#install">Install</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#development">Development</a>
</p>

![Kumi in Dark: spaces and agents on the left, an agent and shell side by side, and machine stats at the bottom](preview.png)

> [!NOTE]
> Kumi is a personal layout. The installer links this checkout into your Herdr App config (the installed layouts are real files generated from the linked bases — see [Install](#install)); keep it in place after installing. The companion mods are installed separately.

## About

Kumi gives shells and agents the same place in the sidebar. A plain folder works as a space; a Git or Jujutsu repository adds context without changing where the space appears.

The look comes from EVA-UI’s Modern variant: square shapes, optional kanji, four-letter agent states, and meters drawn as cells.

## Features

- **Spaces and panes** — Browse a space’s shells and agents, with paths, session titles, branches or bookmarks, and worktrees or workspaces where relevant. Expand an agent’s sub-agent tree from its row; it includes sub-agents without a terminal (Claude Code, omp, pi’s in-process delegation such as `@tintinweb/pi-subagents` via the pi context integration, and on Linux pi child-process delegation). Click any of them to follow its live conversation in a floating window or promote it to a tab (where a button jumps back to its parent terminal).
- **Agent activity** — The list at the foot of the sidebar grows upward and groups agents by space, then by state: `NEED`, `DONE`, `RUN`, and `IDLE`. The pane header shows agent context usage.
- **Status bar** — Claude Code, Codex, OpenCode Go and Antigravity quotas sit beside machine stats in a 28 px bar. Hover for details.
- **Layout panel** — Switch theme, accent, density, and kanji from the sidebar, without opening Herdr’s Settings.
- **Modular panels** — Show, hide and reorder the side-panel buttons, and add panels from mods you have already installed, in Layout settings → Panels.

## Themes

Screenshots use fictional projects and simulated agent activity. Click a screenshot to see it full size.

| Dark (default) | Catppuccin Mocha (Lavender) | Light |
| --- | --- | --- |
| [![Kumi in Dark with split panes](preview.png)](preview.png) | [![Kumi in Catppuccin Mocha with the Lavender accent](docs/screenshots/catppuccin-mocha.png)](docs/screenshots/catppuccin-mocha.png) | [![Kumi in Light with spaces, agents and the active terminal](docs/screenshots/light.png)](docs/screenshots/light.png) |

### Glass

Glass Dark and Glass Light use translucent surfaces. They are made for macOS's window blur but work on every system; elsewhere, the blur depends on the compositor. These full-interface previews come from the [web prototype](prototypes/eva-ui/index.html), with simulated window blur and fictional data. They are not native macOS captures.

| Glass Dark | Glass Light |
| --- | --- |
| [![Kumi prototype in Glass Dark with translucent panes and sidebar](docs/screenshots/glass-dark.png)](docs/screenshots/glass-dark.png) | [![Kumi prototype in Glass Light with translucent panes and sidebar](docs/screenshots/glass-light.png)](docs/screenshots/glass-light.png) |

[See the Files panel in Dark](docs/screenshots/files.png).

## Install

### Recommended: ask your Herdr agent

Paste this into your Herdr agent:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout:
https://github.com/Anthodev/herdr-kumi
Follow RECIPE.md. Before installing any missing companion mods or replacing
any existing keybindings, ask me first.
```

The repository is [`Anthodev/herdr-kumi`](https://github.com/Anthodev/herdr-kumi). In Herdr, the layout is **kumi** and its switch name is `herdr-kumi`.

### Requirements

[Herdr App](https://herdr.dev/) and the following companion mods. Kumi uses them unchanged.

| Project | Mods |
| --- | --- |
| [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) at `4201bca` | `hide-names`, `toast-names`, `pane-menu`, `machine-stats`, `back-and-forward`, `quick-actions`, `project-search`, `go-to`, `go-to-file`, `editor-links`, `file-editor`, `agent-usage`, `powertools-settings` |

The GitLab panel uses [Herdr GitLab Reviews](https://github.com/Anthodev/herdr-gitlab-reviews), which the installer does not suggest.

### By hand

Clone the repository and run the linker. If you already have a checkout, run `./link.sh` from it.

```sh
git clone https://github.com/Anthodev/herdr-kumi.git
cd herdr-kumi
./link.sh
```

This links the themes and mods into `~/.config/herdr-app` (or `$HERDR_APP_HOME`). The layouts are not links: each base stays linked at `kumi/base/<variant>.json`, and the installed `layouts/<variant>.json` is a real file copied from that base and marked as generated, so externally chosen panels can be added to the copy without touching this checkout. On a first run, an old layout link into this checkout is migrated to that real copy, with its target and bytes backed up under `~/.config/herdr-app-backups/<date>-kumi-layouts/`. Foreign files and links elsewhere are left untouched. It also links `VERSION` as `kumi-version` so the Layout panel can display it, and `icons/` as `kumi/icons`, the Lucide icons the Panels dialog offers. At the end it lists missing companion mods by upstream project, with links. It does not download or install those mods.

If Kumi no longer appears after an update (Herdr falls back to `main` when a mod in the layout is missing), run `./link.sh --repair-layouts`: it rewrites each generated layout from its base — dropping any added external panels — after backing up the previous file under `~/.config/herdr-app-backups/<date>-kumi-layouts-repair/`. Your panel choices in `shared.json` and your layout clicks are kept.

Back up your Herdr App `keys.json`, then merge the sections from [Kumi’s `keys.json`](keys.json) by hand. Switch to Kumi:

```sh
herdr-app do layout.switch '{"name":"herdr-kumi"}'
```

## Usage

Select a pane under its space, or pick an agent from the list below. Use the space’s **+** button to open a terminal or start an installed agent. The GitLab button lights up when the companion mod reports that the focused repository is on GitLab.

The Jujutsu panel is optional. To add it, install `herdr-jj` and add a block with ID `jj` and `content.mod` set to `herdr-jj` under the `panel-body` stack in your layout. The toolbar shows the Jujutsu button only when that block is present.

### Panels

Open **Layout settings** (the sidebar’s top bar, or the palette): its **Panels** line shows how many panels are shown and how many externals added, and **Manage…** opens a dialog to choose which side panels get a button in the tab bar, and in which order — the list order is the button order, shared by the normal and Glass layouts; the dialog closes with Escape or a click beside it. Files, Search, Sessions and GitLab start shown; Changes/Git and Jujutsu keep their usual place and are not part of the choice. Hiding a panel hides its button and closes it if it is showing; for Search, only the button goes — its shortcut and command keep working.

Installed mods with a view can become panels too: check one in the same dialog and Kumi adds it to the generated layout (as a hidden block the tab bar then shows), which takes a moment and needs a generated layout — the first `./link.sh` creates one. The dialog looks in your `mods/` folder when it opens. Mods without a view, Kumi’s own mods and mods with an unreadable `mod.json` are not offered; a choice kept for a mod you later remove stays in the list, greyed, as “not installed”. A mod that declares an overlay panel is badged “may not fit”: overlays are not sized like the 368 px panel. An added panel’s button shows the mod’s `icon.svg` (or `<mod>.svg`), else its initial; click its icon in the dialog to choose another: that default, the mod’s own SVGs, Kumi’s, or one of [Lucide](https://lucide.dev)’s ~2,200 icons. This also works for Kumi’s own panels (Files, Search, Sessions, GitLab): their default is Kumi’s icon, and a chosen one replaces GitLab’s colored logo too. The grid scrolls inside the dialog under a search field: each word you type must start a word of an icon’s name or of its Lucide tags (“git” finds `git-branch` and `folder-git`). Escape clears the search, then closes the grid.

Mods are trusted code — they can use the network, run programs and read outside their own folder. Kumi installs nothing; it only offers mods already in your `mods/` folder, so only add panels for mods you trust. When the tab bar runs out of room, the panels that do not fit gather under a “more” button at its end.

The full binding fragment is in [`keys.json`](keys.json).

| Shortcut | Action |
| --- | --- |
| Alt+Shift+G / Alt+Shift+O | Go To / Go To File |
| Alt+Shift+E | Toggle the editor |
| Alt+Shift+Q | Open Quick Actions |
| Alt+Shift+F | Toggle project search |
| F4 / Shift+F4 | Next / previous search result |
| Alt+Shift+U | Open agent usage |
| Ctrl+Shift+H | Toggle names |
| Alt+Shift+Left / Right | Back / forward |

## Configuration

Open **Layout** at the top of the sidebar, or choose **Layout settings** in the palette.

| Setting | Choices |
| --- | --- |
| Theme | Dark (default), Light, or Catppuccin Mocha with any of its 14 accents (lavender by default). Glass Dark and Glass Light, made for macOS. |
| Glass opacity (Linux) | Default or Custom (0–100%). Type a percentage and press Enter or click Custom. Changes the Glass background and sidebar, not the text or the compositor’s blur. |
| Density | Normal (default) or Compact |
| Layout options | Kanji, Pane gaps, Sidebar button, Space marks, and Helpers |
| Git | Git line: a space's branch and changes beside its name (Inline) or under it, its folder beside the name (Below); while inline, Beside name: the branch or the folder |
| Panels | Which panels get a tab-bar button (Files, Search, Sessions, GitLab and installed external mods), and their order |

The panel writes to Herdr App’s `settings.json`. Changing the Catppuccin accent generates an untracked `themes/kumi-catppuccin.json` from [`themes/catppuccin-mocha.json`](themes/catppuccin-mocha.json). A custom Glass opacity likewise generates theme variants in the Herdr App config without modifying the originals.

## Privacy

The quota mod runs the local `claude` and `codex` CLIs through shell helpers and reads their session logs. For Antigravity it starts the agy ACP server of [pi-antigravity-acp-provider](https://github.com/zacbemis/pi-antigravity-acp-provider) and sends it `/usage`, which spends no quota; agy signs in through the provider's token file. OpenCode Go has no CLI that reports usage: its helper reads the Go key from OpenCode's or Pi's `auth.json` and sends it, through `curl`, to `opencode.ai/inference/go/v1/usage` only. The GitLab button reads the `gitlab-reviews.here` flag from a hidden block in the layout. GitLab authentication and requests are handled by [GitLab Reviews](https://github.com/Anthodev/herdr-gitlab-reviews#privacy).

## Update and uninstall

- **Update** — Update this checkout in place and rerun `./link.sh` to pick up new links. If a mod changed, run `touch -h` on its Herdr App symlink to trigger a reload. The watcher does not follow edits through the link.
- **Uninstall** — Switch to another layout, back up and remove only the links that point into this checkout, then undo the keybinding merge. Leave any companion mods you still use.

## Design principles

- **The sidebar navigates; the status bar measures.** Quotas and machine stats stay at the bottom.
- **One selection per zone.** The highlight follows the active pane. The space row gets it only when that pane is not listed.

## Development

Edit [`layouts/herdr-kumi.json`](layouts/herdr-kumi.json) for the layout and [`lib/eva.js`](lib/eva.js) for the shared theme and sizing helpers. Regenerate the Glass layout and the mod-local helper copies after editing their sources:

```sh
node scripts/glass-layout.mjs
sh scripts/sync-eva.sh
sh scripts/sync-panels.sh
```

Lucide’s icons in `icons/lucide/` are vendored from a pinned `lucide-static` (1.94.0) with `index.json`, their names and tags for the icon search. To move to another release, change the version and integrity at the top of [`scripts/vendor-lucide.mjs`](scripts/vendor-lucide.mjs), then run `node scripts/vendor-lucide.mjs`: it downloads the package, checks it and runs nothing from it.

Check the generated files and run the tests:

```sh
node scripts/glass-layout.mjs --check
sh scripts/sync-eva.sh --check
sh scripts/sync-panels.sh --check
node scripts/vendor-lucide.mjs --check
node --test tests/*.test.mjs
```

The per-mod `gpui-kit.d.ts` files are not tracked.

CI runs these checks on every push to `develop` and every pull request. To release, write the version's section in [`CHANGELOG.md`](CHANGELOG.md), then push a `vX.Y.Z` tag on a commit whose `develop` CI passed: the release workflow publishes that section with `herdr-kumi-vX.Y.Z.tar.gz`.

### Mods

| Mod | What it draws |
| --- | --- |
| [`kumi-spaces`](mods/kumi-spaces) | Spaces, panes, and sub-agent trees |
| [`kumi-agents`](mods/kumi-agents) | Agents grouped by space and state |
| [`kumi-new`](mods/kumi-new) | A space's **+** menu: terminal or installed agent |
| [`kumi-stats`](mods/kumi-stats) | Status-bar stats and the hover card, using data from `machine-stats` |
| [`kumi-quota`](mods/kumi-quota) | Claude Code, Codex, OpenCode Go and Antigravity quotas |
| [`kumi-files`](mods/kumi-files) | Files side panel in the EVA look: tree, git or Jujutsu state, search; previews open in `kumi-preview` |
| [`kumi-preview`](mods/kumi-preview) | File preview (Markdown, code, JSON, CSV/TSV, images, PDF) in a tab, a split or the floating Quick look, whose Copy button copies the selection, else the whole file (Ctrl+C copies a rendered Markdown selection) |
| [`kumi-sessions`](mods/kumi-sessions) | Sessions side panel with automatic refresh for new conversations and a manual Refresh button |
| [`kumi-tabs`](mods/kumi-tabs) | Tab bar and panel buttons |
| [`kumi-pane`](mods/kumi-pane) | Pane headers and agent context meter |
| [`kumi-side`](mods/kumi-side) | Sidebar header, footer, and Layout panel (theme and panel choices) |
| [`kumi-subagent`](mods/kumi-subagent) | Live conversation viewer for sub-agents (floating window or tab) |

## Acknowledgements

- **[Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools)** by Stefano Ginella — the base layout, tab and pane headers, sidebar chrome, and machine-stats row and card.
- **[Herdr Roundup](https://github.com/carstenlucke/herdr-roundup)** by Carsten Lucke — the spaces, agents, files and preview mods, plus the context meter from `roundup-pane`. Its `roundup-preview`, the base of `kumi-preview`, comes from the `file-preview` mod of [gsydler's herdr-cria](https://github.com/gsydler/herdr-cria).
- **[Herdr Orca](https://github.com/VladTemp27/herdr-orca)** by VladTemp27 — panes under each space, status-bar quotas, and sub-agent trees from its `better-sidebar`, itself based on [Tawsif Aqib's Better Sidebar](https://github.com/munza/herdr-mods).
- **[Herdr](https://herdr.dev/)** — the bundled `sessions`, `sheet-tabs`, and `spaces` mods.
- **[EVA-UI](https://www.ff.bio/ui/evangelion)** — the colors and shapes of its Modern variant. Kumi does not use its code.
- **[Lucide](https://lucide.dev)** — the icons of the Panels dialog’s icon picker, in `icons/lucide/` (`lucide-static` 1.94.0).

## License

Kumi is released under the [MIT License](LICENSE). The borrowed mods keep their Apache-2.0 licenses and notices, and Lucide’s icons their ISC license (MIT for those derived from Feather), in [`licenses/`](licenses/LICENSES.md).
