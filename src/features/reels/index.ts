/* Reels — public API: contract types, use cases, query keys and hooks.
   Components and screens are deliberately NOT exported (import-cycle guard). */
export * from './types'
export * from './services/useCases'
export {
  reelKeys, soundKeys, isOffline,
  useReelEngineFeed, useReelsByAuthor, useFollowingReels, useWatchedReels, useSound, useSoundUsage, useSoundPicker,
  useRemoveWatched, useClearWatched, useRecordWatch,
} from './hooks/queries'
/* Device viewing preferences (speed, data saver, captions, picture in picture) — read by other video surfaces. */
export { useReelPrefs, getReelPrefs } from './services/reelPrefs'
