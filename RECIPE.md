# Kumi

Kumi gives shells and agents the same place in the sidebar. Spaces and their
panes are at the top, agents at the foot. Tabs and terminals fill the rest of
the window, with quotas and machine stats on the bottom edge.

![Kumi in Dark with demo spaces and split panes](preview.png)

## What you see

- **Left — sidebar.** Starts at 268 px wide. The 46 px header holds the layout
  name, settings and fold controls. Spaces take the free height. The agent
  list grows upward with its rows up to 420 px, above a 28 px footer.
- **Right — work area.** A 46 px tab bar sits above the active tab. Each pane
  has a 32 px header with its work title and, for supported agents, a context
  meter. A 368 px panel on the right is hidden by default; it can show files,
  search, sessions or GitLab. An 8 px margin flanks the sheet.
- **Bottom of the work area — status bar.** A 28 px strip holds Claude Code,
  Codex, OpenCode Go and Antigravity quotas, machine stats and navigation controls. Thin cell meters keep
  the numbers readable without adding another sidebar section.
- **Style.** EVA-UI Modern: square shapes, uppercase labels, optional kanji
  and terminal-font numbers. Dark uses a zinc background (`#09090b`), a
  `#1f1f23` selection and a `#d5b465` amber accent. The focused pane row gets
  a 2 px accent rail. Light and Catppuccin Mocha use the same structure;
  Glass Dark and Light use translucent colors, made for macOS's window blur. Compact density
  shrinks the 46 px top bars to 30 px and the status bar and pane headers to
  22 px.

## How it behaves

- **Spaces.** A plain folder shows its path. Git and Jujutsu add a branch or
  bookmark, repository counters and worktree or workspace context where
  available; they do not reorder the spaces. Click a space to select it or
  a pane to focus it. One shell alone needs only the space row. When the
  focused pane is listed, highlight it instead of the space; otherwise the
  space row carries the highlight. Expand an agent's sub-agents as a tree:
  the terminals it started with `hc run`, and those without a terminal, where a click opens
  its live conversation in a floating `kumi-subagent` window (with an action to open it in a
  dedicated tab, which keeps a button to focus the parent pane): on Linux the copies of its own program a pi agent
  runs as child processes (read from `/proc` every 5 s, no process started), pi's in-process
  sub-agents (reported by `pi-context.js` from `pi.events` into its terminal cache file), and
  Claude Code's and omp's, which run inside their parent and are read from the transcripts
  beside its session (one listing every 5 s).
  A space's **+** opens a terminal or an installed agent in that space.
- **Agents.** Group by space, then by state: **NEED** is a filled plate for
  blocked agents, **DONE** is colored text, **RUN** breathes while working,
  and **IDLE** is quiet text. Selecting a listed agent focuses its pane.
- **Tabs and panels.** Tab and pane titles describe the work in front. The
  panel buttons select a view and open or close the right panel. The GitLab
  button is colored only when the focused repository is on GitLab.
