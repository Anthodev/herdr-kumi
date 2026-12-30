---
title: Pi subagent providers use incompatible lifecycle and stop contracts
author: Anthodev
date: 2026-12-30
id: l-f48d20ba
scope: repo
status: active
src: agent
touches:
  - README.md
  - RECIPE.md
  - mods/kumi-pane/integrations/pi-context.js
---

## Decided
Treat each Pi provider as a separate source of the same tree. In the code: mods/kumi-pane/integrations/pi-context.js. npm:pi-subagents 0.91.0 uses subagents:rpc:v1:request with method status and asyncSnapshot.runs. @tintinweb/pi-subagents uses subagents:rpc:list.
## Tried and ruled out
A simulated running task on the real nicobailon bridge produced no row with the Tintinweb listener, even though its legacy control event worked. The shared name does not imply a shared event bus contract.
## Watch out
A stopping acknowledgement is not settled:true. Do not expose Tintinweb stop controls for another provider's rows.
