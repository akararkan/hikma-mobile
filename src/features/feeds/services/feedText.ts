/* =========================================================
   feedText — the words of the social-context line.

   The server never sends sentences, only a KEY and its parameters
   ("social.liked.many" + {a, b, count}); this turns them into text in
   the reader's language. English is built in so the first frame never
   waits for the network; the catalogue for the reader's language
   (GET /feed/i18n) replaces it as soon as it lands. Arabic and Sorani
   carry the product team's DRAFT strings — they are flagged by the
   server as pending native review, and any key without a reviewed
   translation falls back to English rather than to a guess.
   ========================================================= */
import React from 'react'
import { api } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'

export type FeedLang = 'en' | 'ar' | 'ckb'

const VERBS: [string, string, string][] = [
  ['liked', 'liked this', 'liked this reel'],
  ['reacted', 'reacted to this', 'reacted to this reel'],
  ['commented', 'commented on this', 'commented on this reel'],
  ['replied', 'replied to a comment', 'replied on this reel'],
  ['shared', 'shared this', 'shared this reel'],
  ['answered', 'answered this question', 'answered on this'],
]

const EN: Record<string, string> = {}
for (const [k, tail, reelTail] of VERBS) {
  for (const [prefix, t] of [['social.', tail], ['social.reel.', reelTail]] as const) {
    EN[`${prefix}${k}.one`] = `{name} ${t}`
    EN[`${prefix}${k}.two`] = `{a} and {b} ${t}`
    EN[`${prefix}${k}.many`] = `{a}, {b} and {count} others you follow ${t}`
  }
}
Object.assign(EN, {
  'why.friend_liked': '{name} (who you follow) liked this.',
  'why.friend_reacted': '{name} (who you follow) reacted to this.',
  'why.friend_commented': '{name} (who you follow) commented on this.',
  'why.friend_replied': '{name} (who you follow) replied in this thread.',
  'why.friend_shared': '{name} (who you follow) shared this.',
  'why.friend_answered': '{name} (who you follow) answered this question.',
  'why.friend_reel_activity': '{name} (who you follow) engaged with this reel.',
  'why.topic_match': "You've been reading posts like this.",
  'why.followed_author': 'You follow the author.',
  'why.trending': 'Popular among people reading about this.',
  'why.new_content': "A new post we're showing a few people to see if it's useful.",
  'why.recommended': 'Suggested for you based on what you read.',
})

const catalogs: Record<string, Record<string, string>> = { en: EN }
const loading: Record<string, Promise<void> | undefined> = {}
const listeners = new Set<() => void>()

export function feedLangOf(language?: string | null): FeedLang {
  const l = String(language || '').toUpperCase()
  return l === 'AR' ? 'ar' : l === 'KU' ? 'ckb' : 'en'
}

/** Fetch the catalogue once per language; failures keep English. */
export function ensureFeedStrings(lang: FeedLang): void {
  if (lang === 'en' || catalogs[lang] || loading[lang]) return
  loading[lang] = (api.feed.i18n(lang) as Promise<any>)
    .then(res => {
      if (res?.strings) catalogs[lang] = { ...EN, ...res.strings }
      listeners.forEach(fn => fn())
    })
    .catch(() => { /* English stays */ })
}

/** Fill `{name}` placeholders. A missing parameter leaves nothing dangling. */
function fill(tpl: string, params: Record<string, any>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (params[k] == null ? '' : String(params[k]))).replace(/\s{2,}/g, ' ').trim()
}

export function textFor(key: string, params: Record<string, any> = {}, lang: FeedLang = 'en'): string {
  const tpl = catalogs[lang]?.[key] ?? EN[key]
  return tpl ? fill(tpl, params) : ''
}

export function headlineText(h: { key: string; params?: Record<string, any> } | null | undefined, lang: FeedLang = 'en'): string {
  return h ? textFor(h.key, h.params || {}, lang) : ''
}

/** `(headline) => text` in the reader's language; re-renders when the catalogue arrives. */
export function useHeadline(): (h: { key: string; params?: Record<string, any> } | null | undefined) => string {
  const t = useTheme()
  const lang = feedLangOf((t.prefs as any).language)
  const [, bump] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    ensureFeedStrings(lang)
    listeners.add(bump)
    return () => { listeners.delete(bump) }
  }, [lang])
  return React.useCallback((h) => headlineText(h, lang), [lang])
}

/** Same, for explanation keys that carry their own params (Why am I seeing this?). */
export function useFeedText(): (key: string, params?: Record<string, any>) => string {
  const t = useTheme()
  const lang = feedLangOf((t.prefs as any).language)
  const [, bump] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    ensureFeedStrings(lang)
    listeners.add(bump)
    return () => { listeners.delete(bump) }
  }, [lang])
  return React.useCallback((key, params) => textFor(key, params || {}, lang), [lang])
}
