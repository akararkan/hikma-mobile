/* =========================================================
   The chat v2 preferences (GET/PUT /api/v1/chat/settings):
   auto-download per type per network, who can add me to
   groups, blur media from people I don't follow, link previews,
   default voice speed.

   A tiny external store: loaded once after sign-in, read
   synchronously by bubbles (blur / auto-download / previews) via
   useSyncExternalStore, written optimistically with rollback.
   Distinct from the older local appearance prefs (chatPrefs.ts)
   and from the privacy gates (readReceipts…) that ChatContext
   already owns.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { mergeAutoDownload } from '../lib/autoDownload'
import type { ChatPrefs } from '../types/chatPlus'

export const DEFAULT_PREFS: ChatPrefs = {
  readReceiptsEnabled: true,
  lastSeenVisible: true,
  typingIndicatorsEnabled: true,
  whoCanAddMe: 'FRIENDS',
  blurUnknownMedia: true,
  linkPreviews: true,
  voiceSpeed: 1,
  autodownload: mergeAutoDownload(null),
}

let current: ChatPrefs = DEFAULT_PREFS
let loaded = false
let inflight: Promise<ChatPrefs> | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(fn => fn())

const normalise = (p: any): ChatPrefs => ({
  ...DEFAULT_PREFS, ...(p || {}),
  voiceSpeed: ([1, 1.5, 2] as const).includes(p?.voiceSpeed) ? p.voiceSpeed : 1,
  autodownload: mergeAutoDownload(p?.autodownload),
})

export function loadChatPrefs(force = false): Promise<ChatPrefs> {
  if (loaded && !force) return Promise.resolve(current)
  if (!inflight) {
    inflight = api.chatPlus.prefs.get()
      .then(p => { current = normalise(p); loaded = true; emit(); return current })
      /* An older server has no such endpoint: the defaults ARE the spec's defaults, so carrying on is correct. */
      .catch(() => { loaded = true; return current })
      .finally(() => { inflight = null })
  }
  return inflight
}

export function resetChatPrefs() { current = DEFAULT_PREFS; loaded = false; emit() }

export async function updateChatPrefs(patch: Parameters<typeof api.chatPlus.prefs.update>[0]): Promise<void> {
  const before = current
  /* Optimistic: merge locally (autodownload merges per type/network, like the server). */
  const merged: ChatPrefs = {
    ...current, ...patch,
    autodownload: mergeAutoDownload({ ...current.autodownload, ...Object.fromEntries(
      Object.entries(patch.autodownload || {}).map(([k, v]) => [k, { ...(current.autodownload as any)[k], ...(v as object) }]),
    ) }),
  } as ChatPrefs
  current = merged; emit()
  try {
    const saved = await api.chatPlus.prefs.update(patch)
    current = normalise(saved); emit()
  } catch (e) {
    current = before; emit()
    throw e
  }
}

export const getChatPrefs = () => current

export function useChatPrefsV2(): ChatPrefs {
  React.useEffect(() => { void loadChatPrefs() }, [])
  return React.useSyncExternalStore(
    fn => { subs.add(fn); return () => { subs.delete(fn) } },
    () => current,
    () => current,
  )
}
