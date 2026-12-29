/* =========================================================
   The per-language catalog for system messages
   (GET /chat/i18n/groups?lang=en|ar|ckb|kmr).

   "Aram added Sara" is not on the wire as text — the server
   sends a key and params ({"k":"chat.group.member_added",
   "p":{"actor":"@aram","target":"@sara","n":1}}) and the client
   renders them in the READER's language, with plural variants
   (Arabic has six) and bidi-isolated names (lib/groupText).

   One fetch per language per session. The Arabic / Sorani /
   Kurmanji lines are DRAFTS pending native review — the server
   says so in `needsNativeReview`, and until a catalog loads (or
   if it never does) the row falls back to the server's English
   `body`, which is always present.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '@/shared/api'
import type { GroupStrings } from '../types/chatPlus'

const cache = new Map<string, GroupStrings | null>()
const inflight = new Map<string, Promise<void>>()
const subs = new Set<() => void>()
let version = 0

function ensure(lang: string) {
  if (cache.has(lang) || inflight.has(lang)) return
  const p = api.chatPlus.groups.strings(lang)
    .then(s => { cache.set(lang, s) })
    .catch(() => { cache.set(lang, null) })                       // remember the miss: no retry storm per row
    .finally(() => { inflight.delete(lang); version++; subs.forEach(fn => fn()) })
  inflight.set(lang, p)
}

export function useGroupStrings(): { strings: Record<string, string> | null; lang: string } {
  const { i18n } = useTranslation()
  const lang = String(i18n.language || 'en').split('-')[0]
  React.useSyncExternalStore(fn => { subs.add(fn); return () => { subs.delete(fn) } }, () => version, () => version)
  React.useEffect(() => { ensure(lang) }, [lang])
  return { strings: cache.get(lang)?.strings ?? null, lang }
}
