---
title: Only offer targeted stop when the running harness exposes a child control channel
author: Anthodev
date: 2026-12-20
branch: develop
id: l-f9a4e8ff
scope: repo
status: active
src: agent
touches:
  - mods/kumi-subagent/main.js
  - mods/kumi-subagent/render.js
  - mods/kumi-tabs/install/manifest.txt
  - tests/kumi-floating-views.test.mjs
  - tests/kumi-subagent-actions.test.mjs
  - tests/pi-context.test.mjs
  - mods/kumi-pane/context/strategies/codex.js
---

## Decided
Keep the stop control visibly disabled when the live child has no targeted control channel; a dedicated child terminal can be stopped through Herdr. Do not treat a transcript or a PID as permission to terminate a process.
## Tried and ruled out
OMP's cancel_subagent is available over RPC in a session started in that mode, not through an attachment to the existing interactive TUI. Claude Code exposes user-side task controls in its interactive UI but no external targeted stop channel for that session. Codex App Server has turn/interrupt by thread and turn; the Herdr launcher uses an embedded App Server with no daemon control socket, so a separate client cannot use that endpoint on those sessions.
## Watch out
Do not enable a shared Codex daemon to make this work: Herdr's launcher documents terminal-identity and lifetime coupling. Do not interrupt a parent's turn as a fallback.
In the code: mods/kumi-subagent/main.js; mods/kumi-pane/context/strategies/codex.js; ~/.config/herdr-app/AGENTS.md:1103. Contracts: https://github.com/can1357/oh-my-pi/blob/main/docs/rpc.md and https://developers.openai.com/codex/app-server/.
