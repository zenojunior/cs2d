# `ops/tournaments/`

Scripts that publish tournaments (teams, stages, results) and their parsed
replays to the public Cloudflare R2 bucket the app reads from. They run on the
machine of whoever maintains a tournament: anyone who clones the repo can use
them with their own R2 keys.

```
ops/tournaments (your machine)              R2 bucket `cs2d-replays` (public read)
  cli.mjs  ── edits ──►  replays/ (staging)  ── push ──►  https://replays.cs2d.app/
           ◄── pull ───                                     index.json
  .env  (R2 keys, git-ignored)                              <eventId>/event.json
                                                            <eventId>/<stage>-<match>-<map>.cs2dv
                                                                 │ fetch, no credentials
                                                                 ▼
                                                 cs2d.app/tournaments (apps/app)
```

- **Reading needs no credentials.** The bucket is public-read behind
  `replays.cs2d.app`; the app just `fetch`es JSON and `.cs2dv` files.
- **Writing needs the R2 keys**, which live only in `ops/tournaments/.env`
  (git-ignored) or in your shell environment. They are used to sign requests and
  are never printed or written anywhere else.
- **Results update live.** The app re-reads `event.json` every minute while an
  event is `live`, so a `push` shows up on the site without a deploy.

## Data

The format is typed in `apps/app/src/pages/tournaments/schema.ts`.

- `index.json`: the listing (one summary per event, champion included).
- `<eventId>/event.json`: everything about one event. `eventId` is
  `<slug>-<year>` and matches the route `/tournaments/<year>/<slug>`.
  - `teams`: `{ id, name, short, logo, seed?, aliases? }`. `logo` is a 96px WebP
    **data URI** (a few KB), so the page renders from a single request. `aliases`
    are other spellings found in demos (GOTV clan names).
  - `stages`: in order. A `swiss` stage has `teams` (seed order),
    `winsToAdvance`/`lossesToEliminate` (3/3) and matches whose `round` is the
    round number. A `bracket` stage has `rounds` (`quarterfinal`, `semifinal`,
    `final`) and matches whose `round` is one of those ids, with
    `sourceA`/`sourceB` for TBD slots.
  - Swiss pools ("2-1"), standings, qualified and eliminated teams are **derived**
    from the results by the app. Only the pairings and scores are stored.

## Setup (once per machine)

1. `pnpm install` at the repo root (installs `sharp` for logos and a wasm
   `unrar` for HLTV's `.rar` demos; no system tools needed).
2. In Cloudflare: **R2 → Manage R2 API Tokens → Create API token**, permission
   **Object Read & Write**, scoped to **only** the `cs2d-replays` bucket. A
   leaked key can then touch nothing else.
3. `cp ops/tournaments/.env.example ops/tournaments/.env` and fill it in.
4. `node ops/tournaments/cli.mjs push <eventId> --dry-run` checks that the keys
   work (read-only).

One-time bucket setup (maintainer): custom domain `replays.cs2d.app` and a CORS
policy allowing `GET`/`HEAD` from `https://cs2d.app` and `http://localhost:5174`.
`check <eventId>` shows whether the public URLs answer with CORS.

## Commands

`node ops/tournaments/cli.mjs help` lists them all. Typical flow during a Major:

```bash
T="node ops/tournaments/cli.mjs"
E=pgl-major-singapore-2026

$T pull $E                                   # start from the bucket's copy

# Teams (logos from any PNG/SVG/WebP; converted and inlined, with a flat
# white/dark backdrop cut out so they sit on the dark UI)
$T team $E vitality --name="Team Vitality" --short=VIT --logo="$HOME/logos/vitality.png" --alias="Vitality"
$T logos $E                                  # make every inlined logo transparent

# Swiss stage with only some teams known yet: --size sets the full field
$T stage $E stage-3 --type=swiss --name="Stage 3" --teams=vitality,... --size=16

# Stage 1: teams in seed order, then each round's pairings as they are drawn
$T stage $E stage-1 --teams=vitality,spirit,...
$T match $E stage-1 r1-1 --round=1 --bestOf=1 --date="Dec 3" --teamA=vitality --teamB=spirit

# After the match: from HLTV's .rar (or a folder of .dem) to replays + scores
$T ingest $E stage-1 r1-1 ~/Downloads/vitality-vs-spirit.rar
#   ...or only the score, when there is no demo yet:
$T result $E stage-1 r1-1 --maps=de_mirage:13-9

$T status $E                                 # review
$T push $E                                   # replays first, then event.json and index.json

$T set $E --status=finished --champion=vitality
$T push $E
```

Match ids are free-form; replays are named `<stageId>-<matchId>-<map>.cs2dv`,
so keep ids short (`r1-1`, `qf2`).

`ingest` reuses `.claude/skills/major-result/build-replays.mjs` (parse each
`.dem`, merge `p1`/`p2` halves). It maps the demo's clan names to the match's
teams. When a name does not match, it stops and tells you which `--alias` to
add.

### Preview before pushing

`replays/` is the staging copy (git-ignored). To see it in the app:

```bash
cd apps/app && VITE_REPLAY_BASE=/_replays/ pnpm dev -- --port 5175
```

### Several maintainers

`push` merges into the bucket's current `index.json`, so pushes of different
events never drop each other. For the same event, `pull` before editing:
`pull` refuses to overwrite a newer local copy unless you pass `--force`.

## Downloading demos

Demos come from HLTV, which blocks plain scripted downloads (Cloudflare bot
protection). For now, download the `.rar` in the browser and run `ingest` on
it. An automatic downloader can plug in before `ingest` without changing
anything else.

## Cost

R2's free tier covers 10 GB of storage and 10M reads per month, and egress is
free. A full Major is roughly 0.5 GB of replays (~2 MB per map).
