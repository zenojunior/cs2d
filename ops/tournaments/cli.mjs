#!/usr/bin/env node
// Tournament publishing CLI: edits the local staging copy of an event
// (replays/<eventId>/event.json), turns demos into replays, and pushes it all to
// the public R2 bucket. Reading the bucket is public; only `push` needs the R2
// keys from ops/tournaments/.env. See ops/tournaments/README.md.
//
//   node ops/tournaments/cli.mjs <command> [args] [--flag=value]
//   (or: pnpm --filter @cs2d/tournaments-ops t <command> ...)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { BUCKET, PUBLIC_BASE, REPO_ROOT, hasCredentials } from './lib/env.mjs'
import { getObject, headObject, putObject } from './lib/r2.mjs'
import {
  eventKey,
  findMatch,
  findStage,
  indexKey,
  loadEvent,
  localPath,
  matchTeam,
  readJson,
  replayRefs,
  saveEvent,
  splitId,
  upsertIndex,
  validate,
  writeJson,
} from './lib/store.mjs'

// Short cache for the files that change during a live event; replays change
// only when re-uploaded, so a day is plenty (and survives a fix).
const CACHE_JSON = 'public, max-age=60'
const CACHE_REPLAY = 'public, max-age=86400'

const argv = process.argv.slice(2)
const flags = {}
const args = []
for (const a of argv) {
  if (a.startsWith('--')) {
    const [k, ...v] = a.slice(2).split('=')
    flags[k] = v.length ? v.join('=') : true
  } else args.push(a)
}
const [command, ...rest] = args

const list = (v) => (v == null || v === true ? undefined : String(v).split(',').map((s) => s.trim()).filter(Boolean))
const num = (v) => (v == null || v === true || v === '' ? undefined : Number(v))
const orNull = (v) => (v === 'null' || v === '' ? null : v)

function need(value, usage) {
  if (value == null || value === true) throw new Error(`usage: ${usage}`)
  return value
}

const COMMANDS = {
  help,
  init,
  set,
  team,
  logos,
  stage,
  match,
  result,
  ingest,
  status,
  validate: validateCmd,
  pull,
  push,
  plan,
  check,
}

// ---------------------------------------------------------------- editing

function help() {
  console.log(`Tournament ops (local staging: replays/, bucket: ${BUCKET})

  init <eventId> --name= --city= --dates= [--start=YYYY-MM-DD --end= --tier=major|other --status=upcoming]
  set <eventId> [--name= --city= --dates= --start= --end= --tier= --status=upcoming|live|finished --champion=<teamId>|null]
  team <eventId> <teamId> --name= --short= [--logo=<file> --seed=<n> --alias=a,b]
  logos <eventId>           make every team logo transparent (cuts a flat white/dark backdrop); drops empty ones
  stage <eventId> <stageId> --type=swiss|bracket --name= [--dates= --teams=a,b,... --size=<n> --rounds=quarterfinal,semifinal,final --wins=3 --losses=3]
  match <eventId> <stageId> <matchId> --round=<n|roundId> [--bestOf=1 --date= --label= --teamA= --teamB= --sourceA= --sourceB=]
  result <eventId> <stageId> <matchId> --maps=de_mirage:13-9,de_nuke:7-13   (scores from teamA's view; no replays)
  ingest <eventId> <stageId> <matchId> <demo.rar | dir with .dem/.rar>      (parse -> .cs2dv, fill maps + scores)
  status <eventId>          summary of stages, results and missing replays
  validate <eventId>
  pull [<eventId>] [--force] fetch index (and event) from the bucket into replays/
  push <eventId> [--dry-run] upload missing replays, event.json and the index (needs R2 keys)
  plan <eventId> [--json]   list the files to upload (key, headers, order) for an external uploader; no keys needed
  check <eventId>           confirm the public URLs serve the event (and CORS)

Preview locally: VITE_REPLAY_BASE=/_replays/ pnpm dev (in apps/app).`)
}

