// Pure helpers that derive what the tournament pages show (Swiss records,
// standings, bracket columns) from the published event data. Nothing here is
// stored: results are the single source of truth and everything else follows.
import type {
  BracketStage,
  SwissStage,
  TournamentEvent,
  TournamentMatch,
  TournamentStage,
} from './schema'

export type MatchSide = 'A' | 'B'

/** Winning side of a decided series, null while it is undecided or level. */
export function matchWinner(match: TournamentMatch): MatchSide | null {
  if (match.scoreA == null || match.scoreB == null || match.scoreA === match.scoreB) return null
  return match.scoreA > match.scoreB ? 'A' : 'B'
}

export interface SwissRecord {
  wins: number
  losses: number
}

export type SwissStatus = 'advanced' | 'eliminated' | 'alive'

export interface SwissStanding extends SwissRecord {
  team: string
  status: SwissStatus
}

function swissStatus(stage: SwissStage, rec: SwissRecord): SwissStatus {
  if (rec.wins >= stage.winsToAdvance) return 'advanced'
  if (rec.losses >= stage.lossesToEliminate) return 'eliminated'
  return 'alive'
}

const roundNumber = (m: TournamentMatch) => (typeof m.round === 'number' ? m.round : Number(m.round) || 0)

// Records after every decided match, in round order.
function swissRecords(stage: SwissStage): Map<string, SwissRecord> {
  const records = new Map<string, SwissRecord>(stage.teams.map((id) => [id, { wins: 0, losses: 0 }]))
  const get = (id: string) => {
    let rec = records.get(id)
    if (!rec) records.set(id, (rec = { wins: 0, losses: 0 }))
    return rec
  }
  for (const m of [...stage.matches].sort((a, b) => roundNumber(a) - roundNumber(b))) {
    const winner = matchWinner(m)
    if (!winner || !m.teamA || !m.teamB) continue
    get(winner === 'A' ? m.teamA : m.teamB).wins++
    get(winner === 'A' ? m.teamB : m.teamA).losses++
  }
  return records
}

/**
 * Standings table: qualified first, then the teams still playing, then the
 * eliminated ones; within a group by wins, then fewer losses, then seed order.
 */
export function swissStandings(stage: SwissStage): SwissStanding[] {
  const records = swissRecords(stage)
  const seed = (id: string) => {
    const i = stage.teams.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const order: Record<SwissStatus, number> = { advanced: 0, alive: 1, eliminated: 2 }
  return [...records.entries()]
    .map(([team, rec]) => ({ team, ...rec, status: swissStatus(stage, rec) }))
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        b.wins - a.wins ||
        a.losses - b.losses ||
        seed(a.team) - seed(b.team),
    )
}

export interface SwissGroup {
  // Record both teams carried into the match, e.g. '2-1'.
  record: string
  wins: number
  losses: number
  matches: TournamentMatch[]
  // Matches the pool will still play whose pairing isn't known yet.
  slots: number
  // Teams already in the pool but not yet drawn into a match.
  waiting: string[]
}

export interface SwissOutcome {
  // Final record, e.g. '3-0'.
  record: string
  status: Exclude<SwissStatus, 'alive'>
  teams: string[]
  // Teams the format sends to this record; the rest render as empty rows.
  expected: number
}

export interface SwissRound {
  // 1-based; the column after the last round only carries outcomes.
  round: number
  groups: SwissGroup[]
  // Teams that finished with this column's records (3-0 / 0-3 sit next to
  // round 4, like the HLTV bracket).
  outcomes: SwissOutcome[]
}

const recordKey = (w: number, l: number) => `${w}-${l}`

/**
 * How many teams the format puts in every record pool: each pool plays among
 * itself, its winners move one pool up and its losers one pool down.
 */
function swissPoolSizes(stage: SwissStage, teams: number): Map<string, number> {
  const W = stage.winsToAdvance
  const L = stage.lossesToEliminate
  const sizes = new Map<string, number>([[recordKey(0, 0), teams]])
  const add = (w: number, l: number, n: number) => sizes.set(recordKey(w, l), (sizes.get(recordKey(w, l)) ?? 0) + n)
  for (let r = 0; r < W + L - 1; r++) {
    for (let w = Math.min(r, W - 1); w >= 0; w--) {
      const l = r - w
      if (l >= L) continue
      const n = sizes.get(recordKey(w, l)) ?? 0
      const winners = Math.floor(n / 2)
      // An odd pool would need a bye; Majors never have one, so the odd team
      // simply stays unpaired here.
      add(w + 1, l, winners)
      add(w, l + 1, winners)
    }
  }
  return sizes
}

/**
 * The full Swiss grid: one column per round, each split into the record pools
 * (in round 3 the 2-0, 1-1 and 0-2 teams play within their pool), with empty
 * slots for the matches not drawn yet, plus the 3-x / x-3 outcome boxes. Pools
 * come from the earlier rounds' results, so they never have to be typed in.
 */
