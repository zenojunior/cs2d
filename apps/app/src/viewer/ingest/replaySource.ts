/**
 * Resolves a `?replay=` reference to a URL and fetches it into a replay.
 *
 * A reference can be:
 *   - an absolute URL (`https://…`)           — used verbatim (already-shared links)
 *   - a host-absolute path (`/replays/x.json`) — used verbatim (public previews)
 *   - a bare relative ref (`major-cologne-2026/qf1-nuke.cs2dv`)
 *       resolved against the replay storage (public Cloudflare R2 bucket,
 *       `https://replays.cs2d.app/`). `VITE_REPLAY_BASE` overrides it, e.g.
 *       `/_replays/` to preview the local `replays/` staging dir, which a Vite
 *       middleware serves in dev (see vite.config and ops/tournaments).
 *
 * So a short relative ref resolves the same everywhere:
 *   ?replay=major-cologne-2026/qf1-nuke.cs2dv
 */
import { importArchive } from '@/viewer/ingest/demoArchive'
import type { Replay, ReplayComment, VoiceData } from '@/viewer/domain/schema'

/** Public, credential-free base of the replay storage (R2 custom domain). */
const STORAGE_BASE = 'https://replays.cs2d.app/'

/**
 * Base every relative replay ref (and the tournament data) is resolved
 * against. Always ends with a slash.
 */
export const REPLAY_BASE = (import.meta.env.VITE_REPLAY_BASE || STORAGE_BASE).replace(/\/?$/, '/')

/** Turns a `?replay=` ref into an absolute (or host-absolute) URL. */
export function resolveReplayRef(ref: string): string {
  if (/^https?:\/\//i.test(ref)) return ref // absolute URL
  if (ref.startsWith('/')) return ref // host-absolute path (public previews)
  return REPLAY_BASE + ref // relative → resolve against the replay base
}

export interface LoadedReplay {
  replay: Replay
  voice: VoiceData | null
  comments: ReplayComment[]
}

/**
 * Fetches a replay ref and decodes it, picking the format by extension:
 * `.cs2dv` is the gzipped archive (replay + voice + comments); a bare `.json`
 * is the raw replay (landing-page previews).
 */
export async function fetchReplay(ref: string): Promise<LoadedReplay> {
  const url = resolveReplayRef(ref)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  if (/\.cs2dv(\?|$)/i.test(url)) {
    const archive = await importArchive(await res.blob())
    return { replay: archive.replay, voice: archive.voice, comments: archive.comments }
  }
  const replay = (await res.json()) as Replay
  return { replay, voice: null, comments: [] }
}
