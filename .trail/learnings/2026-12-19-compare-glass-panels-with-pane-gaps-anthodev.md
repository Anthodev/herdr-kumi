---
title: Compare Glass panels with pane gaps both enabled and disabled
author: Anthodev
date: 2026-12-19
branch: develop
id: l-1967e8a6
scope: repo
status: active
src: agent
touches:
  - layouts/herdr-kumi-glass.json
  - mods/kumi-spaces/main.js
  - mods/kumi-agents/main.js
  - mods/kumi-files/main.js
---

## Decided
Compare the same empty areas of Spaces, Agents and Files in raw Herdr shots with pane gaps off and on. Match the Files backing only in Glass Light when gaps add it. Check the right pane, terminal, margins and Glass Dark separately.

## Tried and ruled out
Neither changing the global opacity nor changing the terminal palette accounts for the two different sidebar tones. In an isolated Herdr window without wallpaper, the original sides matched with gaps off. With 8 px gaps at custom 40%, their alpha bytes were 163 and 200. This is a layer difference rather than a wallpaper or compositor effect.

## Watch out
In the code: layouts/herdr-kumi-glass.json, options.pane_gaps.set (4, 8, 12) gives panel a background below the chrome painted by mods/kumi-files/main.js. The sidebar lists also paint chrome. Comparing the final screenshot RGB alone can hide a missing layer; compare the alpha bytes from herdr-app shot as well.
