---
name: major-result
description: Add or update a tournament match result (any stage of a Major - Swiss or playoffs) from an HLTV match. Given the HLTV match URL plus the downloaded demo (.rar, or a folder of extracted .dem files; some maps split into p1/p2 halves), it parses each map into a .cs2dv replay, fills the match's maps and scores in the event's staged event.json (replays/<eventId>/event.json), and, when asked, publishes it to the R2 bucket via ops/tournaments. Use when the user wants to "add a major result", "process a major demo", "update the bracket/scoreboard/swiss", or pastes an hltv.org/matches/... URL with a downloaded demo.
---

# Add a tournament match result

Tournament data lives on the public R2 bucket (see `ops/tournaments/README.md`).
All edits go through `node ops/tournaments/cli.mjs` (below: `$T`), which
updates the staged copy under `replays/` and pushes it.

## What the user provides

1. The **HLTV match URL**, for reference only. HLTV is Cloudflare-protected, so do NOT try to
   fetch it from here (curl and WebFetch both get a 403).
2. The **demo**: the `.rar` HLTV ships, or a folder with the extracted `.dem` files
   (`<a>-vs-<b>-m<N>-<map>[-p<K>].dem`). `ingest` extracts `.rar` itself.
3. Which **event / stage / match** it is. Infer it from `$T status <eventId>`: the two team
   names in the file name match a match's `teamA`/`teamB`, or a TBD slot. For a Swiss
   round that isn't in the data yet, create the pairing first with `$T match`.
   Confirm with the user before writing.

If any of these is missing, ask for it before running anything.

## Steps

1. `$T pull <eventId>` to start from the bucket's copy (skip if the local one is newer
   and the user is mid-edit).
2. `$T ingest <eventId> <stageId> <matchId> <demo.rar|dir>`: parses each map (with
   `--max-old-space-size=8192`, can take minutes per map), merges split halves, writes
   `replays/<eventId>/<stageId>-<matchId>-<map>.cs2dv`, maps the demo's clan names to the
   match's teams and sets per-map and series scores.
   - "can't match demo team": add the clan name as an alias
     (`$T team <eventId> <teamId> --alias="<name>"`) and re-run.
3. Show the user the printed result (e.g. "Falcons 2-1 Vitality") and `$T status <eventId>`;
   ask them to confirm.
4. Only when the user asks to publish: `$T push <eventId>`. It needs the R2 keys in
   `ops/tournaments/.env`. Never print, read aloud, or commit that file.

## Notes

- `build-replays.mjs` here is the parsing step `ingest` reuses. Do not run it by hand.
- The final of an event: `$T set <eventId> --status=finished --champion=<teamId>`, then push.
- Do NOT commit or push to git. Per the repo rules, code is reviewed first.
