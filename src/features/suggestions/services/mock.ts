/* =========================================================
   In-memory suggestions adapter — SuggestionsGateway with no
   network. Synthetic accounts only. Faithful to the rules the
   screens rely on: a dismissed account leaves every list until
   Undo; a private account never carries a story ring; Popular
   is biggest first; pages are keyset (an index here).
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import type { SuggestedAccount } from '../lib/suggestion'
import type { SuggestionPage, SuggestionSettings, SuggestionsGateway } from '../types'

const NAMES = ['Hana Aziz', 'Aso Kamal', 'Lana Omar', 'Rebin Ali', 'Sara Hassan', 'Dara Salih', 'Nali Jamal', 'Karwan Faraj',
  'Shilan Rauf', 'Zhyar Nawzad', 'Avan Sabir', 'Hevi Osman', 'Bryar Ahmed', 'Rozh Idris', 'Shene Majid', 'Diyar Hama']

function seed(now: number): { people: SuggestedAccount[]; popular: SuggestedAccount[] } {
  const people = NAMES.map((n, i): SuggestedAccount => {
    const isPrivate = i % 7 === 3
    const story = !isPrivate && i % 3 === 0
    return {
      id: `mock-sugg-${i}`,
      username: n.toLowerCase().replace(/\s+/g, '.'),
      displayName: n,
      avatarUrl: null,
      verified: i === 2,
      isPrivate,
      reason: i < 6 ? { key: 'mutual', count: 12 - i } : i < 8 ? { key: 'follows_you' } : i < 11 ? { key: 'engaged' } : { key: 'interest' },
      famous: false,
      hasActiveStory: story,
      storyAt: story ? now - (i + 1) * 3_600_000 : null,
      followStatus: 'none',
    }
  })
  const popular = ['Nibras Library', 'Erbil Science Club', 'Daily Hadith Study', 'Kurdish Poetry Archive'].map((n, i): SuggestedAccount => ({
    id: `mock-pop-${i}`, username: n.toLowerCase().replace(/\s+/g, '_'), displayName: n, avatarUrl: null, verified: i < 2,
    isPrivate: false, reason: { key: 'popular' }, famous: true, hasActiveStory: i === 1, storyAt: i === 1 ? now - 1_800_000 : null,
    followStatus: 'none',
  }))
  return { people, popular }
}

export function createMockGateways(opts: { now?: () => number } = {}): Pick<Gateways, 'suggestions'> {
  const now = opts.now ?? (() => Date.now())
  const { people, popular } = seed(now())
  const dismissed = new Set<string>()
  let settings: SuggestionSettings = {
    suggestMe: true, followBack: true, friendJoined: true, weeklySuggestions: true, popularPick: false,
    quietStartHour: 22, quietEndHour: 8, timeZone: null,
  }
  const page = (all: SuggestedAccount[], limit = 20, cursor?: string | null): SuggestionPage => {
    const live = all.filter(s => !dismissed.has(s.id))
    const from = Math.max(0, Number(cursor) || 0)
    const items = live.slice(from, from + limit)
    return { items, nextCursor: from + limit < live.length ? String(from + limit) : null }
  }
  const mixed = () => {
    const out: SuggestedAccount[] = []
    let p = 0
    for (const s of people) { if ((out.length + 1) % 4 === 0 && p < popular.length) out.push(popular[p++]); out.push(s) }
    return out
  }
  const suggestions: SuggestionsGateway = {
    async people(o = {}) { return page(mixed(), o.limit, o.cursor) },
    async popular(o = {}) { return page(popular, o.limit, o.cursor) },
    async followBack(o = {}) { return page(people.filter(s => s.reason.key === 'follows_you'), o.limit, o.cursor) },
    async dismiss(id) { dismissed.add(id) },
    async undoDismiss(id) { dismissed.delete(id) },
    async clearDismissals() { const n = dismissed.size; dismissed.clear(); return n },
    async settings() { return { ...settings } },
    async updateSettings(patch) { settings = { ...settings, ...patch }; return { ...settings } },
  }
  return { suggestions }
}
