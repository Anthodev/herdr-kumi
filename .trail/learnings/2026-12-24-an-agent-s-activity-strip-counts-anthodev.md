---
title: "An agent's activity strip counts its sub-agents' work, kept apart from the agent's own states"
author: Anthodev
date: 2026-12-24
cost: { minutes: 4, tokens: 81725 }
id: l-87620da4
scope: repo
status: active
src: agent
touches:
  - lib/state-history.js
  - mods/kumi-tabs/keeper.js
---

## Decided
The strip of a main agent reads working while any descendant works, unless the agent itself needs someone: the same rule as its row. Sub-agents get no strip of their own. Their runs are stored beside the agent's own states, not merged into them, because Herdr dates an agent's state (since) and can repair it after a restart, while nothing dates a sub-agent's.
In the code: `helpers` and `seen` in shared `kumi.stateHistory`, lib/state-history.js; mods/kumi-tabs/keeper.js records.

## Tried and ruled out
- Closing a run left open by a restart at its start: it erased a whole run of 40 minutes. The last look is now stored every two minutes while a run is open.
- Storing every stop and start: a child process read from its CPU use flaps, and the cap on marks dropped most of the hour. Pauses under a minute belong to the run.
- Leaving open runs alone while the shared rows can't be trusted: with the sidebar hidden the strip would claim work nobody saw.

## Watch out
The list of sub-agents without a terminal is persisted and only refreshed by the Spaces block, which starts the first time the sidebar shows. After a start with the sidebar hidden it is stale: ignore it until then.
