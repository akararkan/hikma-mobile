/* What leaves the device when a session ends, and when (networking brief §4.6, §5.6; gate: "user A's data
   never shown to user B"). The rules are pure and tested in shared/net/core/privateData.ts; this file binds
   them to the real stores.

   THREE MOMENTS

   1. clearOnSignOut()  — the person signed out (or "log out everywhere").
      Everything private leaves, in order: in-flight requests are cancelled so nothing writes back, the
      query cache goes (memory and disk), every key in plain storage that is not on the short DEVICE_KEEP
      list is removed, the image caches are emptied, and modules that hold a copy in memory are told to
      drop it (PRIVATE_DATA_CLEARED).

   2. clearOnSessionExpired() — the session ended on its own (expired, revoked).
      Server state leaves exactly as above. The person's own unsent work (drafts, recents) STAYS, because
      the same person is about to sign in again — but it stays under an owner marker…

   3. claimDeviceFor(userId) — a session just started, BEFORE the first signed-in screen renders.
      …and this is where the marker is checked. Same account → nothing happens. Any other account, or no
      marker at all → the private keys are wiped first. So what moment 2 kept can only ever be seen by the
      account that wrote it.

   WIPE BY DEFAULT: the list below names what is KEPT. A key added next year by someone who never read
   this file is private until it is listed here. */
import { Image } from 'expo-image'
import { queryClient } from '@/shared/query/client'
import { localCache } from '@/shared/storage'
import { storage } from '@/shared/storage/storage.js'
import { emit, PRIVATE_DATA_CLEARED } from '@/shared/platform/appEvents.js'
import { INSTALL_MARKER, keysToWipe, ownerDecision, runCleanup } from '@/shared/net/core/index.ts'
import type { CleanupStep, KeepRules } from '@/shared/net/core/index.ts'
import { netLog } from '@/shared/net/log.ts'

/** Whose private data is on this device. Holds the account id only (the same id `ika_user` already holds). */
const OWNER_KEY = 'nibras.session.owner.v1'

/** The session's own keys (shared/api/config.js). Written by sign-in just before claimDeviceFor runs. */
const SESSION_KEYS = ['ika_token', 'ika_user'] as const

/**
 * Device-level state: settings of THIS PHONE, not of an account, with no personal content.
 * Everything not listed here is removed on sign-out.
 */
export const DEVICE_KEEP: KeepRules = {
  exact: [
    INSTALL_MARKER,
    'nibras_lang_choice', 'nibras_lang_confirmed', // the language chosen before sign-in (shared/i18n/languageChoice.ts)
    'ika_prefs_cache',                              // appearance only: theme, text size, direction — a low-vision reader must not lose text size on the sign-in screen
    'ika_mock',                                     // development switch
    'boot:brand:played',                            // splash animation bookkeeping
    'ika_chime_muted', 'ika:reels:muted',           // sound switches
    'nibras_upload_wifi_only',                      // data-saver switch
    'research.reader.prefs',                        // reader font size and spacing
    'ika_push_prompt_v1',                           // "the notification permission question was already asked"
    'ika_push_token', 'ika_push_token_id', 'ika_push_locale', // device push registration, owned by shared/push (disabled before sign-out, invalidated on expiry)
    'nb_last_tab_v1',                               // the tab the app opens on (docs/guest: last tab, Home by default)
  ],
  prefixes: [
    'ika:view:',                // grid / list choice per screen
    /* What a guest did before signing up: the nudge counters and the watch events (docs/guest BRIEF 4.5, 4.6). They
       are read AFTER sign-up (the "Use what I watched" button), so the sign-up hand-off must not wipe them; the
       guest feature deletes them itself after the interests step and after 14 days. Never sent to the server. */
    'nibras.guest.',
    /* The update prompts' own state (docs/update): the install id, the last good policy per platform, Later / Skip /
       cooldown and the iOS store lookup. Settings of THIS install, no personal content, never sent anywhere: sign-up
       and sign-out must not wipe them (a new install id would reshuffle the rollout and re-show a snoozed sheet). */
    'nibras.update.',
    /* Account-scoped by key (the account id is part of the name) and filtered by account on read, with a
       sign-out guard for unfinished uploads: the create flow keeps these across sign-outs on purpose.
       OWNER DECISION 23 in docs/NET_SECURITY.md — remove the two lines to wipe them too. */
    'nibras_drafts_v',
    'nibras_publish_queue_v',
  ],
}