function init([id]) {
  need(id, 'init <eventId> --name= --city= --dates=')
  if (readJson(eventKey(id)) && !flags.force) throw new Error(`${eventKey(id)} already exists (use --force to overwrite)`)
  const { slug, year } = splitId(id)
  const event = {
    version: 1,
    id,
    slug,
    year,
    name: need(flags.name, 'init ... --name='),
    tier: flags.tier ?? 'major',
    status: flags.status ?? 'upcoming',
    city: need(flags.city, 'init ... --city='),
    dates: need(flags.dates, 'init ... --dates='),
    ...(flags.start ? { startDate: flags.start } : {}),
    ...(flags.end ? { endDate: flags.end } : {}),
    updatedAt: '',
    teams: {},
    stages: [],
  }
  saveEvent(event)
  console.log(`created ${localPath(eventKey(id))}`)
}

function set([id]) {
  const event = loadEvent(need(id, 'set <eventId> --status=live ...'))
  const map = { name: 'name', city: 'city', dates: 'dates', start: 'startDate', end: 'endDate', tier: 'tier', status: 'status' }
  for (const [flag, field] of Object.entries(map)) if (flags[flag] != null) event[field] = flags[flag]
  if (flags.champion != null) {
    const c = orNull(flags.champion)
    if (c) event.champion = c
    else delete event.champion
  }
  saveEvent(event)
  console.log(`updated ${id}`)
}

async function team([id, teamId]) {
  const event = loadEvent(need(id, 'team <eventId> <teamId> --name= --short= --logo='))
  need(teamId, 'team <eventId> <teamId> ...')
  const cur = event.teams[teamId] ?? { id: teamId }
  const next = { ...cur, id: teamId }
  if (flags.name) next.name = flags.name
  if (flags.short) next.short = flags.short
  if (flags.seed != null) next.seed = num(flags.seed)
  if (flags.alias) next.aliases = list(flags.alias)
  if (flags.logo) {
    const { logoDataUri } = await import('./lib/logo.mjs')
    next.logo = await logoDataUri(resolve(process.cwd(), flags.logo))
    console.log(`logo: ${Math.round(next.logo.length / 1024)} KB inlined`)
  }
  if (!next.name || !next.short) throw new Error('a new team needs --name and --short')
  event.teams[teamId] = next
  saveEvent(event)
  console.log(`team ${teamId}: ${next.name} (${next.short})`)
}

// Logos copied from a web page often come flattened onto the page colour; the
// pages draw them on a dark UI, so they must be transparent. Re-encodes the
// opaque ones and drops logos with nothing in them (the app shows a monogram).
async function logos([id]) {
  const event = loadEvent(need(id, 'logos <eventId>'))
  const { cleanLogoDataUri, logoCoverage } = await import('./lib/logo.mjs')
  let changed = 0
  for (const [teamId, t] of Object.entries(event.teams)) {
    if (!t.logo) {
      console.log(`${teamId}: no logo`)
      continue
    }
    const before = t.logo
    const coverage = await logoCoverage(before)
    if (coverage < 0.02) {
      delete t.logo
      console.log(`${teamId}: logo is empty, removed (add it again with team ... --logo=<file>)`)
      changed++
      continue
    }
    t.logo = await cleanLogoDataUri(before)
    if (t.logo !== before) changed++
    console.log(`${teamId}: ok`)
  }
  if (changed) saveEvent(event)
  console.log(changed ? `updated ${changed} logo(s) in ${id}` : 'nothing to change')
}

