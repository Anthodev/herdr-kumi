---
title: Anchor a session lookup to the process clock before walking transcripts
author: Anthodev
date: 2026-12-21
id: l-bb8d16db
scope: repo
status: active
src: agent
touches:
  - mods/kumi-spaces/session-titles.js
  - mods/kumi-tabs/install/manifest.txt
  - tests/session-titles.test.mjs
---

## Decided

Keep the GNU lookup's shell-side cutoff and return only the newest match. On BSD, capture wall time beside the process age before traversing the transcript directory. Compare fractional mtimes when the available stat supports them and break exact ties by the transcript's name timestamp, then by path.

## Tried and ruled out

Computing the cutoff with the JS clock after receiving the listing shifts the cutoff by the walk and bridge delay: a simulated delay lost a valid session. Applying BSD's one-second tolerance to GNU admitted a transcript from the previous run. Buffering every GNU match also transferred hundreds of kilobytes for a directory with thousands of transcripts instead of one result.

## Watch out

Probe the capability of the executable you will use: GNU stat on PATH does not make find GNU. BSD's whole-second process clock still makes its threshold approximate. A deterministic tie-break is needed on filesystems or stat variants with coarse mtimes.

In the code: mods/kumi-spaces/session-titles.js (newestPiLike), tests/session-titles.test.mjs (GNU cutoff, delayed delivery, stat/find mix and ties).
