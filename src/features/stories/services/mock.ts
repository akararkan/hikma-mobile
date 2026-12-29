/* =========================================================
   Stories — in-memory mock adapters (`stories`, `highlights`,
   `closeCircle`).

   Implement the contracts in ../types over a small seeded set of
   24-hour stories, one poll, highlights and a close-friends list.
   State lives in the closure so every call yields an isolated world.
   Writes really mutate it: views dedupe and never log the author,
   votes move between sides, deleting a story fires the live-stream
   handlers, highlight snapshots survive their source story. Async,
   `ApiError` with the backend's codes. No network, no src/mocks,
   no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { apiError, clone, MOCK_ME_ID, MOCK_NOW, PEOPLE } from '@/features/posts/services/mockWorld'
import type {
  CloseCircleGateway, CloseCircleRow, HighlightEntry, HighlightsGateway, HighlightStoryEntry, PollChoice,
  StoriesGateway, StoryEntry, StoryPollEntity, StoryStreamHandlers, TrayStreamHandlers,
} from '../types'

const MEDIA_HOST = 'https://media.mock.nibras.test'
const AUDIENCES = ['PUBLIC', 'FOLLOWERS_ONLY', 'CLOSE_FRIENDS', 'ONLY_ME']
const MAX_LIFETIME_HOURS = 24

interface PollState { entity: StoryPollEntity; voteA: number; voteB: number; myChoice: PollChoice | null; voters: Record<PollChoice, { voterId: string; at: string }[]> }

const iso = (ms: number) => new Date(ms).toISOString()
const ago = (mins: number) => iso(MOCK_NOW - mins * 60000)

function seedStories(): Map<string, StoryEntry[]> {
  const mk = (authorId: string, id: string, minsAgo: number, type: string, text: string | null, media: boolean, visibility = 'PUBLIC'): StoryEntry => ({
    storyId: id, authorId, createdAt: ago(minsAgo), storyType: type, visibility,
    mediaUrl: media ? `${MEDIA_HOST}/stories/${id}.jpg` : null, thumbnailUrl: media ? `${MEDIA_HOST}/stories/${id}-t.jpg` : null,
    textContent: text, expiresAt: iso(MOCK_NOW - minsAgo * 60000 + 24 * 3600000),
  })
  return new Map<string, StoryEntry[]>([
    ['u-amina', [
      mk('u-amina', 's-amina-2', 12, 'TEXT', 'Office hours moved to 4pm today.', false),
      mk('u-amina', 's-amina-1', 38, 'IMAGE', 'Whiteboard from this morning: the five universal maxims.', true),
    ]],
    ['u-karwan', [mk('u-karwan', 's-karwan-1', 94, 'IMAGE', 'Folio 12 recto, raking light.', true)]],
    ['u-yusuf', [
      mk('u-yusuf', 's-yusuf-2', 180, 'TEXT', 'Which of these chains would you trust?', false),
      mk('u-yusuf', 's-yusuf-1', 400, 'VIDEO', null, true),
    ]],
    ['u-zeynep', [mk('u-zeynep', 's-zeynep-1', 700, 'IMAGE', 'Court register, 1840.', true, 'CLOSE_FRIENDS')]],
  ])
}

export function createStoriesGateways(): { stories: StoriesGateway; highlights: HighlightsGateway; closeCircle: CloseCircleGateway } {
  const me = MOCK_ME_ID
  const byAuthor = seedStories()
  let seq = 100
  let clock = MOCK_NOW
  const nextId = (p: string) => `${p}-${(seq++).toString(36)}`
  const now = () => { clock += 1000; return iso(clock) }

  const views = new Map<string, { viewerId: string; viewedAt: string }[]>([
    ['s-amina-1', ['u-hana', 'u-yusuf', 'u-karwan'].map((v, i) => ({ viewerId: v, viewedAt: ago(30 - i * 8) }))],
  ])
  const polls = new Map<string, PollState>([
    ['s-yusuf-2', {
      entity: { storyId: 's-yusuf-2', pollId: 'poll-1', question: 'Which chain would you trust?', optionA: 'The short one', optionB: 'The well-attested one', authorId: 'u-yusuf', createdAt: ago(178) },
      voteA: 12, voteB: 31, myChoice: null, voters: { A: [], B: [] },
    }],
  ])
  const trayHandlers = new Set<TrayStreamHandlers>()
  const storyHandlers = new Map<string, Set<StoryStreamHandlers>>()

  const find = (storyId: string): StoryEntry | null => {
    for (const list of byAuthor.values()) {
      const s = list.find(x => x.storyId === String(storyId))
      if (s) return s
    }
    return null
  }
  const need = (storyId: string): StoryEntry => {
    const s = find(storyId)
    if (!s) throw apiError(404, 'STORY_NOT_FOUND', 'That story is no longer available.')
    return s
  }
  const needMine = (s: StoryEntry, verb: string) => {
    if (s.authorId !== me) throw apiError(403, 'FORBIDDEN', `Only the author can ${verb} this story.`)
  }
  const pollOf = (pollId: string): PollState => {
    for (const p of polls.values()) if (p.entity.pollId === String(pollId)) return p
    throw apiError(404, 'POLL_NOT_FOUND', 'That poll does not exist.')
  }
  const emitStory = (storyId: string, fn: (h: StoryStreamHandlers) => void) => storyHandlers.get(storyId)?.forEach(fn)
  const expired = (s: StoryEntry) => !!s.expiresAt && Date.parse(s.expiresAt) <= clock

  /* ---- highlights state ---- */
  const highlightRows = new Map<string, HighlightEntry[]>([
    ['u-amina', [
      { authorId: 'u-amina', highlightId: 'h-amina-1', displayOrder: 0, title: 'Maxims', coverUrl: `${MEDIA_HOST}/highlights/h-amina-1.jpg`, createdAt: ago(57600) },
      { authorId: 'u-amina', highlightId: 'h-amina-2', displayOrder: 1, title: 'Teaching', coverUrl: null, createdAt: ago(40000) },
    ]],
    ['u-karwan', [{ authorId: 'u-karwan', highlightId: 'h-karwan-1', displayOrder: 0, title: 'Manuscripts', coverUrl: null, createdAt: ago(30000) }]],
  ])
  const highlightStories = new Map<string, HighlightStoryEntry[]>([
    ['h-amina-1', [
      { highlightId: 'h-amina-1', storyId: 'hs-amina-1a', authorId: 'u-amina', createdAt: ago(57600), storyType: 'IMAGE', mediaUrl: `${MEDIA_HOST}/stories/hs-amina-1a.jpg`, thumbnailUrl: `${MEDIA_HOST}/stories/hs-amina-1a-t.jpg`, textContent: 'Maxim one: matters are judged by their objectives.' },
      { highlightId: 'h-amina-1', storyId: 'hs-amina-1b', authorId: 'u-amina', createdAt: ago(55000), storyType: 'TEXT', mediaUrl: null, thumbnailUrl: null, textContent: 'Maxim two: certainty is not lifted by doubt.' },
    ]],
    ['h-amina-2', []],
    ['h-karwan-1', []],
  ])
  const findHighlight = (id: string) => {
    for (const rows of highlightRows.values()) {
      const h = rows.find(x => x.highlightId === String(id))
      if (h) return h
    }
    throw apiError(404, 'HIGHLIGHT_NOT_FOUND', 'That highlight does not exist.')
  }

  /* ---- close circle state ---- */
  let circle: CloseCircleRow[] = ['u-hana', 'u-karwan', 'u-dilan'].map((f, i) => ({ ownerId: me, friendId: f, addedAt: ago(5000 - i * 700) }))

  const stories: StoriesGateway = {
    async byAuthor(authorId) {
      if (!authorId) throw apiError(400, 'MISSING_PARAMETER', 'authorId is required.')
      return clone((byAuthor.get(String(authorId)) || [])
        .filter(s => !expired(s))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    },
    async create(req) {
      const text = String(req.textContent || '').trim()
      if (req.storyType === 'TEXT' && !text) throw apiError(400, 'VALIDATION_FAILED', 'A text story needs some words.', { details: { field: 'textContent' } })
      const hours = req.lifetimeHours ?? MAX_LIFETIME_HOURS
      if (!(hours >= 1 && hours <= MAX_LIFETIME_HOURS)) throw apiError(400, 'VALIDATION_FAILED', 'Lifetime must be between 1 and 24 hours.', { details: { field: 'lifetimeHours' } })
      if (req.visibility && !AUDIENCES.includes(req.visibility)) throw apiError(400, 'VALIDATION_FAILED', 'Unknown audience.', { details: { field: 'visibility' } })
      const createdAt = now()
      const story: StoryEntry = {
        storyId: nextId('s-new'), authorId: me, createdAt, storyType: req.storyType, visibility: req.visibility || 'PUBLIC',
        mediaUrl: req.mediaUrl ?? null, thumbnailUrl: req.thumbnailUrl ?? null, textContent: text || null,
        expiresAt: iso(Date.parse(createdAt) + hours * 3600000),
      }
      byAuthor.set(me, [story, ...(byAuthor.get(me) || [])])
      return clone(story)
    },
    async createMultipart(formData) {
      const field = (k: string): string | null => {
        const fd: any = formData
        try { return typeof fd?.get === 'function' ? (fd.get(k) == null ? null : String(fd.get(k))) : null } catch { return null }
      }
      const file = (k: string): any => { try { return (formData as any)?.get?.(k) ?? null } catch { return null } }
      const media = file('media')
      return stories.create({
        storyType: (field('storyType') as any) || (media ? 'IMAGE' : 'TEXT'),
        visibility: (field('visibility') as any) || 'PUBLIC',
        textContent: field('textContent') || undefined,
        lifetimeHours: field('lifetimeHours') ? Number(field('lifetimeHours')) : undefined,
        mediaUrl: media?.uri || (media ? `${MEDIA_HOST}/uploads/story` : null),
        thumbnailUrl: file('thumbnail')?.uri || null,
      })
    },
    async remove(storyId) {
      const s = need(storyId)
      needMine(s, 'delete')
      byAuthor.set(s.authorId, (byAuthor.get(s.authorId) || []).filter(x => x !== s))
      views.delete(s.storyId)
      polls.delete(s.storyId)
      trayHandlers.forEach(h => h.onStoryRemoved?.({ authorId: s.authorId, storyId: s.storyId }))
      emitStory(s.storyId, h => h.onRemoved?.({ storyId: s.storyId }))
    },
    /* Playback v2 is a server feature; the mock answers like an older backend so the
       app takes its fallback path (storyCompat treats 404 as "not available"). */
    async tray() { throw apiError(404, 'NOT_FOUND', 'No story tray endpoint.') },
    async playback() { throw apiError(404, 'NOT_FOUND', 'No playback endpoint.') },
    async seen() { throw apiError(404, 'NOT_FOUND', 'No seen endpoint.') },
    async react() { throw apiError(404, 'NOT_FOUND', 'No reaction endpoint.') },
    async unreact() { throw apiError(404, 'NOT_FOUND', 'No reaction endpoint.') },
    async reply() { throw apiError(404, 'NOT_FOUND', 'No reply endpoint.') },
    async muteAuthor() { throw apiError(404, 'NOT_FOUND', 'No mute endpoint.') },
    async unmuteAuthor() { throw apiError(404, 'NOT_FOUND', 'No mute endpoint.') },
    async recordView(storyId) {
      const s = need(storyId)
      if (s.authorId === me) return                               // self-views are never logged
      const rows = views.get(s.storyId) || []
      if (!rows.some(v => v.viewerId === me)) views.set(s.storyId, [{ viewerId: me, viewedAt: now() }, ...rows])
    },
    async viewers(storyId, pageSize = 50) {
      const s = need(storyId)
      needMine(s, 'see the viewers of')
      return clone((views.get(s.storyId) || [])
        .sort((a, b) => b.viewedAt.localeCompare(a.viewedAt))
        .slice(0, pageSize)
        .map(v => ({ storyId: s.storyId, viewerId: v.viewerId, viewedAt: v.viewedAt })))
    },

    async getPoll(storyId) {
      need(storyId)
      const p = polls.get(String(storyId))
      if (!p) throw apiError(404, 'POLL_NOT_FOUND', 'No poll on this story.')   // expected on every pollless story
      return clone(p.entity)
    },
    async attachPoll(storyId, req) {
      const s = need(storyId)
      needMine(s, 'add a poll to')
      if (polls.has(s.storyId)) throw apiError(409, 'RESOURCE_CONFLICT', 'This story already has a poll.')
      for (const k of ['question', 'optionA', 'optionB'] as const) {
        if (!String(req?.[k] ?? '').trim()) throw apiError(400, 'VALIDATION_FAILED', 'Add a question and two options.', { details: { field: k } })
      }
      const entity: StoryPollEntity = {
        storyId: s.storyId, pollId: nextId('poll'), question: req.question.trim(), optionA: req.optionA.trim(),
        optionB: req.optionB.trim(), authorId: me, createdAt: now(),
      }
      polls.set(s.storyId, { entity, voteA: 0, voteB: 0, myChoice: null, voters: { A: [], B: [] } })
      return clone(entity)
    },
    async vote(pollId, choice) {
      const c = String(choice || '').toUpperCase() as PollChoice
      if (c !== 'A' && c !== 'B') throw apiError(400, 'ILLEGAL_ARGUMENT', 'Choice must be A or B')
      const p = pollOf(pollId)
      if (p.myChoice && p.myChoice !== c) {
        // switching sides: take the vote off the old counter and the old voter row
        if (p.myChoice === 'A') p.voteA = Math.max(0, p.voteA - 1); else p.voteB = Math.max(0, p.voteB - 1)
        p.voters[p.myChoice] = p.voters[p.myChoice].filter(v => v.voterId !== me)
      }
      if (p.myChoice !== c) {
        if (c === 'A') p.voteA += 1; else p.voteB += 1
        p.voters[c] = [{ voterId: me, at: now() }, ...p.voters[c]]
        p.myChoice = c
        emitStory(p.entity.storyId, h => h.onPollVoted?.({ pollVoteACount: p.voteA, pollVoteBCount: p.voteB, pollChoice: c }))
        trayHandlers.forEach(h => h.onPollVote?.({ pollId: p.entity.pollId, voteA: p.voteA, voteB: p.voteB, voteTotal: p.voteA + p.voteB }))
      }
      return { choice: c, voteA: p.voteA, voteB: p.voteB }
    },
    async myVote(pollId) {
      const p = pollOf(pollId)
      return { pollId: p.entity.pollId, voterId: me, choice: p.myChoice, votedAt: p.myChoice ? p.voters[p.myChoice].find(v => v.voterId === me)?.at ?? null : null }
    },
    async results(pollId) {
      const p = pollOf(pollId)
      return { choice: null, voteA: p.voteA, voteB: p.voteB }
    },
    async voters(pollId, choice, pageSize = 50) {
      const p = pollOf(pollId)
      if (p.entity.authorId !== me) throw apiError(403, 'FORBIDDEN', 'Only the author can see who voted.')
      const c = String(choice).toUpperCase() as PollChoice
      return (p.voters[c] || []).slice(0, pageSize).map(v => ({ pollId: p.entity.pollId, choice: c, voterId: v.voterId, votedAt: v.at }))
    },

    trayStream(handlers = {}) {
      trayHandlers.add(handlers)
      const t = setTimeout(() => handlers.onConnected?.({ eventType: 'CONNECTED' }), 0)
      return () => { clearTimeout(t); trayHandlers.delete(handlers) }
    },
    storyStream(storyId, handlers = {}) {
      const set = storyHandlers.get(storyId) || new Set<StoryStreamHandlers>()
      set.add(handlers)
      storyHandlers.set(storyId, set)
      const t = setTimeout(() => handlers.onConnected?.({ eventType: 'CONNECTED' }), 0)
      return () => { clearTimeout(t); set.delete(handlers) }
    },
  }

  const highlights: HighlightsGateway = {
    async byAuthor(authorId) {
      if (!authorId) throw apiError(400, 'MISSING_PARAMETER', 'authorId is required.')
      return clone([...(highlightRows.get(String(authorId)) || [])].sort((a, b) => a.displayOrder - b.displayOrder))
    },
    async create(req) {
      const title = String(req.title || '').trim()
      if (!title) throw apiError(400, 'VALIDATION_FAILED', 'Give the highlight a name.', { details: { field: 'title' } })
      const rows = highlightRows.get(me) || []
      const h: HighlightEntry = {
        authorId: me, highlightId: nextId('h-new'), displayOrder: req.displayOrder ?? rows.length, title,
        coverUrl: req.coverUrl ?? null, createdAt: now(),
      }
      highlightRows.set(me, [...rows, h])
      highlightStories.set(h.highlightId, [])
      return clone(h)
    },
    async stories(highlightId) {
      findHighlight(highlightId)
      return clone([...(highlightStories.get(highlightId) || [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    },
    async addStory(highlightId, storyId) {
      const h = findHighlight(highlightId)
      if (h.authorId !== me) throw apiError(403, 'FORBIDDEN', 'That is not your highlight.')
      const src = find(storyId)
      if (!src || src.authorId !== me) throw apiError(404, 'STORY_NOT_FOUND', 'That story is unknown or already expired.')
      const list = highlightStories.get(highlightId) || []
      const existing = list.find(s => s.storyId === src.storyId)
      if (existing) return clone(existing)
      // The snapshot is denormalised: it outlives the source story.
      const snap: HighlightStoryEntry = {
        highlightId, storyId: src.storyId, authorId: me, createdAt: now(), storyType: src.storyType,
        mediaUrl: src.mediaUrl ?? null, thumbnailUrl: src.thumbnailUrl ?? null, textContent: src.textContent ?? null,
      }
      highlightStories.set(highlightId, [...list, snap])
      return clone(snap)
    },
    async removeStory(highlightId, storyId) {
      const h = findHighlight(highlightId)
      if (h.authorId !== me) throw apiError(403, 'FORBIDDEN', 'That is not your highlight.')
      highlightStories.set(highlightId, (highlightStories.get(highlightId) || []).filter(s => s.storyId !== String(storyId)))
    },
    async reorder(order) {
      const rows = highlightRows.get(me) || []
      const ranked = order.map(id => rows.find(h => h.highlightId === String(id))).filter((h): h is HighlightEntry => !!h)
      const next = [...ranked, ...rows.filter(h => !ranked.includes(h))]
      next.forEach((h, i) => { h.displayOrder = i })
      highlightRows.set(me, next)
      return clone(next)
    },
  }

  const closeCircle: CloseCircleGateway = {
    async list() { return clone(circle) },
    async add(friendId) {
      if (!friendId) throw apiError(400, 'MISSING_PARAMETER', 'friendId is required.')
      if (friendId === me) throw apiError(400, 'VALIDATION_FAILED', 'You cannot add yourself.')
      if (!PEOPLE.some(p => p.id === friendId)) throw apiError(404, 'USER_NOT_FOUND', 'That account could not be found.')
      if (!circle.some(r => r.friendId === friendId)) circle = [...circle, { ownerId: me, friendId, addedAt: now() }]
    },
    async remove(friendId) { circle = circle.filter(r => r.friendId !== friendId) },
    async isMember(candidateId) { return circle.some(r => r.friendId === candidateId) },
  }

  return { stories, highlights, closeCircle }
}

export function createMockGateways(): Partial<Gateways> {
  return createStoriesGateways()
}