const cancelRequests: CleanupStep = { name: 'cancel-queries', run: () => queryClient.cancelQueries() }
const clearQueryMemory: CleanupStep = { name: 'clear-query-memory', run: () => { queryClient.clear() } }
const clearQueryDisk: CleanupStep = { name: 'clear-query-disk', run: () => { localCache.clear() } }
const clearImages: CleanupStep = {
  name: 'clear-image-cache',
  /* Avatars, private photos and chat images of the previous account live in expo-image's caches. */
  run: () => Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]),
}
const wipeStorage = (alsoKeep: readonly string[]): CleanupStep => ({
  name: 'wipe-private-storage',
  run: () => {
    const keep: KeepRules = { exact: [...DEVICE_KEEP.exact, ...alsoKeep], prefixes: DEVICE_KEEP.prefixes }
    for (const key of keysToWipe(storage.keys(), keep)) storage.removeItem(key)
  },
})
/* Modules that read a private key once and then serve it from memory (chat drafts, played voice notes,
   chat and media preference caches) listen for this and forget their copy — otherwise the next write
   would put the previous account's data straight back on disk. */
const tellModules: CleanupStep = { name: 'notify-modules', run: () => { emit(PRIVATE_DATA_CLEARED) } }

function run(steps: readonly CleanupStep[], why: string): void {
  const failed = runCleanup(steps)
  if (failed.length) netLog('warn', 'cleanup_step_failed', { why, failed })
}

/** Moment 1 — voluntary sign-out. Call AFTER the session keys are cleared and BEFORE the sign-in screen can start a new session. */
export function clearOnSignOut(): void {
  run([cancelRequests, clearQueryMemory, clearQueryDisk, wipeStorage([]), clearImages, tellModules], 'signed_out')
}

/** Moment 2 — the session ended on its own. Server state leaves; private keys stay under the owner marker. */
export function clearOnSessionExpired(): void {
  run([cancelRequests, clearQueryMemory, clearQueryDisk, clearImages], 'session_expired')
}

/**
 * Moment 3 — a session for `userId` just started. Synchronous on purpose: it returns before the caller
 * flips the signed-in state, so no screen of the new session can read the previous account's keys.
 */
export function claimDeviceFor(userId: string | null | undefined): 'kept' | 'wiped' {
  const id = userId === null || userId === undefined ? '' : String(userId)
  const decision = ownerDecision(storage.getItem(OWNER_KEY), id)
  if (decision === 'wipe') {
    run([cancelRequests, clearQueryMemory, clearQueryDisk, wipeStorage(SESSION_KEYS), clearImages, tellModules], 'account_changed')
  }
  if (id !== '') storage.setItem(OWNER_KEY, id)
  return decision === 'wipe' ? 'wiped' : 'kept'
}

/**
 * Cold start with a session already on the device. An install that predates the owner marker gets one for the
 * account that is signed in (its data is its own — nothing is wiped). A marker that names a DIFFERENT account
 * than the stored session means the stores disagree: fail closed and wipe.
 */
export function noteSessionOwner(userId: string | null | undefined): void {
  const id = userId === null || userId === undefined ? '' : String(userId)
  if (id === '') return
  const marker = storage.getItem(OWNER_KEY)
  if (marker === null) { storage.setItem(OWNER_KEY, id); return }
  if (ownerDecision(marker, id) === 'wipe') claimDeviceFor(id)
}
