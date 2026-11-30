<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiIcon from '@/ui/UiIcon.vue'
import { useI18n } from '@/app/i18n'
import { UPLOAD_PATH } from '@/app/paths'
import TournamentMatchCard from './TournamentMatchCard.vue'
import TournamentSwissStage from './TournamentSwissStage.vue'
import type { TournamentMapReplay, TournamentMatch } from './schema'
import { allMatches, bracketColumns, defaultStageId } from './tournamentModel'
import { eventId, useTournamentEvent } from './tournamentSource'

// One tournament, resolved from the route (/tournaments/:year/:slug) and loaded
// from the replay storage. Its stages (Swiss rounds, playoffs bracket) sit
// behind tabs; the open stage is kept in `?stage=` so links and Back keep it.
// Each series exposes a "watch" button that streams the pre-parsed replay.
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const id = computed(() => eventId(String(route.params.year), String(route.params.slug)))
const { data: event, loading, error, reload } = useTournamentEvent(id)

const stageId = computed(() => {
  const ev = event.value
  if (!ev) return undefined
  const wanted = typeof route.query.stage === 'string' ? route.query.stage : undefined
  return ev.stages.some((s) => s.id === wanted) ? wanted : defaultStageId(ev)
})
const stage = computed(() => event.value?.stages.find((s) => s.id === stageId.value))
const matches = computed(() => (event.value ? allMatches(event.value) : []))
const columns = computed(() => (stage.value?.type === 'bracket' ? bracketColumns(stage.value) : []))

function selectStage(id: string) {
  router.replace({ query: { ...route.query, stage: id } })
}

// Bracket round title: a translated name for the known ids, else the stage's own.
const KNOWN_ROUNDS = new Set(['quarterfinal', 'semifinal', 'final'])
function roundTitle(col: { id: string; name?: string }) {
  return KNOWN_ROUNDS.has(col.id) ? t(`tournaments.round.${col.id}`) : (col.name ?? col.id)
}

// Opens the viewer on the chosen map by handing its replay ref to the analyzer,
// which fetches and hydrates it without re-parsing. `from` lets the Back button
// return to this stage rather than the listing.
function onPlay(match: TournamentMatch, map: TournamentMapReplay) {
  const ev = event.value
  if (!ev || !map.replay) return
  const a = match.teamA ? ev.teams[match.teamA]?.name : ''
  const b = match.teamB ? ev.teams[match.teamB]?.name : ''
  const matchup = a && b ? `${a} vs ${b}` : ev.name
  const mapName = map.map.replace(/^de_/, '')
  const from = `/tournaments/${ev.year}/${ev.slug}${stageId.value ? `?stage=${encodeURIComponent(stageId.value)}` : ''}`
  // Major GOTV demos carry no comms, so the buy period has nothing to watch:
  // open straight past the freeze (`skipFreeze`) and start playing (`autoplay`).
  // The freeze stays scrubbable to the left.
  router.push({
    path: UPLOAD_PATH,
    query: {
      replay: map.replay,
      name: `${matchup} · ${mapName}`,
      skipFreeze: '1',
      autoplay: '1',
      from,
    },
  })
}
</script>

<template>
  <div class="h-full overflow-y-auto bg-ink-950">
    <div class="mx-auto max-w-6xl px-5 py-10 sm:px-6 sm:py-14">
      <!-- Heading -->
      <RouterLink
        to="/tournaments"
        class="inline-flex items-center gap-1 text-xs font-medium text-ink-400 transition-colors hover:text-ink-200"
      >
        <UiIcon name="arrow-left" class="h-3.5 w-3.5" />
        {{ t('shell.tournaments') }}
      </RouterLink>

      <!-- Loading / error -->
      <p v-if="loading && !event" class="mt-6 text-sm text-ink-400">{{ t('tournaments.loading') }}</p>
      <div v-else-if="error && !event" class="mt-6 flex flex-wrap items-center gap-3 text-sm text-ink-300">
        <span>{{ t('tournaments.loadError') }}</span>
        <button
          type="button"
          class="rounded-md border border-ink-700 px-2.5 py-1 text-xs font-medium text-ink-200 hover:bg-ink-800"
          @click="reload"
        >
          {{ t('tournaments.retry') }}
        </button>
      </div>

      <template v-if="event">
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <h1 class="text-2xl font-semibold text-ink-50 sm:text-3xl">{{ event.name }}</h1>
          <span
            v-if="event.tier === 'major'"
            class="rounded bg-surge-500/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-surge-400"
            >{{ t('tournaments.majorBadge') }}</span
          >
          <span
            v-if="event.status === 'live'"
            class="flex items-center gap-1.5 rounded bg-red-500/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-red-400"
          >
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
            {{ t('tournaments.live') }}
          </span>
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
          <span class="flex items-center gap-1">
            <UiIcon name="calendar" class="h-3 w-3" />
            {{ event.dates }}
          </span>
          <span>{{ event.city }}</span>
        </div>
        <p class="mt-3 max-w-2xl text-sm leading-relaxed text-ink-300">{{ t('tournaments.intro') }}</p>

        <!-- Stage tabs -->
        <div
          v-if="event.stages.length > 1"
          role="tablist"
          class="mt-8 flex gap-1 overflow-x-auto border-b border-ink-800"
        >
          <button
            v-for="s in event.stages"
            :key="s.id"
            type="button"
            role="tab"
            :aria-selected="s.id === stageId"
            class="-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition-colors"
            :class="
              s.id === stageId
                ? 'border-surge-400 text-ink-50'
                : 'border-transparent text-ink-400 hover:text-ink-200'
            "
            @click="selectStage(s.id)"
          >
            {{ s.name }}
          </button>
        </div>
        <p v-if="stage?.dates" class="mt-3 text-xs text-ink-500">{{ stage.dates }}</p>

        <!-- Swiss stage -->
        <TournamentSwissStage
          v-if="stage?.type === 'swiss'"
          :key="stage.id"
          class="mt-6"
          :stage="stage"
          :teams="event.teams"
          :matches="matches"
          @play="onPlay"
        />

        <!-- Bracket stage -->
        <div
          v-else-if="stage?.type === 'bracket'"
          class="mt-8 flex flex-col gap-8 lg:flex-row lg:items-stretch lg:gap-4"
        >
          <section v-for="(col, i) in columns" :key="col.id" class="flex flex-1 flex-col">
            <h2
              class="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide"
              :class="i === columns.length - 1 ? 'text-surge-400' : 'text-ink-400'"
            >
              <UiIcon v-if="i === columns.length - 1" name="trophy" class="h-3.5 w-3.5" />
              {{ roundTitle(col) }}
            </h2>
            <div class="flex flex-1 flex-col justify-around gap-3">
              <TournamentMatchCard
                v-for="m in col.matches"
                :key="m.id"
                :teams="event.teams"
                :match="m"
                :matches="matches"
                @play="(map) => onPlay(m, map)"
              />
            </div>
          </section>
        </div>

        <p v-if="stage && stage.matches.length === 0" class="mt-8 text-sm text-ink-400">
          {{ t('tournaments.stageEmpty') }}
        </p>
      </template>
    </div>
  </div>
</template>
