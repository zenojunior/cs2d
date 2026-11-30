<script setup lang="ts">
import type { TournamentTeam } from './schema'

// A team's logo, or a monogram of its tag while the logo hasn't been added yet
// (results often go up before the logos do). Size it with `class` (h-/w-).
defineProps<{ team: Pick<TournamentTeam, 'short' | 'logo'> }>()
</script>

<template>
  <img v-if="team.logo" :src="team.logo" :alt="team.short" class="shrink-0 object-contain" loading="lazy" />
  <span
    v-else
    :title="team.short"
    class="flex shrink-0 items-center justify-center overflow-hidden rounded bg-ink-800 font-mono text-[8px] font-bold leading-none text-ink-300"
    >{{ team.short.slice(0, 3) }}</span
  >
</template>
