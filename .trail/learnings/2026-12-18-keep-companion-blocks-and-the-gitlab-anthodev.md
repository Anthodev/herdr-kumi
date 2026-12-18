---
title: Keep companion blocks and the GitLab probe out of the base layouts
author: Anthodev
date: 2026-12-18
branch: develop
id: l-6e49bac8
scope: repo
status: active
src: agent
touches:
  - README.md
  - RECIPE.md
  - layouts/herdr-kumi-glass.json
  - layouts/herdr-kumi.json
  - mods/kumi-tabs/install/layouts/herdr-kumi-glass.json
  - mods/kumi-tabs/install/layouts/herdr-kumi.json
  - mods/kumi-tabs/install/manifest.txt
  - mods/kumi-tabs/main.js
  - tests/gallery-layout.test.mjs
---

## Decided
The base layouts carry no block or switch for the optional Back/Forward, Quick Actions or copy-indicator companions, and no GitLab probe block. The GitLab panel stays in the panel stack under the Panels choice, and its toolbar button is static (chosen icon or the default ink icon, plain tooltip).

## Tried and ruled out
Keeping hidden blocks behind switches: without the probe flag the GitLab tooltip claimed "not in a repository" even inside a repo, so the button state was misleading rather than neutral. Reintroducing a probe was ruled out.

## Watch out
Back/Forward and Quick Actions keys (and pane mouse Back/Forward) still call those external mods when installed; absence of their blocks does not remove the mods or their commands. copy-indicator has no remaining layout slot.

In the code:
- layouts/herdr-kumi.json (and generated Glass/install copies): the four options and four blocks removed; the gitlab stack child kept.
- mods/kumi-tabs/main.js: gitlabIcon returns the static icon/tip; probe constants and the now-dead image import removed.
- tests/gallery-layout.test.mjs: asserts absence in both variants, no orphan option targets, GitLab panel kept.
