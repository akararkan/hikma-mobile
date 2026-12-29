/* =========================================================
   Suggested accounts: the shape the app shows, and the words.

   The server ranks (docs/suggestions/BRIEF.md §5; the rules live in
   packages/suggestions-core and their Java port). The app only shows the list it
   gets, with ONE reason line per card. No reason ever says who looked at whom:
   "engaged" is the viewer's own activity, nothing about the other person.

   English only for now (owner, 2026-12-26). One table, so a catalog can take
   it over later; counts go through the CLDR plural helper, so Arabic and
   Kurdish forms only need their strings.
   ========================================================= */
import { pluralize } from '../../../shared/lib/plural.ts'

export type ReasonKey = 'in_contacts' | 'mutual' | 'follows_you' | 'engaged' | 'interest' | 'popular' | 'near_you'
export const REASON_KEYS: readonly ReasonKey[] = ['in_contacts', 'mutual', 'follows_you', 'engaged', 'interest', 'popular', 'near_you']

export interface SuggestionReason { key: ReasonKey; count?: number }

export type SuggestFollow = 'none' | 'following' | 'requested'

export interface SuggestedAccount {
  id: string
  username: string
  displayName: string
  avatarUrl: string | null
  verified: boolean
  /** A private account: Follow sends a request, and its story is never shown through a suggestion. */
  isPrivate: boolean
  reason: SuggestionReason
  famous: boolean
  /** The server only says true for an active story this viewer may watch. */
  hasActiveStory: boolean
  /** Epoch ms of the newest story frame, for the seen (grey) ring. */
  storyAt: number | null
  followStatus: SuggestFollow
}

const TEXT = {
  in_contacts: 'From your contacts',
  mutual: { one: '{count} mutual follower', other: '{count} mutual followers' },
  follows_you: 'Follows you',
  engaged: 'You often see their posts',
  interest: 'Based on your interests',
  popular: 'Popular on Nibras',
  near_you: 'Suggested for you',
}

const WHY = {
  in_contacts: 'You saved their number in your phone contacts, and you allowed Nibras to match your contacts.',
  mutual: { one: 'Someone you follow follows this account.', other: '{count} people you follow follow this account.' },
  follows_you: 'This account follows you, and you do not follow them yet.',
  engaged: 'You have liked, commented on or watched their posts recently. This is only about what you did.',
  interest: 'They post about tags you follow.',
  popular: 'This is an active account that many people follow and engage with. It is not an ad.',
  near_you: 'Accounts like this are popular with people near you.',
}

/** The one line under a name on a card. */
export function reasonLine(r: SuggestionReason | null | undefined): string {
  if (!r) return TEXT.near_you
  switch (r.key) {
    case 'mutual': {
      const n = Math.max(1, Math.floor(Number(r.count) || 1))
      return pluralize('en', n, TEXT.mutual, n.toLocaleString('en-US'))
    }
    case 'in_contacts': return TEXT.in_contacts
    case 'follows_you': return TEXT.follows_you
    case 'engaged': return TEXT.engaged
    case 'interest': return TEXT.interest
    case 'popular': return TEXT.popular
    default: return TEXT.near_you
  }
}

/** "Why am I seeing this?" in plain words. */
export function whyText(r: SuggestionReason | null | undefined): string {
  if (!r) return WHY.near_you
  if (r.key === 'mutual') {
    const n = Math.max(1, Math.floor(Number(r.count) || 1))
    return pluralize('en', n, WHY.mutual, n.toLocaleString('en-US'))
  }
  const line = (WHY as Record<string, unknown>)[r.key]
  return typeof line === 'string' ? line : WHY.near_you
}

const isKey = (k: unknown): k is ReasonKey => typeof k === 'string' && (REASON_KEYS as readonly string[]).includes(k)

function followOf(v: unknown): SuggestFollow {
  const s = String(v || '').toUpperCase()
  if (s === 'FOLLOWING' || s === 'MUTUAL') return 'following'
  if (s === 'REQUESTED' || s === 'PENDING') return 'requested'
  return 'none'
}

/** One item of GET /api/v1/suggestions/people|popular|follow-back. Anything without an id or handle is dropped. */
export function suggestedFrom(dto: any): SuggestedAccount | null {
  if (!dto || typeof dto !== 'object') return null
  const id = dto.id != null ? String(dto.id) : ''
  const username = String(dto.username || '').replace(/^@/, '')
  if (!id || !username) return null
  const rk = dto.reason && typeof dto.reason === 'object' ? dto.reason.key : dto.reason
  const key: ReasonKey = isKey(rk) ? rk : (dto.famous ? 'popular' : 'near_you')
  const count = key === 'mutual' ? Math.max(1, Math.floor(Number(dto.reason?.count ?? dto.mutualCount) || 1)) : undefined
  const story = !!dto.hasActiveStory && !dto.isPrivate
  const at = dto.storyAt != null ? Date.parse(String(dto.storyAt)) : NaN
  return {
    id,
    username,
    displayName: String(dto.displayName || dto.fullName || '').trim() || username,
    avatarUrl: dto.avatarUrl ? String(dto.avatarUrl) : null,
    verified: !!dto.verified,
    isPrivate: !!dto.isPrivate,
    reason: count != null ? { key, count } : { key },
    famous: !!dto.famous,
    hasActiveStory: story,
    storyAt: story && Number.isFinite(at) ? at : null,
    followStatus: followOf(dto.followStatus),
  }
}

/** Appends a page without showing anyone twice (a refreshed cache can repeat an id across pages). */
export function appendUnique(list: readonly SuggestedAccount[], page: readonly SuggestedAccount[]): SuggestedAccount[] {
  const seen = new Set(list.map(s => s.id))
  const out = list.slice()
  for (const s of page) if (!seen.has(s.id)) { seen.add(s.id); out.push(s) }
  return out
}

/** The account a suggestion push points at goes first, when the list still holds it; otherwise the list as it is. */
export function focusFirst<T extends { id: string }>(items: readonly T[], focusId: string | undefined): T[] {
  if (!focusId) return items as T[]
  const i = items.findIndex(s => s.id === focusId)
  if (i <= 0) return items as T[]
  return [items[i], ...items.slice(0, i), ...items.slice(i + 1)]
}
