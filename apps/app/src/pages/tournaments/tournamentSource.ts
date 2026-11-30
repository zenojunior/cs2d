// Loads the tournament data published to the replay storage (see schema.ts).
// Reading is public and credential-free: plain `fetch` of JSON files from the
// same base the replays resolve against. Writing happens only from the ops
// scripts (`ops/tournaments/`), which hold the storage keys locally.
import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import { REPLAY_BASE } from '@/viewer/ingest/replaySource'
import type { TournamentEvent, TournamentIndex } from './schema'

/** Event folder on the storage for a route's year + slug. */
export function eventId(year: string | number, slug: string): string {
  return `${slug}-${year}`
}

async function fetchJson<T>(path: string): Promise<T> {
  // `no-cache` revalidates with the edge (cheap 304s) so a live event shows new
  // results without waiting for the browser's heuristic cache to expire.
  const res = await fetch(REPLAY_BASE + path, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as T
}

export function fetchTournamentIndex(): Promise<TournamentIndex> {
  return fetchJson<TournamentIndex>('index.json')
}

export function fetchTournamentEvent(id: string): Promise<TournamentEvent> {
  return fetchJson<TournamentEvent>(`${id}/event.json`)
}

// While an event is live its file is refreshed this often (and on tab focus),
// so new results appear without a reload.
const LIVE_REFRESH_MS = 60_000

interface Loadable<T> {
  data: Ref<T | null>
  loading: Ref<boolean>
  error: Ref<string | null>
  reload: () => Promise<void>
}

function useLoadable<T>(load: () => Promise<T>, isLive: (value: T) => boolean = () => false): Loadable<T> {
  const data = shallowRef<T | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let timer: ReturnType<typeof setInterval> | undefined
  // Only the latest request may write: a slow response for a previous event
  // must not overwrite the one now on screen.
  let seq = 0

  async function reload() {
    const mine = ++seq
    // A background refresh keeps the current data on screen.
    if (!data.value) loading.value = true
    try {
      const value = await load()
      if (mine !== seq) return
      data.value = value
      error.value = null
    } catch (err) {
      if (mine !== seq) return
      // Keep showing the last good copy when a refresh fails.
      if (!data.value) error.value = err instanceof Error ? err.message : String(err)
    } finally {
      if (mine === seq) loading.value = false
    }
  }

  function onVisible() {
    if (document.visibilityState === 'visible' && data.value && isLive(data.value)) void reload()
  }

  if (typeof window !== 'undefined') {
    timer = setInterval(() => {
      if (document.visibilityState === 'visible' && data.value && isLive(data.value)) void reload()
    }, LIVE_REFRESH_MS)
    document.addEventListener('visibilitychange', onVisible)
    onScopeDispose(() => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    })
  }

  return { data, loading, error, reload }
}

/** The tournament listing; refreshed while any listed event is live. */
export function useTournamentIndex() {
  const state = useLoadable(fetchTournamentIndex, (index) =>
    index.tournaments.some((t) => t.status === 'live'),
  )
  void state.reload()
  return state
}

/** One event, re-fetched when `id` changes and refreshed while it is live. */
export function useTournamentEvent(id: Ref<string>) {
  const state = useLoadable(
    () => fetchTournamentEvent(id.value),
    (event) => event.status === 'live',
  )
  watch(
    id,
    () => {
      state.data.value = null
      void state.reload()
    },
    { immediate: true },
  )
  return state
}
