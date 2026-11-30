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
  matches: TournamentMatch[]
}

export interface SwissRound {
  round: number
  groups: SwissGroup[]
}

/**
 * Swiss rounds as columns, each split into record pools (in round 3 the 2-0,
 * 1-1 and 0-2 teams play within their pool). The pool comes from the results of
 * the earlier rounds, so it never has to be typed in by hand.
 */
export function swissRounds(stage: SwissStage): SwissRound[] {
  const byRound = new Map<number, TournamentMatch[]>()
  for (const m of stage.matches) {
    const r = roundNumber(m)
    if (!byRound.has(r)) byRound.set(r, [])
    byRound.get(r)!.push(m)
  }

  const rounds: SwissRound[] = []
  const records = new Map<string, SwissRecord>()
  const rec = (id: string | null) => (id ? (records.get(id) ?? { wins: 0, losses: 0 }) : null)

  for (const r of [...byRound.keys()].sort((a, b) => a - b)) {
    const matches = byRound.get(r)!
    const groups = new Map<string, SwissGroup>()
    for (const m of matches) {
      const before = rec(m.teamA) ?? rec(m.teamB)
      const record = before ? `${before.wins}-${before.losses}` : '?'
      if (!groups.has(record)) groups.set(record, { record, wins: before?.wins ?? -1, matches: [] })
      groups.get(record)!.matches.push(m)
    }
    rounds.push({ round: r, groups: [...groups.values()].sort((a, b) => b.wins - a.wins) })

    // Apply this round's results before computing the next round's pools.
    for (const m of matches) {
      const winner = matchWinner(m)
      if (!winner || !m.teamA || !m.teamB) continue
      for (const [team, won] of [
        [m.teamA, winner === 'A'],
        [m.teamB, winner === 'B'],
      ] as const) {
        const cur = records.get(team) ?? { wins: 0, losses: 0 }
        records.set(team, { wins: cur.wins + (won ? 1 : 0), losses: cur.losses + (won ? 0 : 1) })
      }
    }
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
