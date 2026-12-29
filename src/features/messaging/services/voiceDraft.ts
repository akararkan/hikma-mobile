/* =========================================================
   Voice drafts and "played" memory.

   DRAFTS — a recording that has not been sent survives: the app
   going to the background (a recording never continues secretly —
   it stops and keeps what it has), a phone call or alarm taking
   the microphone, the 15-minute limit, and the app being killed.
   One draft per conversation, persisted (MMKV, synchronous) with
   the recorded file's path; the file itself lives in the cache
   directory, so on load the path is verified before the draft is
   offered.

   PLAYED — which voice notes the user has already listened to,
   so the unplayed dot disappears for good and auto-play-next
   skips them. Bounded to the last 2,000 ids.
   ========================================================= */
import * as FileSystem from '@/shared/device/file-system-legacy'
import { storage } from '@/shared/storage/storage.js'
import { on, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'

export interface VoiceDraft {
  conversationId: string
  uri: string
  name: string
  type: string
  durationMs: number
  waveform: string
  silent?: boolean
  savedAt: number
}

const KEY = (convId: string) => `ika_voice_draft_${convId}`
const PLAYED_KEY = 'ika_voice_played'
const MAX_PLAYED = 2000

export function saveVoiceDraft(d: Omit<VoiceDraft, 'savedAt'>) {
  try { storage.setItem(KEY(d.conversationId), JSON.stringify({ ...d, savedAt: Date.now() })) } catch { /* storage full: the clip simply is not offered next time */ }
}

export function clearVoiceDraft(convId: string) {
  try { storage.removeItem(KEY(convId)) } catch { /* nothing stored */ }
}

/** The saved draft for this chat, or null — and null if the recorded file is gone (cache cleared by the OS). */
export async function loadVoiceDraft(convId: string): Promise<VoiceDraft | null> {
  try {
    const raw = storage.getItem(KEY(convId))
    if (!raw) return null
    const d = JSON.parse(raw) as VoiceDraft
    if (!d?.uri) return null
    const info = await FileSystem.getInfoAsync(d.uri)
    if (!info.exists) { clearVoiceDraft(convId); return null }
    return d
  } catch { return null }
}

/* ---------- played ---------- */

let played: Set<string> | null = null
const readPlayed = (): Set<string> => {
  if (played) return played
  try { played = new Set<string>(JSON.parse(storage.getItem(PLAYED_KEY) || '[]')) } catch { played = new Set() }
  return played
}

export const hasPlayed = (id: string) => readPlayed().has(String(id))
export const playedSet = (): ReadonlySet<string> => readPlayed()

const listeners = new Set<() => void>()
export const subscribePlayed = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
let playedVersion = 0
export const playedSnapshot = () => playedVersion
/* Sign-out / another account: the stored set was just removed — drop the copy in memory with it. */
on(PRIVATE_DATA_CLEARED, () => { played = null; playedVersion++; listeners.forEach(fn => fn()) })

export function markPlayed(id: string) {
  const set = readPlayed()
  const key = String(id)
  if (set.has(key)) return
  set.add(key)
  if (set.size > MAX_PLAYED) for (const old of set) { set.delete(old); if (set.size <= MAX_PLAYED) break }
  try { storage.setItem(PLAYED_KEY, JSON.stringify([...set])) } catch { /* ignore */ }
  playedVersion++
  listeners.forEach(fn => fn())
}
