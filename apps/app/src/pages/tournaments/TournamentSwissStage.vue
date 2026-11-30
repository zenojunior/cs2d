<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/app/i18n'
import TeamLogo from './TeamLogo.vue'
import TournamentMatchCard from './TournamentMatchCard.vue'
import type { SwissStage, TournamentMapReplay, TournamentMatch, TournamentTeam } from './schema'
import { swissRounds, swissStandings, type SwissGroup, type SwissStatus } from './tournamentModel'

// A Swiss stage laid out like the HLTV bracket: one column per round, each
// split into the record pools the teams carried into it (derived from earlier
// results), with empty slots for matches not drawn yet and the 3-x / x-3 boxes
// as teams finish. Below it, the standings table.
const props = defineProps<{
  stage: SwissStage
  teams: Record<string, TournamentTeam>
  matches: TournamentMatch[]
}>()
const emit = defineEmits<{ play: [match: TournamentMatch, map: TournamentMapReplay] }>()

const { t } = useI18n()

const rounds = computed(() => swissRounds(props.stage))
const standings = computed(() => swissStandings(props.stage))

// Placeholder for a match the pool will play once it's drawn. Decider pools
// (a win or a loss from the end) play Bo3, the rest Bo1, as at a Major.
function slotMatches(round: number, g: SwissGroup): TournamentMatch[] {
  const decider = g.wins === props.stage.winsToAdvance - 1 || g.losses === props.stage.lossesToEliminate - 1
  return Array.from({ length: g.slots }, (_, i) => ({
    id: `slot-${round}-${g.record}-${i}`,
    round,
    label: '',
    bestOf: decider ? 3 : 1,
    teamA: null,
    teamB: null,
    scoreA: null,
    scoreB: null,
    maps: [],
  }))
}

const STATUS_CLASS: Record<SwissStatus, string> = {
  advanced: 'text-surge-400',
  eliminated: 'text-ink-600',
  alive: 'text-ink-300',
}

const OUTCOME_CLASS = {
  advanced: { box: 'border-surge-500/30 bg-surge-500/5', chip: 'bg-surge-500/15 text-surge-300' },
  eliminated: { box: 'border-red-500/25 bg-red-500/5', chip: 'bg-red-500/15 text-red-300' },
} as const
</script>

<template>
  <div class="flex flex-col gap-8">
    <!-- Rounds -->
    <div v-if="rounds.length" class="-mx-5 overflow-x-auto px-5 pb-2 sm:-mx-6 sm:px-6">
      <div class="flex gap-4">
        <section v-for="r in rounds" :key="r.round" class="flex w-60 shrink-0 flex-col">
          <h2 class="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-400">
            {{ r.groups.length ? t('tournaments.swissRound', { n: r.round }) : t('tournaments.swissFinish') }}
          </h2>
          <div class="flex flex-col gap-5">
            <!-- Qualified this round (3-0, 3-1, 3-2), on top -->
            <template v-for="o in r.outcomes" :key="o.record">
              <div
                v-if="o.status === 'advanced'"
                class="flex flex-col gap-1 rounded-lg border p-2"
                :class="OUTCOME_CLASS.advanced.box"
              >
                <div class="mb-1 flex items-center justify-between">
                  <span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums" :class="OUTCOME_CLASS.advanced.chip">{{ o.record }}</span>
                  <span class="text-[10px] font-medium uppercase tracking-wide text-surge-400">{{ t('tournaments.status.advanced') }}</span>
                </div>
                <div v-for="id in o.teams" :key="id" class="flex items-center gap-2 rounded px-1 py-1">
                  <TeamLogo v-if="teams[id]" :team="teams[id]" class="h-5 w-5" />
                  <span class="truncate text-sm font-medium text-ink-100">{{ teams[id]?.name ?? id }}</span>
                </div>
                <div
                  v-for="i in Math.max(0, o.expected - o.teams.length)"
                  :key="`empty-${i}`"
                  class="h-7 rounded border border-dashed border-ink-800"
                />
              </div>
            </template>

            <!-- Record pools -->
            <div v-for="g in r.groups" :key="g.record" class="flex flex-col gap-2">
              <div class="flex items-center gap-2">
                <span
                  class="rounded bg-ink-800/80 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-ink-300"
                  >{{ g.record }}</span
                >
                <span class="h-px flex-1 bg-ink-800" />
              </div>
              <TournamentMatchCard
                v-for="m in g.matches"
                :key="m.id"
                :teams="teams"
                :match="m"
                :matches="matches"
                compact
                @play="(map) => emit('play', m, map)"
              />
              <!-- Teams already in the pool, waiting for the draw -->
              <div v-if="g.waiting.length" class="flex flex-wrap items-center gap-1.5 px-0.5">
                <span class="mr-0.5 text-[10px] uppercase tracking-wide text-ink-500">{{ t('tournaments.awaitingDraw') }}</span>
                <TeamLogo
                  v-for="id in g.waiting"
                  :key="id"
                  :team="teams[id] ?? { short: id }"
                  :title="teams[id]?.name ?? id"
                  class="h-5 w-5"
                />
              </div>
