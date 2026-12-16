# Changelog

All notable changes to this layout. A release's notes are its section below, taken from the tagged
commit by `scripts/release-notes.mjs`: write the section, then tag.

## [Unreleased]

### Added

- Sub-agents an agent runs as child processes, without a terminal (pi delegation packages such as pi-jar), appear under it in the spaces and agents lists. Linux only.
- Claude Code's and omp's sub-agents, which run inside their parent's process, appear under it too, read from their transcripts.

### Fixed

- An omp agent's session title is found without `--session` on its command line: omp names its sessions folder after the path from the home folder.
