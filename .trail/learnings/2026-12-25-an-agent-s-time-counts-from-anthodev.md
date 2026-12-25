---
title: "An agent's time counts from the start of the whole job, its sub-agents' work included"
author: Anthodev
date: 2026-12-25
cost: { minutes: 5, tokens: 158808 }
id: l-ecdf7aa7
scope: repo
status: active
src: agent
touches:
  - lib/state-history.js
  - mods/kumi-agents/main.js
---

## Decided
The time on an agent's row dates the state the row shows, not Herdr's own state. RUN counts from the start of the unbroken stretch of work, whether the agent or a sub-agent was working; DONE and IDLE count from the end of the last of them. Before, a 71-minute job read 1 minute because each wake-up by a sub-agent restarted it.
Under a minute between the agent's turn and a sub-agent's run is no pause (a sub-agent with a terminal is only seen at the next 20 s look). Between two of the agent's own turns any pause counts: it is a new prompt. A moment when it needs someone restarts the count.
In the code: shownAge(), stretchStart() in lib/state-history.js; mods/kumi-agents/main.js timeCell().
## Tried and ruled out
- Reading the start from the stored marks alone: they are pruned after an hour, so a long job's time would count back. The start of a pruned stretch is stored apart (`worked` in kumi.stateHistory).
## Watch out
Go to shows the agent's own state and its own time, without sub-agents: the two agree with each other there, not with the sidebar.
Use no findLastIndex in lib/: the mods' type check targets an older library.
