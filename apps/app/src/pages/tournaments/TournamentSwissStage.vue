<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/app/i18n'
import TournamentMatchCard from './TournamentMatchCard.vue'
import type { SwissStage, TournamentMapReplay, TournamentMatch, TournamentTeam } from './schema'
import { swissRounds, swissStandings, type SwissStatus } from './tournamentModel'

// A Swiss stage: one column per round, each split into the record pools the
// teams carried into it (derived from earlier results), plus the standings
// table with who has qualified or been eliminated.
const props = defineProps<{
  stage: SwissStage
  teams: Record<string, TournamentTeam>
  matches: TournamentMatch[]
}>()
const emit = defineEmits<{ play: [match: TournamentMatch, map: TournamentMapReplay] }>()

const { t } = useI18n()

const rounds = computed(() => swissRounds(props.stage))
const standings = computed(() => swissStandings(props.stage))

const STATUS_CLASS: Record<SwissStatus, string> = {
  advanced: 'text-surge-400',
  eliminated: 'text-ink-600',
  alive: 'text-ink-300',
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <!-- Rounds -->
    <div v-if="rounds.length" class="-mx-5 overflow-x-auto px-5 sm:-mx-6 sm:px-6">
      <div class="flex gap-4">
        <section v-for="r in rounds" :key="r.round" class="flex w-60 shrink-0 flex-col">
          <h2 class="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-400">
            {{ t('tournaments.swissRound', { n: r.round }) }}
          </h2>
          <div class="flex flex-col gap-4">
            <div v-for="g in r.groups" :key="g.record" class="flex flex-col gap-2">
              <span
                class="self-start rounded bg-ink-800/80 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-ink-300"
                >{{ g.record }}</span
              >
              <TournamentMatchCard
                v-for="m in g.matches"
                :key="m.id"
                :teams="teams"
                :match="m"
                :matches="matches"
                compact
                @play="(map) => emit('play', m, map)"
              />
            </div>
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
          <img
            v-if="teams[row.team]"
            :src="teams[row.team].logo"
            :alt="teams[row.team].short"
            class="h-5 w-5 shrink-0 object-contain"
            loading="lazy"
          />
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