function stage([id, stageId]) {
  const event = loadEvent(need(id, 'stage <eventId> <stageId> --type= --name='))
  need(stageId, 'stage <eventId> <stageId> ...')
  let s = event.stages.find((x) => x.id === stageId)
  if (!s) {
    const type = need(flags.type, 'stage ... --type=swiss|bracket')
    s = { id: stageId, type, name: need(flags.name, 'stage ... --name='), matches: [] }
    if (type === 'swiss') Object.assign(s, { winsToAdvance: 3, lossesToEliminate: 3, teams: [] })
    else if (type === 'bracket') s.rounds = [{ id: 'quarterfinal' }, { id: 'semifinal' }, { id: 'final' }]
    else throw new Error('--type must be swiss or bracket')
    event.stages.push(s)
  }
  if (flags.name) s.name = flags.name
  if (flags.dates) s.dates = flags.dates
  if (s.type === 'swiss') {
    if (flags.teams) s.teams = list(flags.teams)
    if (flags.size) s.size = num(flags.size)
    if (flags.wins) s.winsToAdvance = num(flags.wins)
    if (flags.losses) s.lossesToEliminate = num(flags.losses)
  } else if (flags.rounds) {
    s.rounds = list(flags.rounds).map((r) => ({ id: r }))
  }
  saveEvent(event)
  console.log(`stage ${stageId} (${s.type}): ${s.matches.length} matches`)
}

function match([id, stageId, matchId]) {
  const usage = 'match <eventId> <stageId> <matchId> --round= ...'
  const event = loadEvent(need(id, usage))
  const s = findStage(event, need(stageId, usage))
  need(matchId, usage)
  let m = s.matches.find((x) => x.id === matchId)
  if (!m) {
    const round = need(flags.round, `${usage} (--round is required for a new match)`)
    m = { id: matchId, round: s.type === 'swiss' ? num(round) : round, bestOf: 1, teamA: null, teamB: null, scoreA: null, scoreB: null, maps: [] }
    s.matches.push(m)
  }
  if (flags.round != null) m.round = s.type === 'swiss' ? num(flags.round) : String(flags.round)
  if (flags.bestOf != null) m.bestOf = num(flags.bestOf)
  for (const k of ['date', 'label', 'teamA', 'teamB', 'sourceA', 'sourceB']) {
    if (flags[k] == null) continue
    const v = orNull(flags[k])
    if (v == null && (k === 'teamA' || k === 'teamB')) m[k] = null
    else if (v == null) delete m[k]
    else m[k] = v
  }
  saveEvent(event)
  const name = (t) => (t ? (event.teams[t]?.short ?? t) : 'TBD')
  console.log(`${stageId}/${matchId}: ${name(m.teamA)} vs ${name(m.teamB)} (Bo${m.bestOf}, round ${m.round})`)
}

function seriesScore(maps) {
  const played = maps.filter((mp) => mp.scoreA != null && mp.scoreB != null)
  if (!played.length) return { scoreA: null, scoreB: null }
  return {
    scoreA: played.filter((mp) => mp.scoreA > mp.scoreB).length,
    scoreB: played.filter((mp) => mp.scoreB > mp.scoreA).length,
  }
}

function result([id, stageId, matchId]) {
  const usage = 'result <eventId> <stageId> <matchId> --maps=de_mirage:13-9,...'
  const event = loadEvent(need(id, usage))
  const m = findMatch(findStage(event, need(stageId, usage)), need(matchId, usage))
  const maps = list(need(flags.maps, usage)).map((spec) => {
    const r = spec.match(/^([a-z0-9_]+):(\d+)-(\d+)$/)
    if (!r) throw new Error(`bad map spec "${spec}" (want de_mirage:13-9)`)
    const prev = m.maps.find((mp) => mp.map === r[1])
    return { map: r[1], replay: prev?.replay ?? null, scoreA: Number(r[2]), scoreB: Number(r[3]) }
  })
  m.maps = maps
  Object.assign(m, seriesScore(maps))
  saveEvent(event)
  console.log(`${stageId}/${matchId}: ${m.scoreA}-${m.scoreB}`)
}

// ---------------------------------------------------------------- demos

// HLTV ships demos as .rar; extract with a pure-wasm unrar (no system tool).
async function extractRar(file, into) {
  const { createExtractorFromFile } = await import('node-unrar-js')
  const extractor = await createExtractorFromFile({ filepath: file, targetPath: into })
  const { files } = extractor.extract()
  let n = 0
  for (const f of files) if (!f.fileHeader.flags.directory) n++
  console.error(`extracted ${n} file(s) from ${basename(file)}`)
}

