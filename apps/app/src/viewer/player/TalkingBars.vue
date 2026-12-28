<script setup lang="ts">
// Audio bars shown next to a talking player's roster card, driven by the actual
// loudness of their voice. Its own component so the per-frame updates only
// re-render the bars, not the whole roster.
import { computed } from 'vue'
import { TALK_BARS } from '@/viewer/player/useVoicePlayback'

const props = defineProps<{
  steamId: string
  /** Bar heights (0 to 1) for the current instant; null when there's no audio. */
  levels?: (steamId: string) => number[] | null
}>()

/** Height with no signal, so the bars read as dots instead of vanishing. */
const MIN_SCALE = 0.15
/** Even height used when the audio isn't decoded (indicator only). */
const NO_AUDIO_SCALE = 0.5

const scales = computed(() => {
  const levels = props.levels?.(props.steamId)
  if (!levels) return Array<number>(TALK_BARS).fill(NO_AUDIO_SCALE)
  return levels.map((v) => MIN_SCALE + (1 - MIN_SCALE) * v)
})
</script>

<template>
  <div class="flex h-5 items-center gap-0.5" aria-hidden="true">
    <span
      v-for="(s, i) in scales"
      :key="i"
      class="h-full w-[3px] rounded-full bg-current"
      :style="{ transform: `scaleY(${s.toFixed(3)})` }"
    />
  </div>
</template>
