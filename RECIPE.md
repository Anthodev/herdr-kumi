# Kumi

Kumi gives shells and agents the same place in the sidebar. Spaces and their
panes are at the top, agents at the foot. Tabs and terminals fill the rest of
the window, with quotas and machine stats on the bottom edge.

![Kumi in Dark with demo spaces and split panes](preview.png)

## What you see

- **Left — sidebar.** Starts at 268 px wide. The 40 px header holds the layout
  name, settings and fold controls. Spaces take the free height. The agent
  list grows upward with its rows to 40% of the combined Spaces and Agents
  height, above a 28 px footer. Drag its top edge to keep a fixed height.
  Choose **Automatic height** in the Agents sort menu to fit the rows again.
- **Right — work area.** A 40 px tab bar sits above the active tab; a tab shows
  its number, a small map of its splits, its title and its agent's state. Each
  pane has a 30 px header with its work title and, for supported agents, a
  context gauge. A 368 px panel on the right is hidden by default; it can show
  files, search, sessions or GitLab, one at a time or two, one above the other.
- **Bottom of the work area — status bar.** A 28 px strip opens with the agents
  that need you (or All clear), their number, the machine, its branch and the
  palette's key. Claude Code, Codex, OpenCode Go and Antigravity quotas and
  machine stats follow, as rails and small stacks that mark their limit. What is
  said elsewhere leaves first when the window is narrow.
- **Style.** EVA-UI Modern as a control desk: filled plates with 2 or 3 px of
  near-black canvas between them, square shapes, uppercase labels, optional
  kanji that translate them, figures in seven segments. Dark puts `#18181b` plates and a
  `#0d0d10` terminal on a `#040405` canvas, with a `#29292e` selection and a
  `#d5b465` amber accent. The focused pane's row takes the selection, with the
  accent on its wiring in Spaces and on a 2 px rail in Agents. Light, on a grey
  canvas, and Catppuccin Mocha use the same structure; Glass Dark, Glass
  Catppuccin and Glass Light use translucent colors, made for macOS's window
  blur. Compact density shrinks the 40 px top bars to 26 px and the status bar
  and pane headers to 22 px.

## How it behaves

- **Spaces.** A plain folder shows its path. Git and Jujutsu add a branch or
  bookmark, repository counters and worktree or workspace context where
  available; they do not reorder the spaces. Click a space to select it or
  a pane to focus it. One shell alone needs only the space row. When the
  focused pane is listed, highlight it instead of the space; otherwise the
  space row carries the highlight. A space that lists its panes stands apart from the
  others and has a band over its first line: a grey that fades out, or a tint of the
  accent on the space shown. Spaces that list nothing are lower and share a surface.
  A space's row says its branch only when no agent listed under it does: beside its
  name, or on a line under it, after a branch icon, with the **Git line** option on Below, its color tick then
  as high as both. Its path is in the tooltip and, on Below, beside its name too, in the
  room the whole name leaves; every agent in a repository keeps its branch under its
  name, after its worktree or workspace. The list's head counts the spaces out of
  view; a click scrolls to them. A tab is one plate, its number in a cell as high as
  its rows. The wiring beside the panes has one node per tab, on the row of its first
  pane; the tab's other panes hang from a second line. An agent's
  node takes its state's color, a terminal's is a grey dot. The row of an agent
  that needs you, is done or works also carries a wash of that color, and a small
  mark breathes on one at work. Agents whose prompts open with the same three words or
  more are titled by what follows, here as in the other lists; a name you or the tool
  gave never changes. A folded
  space keeps up to three nodes, the number of its other panes and its worst
  state. A 2 px cable runs from a node on the front pane's row to that pane,
  through the gutter beside the sidebar: into its header, or, in a split, along
  the gutter above or below the panes to its corner, with a node at each turn.
  A pane alone in its tab, or zoomed, wears brackets at its four corners and a
  line over its top. Both take the accent or, when its agent needs you, the
  needs-you color. A folded or hidden sidebar has no cable. Expand an agent's sub-agents as a tree:
  the terminals it started with `hc run`, and those without a terminal, where a click opens
  its live conversation in a floating `kumi-subagent` window (with an action to open it in a
  dedicated tab, which keeps a button to focus the parent pane). These include pi's child
  processes, checked every 5 s when Herdr reports the local foreground PID. Linux and WSL
  read `/proc` directly. macOS uses one `ps` snapshot and, when opening a pi-jar transcript,
  `lsof` to match the working directory and process age against sessions in `$TMPDIR` and
  `/tmp`. Ambiguous matches stay unread. A child whose name is a shared interpreter (Node, Bun, Python, a shell, `npx`, `uv`) is never taken for Pi on its name alone: on Linux it needs Pi evidence in its argv entry point or its pi-jar environment, on macOS a positive argv probe of that one process (a failed probe is retried, a known non-Pi argv is remembered, and a reused PID loses its label); a worker under a Node foreground is never promoted to the agent root, and a zombie is no row. A finished terminal still links its live descendants to the family — only live rows take a place in the tree — and a loop in the parent chain ends that chain, not the draw. Native Windows uses Windows PowerShell 5.1 and
  CIM, without Git Bash or WSL, and requires pi-jar's explicit `--session-dir` to distinguish
  a worker from other Node processes. Process rows have no terminal to stop.
  The tree also includes pi's in-process
  sub-agents (reported by `pi-context.js` from `pi.events` into its terminal cache file), and
  Claude Code's and omp's, which run inside their parent and are read from the transcripts
  beside its session (one listing every 5 s). The **Sub-agents** option starts the trees open or
  folded; a click on an agent's chevron keeps the exception.
  A space's **+** opens a terminal or an installed agent in that space, re-finding the space when the choice is pressed: one gone since the menu was drawn starts nothing and creates no space in its place. Closing from the space menu asks again in place — the first **Close** press arms the row for four seconds, renamed **Press again to close it** (or with its tab count, **Press again to close its N tabs**, singular for one); a second press inside the arm closes confirmed, so Herdr asks nothing more, the arm lapsing after four seconds, any other menu choice dropping it, and a space gone by the second press closing nothing. The close shortcut still runs Herdr's own `space.close`.
- **Sub-agent actions.** **Parent** focuses the parent pane from a transcript tab or
  floating window. Only the floating window has **Kill**. Click once to arm, then
  again on the same child within four seconds. A crossed, dimmed button explains
  why it cannot act on hover. Dedicated child terminals still open Herdr's native interactive
  preview, which has no custom buttons. A process (`proc:`) or transcript
  (`file:`) alone never grants control. No process signals or commands go to the parent.
