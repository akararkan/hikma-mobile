/* Remix helpers (REELS_VIEWER.md v2 §D) — import-free apart from types, so `node --test` can check them. */
import type { ReelStrings } from './viewerStrings'

export type RemixAudio = 'ORIGINAL' | 'MINE' | 'BOTH'

/** The three sound choices, in the order the screen shows them. */
export function remixAudioOptions(S: Pick<ReelStrings, 'audioOriginal' | 'audioMine' | 'audioBoth'>): { value: RemixAudio; label: string }[] {
  return [
    { value: 'ORIGINAL', label: S.audioOriginal },
    { value: 'MINE', label: S.audioMine },
    { value: 'BOTH', label: S.audioBoth },
  ]
}

/** The longest clip worth recording: the server trims the remix to the original's length. */
export function remixMaxSeconds(originalDurationMs: number | null | undefined, fallback = 90): number {
  const ms = Number(originalDurationMs)
  return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.round(ms / 1000)) : fallback
}
