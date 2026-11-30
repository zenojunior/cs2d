// The local staging copy of the storage: the repo-root `replays/` dir (git
// ignored), laid out exactly like the bucket:
//   replays/index.json
//   replays/<eventId>/event.json
//   replays/<eventId>/<file>.cs2dv
// The app can preview it in dev with VITE_REPLAY_BASE=/_replays/ (a Vite
// middleware serves this dir). `push` uploads it; `pull` refreshes it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { REPO_ROOT } from './env.mjs'

export const STAGING = join(REPO_ROOT, 'replays')

export const indexKey = () => 'index.json'
export const eventKey = (id) => `${id}/event.json`
export const localPath = (key) => join(STAGING, key)

export function readJson(key) {
  const file = localPath(key)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

export function writeJson(key, data) {
  const file = localPath(key)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}

export function loadEvent(id) {
  const event = readJson(eventKey(id))
  if (!event) {
    throw new Error(`no local ${eventKey(id)}. Run \`pull ${id}\` (existing event) or \`init ${id}\` (new one).`)
  }
  return event
}

// Also refreshes the local index entry, so a dev preview of the staging dir
// lists the event before it is pushed (push merges into the bucket's index).
export function saveEvent(event) {
  event.updatedAt = new Date().toISOString()
  writeJson(eventKey(event.id), event)
  writeJson(indexKey(), upsertIndex(readJson(indexKey()), event))
}

/** `<slug>-<year>` -> { slug, year }. */
export function splitId(id) {
  const m = id.match(/^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d{4})$/)
  if (!m) throw new Error(`event id must look like <slug>-<year> (lowercase, dashes), got "${id}"`)
  return { slug: m[1], year: Number(m[2]) }
}

export function findStage(event, stageId) {
  const stage = event.stages.find((s) => s.id === stageId)
  if (!stage) throw new Error(`no stage "${stageId}" (have: ${event.stages.map((s) => s.id).join(', ') || 'none'})`)
  return stage
}

export function findMatch(stage, matchId) {
  const match = stage.matches.find((m) => m.id === matchId)
  if (!match) throw new Error(`no match "${matchId}" in stage "${stage.id}"`)
  return match
}

/** The listing entry for an event (denormalized champion). */
export function summarize(event) {
  const champ = event.champion ? event.teams[event.champion] : undefined
  return {
    id: event.id,
    slug: event.slug,
    year: event.year,
    name: event.name,
    tier: event.tier,
    status: event.status,
    city: event.city,
    dates: event.dates,
    ...(event.startDate ? { startDate: event.startDate } : {}),
    ...(event.endDate ? { endDate: event.endDate } : {}),
    ...(champ ? { champion: { name: champ.name, short: champ.short, ...(champ.logo ? { logo: champ.logo } : {}) } } : {}),
  }
}

/** Inserts/replaces the event in the index, most recent first. */
export function upsertIndex(index, event) {
  const next = index ?? { version: 1, updatedAt: '', tournaments: [] }
  next.tournaments = [summarize(event), ...next.tournaments.filter((t) => t.id !== event.id)].sort(
    (a, b) => (b.startDate ?? `${b.year}`).localeCompare(a.startDate ?? `${a.year}`),
  )
  next.updatedAt = new Date().toISOString()
  return next
}

/** Every replay ref the event points at. */
export function replayRefs(event) {
  return event.stages.flatMap((s) => s.matches.flatMap((m) => m.maps.map((mp) => mp.replay).filter(Boolean)))
}

/** Structural checks; returns a list of problems (empty when valid). */
export function validate(event) {
  const errors = []
  const err = (msg) => errors.push(msg)
  if (event.version !== 1) err('version must be 1')
  for (const k of ['id', 'slug', 'name', 'city', 'dates']) if (!event[k]) err(`missing ${k}`)
  if (!['upcoming', 'live', 'finished'].includes(event.status)) err(`bad status "${event.status}"`)
  if (event.champion && !event.teams[event.champion]) err(`champion "${event.champion}" is not a team`)
  for (const [id, team] of Object.entries(event.teams)) {
    if (team.id !== id) err(`team key "${id}" != team.id "${team.id}"`)
    if (!team.name || !team.short) err(`team "${id}" needs name and short`)
    // A missing logo is fine (the app shows a monogram); a non-inlined one isn't.
    if (team.logo != null && !team.logo.startsWith('data:image/')) err(`team "${id}" logo must be a data URI (use \`team ... --logo=<file>\`)`)
  }
  const ids = new Set()
  const allMatchIds = new Set(event.stages.flatMap((s) => s.matches.map((m) => m.id)))
  for (const stage of event.stages) {
    if (ids.has(stage.id)) err(`duplicate stage "${stage.id}"`)
    ids.add(stage.id)
    if (stage.type === 'swiss') {
      for (const t of stage.teams) if (!event.teams[t]) err(`${stage.id}: unknown team "${t}"`)
    } else if (stage.type === 'bracket') {
      const rounds = new Set(stage.rounds.map((r) => r.id))
      for (const m of stage.matches) if (!rounds.has(String(m.round))) err(`${stage.id}/${m.id}: round "${m.round}" not in stage rounds`)
    } else err(`stage "${stage.id}": bad type "${stage.type}"`)
    const mids = new Set()
    for (const m of stage.matches) {
      const where = `${stage.id}/${m.id}`
      if (mids.has(m.id)) err(`duplicate match ${where}`)
      mids.add(m.id)
      for (const side of ['teamA', 'teamB']) if (m[side] && !event.teams[m[side]]) err(`${where}: unknown ${side} "${m[side]}"`)
      for (const side of ['sourceA', 'sourceB']) if (m[side] && !allMatchIds.has(m[side])) err(`${where}: unknown ${side} "${m[side]}"`)
      if (!(m.bestOf >= 1)) err(`${where}: bad bestOf`)
      if ((m.scoreA == null) !== (m.scoreB == null)) err(`${where}: scoreA/scoreB must both be set or both null`)
      for (const mp of m.maps) {
        if (!/^[a-z0-9]+_[a-z0-9_]+$/.test(mp.map)) err(`${where}: bad map id "${mp.map}" (use de_mirage)`)
        if (mp.replay && !mp.replay.startsWith(`${event.id}/`)) err(`${where}: replay "${mp.replay}" outside ${event.id}/`)
      }
    }
  }
  return errors
}

/** Finds the team a demo clan name refers to (name, short, id or alias). */
export function matchTeam(event, clanName, candidates = Object.keys(event.teams)) {
  const norm = (s) => String(s ?? '').toLowerCase().replace(/^team\s+/, '').replace(/[^a-z0-9]/g, '')
  const want = norm(clanName)
  if (!want) return null
  const keys = (team) => [team.id, team.name, team.short, ...(team.aliases ?? [])].map(norm).filter(Boolean)
  const teams = candidates.map((id) => event.teams[id]).filter(Boolean)
  return (
    teams.find((t) => keys(t).includes(want)) ??
    teams.find((t) => keys(t).some((k) => k.includes(want) || want.includes(k)))
  )?.id ?? null
}