<!-- Matches the pool still has to play, not drawn yet -->
              <div
                v-for="m in slotMatches(r.round, g)"
                :key="m.id"
                class="flex items-center gap-2 rounded-lg border border-dashed border-ink-800 px-3 py-2"
              >
                <div class="flex flex-1 flex-col gap-1.5">
                  <div v-for="side in 2" :key="side" class="flex items-center gap-2">
                    <span class="h-5 w-5 shrink-0 rounded bg-ink-800/70" />
                    <span class="text-xs italic text-ink-600">{{ t('tournaments.tbd') }}</span>
                  </div>
                </div>
                <span class="rounded bg-ink-800/60 px-1.5 py-0.5 font-mono text-[10px] text-ink-500">{{
                  t('tournaments.bestOf', { n: m.bestOf })
                }}</span>
              </div>
            </div>

            <!-- Eliminated this round (0-3, 1-3, 2-3), at the bottom -->
            <template v-for="o in r.outcomes" :key="`${o.record}-out`">
              <div
                v-if="o.status === 'eliminated'"
                class="flex flex-col gap-1 rounded-lg border p-2"
                :class="OUTCOME_CLASS.eliminated.box"
              >
                <div class="mb-1 flex items-center justify-between">
                  <span class="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums" :class="OUTCOME_CLASS.eliminated.chip">{{ o.record }}</span>
                  <span class="text-[10px] font-medium uppercase tracking-wide text-red-400/80">{{ t('tournaments.status.eliminated') }}</span>
                </div>
                <div v-for="id in o.teams" :key="id" class="flex items-center gap-2 rounded px-1 py-1 opacity-70">
                  <TeamLogo v-if="teams[id]" :team="teams[id]" class="h-5 w-5" />
                  <span class="truncate text-sm font-medium text-ink-300">{{ teams[id]?.name ?? id }}</span>
                </div>
                <div
                  v-for="i in Math.max(0, o.expected - o.teams.length)"
                  :key="`empty-${i}`"
                  class="h-7 rounded border border-dashed border-ink-800"
                />
              </div>
            </template>
          </div>
        </section>
      </div>
    </div>

    <!-- Standings -->
    <section v-if="standings.length" class="max-w-md">
      <h2 class="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-400">
        {{ t('tournaments.standings') }}
      </h2>
      <ol class="overflow-hidden rounded-lg border border-ink-800">
        <li
          v-for="(row, i) in standings"
          :key="row.team"
          class="flex items-center gap-2 px-3 py-1.5 text-sm odd:bg-ink-900/40"
          :class="row.status === 'eliminated' ? 'opacity-60' : ''"
        >
          <span class="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-ink-600">{{ i + 1 }}</span>
          <TeamLogo v-if="teams[row.team]" :team="teams[row.team]" class="h-5 w-5" />
          <span class="flex-1 truncate font-medium text-ink-100">{{ teams[row.team]?.name ?? row.team }}</span>
          <span class="font-mono text-xs tabular-nums text-ink-300">{{ row.wins }}-{{ row.losses }}</span>
          <span class="w-24 text-right text-[11px] font-medium uppercase tracking-wide" :class="STATUS_CLASS[row.status]">{{
            row.status === 'alive' ? '' : t(`tournaments.status.${row.status}`)
          }}</span>
        </li>
      </ol>
    </section>
  </div>
</template>