// Collects the .dem files for one match into a single flat dir.
async function prepareDemoDir(input) {
  const path = resolve(process.cwd(), input)
  if (!existsSync(path)) throw new Error(`not found: ${path}`)
  const rars = statSync(path).isDirectory()
    ? readdirSync(path).filter((f) => f.toLowerCase().endsWith('.rar')).map((f) => join(path, f))
    : path.toLowerCase().endsWith('.rar')
      ? [path]
      : []
  if (!rars.length) {
    if (!statSync(path).isDirectory()) throw new Error('give a .rar or a folder with .dem files')
    return { dir: path, cleanup: () => {} }
  }
  const dir = mkdtempSync(join(tmpdir(), 'cs2d-demos-'))
  for (const rar of rars) await extractRar(rar, dir)
  // Flatten: archives sometimes nest the demos in a folder.
  const flat = []
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (f.toLowerCase().endsWith('.dem')) flat.push(p)
    }
  }
  walk(dir)
  const out = mkdtempSync(join(tmpdir(), 'cs2d-dem-'))
  for (const f of flat) renameSync(f, join(out, basename(f)))
  rmSync(dir, { recursive: true, force: true })
  return { dir: out, cleanup: () => rmSync(out, { recursive: true, force: true }) }
}

async function ingest([id, stageId, matchId, input]) {
  const usage = 'ingest <eventId> <stageId> <matchId> <demo.rar | demo dir>'
  const event = loadEvent(need(id, usage))
  const s = findStage(event, need(stageId, usage))
  const m = findMatch(s, need(matchId, usage))
  const { dir, cleanup } = await prepareDemoDir(need(input, usage))

  let summary
  try {
    // Reuse the major-result skill's builder: groups maps, parses each .dem
    // (with heap headroom), merges p1/p2 halves, writes replays/<id>/<slot>-<map>.cs2dv.
    const builder = join(REPO_ROOT, '.claude/skills/major-result/build-replays.mjs')
    const stdout = execFileSync(process.execPath, [builder, `${s.id}-${m.id}`, dir, `--dir=${id}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 64 * 1024 * 1024,
    })
    summary = JSON.parse(stdout.slice(stdout.indexOf('{')))
  } finally {
    cleanup()
  }

  // Resolve the GOTV clan names to event teams. A TBD match takes its teams
  // from the demo; otherwise names must map onto the two scheduled teams.
  const first = summary.maps.find((mp) => mp.ctName && mp.tName)
  if (!first) throw new Error('no score found in the parsed demos')
  const candidates = m.teamA && m.teamB ? [m.teamA, m.teamB] : Object.keys(event.teams)
  const resolveName = (name) => {
    const t = matchTeam(event, name, candidates)
    if (!t) {
      throw new Error(
        `can't match demo team "${name}" to ${candidates.join(', ')}. Add it as an alias: team ${id} <teamId> --alias="${name}"`,
      )
    }
    return t
  }
  if (!m.teamA || !m.teamB) {
    const a = resolveName(first.ctName)
    const b = resolveName(first.tName)
    // Higher seed (earlier in the stage's team list / lower seed number) on top.
    const rank = (t) => (s.type === 'swiss' ? s.teams.indexOf(t) : (event.teams[t]?.seed ?? 99))
    ;[m.teamA, m.teamB] = rank(a) <= rank(b) ? [a, b] : [b, a]
  }

  m.maps = summary.maps.map((mp) => {
    const ct = mp.ctName ? resolveName(mp.ctName) : null
    const aIsCt = ct === m.teamA
    return {
      map: mp.map,
      replay: mp.replay,
      scoreA: mp.scoreCt == null ? null : aIsCt ? mp.scoreCt : mp.scoreT,
      scoreB: mp.scoreCt == null ? null : aIsCt ? mp.scoreT : mp.scoreCt,
    }
  })
  Object.assign(m, seriesScore(m.maps))
  saveEvent(event)

  const name = (t) => event.teams[t]?.name ?? t
  console.log(`\n${stageId}/${matchId}: ${name(m.teamA)} ${m.scoreA}-${m.scoreB} ${name(m.teamB)}`)
  for (const mp of m.maps) console.log(`  ${mp.map.padEnd(12)} ${mp.scoreA}-${mp.scoreB}  ${mp.replay}`)
  console.log(`\nCheck it, then: push ${id}`)
}

