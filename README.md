<h1 align="center">Kumi</h1>
<p align="center"><b>A compact Herdr App layout for shells and agents.</b><br>
Spaces and panes on the left, quotas and machine stats at the bottom.</p>
<p align="center">
  <a href="VERSION"><img alt="Version 3.6.0" src="https://img.shields.io/badge/version-3.6.0-555"></a>
  <a href="https://herdr.dev/"><img alt="Herdr App" src="https://img.shields.io/badge/Herdr%20app-layout-555"></a>
</p>
<p align="center">
  <a href="#install">Install</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#updates">Updates</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#development">Development</a>
</p>

![Kumi in Dark: spaces and agents on the left, an agent and shell side by side, and machine stats at the bottom](preview.png)

> [!NOTE]
> Kumi is a personal layout. Install it from a checkout with `./link.sh`, or from Herdr's gallery: the gallery copies only the two layouts and the mod folders, and `kumi-tabs` then installs the embedded themes, version and layout markers on its first show. With a checkout install, keep the checkout in place (see [Install](#install)). Only a few optional companion mods are installed separately, and only with your agreement. Kumi looks for new releases on GitHub and, by default, only tells you about them (see [Updates](#updates)).

## About

Kumi gives shells and agents the same place in the sidebar. A plain folder works as a space; a Git or Jujutsu repository adds context without changing where the space appears.

The look starts from EVA-UI’s Modern variant and borrows from control desks: filled plates on a near-black canvas, figures in seven segments, gauges that mark their limit, and optional kanji that translate the label beside them. It stays quiet until something matters: a plate filled in red is an agent that needs you.

## Features

