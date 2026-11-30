/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vue" />

interface ImportMetaEnv {
  // Overrides the replay/tournament storage base (default: https://replays.cs2d.app/).
  readonly VITE_REPLAY_BASE?: string
}