// ---------------------------------------------------------------- inspect

function status([id]) {
  const event = loadEvent(need(id, 'status <eventId>'))
  const short = (t) => (t ? (event.teams[t]?.short ?? t) : 'TBD')
  console.log(`${event.name} [${event.status}] — ${Object.keys(event.teams).length} teams, updated ${event.updatedAt}`)
  for (const s of event.stages) {
    console.log(`\n${s.name} (${s.id}, ${s.type})`)
    for (const m of s.matches) {
      const score = m.scoreA == null ? '  -  ' : `${m.scoreA}-${m.scoreB}`.padStart(5)
      const maps = m.maps
        .map((mp) => {
          const local = mp.replay && existsSync(localPath(mp.replay))
          return `${mp.map.replace(/^de_/, '')}${mp.replay ? (local ? '' : '(remote)') : '(no replay)'}`
        })
        .join(' ')
      console.log(`  ${String(m.round).padEnd(12)} ${m.id.padEnd(10)} ${short(m.teamA).padStart(10)} ${score} ${short(m.teamB).padEnd(10)} ${maps}`)
    }
  }
  const problems = validate(event)
  console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.join('\n  ')}` : '\nvalid')
}

function validateCmd([id]) {
  const problems = validate(loadEvent(need(id, 'validate <eventId>')))
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  console.log('valid')
}

// ---------------------------------------------------------------- storage

// Reads a bucket object: through the S3 API when keys are set (authoritative,
// never cached), else through the public URL (cache-busted).
async function readRemote(key) {
  if (hasCredentials()) return getObject(key)
  const res = await fetch(`${PUBLIC_BASE}${key}?t=${Date.now()}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GET ${PUBLIC_BASE}${key}: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function pull([id]) {
  const keys = [indexKey(), ...(id ? [eventKey(id)] : [])]
  for (const key of keys) {
    const buf = await readRemote(key)
    if (!buf) {
      console.log(`${key}: not on the bucket yet`)
      continue
    }
    const remote = JSON.parse(buf.toString('utf8'))
    const local = readJson(key)
    if (local && local.updatedAt > remote.updatedAt && !flags.force) {
      console.log(`${key}: local copy is newer (${local.updatedAt} > ${remote.updatedAt}); kept. --force to overwrite`)
      continue
    }
    writeJson(key, remote)
    console.log(`${key}: pulled (${remote.updatedAt})`)
  }
}

async function push([id]) {
  const event = loadEvent(need(id, 'push <eventId> [--dry-run]'))
  const problems = validate(event)
  if (problems.length) throw new Error(`fix these first:\n  ${problems.join('\n  ')}`)
  const dry = Boolean(flags['dry-run'])
  const act = async (label, fn) => {
    console.log(`${dry ? '[dry-run] ' : ''}${label}`)
    if (!dry) await fn()
  }

  // Replays first, so the event never points at a file that isn't up yet.
  for (const ref of replayRefs(event)) {
    const file = localPath(ref)
    const remote = await headObject(ref)
    if (!existsSync(file)) {
      if (!remote) console.warn(`! ${ref}: missing locally AND on the bucket`)
      continue
    }
    const size = statSync(file).size
    if (remote && remote.size === size) continue
    await act(`upload ${ref} (${(size / 1048576).toFixed(1)} MB)`, () =>
      putObject(ref, readFileSync(file), { contentType: 'application/octet-stream', cacheControl: CACHE_REPLAY }),
    )
  }

  await act(`upload ${eventKey(id)}`, () =>
    putObject(eventKey(id), JSON.stringify(event), { contentType: 'application/json', cacheControl: CACHE_JSON }),
  )

  // Merge into the bucket's current index (not the local copy), so pushes from
  // different machines don't drop each other's events.
  const remoteBuf = await getObject(indexKey())
  const index = upsertIndex(remoteBuf ? JSON.parse(remoteBuf.toString('utf8')) : null, event)
  await act(`upload ${indexKey()} (${index.tournaments.length} tournaments)`, () =>
    putObject(indexKey(), JSON.stringify(index), { contentType: 'application/json', cacheControl: CACHE_JSON }),
  )
  if (!dry) writeJson(indexKey(), index)
  console.log(dry ? 'dry run: nothing uploaded' : `published: ${PUBLIC_BASE}${eventKey(id)}`)
}

