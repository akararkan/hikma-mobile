/* =========================================================
   In-memory activity adapter — implements ActivityGateway with
   no network. Seeded history across the common activity types,
   newest first.

   Faithful to the server quirks the screens rely on:
   · `page` is NOT applied (activity.md §1) — callers walk back by
     passing the last row's `createdAt` as the INCLUSIVE `to`
     bound and dropping the duplicate anchor row;
   · `types` filters by exact type, `from`/`to` bound createdAt;
   · remove() of an unknown id is a quiet no-op (204);
   · clear(type) resolves `{ deleted }`.
   `stream()` subscribers receive rows pushed through the
   adapter's `record()` test hook.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { timeAgo } from '@/shared/api/adapters.js'
import type { ActivityGateway, ActivityItem, ActivityStreamHandlers, ActivityType } from '../types'

export interface ActivityMockOptions {
  now?: () => number
}

interface Seed {
  type: ActivityType
  label: string
  subtitle: string
  minutesAgo: number
  deepLink: string | null
  text?: string
  thumb?: string
  name?: string
}

const SEEDS: Seed[] = [
  { type: 'POST_REACTION', label: 'You liked a post', subtitle: 'by Aisha Karim', minutesAgo: 4, deepLink: '/posts/p-101', text: 'The ethics of citation in classical scholarship' },
  { type: 'GLOBAL_SEARCH', label: 'You searched for "isnad"', subtitle: '', minutesAgo: 12, deepLink: '/explore?q=isnad' },
  { type: 'REEL_WATCH', label: 'You watched a reel', subtitle: '0:42', minutesAgo: 35, deepLink: '/reels/r-31', text: 'Reading a 12th-century codex' },
  { type: 'POST_COMMENT', label: 'You commented on a post', subtitle: 'by Omar Haddad', minutesAgo: 80, deepLink: '/posts/p-77', text: 'Great find — the watermark settles it.' },
  { type: 'FOLLOWED_USER', label: 'You followed Layla Saleh', subtitle: '', minutesAgo: 190, deepLink: '/u/u-layla', name: 'Layla Saleh' },
  { type: 'HASHTAG_SEARCH', label: 'You searched for #manuscripts', subtitle: '', minutesAgo: 260, deepLink: '/tags/manuscripts' },
  { type: 'QNA_QUESTION_SAVED', label: 'You saved a question', subtitle: 'How should variant readings be cited?', minutesAgo: 400, deepLink: '/qna/q-17' },
  { type: 'RESEARCH_SAVED', label: 'You saved a paper', subtitle: 'Dating methods for undated codices', minutesAgo: 700, deepLink: '/research/r-9' },
  { type: 'PROFILE_VIEW', label: 'You viewed a profile', subtitle: 'Yusuf Tahir', minutesAgo: 1300, deepLink: '/u/u-yusuf', name: 'Yusuf Tahir' },
  { type: 'POST_CREATED', label: 'You published a post', subtitle: '', minutesAgo: 2000, deepLink: '/posts/p-60', text: 'Notes from this week\'s reading circle' },
  { type: 'REEL_WATCH', label: 'You watched a reel', subtitle: '1:05', minutesAgo: 2600, deepLink: '/reels/r-12', text: 'Binding techniques of the Abbasid period' },
  { type: 'STORY_VIEWED', label: 'You viewed a story', subtitle: 'Maryam Nasser', minutesAgo: 3000, deepLink: null },
  { type: 'POST_SAVED', label: 'You saved a post', subtitle: 'by Yusuf Tahir', minutesAgo: 4300, deepLink: '/posts/p-52' },
  { type: 'GLOBAL_SEARCH', label: 'You searched for "ijaza"', subtitle: '', minutesAgo: 5600, deepLink: '/explore?q=ijaza' },
  { type: 'QNA_ANSWER_CREATED', label: 'You answered a question', subtitle: 'What is an ijaza?', minutesAgo: 7200, deepLink: '/qna/q-3' },
]

const fail = (status: number, code: string, message: string): never => {
  throw new ApiError(status, code, message, { errorCode: code, message })
}

export function createActivityMock(opts: ActivityMockOptions = {}): ActivityGateway & { record(partial?: Partial<ActivityItem>): ActivityItem } {
  const now = opts.now ?? Date.now
  let seq = 0
  const dateFmt = (iso: string) => new Date(iso).toISOString().slice(0, 10)

  const build = (s: Seed, createdAt: string): ActivityItem => ({
    id: `act-${++seq}`,
    type: s.type,
    label: s.label,
    subtitle: s.subtitle,
    time: timeAgo(createdAt),
    date: dateFmt(createdAt),
    createdAt,
    deepLink: s.deepLink,
    preview: { thumb: s.thumb ?? null, avatar: null, text: s.text ?? null, name: s.name ?? null },
  })

  const rows: ActivityItem[] = SEEDS.map(s => build(s, new Date(now() - s.minutesAgo * 60_000).toISOString()))
  const subscribers = new Set<ActivityStreamHandlers>()
  const sorted = () => rows.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  return {
    async list({ types, from, to, size = 30 } = {}) {
      if (from && Number.isNaN(Date.parse(from))) fail(400, 'TYPE_MISMATCH', 'from must be an ISO instant.')
      if (to && Number.isNaN(Date.parse(to))) fail(400, 'TYPE_MISMATCH', 'to must be an ISO instant.')
      let out = sorted()
      if (types?.length) out = out.filter(r => !!r.type && types.includes(r.type))
      if (from) out = out.filter(r => Date.parse(r.createdAt) >= Date.parse(from))
      if (to) out = out.filter(r => Date.parse(r.createdAt) <= Date.parse(to))   // inclusive anchor
      return out.slice(0, Math.max(1, size))
    },
    async remove(id) {
      const i = rows.findIndex(r => r.id === id)
      if (i >= 0) rows.splice(i, 1)
    },
    async clear(type) {
      const before = rows.length
      for (let i = rows.length - 1; i >= 0; i--) if (!type || rows[i].type === type) rows.splice(i, 1)
      return { deleted: before - rows.length }
    },
    stream(handlers = {}) {
      subscribers.add(handlers)
      return () => { subscribers.delete(handlers) }
    },
    /** Test hook: add a row and push it to live subscribers. */
    record(partial = {}) {
      const createdAt = new Date(now()).toISOString()
      const row: ActivityItem = { ...build({ type: 'GLOBAL_SEARCH', label: 'Activity', subtitle: '', minutesAgo: 0, deepLink: null }, createdAt), ...partial }
      rows.unshift(row)
      for (const s of [...subscribers]) { try { s.onActivity?.(row) } catch { /* isolate consumers */ } }
      return row
    },
  }
}

export function createMockGateways(opts: ActivityMockOptions = {}): Partial<Gateways> {
  return { activity: createActivityMock(opts) }
}