- **Pi stop.** See [Usage](README.md#usage) for installation. The local Pi TUI
  extension (Pi 1.10.0,
  `@tintinweb/pi-subagents` 0.27.0, RPC v2 with `list`, `owned-lifecycle`
  and `stop-settles`) advertises only queued or running top-level tasks it saw
  created in the background. Nested, workflow and foreground runs, older snapshots
  and missing extensions stay read-only. A private per-session folder under
  `~/.cache/herdr-roundup/context/pi/` holds one request at a time. Herdr replaces
  the current challenge conditionally. Pi checks the session, exact `pi:` address,
  run start time, snapshot and fresh manager list before asking `subagents:rpc:stop`.
  Only a matching `settled: true` reply confirms success. A timeout does not imply
  that the child stopped. The extension removes the mailbox on session shutdown.
  **Default on in local Kumi terminals.** At Pi session startup, the extension
  checks the layout with `herdr-app status` and finds `HC_TERMINAL_ID` in a local
  space with `herdr-app ls`. Each command is read-only and has a one-second timeout.
  Both Kumi layouts qualify; the launcher is immaterial, including a `pi` command
  typed into a terminal already open in Herdr. No change to a shell profile or
  launcher is needed. A missing terminal, a different layout or an unreachable app
  leaves automatic stop disabled. `KUMI_PI_STOP=0` opts out; `KUMI_PI_STOP=1`
  explicitly opts in without layout detection. Neither changes a session already running.
  `nicobailon/pi-subagents` 0.91.0 (`npm:pi-subagents`) takes the read-only path
  instead: `pi-context.js` follows its RPC v1 `status` snapshots and notifications into the same
  tree, **Kill** stays reserved to `@tintinweb/pi-subagents`, and a conversation is
  available only when a session path is reported. After a Kumi update, reload Pi to
  load the updated context extension. Its foreground launches now appear at `tool_execution_start` — a single, chain, parallel or workflow run labelled from the call until a run id links it, never bound by role alone — a detached single run stays after its tool call ends, and `agent_end` clears the foreground rows that are not detached; all of it stays read-only.
- **Agents.** Group by space, then by state. An agent that needs you (**NEED**) is
  the one filled red block of the list, hatched at its edge. **DONE** is a filled
  plate, **RUN** an outlined one whose mark breathes, **IDLE** a quiet outline.
  Each row shows the time in its state, in minutes, hours or days, never seconds,
  and a strip of its last hour. Herdr says since when the current state lasts;
  `kumi-tabs` records the ones before it in shared `kumi.stateHistory`, and only
  what it saw: a stretch with Herdr closed or under another layout stays empty.
  The strip reads `working` while one of the agent's sub-agents works, as its row
  does, unless the agent itself needs you; sub-agents have no strip of their own.
  Selecting a listed agent focuses its pane. A pane-less helper that
  needs you counts for its closest listed agent in the status bar — count and
  click to the longest-waiting go by the earliest such wait — while a helper Herdr
  lists in its own right keeps its own entry.
- **Sessions.** The panel's **Space** / **Repository** / **All** segments under its head choose
  what the list is limited to, starting at the block prop's `scope` (default **Repository**).
  **Space** is the shown space's live terminal folders alone (else the space's own folder,
  else home); **Repository** adds each folder's repo top, asked of `git` once per folder;
  **All** is every session and does not move when the space changes, though the folders keep
  being tracked for the next narrower choice. No shown space: Space and Repository list
  nothing, never silently everything. A `git` answer arriving after the scope or space
  changed is dropped, and a stale top never widens a later list. Switching scope keeps the
  query and transcript hits and re-limits at once.
- **Open in Browser.** Three entry points, one helper (`lib/browser.js`, copied into each mod):
  **Open in Browser** in a Files row's menu — only for an HTML row that is there to read
  (not a folder, gone, broken or blocked row, nor one git says deleted; local or remote
  alike) — the button of that name in a `kumi-preview` HTML preview, tab, split or floating
  Quick look, and the `kumi-file-editor` toolbar button for a saved HTML document (hidden
  once the file is gone, disabled while it saves). Each runs `python3` on
  `mods/kumi-file-editor/html-preview.py browser <file> <machine>` (12 s), which spawns its own
  `serve` on an ephemeral `127.0.0.1` port under a token URL (path quoted, token 32 chars;
  a malformed or failed answer is rejected and the preview is left in place, with a
  `Couldn't open in browser` notice naming `python3` and the saved file). Herdr opens the
  URL in the default browser; the server serves the saved file and assets under the project
  root (repo top when in one, 8 MiB−1 per asset, remote reads through `hc exec` on that
  machine) and stops after 15 idle minutes. An unsaved editor draft is never read, sent or
  flushed, and a reply arriving after its document, preview, panel, space or tab moved on —
  or while the window is hidden — opens nothing; a second click while one is opening is
  ignored. No browser binary is launched here: the named Chrome/Chromium binaries in the
  helper belong to the editor's HTML snapshot, not to this. While Hide Names is on
  (`names.hidden`), no entry point is offered, button or menu item.
- **Files listings.** A folder that is gone and one that cannot be read say so in words —
  `This folder no longer exists` / `You don't have permission to read this folder` — from
  exit codes in the listing scripts (POSIX and PowerShell alike), not from localized stderr;
  a parent without search permission reads as the second, not the first.
- **Tabs and panels.** Tab and pane titles describe the work in front. A split
  tab's map follows its real arrangement, read from the core's document; when
  that can't be read (on Windows, or with its machine away), it only counts the
  panes. The panel buttons select a view and open or close the right panel, which has
  two halves: each panel lives in one (all in the upper one at first), a click opens it
  there in place of what that half shows, and a click on a lit button closes that half. The
  accent line of a lit button is at the edge of its half, top or bottom; the buttons keep
  the person's order. Shift-click, the right-click menu or the Panels dialog moves a panel.
  Each space keeps its pair. An external mod too wide for the panel opens as an applet: a
  window above the space, under a bar of Kumi's, from a button with a corner mark. A panel mod
  that has started may publish its button's look (below). A compatible
  `gitlab-reviews` publishes the colored icon for a GitLab repository.