export function swissRounds(stage: SwissStage): SwissRound[] {
  const W = stage.winsToAdvance
  const L = stage.lossesToEliminate
  const totalRounds = W + L - 1
  const teamCount = Math.max(stage.size ?? 0, stage.teams.length)
  const sizes = swissPoolSizes(stage, teamCount)

  const byRound = new Map<number, TournamentMatch[]>()
  for (const m of stage.matches) {
    const r = roundNumber(m)
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }
  const lastRound = Math.max(totalRounds, ...byRound.keys())

  const records = new Map<string, SwissRecord>(stage.teams.map((id) => [id, { wins: 0, losses: 0 }]))
  const rec = (id: string | null) => (id ? (records.get(id) ?? { wins: 0, losses: 0 }) : null)
  const outcomeTeams = new Map<string, string[]>()
  // Pool members are only certain once the previous round is fully decided.
  let previousDone = true

  const rounds: SwissRound[] = []
  for (let r = 1; r <= lastRound + 1; r++) {
    const matches = byRound.get(r) ?? []
    const groups = new Map<string, SwissGroup>()
    const group = (w: number, l: number) => {
      const key = recordKey(w, l)
      if (!groups.has(key)) groups.set(key, { record: key, wins: w, losses: l, matches: [], slots: 0, waiting: [] })
      return groups.get(key)!
    }

    if (r <= lastRound) {
      // Pools the format expects this round...
      for (let w = Math.min(r - 1, W - 1); w >= 0; w--) {
        const l = r - 1 - w
        if (l < L && (sizes.get(recordKey(w, l)) ?? 0) >= 2) group(w, l)
      }
      // ...and the drawn matches, placed by the record their teams carried in.
      for (const m of matches) {
        const before = rec(m.teamA) ?? rec(m.teamB)
        const g = before ? group(before.wins, before.losses) : group(-1, -1)
        if (!before) g.record = '?'
        g.matches.push(m)
      }
      const drawn = new Set(matches.flatMap((m) => [m.teamA, m.teamB]).filter(Boolean))
      for (const g of groups.values()) {
        const expected = Math.floor((sizes.get(g.record) ?? 0) / 2)
        g.slots = Math.max(0, expected - g.matches.length)
        if (previousDone && g.slots > 0) {
          g.waiting = stage.teams.filter((id) => {
            const x = records.get(id)!
            return x.wins === g.wins && x.losses === g.losses && !drawn.has(id)
          })
        }
      }
    }

    // Outcome boxes reached after the previous round (3-0 / 0-3 next to round 4).
    const outcomes: SwissOutcome[] = []
    const reached = r - 1
    if (reached >= W) {
      const l = reached - W
      if (l < L) outcomes.push({ record: recordKey(W, l), status: 'advanced', teams: outcomeTeams.get(recordKey(W, l)) ?? [], expected: sizes.get(recordKey(W, l)) ?? 0 })
    }
    if (reached >= L) {
      const w = reached - L
      if (w < W) outcomes.push({ record: recordKey(w, L), status: 'eliminated', teams: outcomeTeams.get(recordKey(w, L)) ?? [], expected: sizes.get(recordKey(w, L)) ?? 0 })
    }

    const sortedGroups = [...groups.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses)
    if (sortedGroups.length || outcomes.length) rounds.push({ round: r, groups: sortedGroups, outcomes })

    // Apply this round's results before building the next round's pools.
    let decided = 0
    for (const m of matches) {
      const winner = matchWinner(m)
      if (!winner || !m.teamA || !m.teamB) continue
      decided++
      for (const [team, won] of [
        [m.teamA, winner === 'A'],
        [m.teamB, winner === 'B'],
      ] as const) {
        const cur = records.get(team) ?? { wins: 0, losses: 0 }
        const next = { wins: cur.wins + (won ? 1 : 0), losses: cur.losses + (won ? 0 : 1) }
        records.set(team, next)
        if (next.wins === W || next.losses === L) {
          const key = recordKey(next.wins, next.losses)
          outcomeTeams.set(key, [...(outcomeTeams.get(key) ?? []), team])
        }
      }
    }
    const expectedMatches = [...groups.values()].reduce((n, g) => n + g.matches.length + g.slots, 0)
    previousDone = decided === expectedMatches && decided === matches.length
  }
  return rounds
}

export interface BracketColumn {
  id: string
  name?: string
  matches: TournamentMatch[]
}

/** A bracket stage split into its rounds, in the order the stage lists them. */
export function bracketColumns(stage: BracketStage): BracketColumn[] {
  return stage.rounds.map((round) => ({
    id: round.id,
    name: round.name,
    matches: stage.matches.filter((m) => String(m.round) === round.id),
  }))
}

/** Every match of the event, for feeder lookups across stages. */
export function allMatches(event: TournamentEvent): TournamentMatch[] {
  return event.stages.flatMap((s) => s.matches)
}

const hasStarted = (stage: TournamentStage) =>
  stage.matches.some((m) => m.teamA != null && m.teamB != null)

/**
 * Stage opened by default: the last one that has started (the one being played
 * during a live event, the playoffs once it is over), else the first.
 */
export function defaultStageId(event: TournamentEvent): string | undefined {
  const started = event.stages.filter(hasStarted)
  return (started[started.length - 1] ?? event.stages[0])?.id
}
