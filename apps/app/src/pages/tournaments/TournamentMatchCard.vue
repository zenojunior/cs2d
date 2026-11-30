<script setup lang="ts">
import { computed, ref } from 'vue'
import { onClickOutside } from '@vueuse/core'
import UiIcon from '@/ui/UiIcon.vue'
import { useI18n } from '@/app/i18n'
import { prettyMap } from '@/viewer/domain/demoMeta'
import type { TournamentMapReplay, TournamentMatch, TournamentTeam } from './schema'

// `matches` are the event's other matches, used to label a TBD slot after the
// match that feeds it.
const props = defineProps<{
  teams: Record<string, TournamentTeam>
  match: TournamentMatch
  matches: TournamentMatch[]
  // Narrow columns (Swiss rounds): team tags instead of full names and a
  // slimmer watch button.
  compact?: boolean
}>()
const emit = defineEmits<{ play: [map: TournamentMapReplay] }>()

const { t } = useI18n()

// Resolves a slot to either a real team or a "winner of QFx" placeholder so a
// TBD semifinal/final still reads clearly before its feeder match is decided.
type Slot = { team: TournamentTeam | null; placeholder: string; score: number | null; isWinner: boolean }

function feederLabel(source: string | undefined): string {
  const feeder = source ? props.matches.find((m) => m.id === source) : undefined
  return feeder ? t('tournaments.winnerOf', { label: feeder.label ?? feeder.id }) : t('tournaments.tbd')
}

function buildSlot(teamId: string | null, source: string | undefined, score: number | null, isWinner: boolean): Slot {
  const team = teamId ? (props.teams[teamId] ?? null) : null
  return { team, placeholder: feederLabel(source), score, isWinner }
}

const decided = computed(() => props.match.scoreA != null && props.match.scoreB != null)

const slotA = computed(() =>
  buildSlot(
    props.match.teamA,
    props.match.sourceA,
    props.match.scoreA,
    decided.value && (props.match.scoreA ?? 0) > (props.match.scoreB ?? 0),
  ),
)
const slotB = computed(() =>
  buildSlot(
    props.match.teamB,
    props.match.sourceB,
    props.match.scoreB,
    decided.value && (props.match.scoreB ?? 0) > (props.match.scoreA ?? 0),
  ),
)

// A best-of series has 2-3 maps once played; a popover lets the user pick which
// one to watch. The button is disabled until the demos have been parsed.
const hasMaps = computed(() => props.match.maps.length > 0)

const open = ref(false)
const menu = ref<HTMLElement | null>(null)
onClickOutside(menu, () => (open.value = false))

function play(map: TournamentMapReplay) {
  if (!map.replay) return
  emit('play', map)
  open.value = false
}
</script>