- **Details and controls.** Hover over quota or machine stats for details. A click
  on the status bar's red plate goes to the agent that has waited longest.
  The sliders at the top of the sidebar open a menu: the panels shown, the updates and
  **All settings**. That one, or **Layout settings** in the palette, opens a window with
  three tabs: Appearance (theme, accent, Glass, density, pane gaps, kanji), Sidebar (space
  marks, sub-agents, the git line, what goes beside a name, the sidebar button and its
  order) and Mods. See [Shortcuts](README.md#usage) and
  [`keys.json`](keys.json) for the bindings; the layout keys live under
  `layout:herdr-kumi`.
- **Mods on and off.** The Mods tab switches off the mods the layout can do without. Search,
  Editor links and Go to file need the Editor; Files needs the Editor or Preview. Turning
  off a mod others need asks first and names them; their own choices are kept. The README's
  [Mods on and off](README.md#mods-on-and-off) says what each switch does.
- **Updates.** `kumi-tabs` reads `kumi-release.json` from the latest GitHub release 60 s
  after Herdr starts, then every 6 h, except in mode Off. The menu's Updates section
  shows the status, **Update**, **Notes**, **Undo** and **Check now**, and the mode: Notify
  (the default, Off while Herdr's own updates are off), Auto (installs at the next start) or
  Off. A copy, or a checkout on a release tag, is updated in place; a checkout on a branch,
  or with local changes or new commits, gets the commands to run. Any conflict with a local
  edit stops the update before it changes anything (**Replace my edits**, **Ask an agent**,
  **Later**). An update never edits `keys.json`: it lists the new keys. **Undo** puts back
  the version before the last update. The README's [Updates](README.md#updates) has the
  details, the hosts the updater contacts and the programs it runs.

## Built from

[`layouts/herdr-kumi.json`](layouts/herdr-kumi.json) is the gallery entry: it names Herdr's built-in themes (`paper` / `graphite`), so a gallery copy — which takes only `layouts/<name>.json` and `mods/<name>/` — applies before any theme file exists. The Glass layout is generated from it the same way. Both root layouts stay. The bases Kumi installs, naming Kumi's themes instead, are generated by `node scripts/sync-install.mjs` into `mods/kumi-tabs/install/layouts/` (with `themes/`, `VERSION`, `keys.json` and `manifest.txt` beside them, see [Releases and updates](#releases-and-updates)); installed layouts are real files copied from those bases and marked in `kumi/managed/` (marker v2) — never edit them directly. `./link.sh` migrates an old layout link once (backup under `~/.config/herdr-app-backups/<date>-kumi-layouts/`), rewrites a v1 marker to v2, and removes the former `kumi/base/`, `kumi/icons` and `kumi-version` links into the checkout after recording their targets; `./link.sh --repair-layouts` rewrites managed layouts from the base, and the palette's **Kumi: Repair layouts** (`kumi-tabs.repair-layouts`) does the same for a gallery install, backing up a file Kumi didn't write first. The root row contains
`sidebar` and `work` columns. The `work-body` holds the sheet and `panel`;
`panel-body` is a stack that starts on `files`, the side panel's upper half, in a column of its own, `panel-upper`;
`panel-body-2`, under it, is the lower one, empty and hidden until a panel moves there. The main block shows the
active tab. Below it, `status-row` draws the meters, not the collectors.
The machine figures' collector, `machine-stats`, is a 0 px block of `work-body`: a mod
starts the first time its block's place shows, so in the sidebar, or in an inset that hides
with it, a start with the sidebar hidden would leave the meters empty. It is
hidden in the file, so that Herdr starts even where its mod isn't installed yet, and
`kumi-hide-names` shows it.
The sidebar, `tabs-row` and `status-row` have a 2 px `gap` on a `canvas`
background: that is what separates the plates. `tabs-inset` and `status-inset`,
0 px wide, give the last two that gap beside the sidebar and hide with it. A gap
also shows beside a 0 px block, so `search-keys` and `quick-terminal`, which only
listen for their keys, sit in `work-body`, which has none.

A mod can't draw outside its block, so the space around the panes is four blocks
of their own, `gutter-left`, `-top`, `-right` and `-bottom` (`kumi-spaces` with
`part: "edge"`), as wide as that space: 2 px plus the **Pane gaps** option. They draw
the cable and the brackets. For the same reason the sidebar's frame is four
lines (`sidebar-line-*`), the right one crossed by the cable. The copies of one mod
share its module's state: the Spaces list hands its front row's place to the
gutters there, at every scroll, without `setShared`, which would redraw every mod.

| Role | Blocks and mods |
| --- | --- |
| Sidebar chrome | `kumi-side` draws the header (`part: "top"`) and footer (`part: "foot"`). |
| Spaces and agents | `kumi-spaces` lists all panes (`panes: "all"`) and opens `kumi-new` for the target space. `kumi-agents` fits the `agents` block to its visible rows in automatic mode. Both open `kumi-subagent` as a floating window (or tab) for sub-agents without a terminal. |
| Work area | `kumi-tabs` draws tabs and panel buttons. `kumi-pane` draws pane headers and the context meter; `terminalHistory: true` maps mouse Back/Forward. |
| Right panel | `kumi-files`, `kumi-project-search`, `kumi-sessions` and the optional `gitlab-reviews` companion. `kumi-files` shows a file in `kumi-preview`: a tab (Enter), or the floating Quick look (Space), whose Copy button copies the selection, else the whole file (Ctrl+C copies a rendered Markdown selection). The sessions panel picks up new conversations as their transcripts appear. Use **Refresh** in its header to rescan without clearing the search. Its `scope` prop (`space` / `repository` / `all`, default `repository`) only chooses the starting scope; the panel's own Space / Repository / All choice takes it from there (`sessions.js`: `scopeOf`, `spaceFoldersOf`, `scopedRoots`). `kumi-preview` and `kumi-file-editor` offer **Open in Browser** for saved HTML beside their other controls, and the Files menu offers it per row (see [Open in Browser](#how-it-behaves)). The `gitlab` stack child carries no probe: the Panels choice shows the panel (and its button) only when `gitlab-reviews` is installed, and `kumi-tabs` draws its button like any other panel's. |
| Status | `kumi-quota` shows remaining quotas (`showRemaining: true`); `kumi-stats` reads shared state from the zero-height `kumi-machine-stats` block. `kumi-hide-names` opens the row: the agents that need you, their number, the machine and its branch, the palette's key. The layout carries no block or option for `back-and-forward` or `quick-actions`: the Back/Forward and Quick Actions keys (and pane mouse Back/Forward) call those external mods when installed. |

Use `space.select`, `pane.focus` and `tab.new` for navigation and launch.
Panel buttons call `layout.select` on the stack of the panel's half, then `layout.show` or
`layout.hide` on that half (`panel-upper` or `panel-body-2`) and on `panel`. **Published panel buttons.** Any panel mod may
publish its button's look at its own shared key `<mod>.button` (the real
folder name, never a panel id: `gitlab-reviews.button` for the GitLab panel),
as `{ icon, tint }` in the shape of Herdr's `programs.json` entries:
`setShared("gitlab-reviews.button", { icon: "mods/gitlab-reviews/gitlab-color.svg", tint: false })`,
with `null` to publish nothing. In the toolbar and the overflow menu alike,
`kumi-tabs` then picks: the icon chosen in the Panels dialog (Lucide
included), tinted; else a valid published look, `tint ? svg(icon) :
image(icon)`; else the panel's default (a builtin's predefined icon, an
external's `icon.svg` / `<mod>.svg`), tinted; else its initial. A published
`icon` goes through the same path check as a chosen one —
`mods/<folder>/<file>.svg` of safe names, no `..`, no URL, PNG or deeper
path — and `tint` must be a boolean; anything else is ignored and the
default shows. Extra keys are ignored: there is no published tooltip, the
button keeps the panel's plain name. Herdr redraws every mod when a shared
key changes. A panel can start publishing after it first opens; no polling
or probe block is needed. Shared values persist across restarts, so a valid
look stays available until the publishing mod updates or clears it. The
agents mod resizes its own block using
`layout.resize`. At the root, `kumi-editor-links` handles editor links,
`kumi-toast-names` handles toasts and `kumi-pane-menu` handles the terminal menu.
For an `agent.focus` finish, close the toast before drawing if the target terminal
has a parent or if Pi on that terminal still has a `pi-subagents` record in
`working` or `blocked`. Completed records stay in `terminal.records`; they must
not hide the final toast. Keep “needs you” alerts and errors visible. A toast
with no card glyphs its source instead of the posted icon — the program's logo,
or a plain terminal's `$` for a shell, no program, or a program Hide Names
would mask — resolved only from a showing action (`agent.focus`,
`terminal.peek`, `terminal.show`, `pane.focus` by terminal or by a terminal
pane) whose target still exists; a `terminal.show` pane is a destination, not
a sender, and kill/close/undo and mod-pane actions name nobody. With no
source the posted icon stands, a card glyphs its own program, and a login
toast carries no source.
The zero-width `quick-terminal` block (`kumi-quick-terminal`) listens for
Alt+Shift+T. The controller queues presses with the active space and tab IDs
and the pane's folder captured at key receipt. It parks one native shell per
local tab, then attaches it to the 70% dialog by its exact terminal address.
Hiding the dialog closes only that overlay; it does not send anything to the
shell (see [Shortcuts](README.md#usage)).

The mod saves tab ownership and in-flight starter details under a versioned
Herdr shared key so a layout switch or mod reload can recover them. It checks
the core's creation timestamp alongside the address when one is available,
so a reused address does not point the shortcut at an unrelated process. An
unavailable local layout is not evidence that a tab closed. Once a ready
inventory no longer contains the owner, the mod forgets the association and
closes its overlay without killing the shell. This intentionally trades
automatic process cleanup for safety: use Herdr's running-terminal list to
recover or end a detached shell. If parking fails while the starter remains
attached, the next press can retry parking the same shell without killing
it. If the app inventory omits a known address, the mod queries that exact
local terminal with `hc get --json`. A confirmed exit or structured
`not_found` allows a replacement; an unavailable core or ambiguous reply
does not. Retry once the connection returns.

Herdr's mod API does not tell Kumi whether `tab.new` failed before publishing
a starter address. On timeout, Kumi retains the starter name so another
press (even after a layout change) checks that same request. If it never
appears, use a new tab; Kumi will not start a second shell for the old tab
while the first request is unconfirmed. Closing the old tab drops that
association without killing any late starter. A shell left by the former
singleton has no owner record and is neither adopted nor stopped.

Read colors from Herdr's `theme()` and sizes from
[`lib/eva.js`](lib/eva.js). Herdr loads a mod from its own folder, so the helpers
in [`lib/`](lib) are copied into each mod that imports them (the README's
[Development](README.md#development) says what each one holds): edit the source,
then run `sh scripts/sync-eva.sh`, which also brings the helpers a helper
imports, or `sh scripts/sync-panels.sh` for
[`lib/panel-settings.js`](lib/panel-settings.js).

A mod never writes a Japanese word: it names a Latin label, and
[`lib/words.js`](lib/words.js) translates it. A label without an entry shows
alone, as every label does with the Kanji option off. The words are drawings,
one svg each in `mods/kumi-side/kanji/`, named by their code points, with their
license beside them. `uv run scripts/kanji.py` rewrites them all from Noto Serif
CJK JP at weight 900, condensed to 62%.

Lucide's icons are vendored in
`mods/kumi-side/icons/lucide/` (one svg each, `index.json` with their names and tags, and
their `LICENSE` beside them) by `node scripts/vendor-lucide.mjs` from a pinned
`lucide-static`, and they arrive with the `kumi-side` mod — `./link.sh` no longer links
`icons/`; a panel's chosen icon is stored as `mods/kumi-side/icons/lucide/<name>.svg`, and
a choice saved at the old `kumi/icons/lucide/<name>.svg` place is moved there automatically.

The settings window writes settings and generates the themes that carry a choice.
Both rows list Dark, Catppuccin and Light in that order. With **Follow system**,
Glass Light pairs with Glass Dark by default or with Glass Catppuccin if selected.
Five theme files ship, in `themes/`. What a person makes of them is a file of its
own in the Herdr App home, derived from the copies in
`mods/kumi-tabs/install/themes/` and never written over a shipped one, which can
be a link into a checkout and belongs to the updater:

| Derived file | What it is |
| --- | --- |
| `kumi-dark-accent`, `kumi-light-accent`, `kumi-glass-dark-accent`, `kumi-glass-light-accent` | The theme with the accent chosen for its family, rewritten when the choice changes. Light takes Catppuccin Latte's version of an accent, darkened until it reads at 4.5:1. |
| `kumi-catppuccin`, `kumi-glass-catppuccin` | `catppuccin-mocha` with its accent, lavender by default. |
| A Glass name followed by `-<0 to 100>`, such as `kumi-glass-dark-accent-65` | The same at a custom opacity (Linux). |

A family (Dark, Catppuccin, Light) shares its accent with its Glass twin, in
shared `kumi.accent.dark`, `kumi.accent` and `kumi.accent.light`.
`lib/theme-variants.js` names and computes them all, and `kumi-tabs` rewrites the
ones in use when Herdr starts, so they follow a changed palette. No extra theme
is required. Upstream mods and their versions are listed in
[Requirements](README.md#requirements).

The spaces mod runs `git` for repository details and `hc` for remote state and a
tab's splits; the tab bar reads the splits the same way for its maps.
Quota helpers run the local `claude` and `codex` CLIs and read session logs;
Antigravity's asks the pi-antigravity-acp-provider agy server for `/usage`, and
OpenCode Go's calls its usage API with the Go key from `auth.json`.
GitLab authentication and requests are handled by the GitLab Reviews mod,
not by the layout's tab bar.

## Releases and updates

`node scripts/sync-install.mjs` writes `mods/kumi-tabs/install/manifest.txt`: one
`<mode> <blob id> <path>` line per file under `mods/kumi-*` that `.gitignore` doesn't exclude,
the manifest itself left out, sorted by path. It equals `git ls-files -s` without the stage
column (the repository uses SHA-256 object ids), and CI checks that. The updater tells a
person's edits from a release's files by it, so regenerate it in every commit that touches
`mods/kumi-*`, on `develop` too: a manifest written only at release time would make a copy
of `develop` look edited. `install/keys.json` is a copy of the root `keys.json`; the updater
compares two versions of it to list the new keys.

A `vX.Y.Z` tag runs [`.github/workflows/release.yml`](.github/workflows/release.yml):

1. It requires the tagged commit's `develop` CI to have passed, checks the generated files
   and the manifest, and runs the tests.
2. It packs `herdr-kumi-vX.Y.Z.tar.gz` with `git archive --prefix=herdr-kumi/` (`link.sh`,
   `keys.json`, `layouts`, `themes`, `mods`, `licenses`, `LICENSE`, `VERSION`, the three
   Markdown files and `preview.png`) and checks that its `mods/kumi-*` match its own manifest
   exactly (`node scripts/release-manifest.mjs --verify-archive`). `release-manifest.mjs`
   then writes `kumi-release.json` from the archive: `schema` 1, `version`, `tag`, `commit`,
   `archive` (`name`, `size`, `sha256`) and `notes`, the CHANGELOG sections of the last 10
   versions, without their images (a stable release skips release candidates). `SHA256SUMS` covers both files.
3. It publishes the release with the three files, checks that the published notes match the
   tagged section, and fetches `kumi-release.json` back from the release and, for a stable
   tag, from `releases/latest/download/` until it matches (six tries, 10 s apart).
4. It moves `main` forward to the tag, never for a `-rc.N` tag: `main`, the default branch,
   is always the latest release, and `develop` is the work branch. The push never forces, so
   a `main` that isn't an ancestor of the tag fails the job. A push that brings
   `.github/workflows` changes needs the Workflows permission, which `github.token` lacks:
   set the `MAIN_PUSH_TOKEN` secret to a fine-grained token on this repository with
   Contents and Workflows write access.

Immutable Releases are enabled in the repository's settings (a maintainer setting): once
published, a release's tag and assets can't change.

The updater lives in `mods/kumi-tabs/update/`. `kumi-tabs` hosts it because it shows in both
layouts, and a hidden block never starts. `release.js` (versions, `kumi-release.json`, URLs,
the mode, the check schedule), `blob.js` (manifests, blob ids, tar listings), `plan.js` (the
three-way plan) and `journal.js` (states) are pure; `report.js` builds what it tells (new
keys, the conflict report, the manual commands); `shell.js` holds every program it runs;
`updater.js` drives an update, `host.js` connects it to Herdr, and `apply.sh` (POSIX sh, its
header documents its inputs, outputs and exit codes) swaps the folders. The
`kumi-tabs.update-*` commands (`check`, `apply`, `undo`, `notes`, `replace-edits`,
`ask-agent`) serve the palette, the notifications and `kumi-side`'s Updates section and
update dialog. Those read the shared status `kumi.update` (written by `kumi-tabs` only) and
write the mode to `kumi.updates` (`{"mode": "notify" | "auto" | "off"}`, absent until
chosen).

| | States |
| --- | --- |
| Status (`kumi.update`) | `idle`, `checking`, `available`, `downloading`, `staged`, `applying`, `updated`, `conflict`, `error`, `manual` |
| Journal (`kumi/update/<id>/journal.json`) | `idle` → `downloading` → `verified` → `planned` → `staged` → `swapping` → `swapped` → `finishing` → `done`; `rolling-back` → `rolled-back` after a failed swap or an Undo; `aborted` before the swap (a conflict, an error) |

The launch handoff is claimed by compare-and-swap on the journal text and script before acting on a suspect launch: a detached `apply.sh` that has not taken its PID lock yet is waited out for `LAUNCH_GRACE_MS` in either direction (a small backward clock step does not skip the grace), a staged swap with a live PID is waited on however old the launch is, a previous run's `exit` is consumed before a relaunch or an Undo launch records its own, and an exit written by the swap's launcher is never read as a failed rollback.

- **Journal.** `<id>` is `<UTC time>-<from>-<to>`. Each step is written to the journal (a
  compare-and-swap write) before it runs. Up to `staged`, any step can be redone; after it,
  `apply.sh` owns the state (its `state` file). A swap reloads `kumi-tabs` and strands the old
  copy's tasks, so the new copy reads the journal and continues, waits, reports, resumes
  `apply.sh` or rolls back. After three failed resumes it rolls back; after six relaunches
  of `apply.sh` it reports the update stuck, with the command to run. The folder also holds
  `release.json`, the download, the stage, `conflicts/` and `apply.sh`'s own files.
- **Lock.** One Herdr updates at a time: `kumi/update/lock`, created only if absent and
  renewed every 30 s, is free after 2 min without renewal or once its Herdr has exited.
- **Report.** The new `kumi-tabs` reads `herdr-app status` until two reads in a row show no
  error naming a Kumi mod (errors there before the swap, or about mods the update removes,
  don't count), then writes `ack` with `{"ok":true}`; after 25 s of errors it writes
  `{"ok":false}` with them. `apply.sh` waits 60 s for it, then rolls back.
- **Checks.** A fixed repository, https only, URLs built only from validated `X.Y.Z`
  versions; the archive's size and SHA-256; a tar listing with one `herdr-kumi/` folder, only
  regular files and folders, no `..`; every extracted file's blob id, and `VERSION`, against
  the archive's manifest; the staged files' ids again; `herdr-app check` on each staged mod;
  for a checkout, the fetched tag's commit against `kumi-release.json`. `apply.sh` is copied
  from the installed `kumi-tabs`, never from a download.
- **Merge bases** come from the archive of the installed version, each file checked against
  the installed manifest, else from the GitHub blob API, 20 files at most.

### Test source

`KUMI_UPDATE_SOURCE` in Herdr's environment replaces GitHub, for tests only (the updater
reads it with `printenv`). It must be exactly `http://127.0.0.1:<port>[/<path>]`; anything
else is ignored with a logged warning, and GitHub stays the source. The server mirrors
GitHub's paths under that base: `releases/latest/download/kumi-release.json`,
`releases/download/vX.Y.Z/herdr-kumi-vX.Y.Z.tar.gz`, `herdr-kumi.git` (dumb HTTP is enough:
`git update-server-info` in a bare SHA-256 repository) and `api/git/blobs/<id>`
(`{"content": "<base64>"}`). `tests/update-flow.test.mjs` builds one in node and runs the
real `apply.sh` against a temporary Herdr home.

### Verify an update live

1. In a scratch repository (`git init --object-format=sha256`), commit a copy of the tracked
   files twice: once with an older `VERSION` (for example 1.3.9), once with a newer one, each
   with a matching `## [X.Y.Z]` section in `CHANGELOG.md` and `node scripts/sync-install.mjs`
   run before the commit. Tag them `vX.Y.Z`. Pack each tag as `release.yml` does, into
   `herdr-kumi-vX.Y.Z.tar.gz`, and describe it with `node scripts/release-manifest.mjs
   --archive <archive> --tag vX.Y.Z --commit "$(git rev-parse 'vX.Y.Z^{commit}')" --output
   kumi-release.json`.
2. Serve them on `127.0.0.1` under GitHub's paths, the bare repository as `herdr-kumi.git`. A
   static server is enough, for example `python3 -m http.server --bind 127.0.0.1 <port>`.
3. Start an isolated Herdr with `KUMI_UPDATE_SOURCE` set: a temporary `HOME` with Herdr's
   default config path inside it (`$HOME/.config/herdr-app`; with a `HERDR_APP_HOME` beside
   it, some mods' files fall outside their read roots), its own runtime folder, D-Bus session
   and display. Never the live window or `~/.config/herdr-app`. Install the older release
   there as a copy, and for the checkout path as a clone left on `v1.3.9`.
4. Check that **Check now** finds the newer version; **Update** ends on "Kumi updated to",
   its notes and **Undo**, with `"errors": []` in `herdr-app status`; **Undo** brings the old
   folders back unchanged; an edit to a file the release changes is merged, and one that
   can't merge stops the update with nothing changed, after which **Replace my edits** backs
   it up and installs; a staged mod with a syntax error is refused by `herdr-app check`
   before anything moves; Herdr killed during the swap finishes it or rolls it back at the
   next start. `kumi/update/<id>/apply.log`, `steps` and `state` show what `apply.sh` did.
5. Stop what you started. Closing the window leaves `herdr-core` running under the temporary
   `HOME`: run `herdr-core server stop` with that `HOME` and runtime folder, then check that
   no process still runs with it.

## Watch out

- Shell-only spaces must work without Git, an agent or a Jujutsu panel.
- The space menu's **Close** arm lives in `kumi-side`'s menu only: four seconds, dropped by any other choice, and the second press runs `space.close` with `confirmed: true`. The close shortcut and any other caller keep Herdr's own asking; do not move the arm into them.
- Sessions' **Repository** widening asks `git` for a folder's top once, in the panel: an answer landing after the scope or the space changed is dropped (its pending tops are cleared), and a top kept for a folder no longer shown must never widen the list (`scopedRoots` reads only the folders shown).
- **Open in Browser** checks at click and again at reply (`lib/browser.js`): the file must still be the saved HTML, the panel/preview/tab still current, the window visible and Hide Names off. A draft, a gone file or a stale click opens nothing; keep the preview where it is even when the helper fails.
- An agent block must resize after paint, only when the height changes and
  outside `checking()`; otherwise the layout can redraw in a loop.
- Theme and Glass changes use theme files and the generated Glass layout,
  not layout-option patches for colors or window blur. On Linux, the settings
  window keeps the chosen Glass opacity in shared state and generates custom variants
  for all three palettes without changing the shipped themes (the files are listed
  in [Built from](#built-from)). On Glass, `canvas` is fully transparent: never fill
  with it, nothing would show. The generated Glass layout also
  sets `terminal_opacity` 0: terminal cells paint no background, so the pane
  frame's `background` surface — the alpha the Glass themes and the custom
  opacity set — is what shows in the central panel.
- Change `lib/`, not the per-mod copies. Row heights and font sizes come from
  `sizes()` in `lib/eva.js`; the heights of the top bars, the status bar, the
  sidebar's footer and the pane headers are also in the source layout and its
  `density` option, so change both.
- Herdr stops a render whose script takes over 50 ms, and building a path costs up
  to half a millisecond. Draw with `lib/draw.js`, which builds each shape once.
- `kumi-tabs` alone writes the agents' state history, because it is always on
  screen: a change to it must keep that watch going. Other mods only read it.
- In Glass themes, the `popover` color role automatically retains 15% of the
  theme's remaining transparency. At 60% theme opacity, the backgrounds of
  Kumi's floating windows, menus, dialogs and popups are 94% opaque. This
  includes Quick Terminal and the sub-agent transcript. No extra setting is
  needed.
- The menu reads `VERSION` from `mods/kumi-tabs/install/VERSION` (the copy
  `kumi-tabs` installs for a gallery copy); there is no `kumi-version` link any more.
  Rerun the linker — or reinstall the mod copy — after updating an existing checkout.
- Themes are embedded: they arrive inside `kumi-tabs` (with an update too), never on their
  own, and `kumi-tabs` writes the copies in `mods/kumi-tabs/install/themes/` only when the
  installed file is absent or still holds what Kumi last wrote (recorded in
  `kumi/managed/themes.json`); a link or an edit is someone else's and stays. A recipe copy of `themes/` likewise never overwrites an
  existing theme file. Regenerate the install copies with
  `node scripts/sync-install.mjs` after editing a root layout, a theme or `VERSION`
  (then `node scripts/sync-install.mjs --check`). Never edit a derived theme (an
  accent, an opacity, Catppuccin): it follows the shipped palette at the next start.
- Nine Power Tools mods ship as `kumi-*` clones (see the README's Mods table). An
  upstream folder of the same feature left in `mods/` duplicates palette entries
  (Hide Names twice): say so, and ask before removing the upstream folder — never
  remove it yourself.
- A panel's half is its `half: "lower"` in `kumi.panelSettings` (absent: upper).
  `panel-layout.js` writes the panel into `panel-body` or `panel-body-2` and points Search's
  `back` and `show` props at its own stack; with a base from before the split, everything
  stays in `panel-body`. The settings change first and the file follows a moment later:
  `split-panel.js` selects a moved panel only once `layout()` has it in its new stack, for
  the space that asked, and does it from the tab bar, because a popup's tasks stop when it
  closes. When the layout hasn't followed after 4 s (an edited one, say), one notice tells it.
- An external's `opens` in `kumi.panelSettings` is `"sidebar"` or `"applet"`. Absent, one already
  enabled is in the side panel, and a new one whose `mod.json` has an `overlay` is an applet; checking
  or unchecking a panel writes the choice. An applet has no block in the layouts. `applets.js` opens it
  with `openOverlay({ kind: "window", key: "kumi-applet:<mod>", layout })`: a column of a `kumi-tabs`
  block (`props.applet`, the title bar) over the mod, both with the same `props().overlay`, so the mod's
  own close button closes the window. A declared length under 240 by 160 px is taken for a mistake, and
  the default is used. A window is open while its bar runs: the bar adds itself to a list
  kept in the module, which every copy shares, and leaves it in `close()`. Nothing is saved, so nothing
  can outlive a window. An uninstalled mod's window closes at the second read of `mods/` in a row that
  misses it (30 s at most), as one read can fall in the middle of its update.
- The upper half closes by hiding `panel-upper`, never `panel-body`: Herdr keeps a click for
  as long as its node exists, and Kumi 3.0.2 and older never show `panel-body` themselves.
  After an Undo, a rollback or a manual downgrade they would open an empty side panel, even
  after a restart. Should it happen, `herdr-app do layout.show --id panel-body` brings it
  back (`layout.reset` doesn't: it only takes the layouts Herdr ships).
- The gap between the halves is `panel-frame`'s `gap` plus its 2 px divider: for a pane gap
  of N the layout sets a gap of N-2, and each half carries the frame's background and border.
  A divider as wide as the gap would turn into a thick accent bar under the pointer.
  Dragged past its end the split keeps each half's `min` on screen, but the saved weights go
  beyond it: never compute a position from them.
- `back-and-forward` knows `panel-body` only: closed, the side panel is left with its upper
  half alone, so that what it selects there shows. It doesn't bring back a panel of the
  lower half, and a panel it selects while only the lower half is open stays hidden.
- Glass is a layout of its own: switching it runs `layout.switch`, which closes the settings
  window and stops its tasks before the themes are applied. What is left goes to shared
  `kumi.settingsResume` first, and `resumeSettings()` (`lib/settings-resume.js`) finishes it
  in the new layout, from `kumi-side` or `kumi-tabs`, whichever starts first.
- Herdr has no switch for a mod. The choices are in shared `kumi.mods` (`lib/mod-switches.js`,
  which also holds the dependencies); Files and Sessions use their item in
  `kumi.panelSettings`. `panel-layout.js` leaves the blocks and root fields of what is off
  out of the generated layout. `layout.hide` would not do: the mod would go on running, and
  stay out of sight after an Undo. A mod opened by another one is refused by its caller,
  which asks `modLive()`. A new mod goes in `FEATURES`, or among the core ones in `tests/mod-switches.test.mjs`.
- Panel choices live in shared `kumi.panelSettings` (shared by both variants); the tab bar
  turns them into buttons only for blocks present in the layout (an applet needs none), and kumi-tabs regenerates
  managed installed layouts from the bases to add checked externals. With unmanaged layouts
  (a link or a foreign file), no external block appears and no button shows for it; an applet's
  shows all the same, as `mods/` is read whatever the layouts are.
  Verify a rebuild with `sh scripts/sync-panels.sh --check` after editing `lib/panel-settings.js`.
- `kumi/notes/notes.json` is the person's: Kumi no longer writes it, and the updater and
  `link.sh` never touch an existing file there.
- `mods/kumi-side/icons/lucide/` is generated: never edit it by hand. To change Lucide's release, set the
  version and integrity at the top of `scripts/vendor-lucide.mjs`, run
  `node scripts/vendor-lucide.mjs` (it downloads, checks and only reads the package), then
  `node scripts/vendor-lucide.mjs --check`, which also runs offline in the checks.
- `mods/kumi-side/kanji/` is generated too. For a new word, add its label in lower case to
  `lib/words.js` and run `uv run scripts/kanji.py`: it needs the variable Noto Serif CJK JP,
  found through `fc-match` or given as an argument (`NotoSerifCJK-VF.ttc`), and `uv` fetches a
  pinned `fonttools` for the run. Then run `sh scripts/sync-eva.sh`. The word must be a
  translation of its label. `tests/kanji-words.test.mjs` fails on a word without its drawing, a
  drawing without its word, or a Japanese character written in a mod.
- After any change under `mods/kumi-*`, run `node scripts/sync-install.mjs`, then `--check`.
  The manifest lists every file there that `.gitignore` doesn't exclude, so a stray file
  lands in it and CI fails against `git ls-files -s`; a stale manifest makes an installed
  copy's files look edited, which turns an update into a merge or a conflict.
- Herdr's `fetch` returns text only (binary data comes back damaged, without headers) and
  `crypto.subtle.digest` panics: the updater downloads with `curl` and hashes with `git` or
  `sha256sum` through `exec`, in `shell.js`. Keep new network or hashing code there.
- An update moves only `mods/kumi-*` folders (a checkout: `git checkout` and `link.sh`).
  Managed layouts and the themes Kumi wrote follow the new bases through `kumi-tabs`'
  reconcile, and an edited layout stays foreign, with its notice. A rewrite that keeps the
  content (key order, whitespace) counts as unmodified, and the update's notice names a
  layout left alone.
- `KUMI_UPDATE_SOURCE` is for tests: never set it in a real install.
- The icon grid is a virtual list: its rows take no click handler, so a pick is the list's
  `on_item_click` row plus the column of the press, and the search field gets the keyboard
  only once it is drawn.
- Hot reload does not follow edits through a mod symlink. After changing a
  linked mod, touch the symlink with `touch -h` before checking it in Herdr.
- A gallery preview should be captured from demo data, not a live workspace. On Glass,
  `herdr-app shot` keeps the transparency: put a wallpaper behind the picture, and say so where
  you show it.

## Done when

- A plain folder with one shell stays on one row; a Git worktree adds its
  context without changing the order. A space with multiple panes puts the
  single selection on the pane in front, with a fallback to the space when
  that pane is hidden.
- Four agent states render distinctly, by shape as well as color. A plate filled in
  red is an agent that needs you (or an armed **Kill**); a used-up quota is only an
  outline. Times in a state never show seconds. The list stops at 40% in automatic mode.
  A dragged height survives changes to the agent list until **Automatic height**
  is selected. Clicking an agent focuses its pane; unfolding sub-agents preserves
  the hierarchy.
- The panel buttons show the expected views. The meters show details on
  hover. Theme and density changes keep sidebar, tab bar, headers and status
  bar in step. Test Glass on macOS and the Glass opacity control on Linux,
  including switching appearance and returning to Default.
- Sessions: from **Space** (the shown space's folders alone, no repo widening) to
  **Repository** (default; a repo's sessions join in once `git` answers) to **All** (every
  session, unmoved by a space switch), and back; with no space shown, the first two list
  nothing; a search and its transcript hits survive the switching.
- Open in Browser: from the Files menu (remote HTML included; a gone, broken or deleted
  row offers none), from a preview in a tab and in the floating Quick look, and from the
  editor on a saved document — an unsaved draft never reaches the browser, the preview
  stays up, and a second click while opening does nothing. With Hide Names on, none of
  the three is offered. A missing `python3` warns and leaves the preview alone.
- Space menu **Close**: the first press arms with its tab count (`its 3 tabs`, `it` for
  one), a second press in four seconds closes confirmed, the arm lapses or drops on
  another choice and re-arms instead of closing, and a space gone by the second press
  closes nothing. The close shortcut still asks Herdr's own question.
- Toasts: a cardless notification glyphs its source program (a tool's logo), a plain
  terminal's `$` for a shell, and the posted icon when no source is known; kill, close
  and mod-pane actions stay generic, a gone target names nobody, and under Hide Names a
  masked program draws as a plain terminal.
- An accent picked for Dark or Light also shows on its Glass version and leaves
  the other families alone. The first swatch brings the theme's own back, and the
  shipped theme files have not changed. With Kanji off, no Japanese word is left
  and the titles are larger, in the accent.
- From the menu's Panels section, **Manage…** opens the Panels dialog (Escape or a click
  beside it closes it); toggling and reordering there are reflected in the tab bar's
  buttons and order; a checked external mod gets its button once the generated layout
  carries its block, an unchecked shown panel closes without its per-space choice being
  forgotten, and Search's shortcut still opens search with its button hidden. Clicking the
  icon of a checked panel, Kumi's own or an added external, opens a search field, focused,
  over a grid that scrolls inside the dialog: its default, its mod's SVGs, Kumi's and
  Lucide's; typing filters every group by
  name and Lucide tags (“git”), Escape clears the search, then closes the grid, then the
  dialog, and a picked icon shows on its tab-bar button.
- Check an installed external with an `overlay` in its `mod.json`: its row says Applet, with no half, and its
  button has the corner mark at once, without a block in the installed layout. Click it: the window opens with
  its bar, the side panel doesn't move, and the mark turns to the accent. Close it by the button, the bar, Escape
  after a press on the bar, the mod's own button and a layout switch: the mark goes dim each time. Drop it
  elsewhere and open it again: same place. **TAB** opens a tab in the current space and closes the window. With
  it open, uncheck the panel, then set it to Sidebar: the window closes, and the second gives it a block.
- In Layout settings › Mods, turn the Editor off: the question names Search, Editor links
  and Go to file, Escape cancels it and leaves the window open. Confirm: they lose their
  buttons, the installed layouts lose Search's blocks, and Alt+Shift+O says why it doesn't
  open. **Turn all on** brings the installed layouts back to their bases, byte for byte.
- Switch **Translucent window** on and off, with the sidebar shown, then hidden: the theme
  follows and the window comes back on its tab.
- With every panel in the upper half, the side panel looks as it did with one stack, at each
  **Pane gaps** value. Shift-click a panel: it opens in the lower half and both show. At Off,
  4, 8 and 12, in the normal and the Glass layout, measure the canvas between the halves: 2,
  4, 8 and 12 px, with one frame around each half when the gaps are on, and one frame with no
  gap left when a half is closed. Drag it, swap and reset the halves, switch spaces, restart,
  and use Search's shortcut with Search in either half.
- On a gallery-style install (only layouts and mods copied, themes copied without
  overwriting as below): both variants apply with the optional companions absent (no layout
  block needs them; the GitLab panel child starts inactive in the stack); a brief built-in-theme flash
  on the first show is expected, before `kumi-tabs` installs the embedded themes and
  rewrites the root `theme`; a missing `kumi-*` copy raises one notice. State what
  was actually checked — final gallery validation is the maintainer's.
- Run the [generated-file checks and tests](README.md#development), check
  each mod with `herdr-app check`, and verify `herdr-app status` reports
  `herdr-kumi` with no errors. Check the rendered zones in a screenshot.
- After an updater change, the steps of [Verify an update live](#verify-an-update-live)
  pass in an isolated Herdr. Say which ones you didn't run.

## Install

The repository is [`Anthodev/herdr-kumi`](https://github.com/Anthodev/herdr-kumi);
the layout's switch name in Herdr is `herdr-kumi`.

Read Herdr App's `AGENTS.md` and the [installation instructions](README.md#install).
Install in this order — mods, then themes, then layouts — so an installed layout never
names a missing theme or mod:

1. **Mods.** Keep the checkout in place and run `./link.sh`, or copy every `mods/kumi-*`
   folder (the nine internal clones included) into
   `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/`. Kumi's names are fixed: never
   rename a `kumi-*` mod. On a clash — an existing `mods/kumi-*` folder that did not
   come from this checkout — stop and ask; never overwrite it silently. Clone `main`, the
   latest release, and run `git checkout --detach` before `./link.sh`: Kumi updates a
   checkout by itself only while it sits on a release tag with no edits to tracked files.
   Link every `kumi-*` mod or copy every one: a mix leaves updates to the user.
2. **Themes.** Copy `themes/*.json` only where no file exists yet. Never overwrite an
   existing theme file: list the skipped names and tell the user (an existing Kumi
   theme with edited content stays edited; `kumi-tabs` only rewrites files it wrote
   itself). The installer never downloads a theme: the copies in `themes/` and in
   `mods/kumi-tabs/install/themes/` are the embedded source.
3. **Layouts.** Install both variants. The root layouts name Herdr's built-ins, so they
   apply even before the themes exist; never activate a
   `mods/kumi-tabs/install/layouts/` base before its themes are present. `./link.sh`
   prefers managed real files copied from those bases (marker v2 in `kumi/managed/`),
   migrating an old layout link and v1 markers with backups and leaving foreign files
   untouched. On a gallery copy, `kumi-tabs` adopts the copied layout, creates a
   missing Glass variant, installs the embedded themes and `VERSION`, and rewrites the
   root `theme` only once `themes()` lists Kumi's themes and only when it changes —
   expect a brief built-in-theme flash on the first show. If Kumi does not appear
   afterwards, quit Herdr and stop other layout writers before running
   `./link.sh --repair-layouts` (checkout), or use the palette's
   **Kumi: Repair layouts** (gallery).

Show the user any missing optional companion mods reported by the script
(`back-and-forward`, `quick-actions`; the GitLab panel additionally
needs `gitlab-reviews`, which the installer never suggests). Suggest them by upstream
project, say what each proposed mod runs or accesses (a mod is trusted code: network,
programs, files outside its own folder), and ask before installing any of them — the
layout applies without them: it carries no block or option for the first two (the
Back/Forward and Quick Actions keys call those external mods when installed), and
the GitLab panel block sits in the panel stack with no probe. Install none
automatically.

Back up the active `keys.json` before merging Kumi's bindings by hand. The retained
shortcuts use the same keys but now call the `kumi-*` clones
(`kumi-go-to`, `kumi-go-to-file`, `kumi-project-search`, `kumi-hide-names`,
`kumi-file-editor` sections). List every merge, fusion or replacement you would make —
same key bound to a different action, an old upstream section (`mod:project-search`,
`mod:go-to`, …) superseded by its `kumi-*` twin — and get the user's agreement before
replacing any binding. Kumi no longer ships Alt+Shift+U for Agent Usage; flag an
existing binding for that action and ask before removing it. Never install a
companion or change a binding without asking.

Check each mod with `herdr-app check`, then activate the layout with
`herdr-app do layout.switch '{"name":"herdr-kumi"}'` and verify `herdr-app status`
reports `herdr-kumi` with no errors. `./link.sh` downloads nothing. Then tell the user
that `kumi-tabs` checks GitHub for new Kumi releases (60 s after Herdr starts, then every
6 h; Notify by default, Off while Herdr's own updates are off) and installs one only when
they click **Update**, or at the next start in Auto; that the menu's Updates section
sets the mode; and what the updater contacts and runs (the README's
[Network and programs](README.md#network-and-programs)). An update never edits `keys.json`:
when the update dialog lists new keys, merge them as above.
