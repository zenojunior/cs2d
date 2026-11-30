// Tournament data as published to the replay storage (Cloudflare R2), read at
// runtime by the tournament pages. The ops scripts in `ops/tournaments/` write
// these files; the app only reads them. Every file carries `version` so the
// format can evolve; readers must tolerate fields they don't know.
//
// Layout on the storage (see `tournamentSource.ts`):
//   index.json                 -> TournamentIndex   (the listing)
//   <eventId>/event.json       -> TournamentEvent   (teams, stages, results)
//   <eventId>/<file>.cs2dv     -> parsed replays referenced by the maps
//
// `eventId` is `<slug>-<year>` (e.g. `pgl-major-singapore-2026`), so a page can
// go straight from its route (/tournaments/:year/:slug) to its event file.

export type TournamentStatus = 'upcoming' | 'live' | 'finished'
export type TournamentTier = 'major' | 'other'

export interface TournamentTeam {
  id: string
  name: string
  short: string
  // Logo as a data URI (small WebP, inlined by the ops scripts) so the whole
  // event renders from a single request. Optional: results can go up before
  // the logos do, and the pages show a monogram of `short` meanwhile.
  logo?: string
  seed?: number
  // Other spellings of the team in demos (GOTV clan names); used by the ops
  // scripts to map a demo to a team, ignored by the app.
  aliases?: string[]
}

export interface TournamentMapReplay {
  // Full map id, e.g. 'de_mirage'.
  map: string
  // Replay ref relative to the storage root (`<eventId>/<file>.cs2dv`), passed
  // to the analyzer's `?replay=`; null until the demo is parsed and uploaded.
  replay: string | null
  // Round score from teamA's / teamB's perspective; null until played.
  scoreA: number | null
  scoreB: number | null
}

export interface TournamentMatch {
  id: string
  // Swiss: the round number (1-based). Bracket: the id of one of the stage's
  // `rounds` (e.g. 'quarterfinal').
  round: number | string
  // Short label shown on the card (e.g. 'QF1'); defaults to the id.
  label?: string
  bestOf: number
  // Human-readable date, e.g. 'Dec 3'.
  date?: string
  teamA: string | null
  teamB: string | null
  // Bracket only: match ids whose winners fill a TBD slot.
  sourceA?: string
  sourceB?: string
  // Series score (maps won); null until decided.
  scoreA: number | null
  scoreB: number | null
  maps: TournamentMapReplay[]
}

interface StageBase {
  id: string
  name: string
  dates?: string
  matches: TournamentMatch[]
}

export interface SwissStage extends StageBase {
  type: 'swiss'
  // Wins that qualify a team / losses that eliminate it (3 / 3 at a Major).
  winsToAdvance: number
  lossesToEliminate: number
  // Teams in the stage, in seed order (keys into `teams`).
  teams: string[]
  // Teams the stage will have, when not all are known yet (e.g. 16 while only
  // the 8 directly invited ones are listed). Defaults to `teams.length`.
  size?: number
}

export interface BracketRound {
  // Known ids ('quarterfinal', 'semifinal', 'final') get a translated title.
  id: string
  name?: string
}

export interface BracketStage extends StageBase {
  type: 'bracket'
  rounds: BracketRound[]
}

export type TournamentStage = SwissStage | BracketStage

export interface TournamentSummary {
  id: string
  slug: string
  year: number
  name: string
  tier: TournamentTier
  status: TournamentStatus
  city: string
  dates: string
  startDate?: string
  endDate?: string
  // Denormalized from the event so the listing needs only index.json.
  champion?: { name: string; short: string; logo?: string }
}

export interface TournamentIndex {
  version: 1
  updatedAt: string
  // Most recent first.
  tournaments: TournamentSummary[]
}

export interface TournamentEvent {
  version: 1
  id: string
  slug: string
  year: number
  name: string
  tier: TournamentTier
  status: TournamentStatus
  city: string
  dates: string
  startDate?: string
  endDate?: string
  updatedAt: string
  // Winning team id; unset until the event is decided.
  champion?: string
  teams: Record<string, TournamentTeam>
  stages: TournamentStage[]
}
