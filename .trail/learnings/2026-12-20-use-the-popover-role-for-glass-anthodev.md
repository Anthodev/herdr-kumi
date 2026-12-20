---
title: "Use the popover role for Glass overlays, including custom frames"
author: Anthodev
date: 2026-12-20
branch: develop
id: l-80db945b
scope: repo
status: active
src: agent
touches:
  - mods/kumi-side/glass-opacity.js
  - mods/kumi-subagent/main.js
  - mods/kumi-quick-terminal/main.js
---

## Decided
Set the floating opacity on the theme's popover role. Leave the main terminal and sidebar roles independent. When a mod draws its own frame, use the same popover color on its Glass root instead of recomputing alpha from the pane color.

## Tried and ruled out
In an isolated Herdr 0.1.21 window, changing only popover between opaque magenta and transparent changed a native framed window, the file preview's backing and Layout settings. It did not affect the frameless transcript or Quick Terminal. A per-view fix alone missed the other surfaces.

## Watch out
In the code: mods/kumi-side/glass-opacity.js handles generated themes, while mods/kumi-subagent/main.js and mods/kumi-quick-terminal/main.js provide their own frames. Compare the same two contrasting terminal glyph and fill colors behind each window: an extra modal dimmer or a child surface can reduce the contrast further than the alpha of the root suggests.
