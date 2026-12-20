---
title: Never remove space customizations just because a space is absent from the current view
author: Anthodev
date: 2026-12-20
branch: develop
id: l-1c2c1bd9
scope: repo
status: active
src: agent
touches:
  - mods/kumi-spaces/main.js
  - mods/kumi-tabs/install/manifest.txt
  - tests/space-mark-layout.test.mjs
---

## Decided
Keep per-ID colors and markers because the current list can be incomplete at startup or while a remote machine is offline. Automatic color assignment counts visible spaces only because stale entries should not skew the palette.

## Tried and ruled out
Pruning by membership in the render snapshot erased emoji, icon and color before the space came back. A partial-list render followed by a full-list render reproduces the loss without rebooting.

## Watch out
In the code: mods/kumi-spaces/main.js reads the transient list from spaces() but writes persistent shared settings. tests/space-mark-layout.test.mjs exercises omission and restoration. The fix cannot recover previously overwritten values.