// Upload plan for someone else to execute (an uploader that holds the R2 keys
// but knows nothing about this project). Needs no credentials: compares with
// the public bucket, merges the event into the public index.json and writes it
// to the staging dir, then lists each file to upload, in order.
async function plan([id]) {
  const event = loadEvent(need(id, 'plan <eventId> [--json]'))
  const problems = validate(event)
  if (problems.length) throw new Error(`fix these first:\n  ${problems.join('\n  ')}`)

  const publicHead = async (key) => {
    const res = await fetch(`${PUBLIC_BASE}${key}?t=${Date.now()}`, { method: 'HEAD' })
    return res.ok ? Number(res.headers.get('content-length') ?? -1) : null
  }

  const items = []
  // Replays first, so the event never points at a file that isn't up yet.
  for (const ref of replayRefs(event)) {
    const file = localPath(ref)
    if (!existsSync(file)) continue
    const size = statSync(file).size
    if ((await publicHead(ref)) === size) continue
    items.push({ file, key: ref, contentType: 'application/octet-stream', cacheControl: CACHE_REPLAY, size })
  }

  items.push({ file: localPath(eventKey(id)), key: eventKey(id), contentType: 'application/json', cacheControl: CACHE_JSON })

  // Merge into the bucket's current public index so other events are kept.
  const remote = await readRemote(indexKey())
  writeJson(indexKey(), upsertIndex(remote ? JSON.parse(remote.toString('utf8')) : null, event))
  items.push({ file: localPath(indexKey()), key: indexKey(), contentType: 'application/json', cacheControl: CACHE_JSON })

  if (flags.json) {
    console.log(JSON.stringify({ bucket: BUCKET, files: items.map(({ size, ...rest }) => rest) }, null, 2))
    return
  }
  console.log(`Upload to R2 bucket "${BUCKET}", in this order (overwrite if present):\n`)
  items.forEach((it, i) => {
    console.log(`${i + 1}. ${it.file}`)
    console.log(`   -> key: ${it.key}`)
    console.log(`   Content-Type: ${it.contentType} | Cache-Control: ${it.cacheControl}`)
  })
}

async function check([id]) {
  const urls = [`${PUBLIC_BASE}${indexKey()}`, ...(id ? [`${PUBLIC_BASE}${eventKey(id)}`] : [])]
  if (id) {
    const ref = replayRefs(loadEvent(id))[0]
    if (ref) urls.push(`${PUBLIC_BASE}${ref}`)
  }
  for (const url of urls) {
    const res = await fetch(url, { method: 'HEAD', headers: { Origin: 'https://cs2d.app' } })
    const cors = res.headers.get('access-control-allow-origin') ?? 'no CORS header'
    console.log(`${res.status} ${url}\n    cache: ${res.headers.get('cache-control') ?? '-'} | cors: ${cors}`)
  }
}

// ---------------------------------------------------------------- main

const fn = COMMANDS[command ?? 'help']
if (!fn) {
  console.error(`unknown command "${command}"\n`)
  help()
  process.exit(1)
}
try {
  await fn(rest)
} catch (err) {
  console.error(`error: ${err.message}`)
  process.exit(1)
}