- **Spaces and panes** — Browse a space’s shells and agents, with paths, session titles, branches or bookmarks, and worktrees or workspaces where relevant. Each tab is one plate with its number at the left, and an agent’s branch stays under its name. Agents started from the same prompt template are titled by what differs. The wiring beside them has one node per tab, and a second line for the tab’s other splits; an agent’s node takes its state’s color, and the way to the pane in front is lit in the accent. A cable then runs from its row to the pane itself, red when its agent needs you. Closing a space from its menu asks again: **Close** stands armed for four seconds — the second press, labelled with the tab count it would take, closes confirmed, and any other choice drops the arm. Expand an agent’s sub-agent tree from its row; it includes sub-agents without a terminal (Claude Code, omp, Pi delegation with `@tintinweb/pi-subagents` or `nicobailon/pi-subagents` via the pi context integration, and on Linux pi child-process delegation). When a transcript is available, click the sub-agent to follow its live conversation in a floating window or promote it to a tab (where a button jumps back to its parent terminal). A child process sharing an interpreter’s name (Node, Python, a shell) is listed only on positive Pi evidence — its entry point, label or session directory — so an ambiguous match stays unread rather than becoming the wrong row.
- **Sessions scope** — The Sessions panel starts on **Repository** (the shown space’s folders and the repos they are in) and switches at once to **Space** (only those folders) or **All** (every session); under All it stays put while the space changes.
- **Agent activity** — The list at the foot of the sidebar grows upward and groups agents by space, then by state: `NEED`, `DONE`, `RUN`, and `IDLE`. `NEED` and `DONE` are filled plates, `RUN` is outlined, `IDLE` stays quiet. Each agent shows how long it has been in its state, in minutes, hours or days (`<1M`, `4M`, `2H`), and a strip of its last hour. Both include its sub-agents’ work: `RUN` counts from the start of the job, whoever is working on it; time Kumi did not see stays empty.
- **Tabs and panes** — A tab shows its number, a small map of its splits and its agent’s state. The pane header shows how much of its context an agent has used, on a gauge with a mark at 80%.
- **Status bar** — The left end says how many agents need you; click it to go to the one that has waited longest — a pane-less helper that needs you counts for its closest listed agent, earliest wait first. Claude Code, Codex, OpenCode Go and Antigravity quotas sit beside machine stats in the same 28 px bar. A quota you have used up is outlined in red, with the time left before its reset. Hover for details.
- **Layout settings** — Switch theme, accent, density and kanji, and turn off the mods you don’t use, from one window, without opening Herdr’s Settings.
- **Modular panels** — Show, hide and reorder the side-panel buttons, and add panels from mods you have already installed, from the sidebar’s menu. One too wide for the side panel opens as an applet, in a window above the space.
- **Two panels at once** — Give a panel the lower half of the side panel, and see Files above Search, or any other two.
- **Self-sufficient install** — a gallery copy applies on its own: both root layouts name Herdr's built-in themes, and `kumi-tabs` writes Kumi's embedded themes and managed markers itself.
- **Updates** — Kumi tells you when a release is out. **Update** downloads, checks and installs it, keeps your edits or stops before changing anything when they conflict, and **Undo** puts the previous version back. See [Updates](#updates).

## Themes

Screenshots use fictional projects and simulated agent activity. Click a screenshot to see it full size. Each theme can also wear [another accent](#configuration).

| Dark (default) | Catppuccin Mocha (Lavender) | Light |
| --- | --- | --- |
| [![Kumi in Dark with split panes](preview.png)](preview.png) | [![Kumi in Catppuccin Mocha with the Lavender accent](docs/screenshots/catppuccin-mocha.png)](docs/screenshots/catppuccin-mocha.png) | [![Kumi in Light with spaces, agents and the active terminal](docs/screenshots/light.png)](docs/screenshots/light.png) |

### Glass

Glass Dark, Glass Catppuccin and Glass Light use translucent surfaces. They are made for macOS's window blur but work on every system; elsewhere, the blur depends on the compositor. These previews are captures of Herdr App on Linux with fictional data; the wallpaper and its blur were added behind the window afterwards. They are not native macOS captures.

| Glass Dark | Glass Light |
| --- | --- |
| [![Kumi in Glass Dark with translucent panes and sidebar, over a simulated blur](docs/screenshots/glass-dark.png)](docs/screenshots/glass-dark.png) | [![Kumi in Glass Light with translucent panes and sidebar, over a simulated blur](docs/screenshots/glass-light.png)](docs/screenshots/glass-light.png) |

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

[Herdr App](https://herdr.dev/) is enough to start. `ripgrep` (`rg`) is used by the internal project search and Go to File. Updates use `curl`, `tar` and `sha256sum` (or `shasum`), and `git` to merge your edits: without it, an edited file that the release changes is a conflict. The kanji ship as drawings, so they need no Japanese font.

Nine [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) mods at `4201bca` ship inside Kumi as clones, so a gallery copy needs no companion for them. Each folder keeps its upstream Apache-2.0 `LICENSE` and `NOTICE` (see [`licenses/LICENSES.md`](licenses/LICENSES.md)); their commands are renamed to `kumi-<name>`, while shared state keys keep their upstream names.

| Shipped in Kumi (cloned at `4201bca`) |
| --- |
| `kumi-hide-names`, `kumi-toast-names`, `kumi-pane-menu`, `kumi-machine-stats`, `kumi-project-search`, `kumi-go-to`, `kumi-go-to-file`, `kumi-editor-links`, `kumi-file-editor` |

Three companions stay optional. The layouts carry no block or option for `back-and-forward` or `quick-actions` — the Back/Forward and Quick Actions keys call those external mods when installed — and no probe for GitLab: its panel block stays in the `panel-body` stack, shown by the Panels choice. Once opened, a compatible `gitlab-reviews` can publish the coloured tanuki at `gitlab-reviews.button` for a GitLab repository. With no valid publication, the button keeps its default tinted icon. Any panel mod can publish the same way (see [RECIPE.md](RECIPE.md)); an icon picked in the Panels dialog always wins over a published look. The installer only lists the first two (`back-and-forward`, `quick-actions`) and never installs or downloads any of them — ask first, as for any mod (trusted code: network, programs, files outside its folder). The GitLab panel stays optional and is never suggested.

| Project | Optional companion mods |
| --- | --- |
| [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) at `4201bca` | `back-and-forward`, `quick-actions` |
| [Herdr GitLab Reviews](https://github.com/Anthodev/herdr-gitlab-reviews) | `gitlab-reviews` (the GitLab panel; the installer never suggests it) |

`agent-usage` and `powertools-settings` are no longer suggested: Kumi ships its own gallery preview (`preview.png`) instead of Power Tools'.

### By hand

Clone the `main` branch, which always holds the latest release, and run the linker. If you already have a checkout, run `./link.sh` from it.

```sh
git clone --branch main https://github.com/Anthodev/herdr-kumi.git
cd herdr-kumi
git checkout --detach
./link.sh
```

`git checkout --detach` leaves the checkout on the release's commit instead of the branch. Kumi updates a checkout by itself only in that state (on a release tag, no edits to tracked files); on a branch, it shows you the commands to run instead (see [Updates](#updates)). To install a given version, clone its tag: `git clone --branch vX.Y.Z https://github.com/Anthodev/herdr-kumi.git`. `develop` is the work branch, with unreleased changes.

This links the themes and mods (including the nine internal clones) into `~/.config/herdr-app` (or `$HERDR_APP_HOME`) before the layouts, so an installed layout never names a missing theme or mod. The layouts are not links: the installed `layouts/<variant>.json` is a real file copied from the base at `mods/kumi-tabs/install/layouts/<variant>.json` — generated by `node scripts/sync-install.mjs` from the root layouts, with the root `theme` replaced by Kumi's themes — and marked by `kumi/managed/<variant>.json` (marker v2, plus a `<variant>.last.json` copy of the last content written), so externally chosen panels can be added to the copy without touching this checkout. Both variants are installed. On a first run, an old layout link into this checkout is migrated to that real copy, with its target and bytes backed up under `~/.config/herdr-app-backups/<date>-kumi-layouts/`; a v1 marker from this checkout is rewritten to v2 without touching the installed layout, and the former `kumi/base/`, `kumi/icons` and `kumi-version` links into this checkout are removed only after their targets are recorded under `~/.config/herdr-app-backups/<date>-kumi-links/`. Foreign files and links elsewhere are left untouched.

There is no `icons/` or `kumi-version` link any more: Lucide's icons ship inside the `kumi-side` mod (`mods/kumi-side/icons/lucide/`), and Kumi’s menu reads the version from `mods/kumi-tabs/install/VERSION`. At the end, the linker lists missing optional companion mods by upstream project, with links. It does not download or install them.

A gallery install needs none of this: the gallery copies only `layouts/<name>.json` and `mods/<name>/`, and both root layouts name Herdr's built-in themes (`paper` / `graphite`), so they apply before any theme file exists. On its first show, `kumi-tabs` then installs the embedded copies — themes in `mods/kumi-tabs/install/themes/` (written only when absent, or when the file still holds what Kumi last wrote), the `VERSION`, and the managed markers, adopting a copied layout that equals its base apart from its `theme`, creating the Glass variant if it is absent, and rewriting the root `theme` to Kumi's themes only once `themes()` lists them and only when it actually changes. Expect a brief built-in-theme flash on the first show. If a `kumi-*` mod copy is missing, `kumi-tabs` warns once instead of letting the layout fall back silently.

If Kumi no longer appears after an update, quit Herdr App and stop any other layout writers before running `./link.sh --repair-layouts` from your checkout: it rewrites each generated layout from its base — dropping any added external panels — after backing up the previous file under `~/.config/herdr-app-backups/<date>-kumi-layouts-repair/`. A gallery install has no checkout to rerun it from: use the palette's **Kumi: Repair layouts** command (`kumi-tabs.repair-layouts`), which backs up an installed file Kumi didn't write and then rewrites the variant from its base. Your panel choices in `shared.json` and your layout clicks are kept either way.

Back up your Herdr App `keys.json`, then merge the sections from [Kumi’s `keys.json`](keys.json) by hand. Switch to Kumi:

```sh
herdr-app do layout.switch '{"name":"herdr-kumi"}'
```

## Usage

Select a pane under its space, or pick an agent from the list below. Use the space’s **+** button to open a terminal or start an installed agent. Closing a space from its menu takes two presses on **Close** within four seconds — the armed row says so, with the tab count when there is more than one; the arm lapses on its own, another menu choice drops it, and a space already gone closes nothing. The `space.close` shortcut is unchanged. The space in front and folded ones always show it, the others under the pointer. The GitLab button never changes state: it shows GitLab's default icon (or your chosen one) and a plain `GitLab` tooltip.

In a sub-agent transcript, **Parent** focuses the parent pane. In a floating window, click **Kill** twice within four seconds to stop the displayed child. A dimmed **Kill** with a cross has no action; hover for the reason. A dedicated child terminal keeps Herdr’s native interactive preview. Process and file rows (`proc:`, `file:`) are read-only.

**Pi in-process tasks** — Install the optional Pi context extension from your installed Kumi mods:

```sh
sh "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/kumi-pane/integrations/agent-integrations.sh" install pi
```

With Pi 1.10.0 and `@tintinweb/pi-subagents` 0.27.0, **Kill** is available by default for active top-level background tasks in a new local Pi session under Kumi or Kumi Glass. This includes Pi started from a menu or typed into an existing Herdr terminal. Start Pi with `KUMI_PI_STOP=0` to opt out or `KUMI_PI_STOP=1` to opt in explicitly. Existing sessions, remote terminals and sessions under other layouts are not enabled automatically. See the [recipe](RECIPE.md#how-it-behaves) for the local control channel and confirmation rules.

**nicobailon/pi-subagents 0.91.0** (`npm:pi-subagents`) is read through the same Pi context extension, over RPC v1 and its notifications. These tasks are read-only — **Kill** stays reserved to `@tintinweb/pi-subagents` — and a conversation is available only when the task reports a session path. After updating Kumi, reload Pi so the updated context extension loads.

**Sessions scope** — Under the Sessions panel’s head, **Space**, **Repository** and **All** choose what the list is limited to; it opens on **Repository**, or on the layout block’s `scope` prop where one is set. **Space** lists only sessions started in the shown space’s terminal folders, **Repository** also those started anywhere in a repo those folders are in, and **All** every session — under All the rows stay while the space changes, its folders still tracked for the next narrower choice. With no space shown, Space and Repository list nothing. Switching scope keeps the search and its transcript hits, and re-limits the rows at once.

**Open in Browser** — An HTML file opens in your browser from three places: **Open in Browser** in a Files row’s menu (a local or remote file that is there to read), the button of the same name in an HTML preview (tab, split or floating Quick look), and the editor’s toolbar for a saved HTML document. Only the saved file and its project assets are served — an editor draft is never flushed or sent — and the preview stays where it was. Kumi runs `python3` on the editor mod’s HTML helper, which starts a private server on an ephemeral `127.0.0.1` port and answers with a token URL (valid for one file, its assets under the project root, up to 8 MiB each); Herdr opens that URL in your default browser, and the server stops after fifteen minutes without a request. No browser binary is named: Chrome or Chromium is run directly only for the editor’s HTML snapshot preview. While Hide Names is on, none of the three is offered.

The Jujutsu panel is optional. To add it, install `herdr-jj` and add a block with ID `jj` and `content.mod` set to `herdr-jj` under the `panel-body` stack in your layout (or `panel-body-2`, the lower half). The toolbar shows the Jujutsu button only when that block is present.

### Hiding names

Ctrl+Shift+H draws made-up names, for screenshots and screen sharing; press it again to show the real ones. Nothing is renamed: what you type, copy or run keeps the real name. The same name gets the same made-up one in the Spaces and Agents lists (tooltips, agent card and folded rail included), the tabs, the pane headers, the status bar, Go To and notifications.

These still show real names: what the terminals print, the Files, Search and Sessions panels, Go to File, the editor and previews, a sub-agent's conversation window, and what opens from a space to act on it (the New menu, Edit space, New worktree). Program names, counts, states and the marker you chose for a space stay too. A notification with no card glyphs its source — the sending tool’s or agent’s logo, a plain terminal’s `$` — from its structured action only; a program Hide Names would mask there draws as a plain terminal, never raw, and with no known source the icon Herdr posted stands. **Open in Browser** is not offered while names are hidden.

### Panels

Open the menu (the sliders at the top of the sidebar): it lists the panels shown in the tab bar, and **Manage…** opens a dialog to choose which side panels get a button in the tab bar, and in which order — the list order is the button order, shared by the normal and Glass layouts; the dialog closes with Escape or a click beside it. Files, Search, Sessions and GitLab start shown; Changes/Git and Jujutsu keep their usual place and are not part of the choice. Hiding a panel hides its button and closes it if it is showing; for Search, only the button goes — its shortcut and command keep working.

Installed mods with a view can become panels too: check one in the same dialog and Kumi adds it to the generated layout (as a hidden block the tab bar then shows), which takes a moment and, for a panel in the side panel, needs a managed layout (an applet needs no block, so its button shows with any layout that has Kumi’s tab bar) — `./link.sh`, or `kumi-tabs`' first show after a gallery install, creates and adopts one. The dialog looks in your `mods/` folder when it opens. Mods without a view, Kumi’s own mods and mods with an unreadable `mod.json` are not offered; a choice kept for a mod you later remove stays in the list, greyed, as “not installed”. Each one opens in the side panel or as an applet (below): **Sidebar** or **Applet** on its row. A mod that declares an overlay starts as an applet; set to Sidebar, it is badged “may not fit”: overlays are not sized like the 368 px panel. Mods you added before this choice existed stay in the side panel. An added panel’s button shows the mod’s `icon.svg` (or `<mod>.svg`), else its initial; click its icon in the dialog to choose another: that default, the mod’s own SVGs, Kumi’s, or one of [Lucide](https://lucide.dev)’s ~2,200 icons, vendored inside `kumi-side` (`mods/kumi-side/icons/lucide/`). A choice saved at the old `kumi/icons/lucide/<name>.svg` place — or under an upstream Power Tools mod now shipped as a `kumi-*` clone — is moved to its new path automatically. This also works for Kumi’s own panels (Files, Search, Sessions, GitLab): their default is Kumi’s icon, or the initial for Files, and a chosen one replaces GitLab’s default icon too. The grid scrolls inside the dialog under a search field: each word you type must start a word of an icon’s name or of its Lucide tags (“git” finds `git-branch` and `folder-git`). Escape clears the search, then closes the grid.

Mods are trusted code — they can use the network, run programs and read outside their own folder. Kumi installs no other mod; it only offers mods already in your `mods/` folder, so only add panels for mods you trust. When the tab bar runs out of room, the panels that do not fit gather under a “more” button at its end.

**Applets.** An applet’s button sits among the others, in your order, with a small corner mark. A click opens the mod in a window above the space, at the size the mod declares (else 60% by 75% of Herdr’s window), and leaves the side panel as it is; the mark takes the accent color. A second click closes it. Several can be open at once, and each opens again where you dropped it. Its title bar moves the window, turns it into a tab of the current space (**TAB**) or closes it; Escape closes it too once you have clicked the bar. Switching between the normal and Glass layouts closes applets, as it does any floating window, and so does hiding the panel or setting it back to Sidebar.

**Two panels at once.** The side panel has an upper and a lower half, and each panel, Kumi’s or an added one, lives in one of them. All start in the upper half, one at a time. To move one, Shift-click its button, right-click it (**Open in upper half**, **Open in lower half**), or use the two small boxes on its row in the Panels dialog. Its button keeps its place in the tab bar.

A click opens a panel in its half, in place of the one there, and leaves the other half alone; a click on a lit button closes its half, and the side panel goes with its last one. A lit button has its accent line at the top edge for the upper half and at the bottom edge for the lower one; once a panel lives below, pointing at an unlit button shows a dim line at the edge where it will open. Drag the space between the halves to share the height (each keeps at least 140 px); it follows the **Pane gaps** option. The right-click menu also has **Swap halves**, **Reset split** (55/45) and **Manage panels…**. Each space remembers its own pair. Search’s shortcut works in either half: closing Search goes back to Files when both live in the same half, else it closes Search’s half only.

The full binding fragment is in [`keys.json`](keys.json).

| Shortcut | Action |
| --- | --- |
| Alt+Shift+G / Alt+Shift+O | Go To / Go To File |
| Alt+Shift+E | Toggle the editor |
| Alt+Shift+Q | Open Quick Actions (optional companion) |
| Alt+Shift+F | Toggle project search |
| Alt+Shift+T | Toggle the quick terminal |
| F4 / Shift+F4 | Next / previous search result |
| Ctrl+Shift+H | Toggle names |
| Alt+Shift+Left / Right | Back / forward (optional companion) |

The retained shortcuts use the same keys but now call `kumi-*` actions (see [`keys.json`](keys.json)). Kumi no longer ships Alt+Shift+U for Agent Usage. When merging, ask before removing an existing binding. Quick Actions and Back/Forward work only once their optional companion mod is installed.

Alt+Shift+T toggles the current local tab’s quick terminal, a centered EVA dialog taking 70% of the window’s width and height. The first opening starts a shell in that tab’s focused pane folder. All splits in the tab share it; other tabs get their own shells. Press the shortcut again or click × to hide the dialog and return focus to the pane behind it. Escape still reaches the shell’s programs.

Reopening the dialog, even after switching Kumi layouts, reattaches to the same process without changing its working directory. After the shell exits, the next press starts a fresh one in the pane’s current folder. Remote tabs never open a local shell. Closing a tab drops its shortcut association but leaves the shell running so you can recover it from Herdr’s running-terminal list. A parked shell does not survive a herdr-core restart.

If Herdr cannot verify a shell, retry when the core reconnects. If a new shell never appears, another press checks the same launch rather than starting a duplicate; use a new tab if the launch remains unresolved.

## Configuration

The button with the sliders, at the top of the sidebar, opens a short menu: the panels shown in the tab bar, the [updates](#updates), and **All settings**. That last one opens the **Layout settings** window, which the palette’s **Layout settings** opens too. Drag the window by its title: each choice applies at once to the layout behind it.

| Where | Setting | Choices |
| --- | --- | --- |
| Menu | Panels | The panels that have a button now: hide one, or choose the half it opens in (an applet has none). **Manage…** lists them all (Files, Search, Sessions, GitLab and installed external mods), with their order and icons, and whether an external one opens in the side panel or as an applet. |
| Menu | Updates | Notify (default; Off while Herdr's own updates are off), Auto or Off, beside the status and the **Check now**, **Update**, **Notes** and **Undo** buttons (see [Updates](#updates)) |
| Appearance | Theme | Dark (default), Catppuccin Mocha or Light. **Follow system** uses Light by day and your dark theme by night. |
| Appearance | Accent | One of Catppuccin’s 14 accents, for any theme. Dark and Light also offer their own, amber, first and by default; Catppuccin starts on lavender. Dark, Catppuccin and Light each remember their choice and share it with their Glass version. Light darkens the accents so they stay readable. Agent states keep their colors. |
| Appearance | Glass | **Translucent window** switches the theme to its Glass version and back. On Linux, **Glass opacity** is Default or Custom (0–100%): type a percentage and press Enter or click Custom. It changes the Glass background and sidebar, not the text or the compositor’s blur. |
| Appearance | Layout | Density: Normal (default) or Compact (lower rows, bars and headers, smaller text, and a narrower sidebar and side panel unless you have resized them). Pane gaps and Kanji. |
| Sidebar | Spaces, Git, Top buttons | Space marks and Sub-agents. Git line: a space's branch, when no agent listed there says it: beside its name (Inline), or on a line under it, after a branch icon, with its folder beside the name (Below); while inline, Beside name: the branch or the folder. Sidebar button and Button order. |
| Mods | [Mods on and off](#mods-on-and-off) | Each of Kumi’s own mods the layout can do without |

### Mods on and off

The **Mods** tab switches off, one by one, what you don’t use: Files, Search, Sessions, Agents, Quota, Machine stats, Editor, Preview, Editor links, Go to, Go to file, Quick terminal, Sub-agent transcripts, Pane menu and Notifications. The sidebar, tabs, spaces, pane headers, status bar and New menu hold the layout together, so they stay on and are not listed.

- **Dependencies** — Search, Editor links and Go to file need the Editor; Files needs the Editor or Preview. Each row says so. Turning off a mod that others need first asks, naming what goes with it. Turning on one whose need is off offers to turn both on. What you had chosen for the others is kept, and comes back with the mod they need.
- **What “off” does** — a mod shown by the layout is left out of it, so it stops running; one that opens on demand no longer opens, and its shortcut says it is off, or does nothing. Files are not removed. The Pane menu and Notifications give way to Herdr’s own, which show real names even while **Hide Names** is on. Panes and tabs already open stay open, and a shell started in the Quick terminal keeps running until you turn it on again.
- **Files and Sessions** are the same switch here and in the Panels dialog. Search has two: unchecked in Panels it only loses its button, off in Mods it loses its shortcut too.
- **An edited layout** is left as you made it: a notification says that the switch could not change it.

The window writes to Herdr App’s `settings.json`. A theme with a chosen accent or opacity is a file of its own in the Herdr App config, generated on demand from the bundled themes, which it never modifies: `themes/kumi-dark-accent.json` for Dark with one of the 14 accents, `themes/kumi-catppuccin.json` and `themes/kumi-glass-catppuccin.json` from [`themes/catppuccin-mocha.json`](themes/catppuccin-mocha.json), `themes/kumi-glass-dark-accent-65.json` for Glass Dark with an accent at 65% opacity (Linux). `kumi-tabs` refreshes the ones in use when Herdr starts, so they follow an update that changes a palette.

In Glass themes, the `popover` color role automatically retains 15% of the theme’s remaining transparency. At 60% theme opacity, the backgrounds of Kumi’s floating windows, menus, dialogs and popups are 94% opaque. This includes Quick Terminal and the sub-agent transcript. No extra setting is needed.

## Updates

`kumi-tabs` looks for new Kumi releases on GitHub. The **Updates** section of the sidebar’s menu shows the installed version, the status, the buttons and the mode.

| Mode | What happens |
| --- | --- |
| Notify (default) | Kumi checks 60 s after Herdr starts, then every 6 h, and sends one notification per release. Nothing is downloaded before you click **Update**. |
| Auto | Same checks. Kumi downloads, checks and prepares a release in the background, installs it at the next Herdr start (or at once with **Kumi: Update**), then notifies you with **Undo**. A release you undid, or one that was rolled back, waits for **Update** instead. |
| Off | No automatic check and no network. **Check now** still works. |

Until you choose a mode, Kumi follows Herdr's own updates: Notify, or Off while they are off (Herdr's Updates setting, or `HERDR_APP_NO_UPDATE`). After a failed check (offline, or an error from GitHub), Kumi stays quiet and tries again after 1 h, then 2 h, up to 6 h.

| Button | Palette | What it does |
| --- | --- | --- |
| **Check now** | Kumi: Check for updates | Checks at once, even in Off, and tells you when Kumi is up to date or the check failed |
| **Update** | Kumi: Update | Downloads, checks and installs the release |
| **Undo** | Kumi: Undo update | Puts back the version you had before the last update |
| **Notes** or **Details** | Kumi: Update notes | Opens the update dialog: any conflicts, commands for a checkout or new keys, then the release notes since your version. A click on an update notification opens it too |

### How a release is installed

It depends on how Kumi was installed:

- **A copy** (Herdr's gallery, or `mods/kumi-*` folders copied by hand) — Kumi downloads the release archive, checks its size and SHA-256 against `kumi-release.json`, and checks every file of its `mods/` against the release's manifest. It then compares your files with the manifest of the release you have. A file you left alone takes the new version, your edit to a file the release didn't change stays, an edit to a file it changed is merged with `git merge-file`, and your own extra files stay. Each new mod folder passes `herdr-app check` before anything moves. Kumi then swaps the folders, `kumi-tabs` last, and the new `kumi-tabs` reads `herdr-app status`: if it finds errors about Kumi's mods, or doesn't answer within 60 s, the old folders come back.
- **A checkout on a release tag** (`./link.sh` from a clone left on the release's commit, no edits to tracked files) — Kumi fetches the new tag from `https://github.com/Anthodev/herdr-kumi.git` (never from your `origin`), checks that it is the commit the release names, runs `git checkout` and `./link.sh`, and touches the links so Herdr reloads the mods. The same check and rollback follow.
- **A checkout on a branch, with local changes or new commits** — Kumi changes nothing. The status says a manual update is needed, and the dialog shows the commands with a **Copy** button:

  ```sh
  cd <your checkout>
  git fetch --no-tags https://github.com/Anthodev/herdr-kumi.git +refs/tags/vX.Y.Z:refs/tags/vX.Y.Z
  git checkout vX.Y.Z    # or merge vX.Y.Z into your branch
  sh link.sh
  ```

  Then restart Herdr, or run `touch -h` on the links of the mods that changed.

An install that mixes linked and copied `kumi-*` mods, or links them from a folder that isn't a git checkout (an extracted release archive), also needs a manual update: the dialog points to the release page.

### Conflicts

When a file you edited also changed in the release and the two don't merge (the same lines edited on both sides, a binary file, a file deleted on one side and changed on the other, or one added on both sides), the update stops before changing anything. Kumi saves each version of the file (`.local`, `.base`, `.new`, `.merged`) and a `REPORT.md` in `kumi/update/<id>/conflicts/`, and the dialog (or the palette) offers three choices:

- **Replace my edits** — installs the release anyway and keeps your edited files in `kumi/backups/<date>-update-<from>-<to>/edits/`.
- **Ask an agent** — opens a tab with the first installed agent Herdr knows and hands it the report, to help you keep your edits.
- **Later** — closes the dialog. The update waits, and the status keeps showing the conflict.

A file you deleted stays deleted (if the release changed it, that is a conflict), and a Kumi mod folder you removed is not brought back.

### Keys, backups and interruptions

- **`keys.json`** — An update never edits your `keys.json`. The keys a release adds, minus those you already bind the same way, are listed in the dialog by section and counted in the notification: add them by hand.
- **Backups** — A copy update moves the old folders of replaced and removed mods to `kumi/backups/<date>-update-<from>-<to>/mods/` in the Herdr App home, and **Undo** brings them back. Only the last update keeps its backup there: when the next one finishes, older backups move to `herdr-app-backups/<date>-kumi-update-<from>-<to>/` beside the Herdr App home (`~/.config/herdr-app-backups/` by default). If you edited the updated mods after the update, **Undo** keeps those files in `kumi/backups/<date>-update-<from>-<to>/undone/<version>/` and the notice names the folder. A checkout needs no backup: **Undo** checks out the previous tag again, and refuses while tracked files are edited; a rollback interrupted by edited tracked files stops instead of overwriting them (`git stash`, then run the resume command it shows).
- **Interruptions** — Kumi writes each step to a journal in `kumi/update/<id>/` before doing it, so when Herdr quits during an update, the next start finishes it or rolls it back. While `apply.sh` is still starting — its PID lock not yet taken — the journal waits out its launch grace in either direction of clock skew instead of aborting or launching a second copy, and a staged swap whose `apply.sh` is alive is waited on however long its launch took; an Undo likewise claims its handoff before acting, so the finished swap’s exit is never mistaken for a failed rollback. One case needs you: if Herdr stopped between moving the old `kumi-tabs` out and the new one in, no `kumi-tabs` is left to do it. Run `sh <home>/kumi/update/<id>/apply.sh resume <home>/kumi/update/<id>` with the newest `<id>` in a terminal (`<home>` is `~/.config/herdr-app` or `$HERDR_APP_HOME`; the exact command is in that folder's `error` file), then restart Herdr.

### Network and programs

Kumi sends no token or account data. The updater's only requests go to the repository `Anthodev/herdr-kumi`, over https:

| When | Request | Hosts |
| --- | --- | --- |
| Each check (Notify, Auto, or **Check now**) | `https://github.com/Anthodev/herdr-kumi/releases/latest/download/kumi-release.json`, through Herdr's `fetch` | `github.com`, which redirects to `release-assets.githubusercontent.com` |
| **Update** of a copy | `…/releases/download/vX.Y.Z/herdr-kumi-vX.Y.Z.tar.gz`, with `curl` (https only, 50 MB at most) | the same |
| **Update** of a copy whose edited files the release also changed | the archive of the version you have, from the same place, then `https://api.github.com/repos/Anthodev/herdr-kumi/git/blobs/<id>` for each file it lacks, 20 at most | the same, and `api.github.com` |
| **Update** of a checkout | `git fetch` of the new tag only, from `https://github.com/Anthodev/herdr-kumi.git` | `github.com` |

It runs these programs, with paths passed as arguments, never pasted into shell code:

| Program | Used for |
| --- | --- |
| `curl`, `tar` | Downloading an archive; listing it and extracting its `mods/` |
| `sha256sum` (`shasum -a 256` where it is missing) | The archive's checksum; file ids when git is missing |
| `git` | File ids (`hash-object`, in a throwaway repository under `kumi/update/`) and merges (`merge-file`); in a checkout, also `status`, `rev-parse`, `symbolic-ref`, `fetch`, `show` and `checkout` |
| `herdr-app check`, `herdr-app status` | Checking each new mod before the swap, and the new code's errors after it |
| `sh apply.sh`, through `setsid` (or `nohup`) | The swap and Undo, outside Herdr's process. The script is copied from the installed `kumi-tabs`, never taken from a download, and runs `link.sh` in a checkout |
| `printenv` | Reading `KUMI_UPDATE_SOURCE`, a test-only source that accepts nothing but `http://127.0.0.1:<port>` (see [`RECIPE.md`](RECIPE.md#releases-and-updates)) |
| `cp`, `mv`, `mkdir`, `rm`, `rmdir`, `chmod`, `touch -h`, `find`, `sort`, `wc`, `tr`, `cat`, `grep`, `readlink`, `ps`, `kill -0`, `sleep`, `date`, `env` | Copying and moving folders, removing its own work files, finding Herdr's binary, checking that `apply.sh` still runs |

It writes in `kumi/update/` and `kumi/backups/` in the Herdr App home, in `mods/kumi-*` during a swap, in `herdr-app-backups/` for older backups, and, for a checkout, in the checkout (the fetched tag, `git checkout`) and the links `link.sh` makes.

## Privacy

The quota mod runs the local `claude` and `codex` CLIs through shell helpers and reads their session logs. For Antigravity it starts the agy ACP server of [pi-antigravity-acp-provider](https://github.com/zacbemis/pi-antigravity-acp-provider) and sends it `/usage`, which spends no quota; agy signs in through the provider's token file. OpenCode Go has no CLI that reports usage: its helper reads the Go key from OpenCode's or Pi's `auth.json` and sends it, through `curl`, to `opencode.ai/inference/go/v1/usage` only. The GitLab button is static and reads no state from the layout: it shows the default or chosen GitLab icon with a plain `GitLab` tooltip. GitLab authentication and requests are handled by [GitLab Reviews](https://github.com/Anthodev/herdr-gitlab-reviews#privacy).

Kumi's own mods are trusted code too, including the nine internal clones. `kumi-hide-names` runs `ps` at startup to notice an app restart; `kumi-project-search` runs `ripgrep` and rewrites project files on replace (with undo); `kumi-machine-stats` collects CPU, GPU, RAM, disk, power and temperature through shell helpers; `kumi-pane-menu`, `kumi-go-to` and `kumi-go-to-file` drive Herdr commands, and Go to File lists project files with `rg` and `git`; `kumi-file-editor` edits files and renders previews with its `python3` helpers, using Poppler or MuPDF for PDFs and LibreOffice headless for office documents when they are installed, opening links in your browser on request, and serving a saved HTML file and its project assets to your browser from a token URL on an ephemeral `127.0.0.1` port for **Open in Browser** (on a remote space, through `hc exec` on that machine; never an unsaved draft). `kumi-editor-links` only routes file-path clicks to the editor, and `kumi-toast-names` only restyles notifications, masking names while Hide Names is on; a notification without an attached card takes its glyph from the program its showing action points at (a tool’s or agent’s logo, a plain terminal’s `$`, or the posted icon when no source is known), never from free text. `kumi-tabs` also looks for Kumi releases on GitHub and installs one when you ask: [Network and programs](#network-and-programs) lists every request and program. For the maps on the tabs it asks Herdr’s own `hc` how a tab is split, and for the history strips it keeps the last hour of your agents’ states in Herdr’s shared state on this computer: terminal addresses, states and times, no titles.

## Update and uninstall

- **Update** — Kumi updates a copy, or a checkout on a release tag, by itself (see [Updates](#updates)). Kumi 1.3.0 and earlier have no updater: install the newer copy the same way, or update the checkout and rerun `./link.sh`. For a checkout on a branch, run the commands the update dialog shows. After an update by hand, restart Herdr or run `touch -h` on the Herdr App symlink of each changed mod: the watcher does not follow edits through the link.
- **Undo** — **Kumi: Undo update**, or **Undo** in the sidebar’s menu, puts back the version you had before the last update. Kumi 3.3.1 and older don’t know applets: after an Undo to one of them, an applet opens in the side panel.
- **Uninstall** — Switch to another layout, back up and remove only the links that point into this checkout (or the `kumi-*` folders of a copy), then undo the keybinding merge. The updater keeps its work files in `kumi/update/` and the last update's backup in `kumi/backups/`. Your existing tasks stay in `kumi/notes/`: an update or uninstall does not remove them, and they are yours to keep or delete. Leave any companion mods you still use.

## Design principles

- **The sidebar navigates; the status bar measures.** Quotas and machine stats stay at the bottom.
- **One selection per zone.** The highlight follows the active pane. The space row gets it only when that pane is not listed.
- **Quiet until it matters.** A plate filled in red is an agent that needs you; a used-up quota is only outlined. Each state has its own shape as well as its color.
- **Kanji translate.** Each one says what the label beside it says. An acronym such as CPU has none, and one option switches them all off.
- **Minutes, not seconds.** Times change once a minute at most, so nothing ticks beside your work.

## Development

Edit [`layouts/herdr-kumi.json`](layouts/herdr-kumi.json) for the layout and [`lib/`](lib) for what the mods share: `eva.js` (sizes, titles, plates and controls), `draw.js` (wires, gauges, digits and the other shapes), `pane-glyph.js` (logos), `theme-variants.js` (accents and generated themes), `state-history.js` (times and history strips), `kin.js` (one snapshot of the live family trees), `browser.js` (**Open in Browser**'s availability and loopback checks) and `words.js` (the Japanese words). The root layouts name Herdr's built-in themes, so a gallery copy applies before Kumi's theme files exist. Regenerate the mod-local helper copies, the Glass layout and `mods/kumi-tabs/install/` after editing their sources, in the order below. `install/` holds the layout bases, the themes, `VERSION`, a copy of `keys.json`, and `manifest.txt`, the blob id of every file under `mods/kumi-*`, which the updater compares your files with: regenerate it after any change there.

```sh
sh scripts/sync-eva.sh
sh scripts/sync-panels.sh
node scripts/glass-layout.mjs
node scripts/sync-install.mjs
```

A Japanese word is the translation of a label, written once, in `lib/words.js`. A new one also needs its drawing: run `uv run scripts/kanji.py` before the commands above. It takes the outlines from Noto Serif CJK JP (the variable font, installed on your computer or passed as an argument), with a pinned `fonttools` that `uv` fetches, and rewrites `mods/kumi-side/kanji/`.

Lucide’s icons in `mods/kumi-side/icons/lucide/` are vendored from a pinned `lucide-static` (1.94.0) with `index.json`, their names and tags for the icon search, and their license beside them. To move to another release, change the version and integrity at the top of [`scripts/vendor-lucide.mjs`](scripts/vendor-lucide.mjs), then run `node scripts/vendor-lucide.mjs`: it downloads the package, checks it and runs nothing from it.

Check the generated files and run the tests:

```sh
node scripts/glass-layout.mjs --check
node scripts/sync-install.mjs --check
sh scripts/sync-eva.sh --check
sh scripts/sync-panels.sh --check
node scripts/vendor-lucide.mjs --check
node --test tests/*.test.mjs
```

The per-mod `gpui-kit.d.ts` files are not tracked.

CI runs these checks on every push to `develop`, the work branch, and every pull request, and compares `manifest.txt` with `git ls-files -s`. To release, write the version's section in [`CHANGELOG.md`](CHANGELOG.md), then push a `vX.Y.Z` tag on a commit whose `develop` CI passed: the release workflow publishes that section with `herdr-kumi-vX.Y.Z.tar.gz`, `kumi-release.json` (what the updater reads) and `SHA256SUMS`, then moves `main` forward to the tag. [`RECIPE.md`](RECIPE.md#releases-and-updates) has the details.

### Mods

| Mod | What it draws |
| --- | --- |
| [`kumi-spaces`](mods/kumi-spaces) | Spaces, their panes wired by tab, and sub-agent trees |
| [`kumi-agents`](mods/kumi-agents) | Agents grouped by space and state, with the time in that state and a strip of their last hour |
| [`kumi-new`](mods/kumi-new) | A space's **+** menu: terminal or installed agent |
| [`kumi-stats`](mods/kumi-stats) | Status-bar stats and the hover card, using data from `kumi-machine-stats` |
| [`kumi-quota`](mods/kumi-quota) | Claude Code, Codex, OpenCode Go and Antigravity quotas |
| [`kumi-files`](mods/kumi-files) | Files side panel in the EVA look: tree, git or Jujutsu state, search; previews open in `kumi-preview`; an available HTML file’s menu offers **Open in Browser** (a missing or unreadable folder says which) |
| [`kumi-preview`](mods/kumi-preview) | File preview (Markdown, code, JSON, CSV/TSV, images, PDF) in a tab, a split or the floating Quick look, whose Copy button copies the selection, else the whole file (Ctrl+C copies a rendered Markdown selection); saved HTML also gets **Open in Browser**, preview left in place |
| [`kumi-sessions`](mods/kumi-sessions) | Sessions side panel with automatic refresh for new conversations, a manual Refresh button, and a **Space** / **Repository** (default) / **All** scope choice under its head |
| [`kumi-tabs`](mods/kumi-tabs) | Tab bar, panel buttons and the title bar of applets; records the agents' state history and hosts Kumi's updater |
| [`kumi-pane`](mods/kumi-pane) | Pane headers and agent context meter |
| [`kumi-side`](mods/kumi-side) | Sidebar header, footer, the menu (panels and updates), the Layout settings window, the Panels and update dialogs and the space menu — **Close** asks again within four seconds — with its Edit space dialog (name, emoji or icon marker) |
| [`kumi-subagent`](mods/kumi-subagent) | Live conversation viewer for sub-agents (floating window or tab) |
| [`kumi-hide-names`](mods/kumi-hide-names) | Hide/show names for screenshots and privacy ([what it covers](#hiding-names)); draws the status bar's left end: agents that need you, machine, branch, palette key (clone of Power Tools' `hide-names`) |
| [`kumi-project-search`](mods/kumi-project-search) | Search side panel: `ripgrep` find and replace in the project, results open in `kumi-file-editor` (clone of `project-search`) |
| [`kumi-machine-stats`](mods/kumi-machine-stats) | Machine-stats collector feeding `kumi-stats`: CPU, GPU, RAM, disk, power, temperature (clone of `machine-stats`) |
| [`kumi-pane-menu`](mods/kumi-pane-menu) | Terminal (pane) context menu (clone of `pane-menu`) |
| [`kumi-editor-links`](mods/kumi-editor-links) | Cmd/Ctrl-click a file path in a terminal to open it in `kumi-file-editor` (clone of `editor-links`) |
| [`kumi-toast-names`](mods/kumi-toast-names) | Hides sub-agent finishes and intermediate “Pi finished” alerts while a sub-agent works or waits. Keeps “needs you” alerts and respects Hide Names; a cardless toast glyphs its source program, a plain terminal, or the posted icon when no source is known (clone of `toast-names`) |
| [`kumi-go-to`](mods/kumi-go-to) | Go To popup over spaces, tabs, panes and agents, attention first (clone of `go-to`) |
| [`kumi-go-to-file`](mods/kumi-go-to-file) | Go to File popup over the project's files, listed with `rg`/`git` (clone of `go-to-file`) |
| [`kumi-file-editor`](mods/kumi-file-editor) | Editor tab: edit files and preview Markdown, CSV, HTML and documents; **Open in Browser** opens the saved HTML file, never a draft (clone of `file-editor`) |
| [`kumi-quick-terminal`](mods/kumi-quick-terminal) | Quick terminal (Alt+Shift+T): one persistent shell per local tab, shown in a dialog at 70% of the window on each axis |

## Acknowledgements

- **[Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools)** by Stefano Ginella — the base layout, tab and pane headers, sidebar chrome, the machine-stats row and card, and nine mods cloned at `4201bca` as `kumi-hide-names`, `kumi-toast-names`, `kumi-pane-menu`, `kumi-machine-stats`, `kumi-project-search`, `kumi-go-to`, `kumi-go-to-file`, `kumi-editor-links` and `kumi-file-editor` (each folder carries its Apache-2.0 license and notice; see [`licenses/LICENSES.md`](licenses/LICENSES.md)).
- **[Herdr Roundup](https://github.com/carstenlucke/herdr-roundup)** by Carsten Lucke — the spaces, agents, files and preview mods, plus the context meter from `roundup-pane`. Its `roundup-preview`, the base of `kumi-preview`, comes from the `file-preview` mod of [gsydler's herdr-cria](https://github.com/gsydler/herdr-cria).
- **[Herdr Orca](https://github.com/VladTemp27/herdr-orca)** by VladTemp27 — panes under each space, status-bar quotas, and sub-agent trees from its `better-sidebar`, itself based on [Tawsif Aqib's Better Sidebar](https://github.com/munza/herdr-mods).
- **[Herdr](https://herdr.dev/)** — the bundled `sessions`, `sheet-tabs`, and `spaces` mods.
- **[EVA-UI](https://www.ff.bio/ui/evangelion)** — the colors and shapes of its Modern variant. Kumi does not use its code.
- **[Lucide](https://lucide.dev)** — the icons of the Panels dialog’s icon picker, in `mods/kumi-side/icons/lucide/` (`lucide-static` 1.94.0), their ISC license beside them.
- **[Noto Serif CJK](https://github.com/notofonts/noto-cjk)** by Adobe — the Japanese words beside the titles: outlines of Noto Serif CJK JP, condensed, in `mods/kumi-side/kanji/`, their SIL Open Font License 1.1 beside them (also [`licenses/noto-serif-cjk-OFL.txt`](licenses/noto-serif-cjk-OFL.txt)).

## License

Kumi is released under the [MIT License](LICENSE). The borrowed mods keep their Apache-2.0 licenses and notices, Lucide’s icons their ISC license (MIT for those derived from Feather), and the kanji drawings the SIL Open Font License 1.1, in [`licenses/`](licenses/LICENSES.md).