<template>
  <div class="rounded-lg border border-ink-800 bg-ink-900/40 p-3">
    <!-- Header: round label, format and date -->
    <div class="mb-2 flex items-center justify-between text-[11px] text-ink-500">
      <span class="font-mono font-medium uppercase tracking-wide text-ink-400">{{ match.label ?? '' }}</span>
      <span class="flex items-center gap-2">
        <span class="rounded bg-ink-800/80 px-1.5 py-0.5 font-mono text-ink-300">{{
          t('tournaments.bestOf', { n: match.bestOf })
        }}</span>
        <span v-if="match.date" class="flex items-center gap-1">
          <UiIcon name="calendar" class="h-3 w-3" />
          {{ match.date }}
        </span>
      </span>
    </div>

    <!-- Team rows + watch: the square watch button sits beside the score -->
    <div ref="menu" class="relative flex items-stretch gap-2">
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div
          v-for="(slot, i) in [slotA, slotB]"
          :key="i"
          class="flex items-center gap-2 rounded-md px-1.5 py-1.5"
          :class="slot.isWinner ? 'bg-surge-500/10' : ''"
        >
        <template v-if="slot.team">
          <img
            :src="slot.team.logo"
            :alt="slot.team.short"
            class="h-6 w-6 shrink-0 object-contain"
            loading="lazy"
          />
          <span
            v-if="slot.team.seed != null"
            class="w-3 shrink-0 text-center font-mono text-[10px] tabular-nums text-ink-600"
            >{{ slot.team.seed }}</span
          >
          <span
            class="flex-1 truncate text-sm font-medium"
            :class="slot.isWinner ? 'text-ink-50' : 'text-ink-200'"
            :title="slot.team.name"
            >{{ compact ? slot.team.short : slot.team.name }}</span
          >
        </template>
        <template v-else>
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-ink-800 text-[10px] font-bold text-ink-500"
            >?</span
          >
          <span class="w-3 shrink-0" />
          <span class="flex-1 truncate text-sm font-medium italic text-ink-500">{{
            slot.placeholder
          }}</span>
        </template>
        <span
          class="w-5 text-right font-mono text-sm tabular-nums"
          :class="slot.isWinner ? 'font-bold text-surge-400' : 'text-ink-400'"
          >{{ slot.score ?? '–' }}</span
        >
        </div>
      </div>

      <!-- Watch: square (1:1) button sitting beside the score -->
      <button
        type="button"
        :disabled="!hasMaps"
        :aria-expanded="open"
        :aria-label="hasMaps ? t('tournaments.watch') : t('tournaments.notPlayed')"
        :title="hasMaps ? t('tournaments.watch') : t('tournaments.notPlayed')"
        class="flex shrink-0 items-center justify-center rounded-md border border-ink-700 bg-ink-900/60 text-ink-200 transition-colors enabled:hover:bg-ink-800 disabled:cursor-not-allowed disabled:opacity-60"
        :class="compact ? 'w-12' : 'w-20'"
        @click="open = !open"
      >
        <UiIcon :name="hasMaps ? 'play' : 'clock'" class="h-6 w-6 text-ink-400" />
      </button>

      <!-- Map picker popover: square radar cards, anchored to the watch button -->
      <div
        v-if="open && hasMaps"
        class="absolute right-0 top-full z-20 mt-1.5 rounded-lg border border-ink-700 bg-ink-900/95 p-2 shadow-2xl backdrop-blur"
        :class="match.maps.length >= 3 ? 'w-[22rem]' : 'w-60'"
      >
        <p class="mb-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-500">
          {{ t('tournaments.pickMap') }}
        </p>
        <div class="grid gap-2" :class="match.maps.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'">
          <button
            v-for="m in match.maps"
            :key="m.map"
            type="button"
            :disabled="!m.replay"
            class="group relative aspect-square overflow-hidden rounded-md border border-ink-700 transition-colors enabled:hover:border-surge-500 disabled:cursor-not-allowed"
            @click="play(m)"
          >
            <img
              :src="`/maps/${m.map}_radar.png`"
              :alt="prettyMap(m.map)"
              class="absolute inset-0 h-full w-full object-cover"
              :class="m.replay ? '' : 'opacity-30 grayscale'"
              loading="lazy"
            />
            <!-- Map name on a top gradient -->
            <div class="absolute inset-x-0 top-0 bg-gradient-to-b from-ink-950/95 to-transparent px-2 pb-6 pt-1.5">
              <span class="font-mono text-xs font-medium text-ink-50">{{ prettyMap(m.map) }}</span>
            </div>
            <!-- Per-map score on a bottom gradient -->
            <div class="absolute inset-x-0 bottom-0 flex items-end justify-end gap-1 bg-gradient-to-t from-ink-950/95 to-transparent px-2 pb-1.5 pt-6">
              <span
                v-if="m.scoreA != null && m.scoreB != null"
                class="flex items-center gap-1 font-mono text-xs tabular-nums"
              >
                <img
                  v-if="slotA.team"
                  :src="slotA.team.logo"
                  :alt="slotA.team.short"
                  class="h-4 w-4 shrink-0 object-contain"
                  loading="lazy"
                />
                <span :class="m.scoreA > m.scoreB ? 'font-bold text-surge-400' : 'text-ink-300'">{{
                  m.scoreA
                }}</span>
                <span class="text-ink-500">:</span>
                <span :class="m.scoreB > m.scoreA ? 'font-bold text-surge-400' : 'text-ink-300'">{{
                  m.scoreB
                }}</span>
                <img
                  v-if="slotB.team"
                  :src="slotB.team.logo"
                  :alt="slotB.team.short"
                  class="h-4 w-4 shrink-0 object-contain"
                  loading="lazy"
                />
              </span>
            </div>
            <!-- Play affordance (or "soon" when the replay isn't ready) -->
            <div
              v-if="m.replay"
              class="absolute inset-0 grid place-items-center transition-colors group-hover:bg-ink-950/40"
            >
              <span
                class="grid h-8 w-8 place-items-center rounded-full bg-surge-500/90 opacity-0 shadow-lg transition-opacity group-hover:opacity-100"
              >
                <UiIcon name="play" class="h-4 w-4 text-ink-950" />
              </span>
            </div>
            <div v-else class="absolute inset-0 grid place-items-center">
              <span class="flex items-center gap-1 rounded bg-ink-950/70 px-1.5 py-0.5 text-[10px] text-ink-300">
                <UiIcon name="clock" class="h-3 w-3" />
                {{ t('tournaments.soon') }}
              </span>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