- **Details and controls.** Hover over quota or machine stats for details.
  Open **Layout** in the sidebar or choose **Layout settings** in the
  palette to change theme, accent, density, kanji, pane gaps, the sidebar
  button, space marks or helpers. See [Shortcuts](README.md#usage) and
  [`keys.json`](keys.json) for the bindings; the layout keys live under
  `layout:herdr-kumi`.

## Built from

[`layouts/herdr-kumi.json`](layouts/herdr-kumi.json) is the source. The root row contains
`sidebar` and `work` columns. The `work-body` holds the sheet and `panel`;
`panel-body` is a stack that starts on `files`. The main block shows the
active tab. Below it, `status-row` draws the meters, not the collectors.

| Role | Blocks and mods |
| --- | --- |
| Sidebar chrome | `kumi-side` draws the header (`part: "top"`) and footer (`part: "foot"`). |
| Spaces and agents | `kumi-spaces` lists all panes (`panes: "all"`) and opens `kumi-new` for the target space. `kumi-agents` fits the `agents` block to its visible rows (`block: "agents", max: 420`). Both open `kumi-subagent` as a floating window (or tab) for sub-agents without a terminal. |
| Work area | `kumi-tabs` draws tabs and panel buttons. `kumi-pane` draws pane headers and the context meter; `terminalHistory: true` maps mouse Back/Forward. |
| Right panel | `kumi-files`, `project-search`, `kumi-sessions` and `gitlab-reviews`. The sessions panel picks up new conversations as their transcripts appear. Use **Refresh** in its header to rescan without clearing the search. The zero-height `gitlab-probe` block (`part: "probe"`) supplies the button state as `gitlab-reviews.here`. |
| Status | `kumi-quota` shows remaining quotas (`showRemaining: true`); `kumi-stats` reads shared state from the zero-height `machine-stats` block. `hide-names`, `back-and-forward` and `quick-actions` (`part: "status"`) complete the row. |

Use `space.select`, `pane.focus` and `tab.new` for navigation and launch.
Panel buttons call `layout.select` on `panel-body`, then `layout.show` or
`layout.hide` on `panel`. The agents mod resizes its own block using
`layout.resize`. At the root, `editor-links` handles editor links,
`toast-names` handles toasts and `pane-menu` handles the terminal menu.

Read colors from Herdr's `theme()` and density from
[`lib/eva.js`](lib/eva.js). This helper is copied locally to each consuming
mod. The Layout panel writes settings and generates the Catppuccin theme
from the chosen accent. The Glass variant is generated from the source
layout. Upstream mods and their versions are listed in
[Requirements](README.md#requirements).

The spaces mod runs `git` for repository details and `hc` for remote state.
Quota helpers run the local `claude` and `codex` CLIs and read session logs;
Antigravity's asks the pi-antigravity-acp-provider agy server for `/usage`, and
OpenCode Go's calls its usage API with the Go key from `auth.json`.
GitLab authentication and requests are handled by the GitLab Reviews mod,
not by the layout's tab bar.

## Watch out

- Shell-only spaces must work without Git, an agent or a Jujutsu panel.
- An agent block must resize after paint, only when the height changes and
  outside `checking()`; otherwise the layout can redraw in a loop.
- Theme and Glass changes use theme files and the generated Glass layout,
  not layout-option patches for colors or window blur. On Linux, the Layout panel
  keeps the chosen Glass opacity in shared state and generates light and dark
  variants without changing the shipped themes. Change
  `lib/eva.js`, not the per-mod copies.
- The Layout panel reads `VERSION` through the `kumi-version` link installed
  by `./link.sh`. Rerun the linker after updating an existing checkout.
- Hot reload does not follow edits through a mod symlink. After changing a
  linked mod, touch the symlink with `touch -h` before checking it in Herdr.
- A gallery preview should be captured from demo data, not a live workspace.

## Done when

- A plain folder with one shell stays on one row; a Git worktree adds its
  context without changing the order. A space with multiple panes puts the
  single selection on the pane in front, with a fallback to the space when
  that pane is hidden.
- Four agent states render distinctly. The list grows upward and stops at
  420 px. Clicking an agent focuses its pane; unfolding sub-agents preserves
  the hierarchy.
- The panel buttons show the expected views. The meters show details on
  hover. Theme and density changes keep sidebar, tab bar, headers and status
  bar in step. Test Glass on macOS and the Glass opacity control on Linux,
  including switching appearance and returning to Default.
- Run the [generated-file checks and tests](README.md#development), check
  each mod with `herdr-app check`, and verify `herdr-app status` reports
  `herdr-kumi` with no errors. Check the rendered zones in a screenshot.

## Install

The repository is [`Anthodev/herdr-kumi`](https://github.com/Anthodev/herdr-kumi);
the layout's switch name in Herdr is `herdr-kumi`.

Read Herdr App's `AGENTS.md` and the [installation instructions](README.md#install).
Keep the checkout in place and run `./link.sh`. It links Kumi into
`${HERDR_APP_HOME:-$HOME/.config/herdr-app}` without replacing existing files.

Show the user any missing companion mods reported by the script. Suggest them
by upstream project, say what each proposed mod runs or accesses, and ask before
installing any of them.

Back up the active `keys.json` before merging Kumi's bindings. Ask before
replacing any binding. Check each mod with `herdr-app check`, then activate
the layout with `herdr-app do layout.switch '{"name":"herdr-kumi"}'`.
