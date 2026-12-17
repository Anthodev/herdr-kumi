# Changelog

All notable changes to this layout. A release's notes are its section below, taken from the tagged
commit by `scripts/release-notes.mjs`: write the section, then tag.

## [Unreleased]

### Added

- Sub-agents an agent runs as child processes, without a terminal (pi delegation packages such as pi-jar), appear under it in the spaces and agents lists. Linux only.
- Claude Code's and omp's sub-agents, which run inside their parent's process, appear under it too, read from their transcripts.

### Changed

- The Files panel is now Kumi's own mod, `kumi-files`, cloned from Herdr Roundup's `roundup-files` 0.12.0. It draws the EVA look, follows the density option, and in a Jujutsu repo reads the working copy's state from `jj` (colocated or not). A double-click on a file opens it in the tab's editor (`file-editor`); Quick look stays on Space and in the menu. `roundup-preview` stays a companion mod.

### Fixed

- An omp agent's session title is found without `--session` on its command line: omp names its sessions folder after the path from the home folder.
