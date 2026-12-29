/* =========================================================
   In-memory research adapter (previews + tests).

   Implements ResearchGateway against a seeded, deterministic
   store of WIRE DTOs, mapped with the real adapters on the way
   out — so list methods return view cards while get/publish/
   save/… answer with the raw ResearchResponse, exactly like the
   HTTP driver. The lifecycle is enforced (DRAFT -> PUBLISHED ->
   ARCHIVED/RETRACTED); a publish whose text contains the marker
   word `holdme` answers 200 with the paper still DRAFT (a
   moderation hold) and `blockme` is refused CONTENT_REJECTED.
   No network, no React, no src/mocks.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { researchFrom, sourceFrom } from '@/shared/api/adapters.js'
import { nibrasCode } from '@/features/research/lib/nibrasCode.js'
import type { ResearchCard, ResearchGateway } from '../types'

const ME = { id: 'u-mock-me', username: 'mock.me', fullName: 'Mock Me' }
const BASE = Date.parse('2026-06-01T12:00:00.000Z')
const iso = (offsetMin: number) => new Date(BASE + offsetMin * 60_000).toISOString()

type Dto = Record<string, any>

interface Store {
  clock: number
  seq: number
  research: Dto[]
  comments: Dto[]
  saved: Map<string, string>
  reacted: Set<string>
  likedComments: Set<string>
}

function seedStore(): Store {
  const paper = (id: string, n: number, owner: Dto, title: string, abstractText: string, extra: Dto = {}): Dto => ({
    id, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    ircId: nibrasCode(100 + n),
    researcherId: owner.id, researcherUsername: owner.username, researcherFullName: owner.fullName, researcherRole: 'SCHOLAR',
    title, abstractText, description: `${abstractText} Extended description.`, bodyFormat: 'PLAIN', visibility: 'PUBLIC',
    keywords: 'usul, method', tags: ['usul'], citation: `${owner.fullName} (2026). ${title}.`,
    status: 'PUBLISHED', viewCount: 120 * n, downloadCount: 14 * n, reactionCount: 9 * n, commentCount: 0, saveCount: 3 * n,
    citationCount: n, shareCount: n, currentUserReacted: false, currentUserSaved: false,
    commentsEnabled: true, downloadsEnabled: true,
    publishedAt: iso(-1000 * n), createdAt: iso(-1100 * n), shareUrl: null,
    mediaFiles: [], contributors: [], sources: [], ...extra,
  })
  const amina = { id: 'u-amina', username: 'amina.tahir', fullName: 'Amina Tahir' }
  const yusuf = { id: 'u-yusuf', username: 'yusuf.mubarak', fullName: 'Yusuf al-Mubarak' }
  return {
    clock: 0, seq: 100,
    research: [
      paper('r-1', 1, amina, 'Maqasid reasoning in fatwa councils', 'A coding study of how fatwa councils invoke objectives in 41 collective resolutions.', {
        tags: ['maqasid', 'fatwa'], sources: [{ id: 'rs-1', researchId: 'r-1', sourceType: 'MANUAL', title: 'Collective Resolution 14/2019', displayOrder: 0 }],
        contributors: [{ id: 'c-1', userId: yusuf.id, fullName: yusuf.fullName, username: yusuf.username, role: 'CO_AUTHOR', displayOrder: 0, contributionNote: 'Coding sheet' }],
        mediaFiles: [{ id: 'm-1', mediaType: 'DOCUMENT', originalFileName: 'paper.pdf', mimeType: 'application/pdf', fileSize: 1842330, displayOrder: 0, caption: 'Full paper' }],
      }),
      paper('r-2', 2, yusuf, 'Isnad transmission across Anatolian madrasas', 'A survey of chains between 1490 and 1560 with a revised table.', { tags: ['isnad', 'manuscripts'] }),
      paper('r-3', 3, ME, 'Draft: marginalia as argument', 'Working notes on glossators who disagree with their copy.', {
        status: 'DRAFT', publishedAt: null, tags: ['manuscripts'], viewCount: 0, downloadCount: 0, reactionCount: 0, saveCount: 0, citationCount: 0, shareCount: 0,
      }),
    ],
    comments: [
      { id: 'rc-1', researchId: 'r-1', userId: yusuf.id, userFullName: yusuf.fullName, userUsername: yusuf.username, content: 'Will you publish the coding sheet?', parentId: null, likeCount: 2, myReaction: null, isEdited: false, isHidden: false, createdAt: iso(-900) },
    ],
    saved: new Map(),
    reacted: new Set(),
    likedComments: new Set(),
  }
}

export function createResearchMock(): ResearchGateway {
  const st = seedStore()
  const now = () => iso(++st.clock)
  const nextId = (p: string) => `${p}-${++st.seq}`
  const delay = <T>(v: T): Promise<T> => Promise.resolve(v)

  const notFound = () => new ApiError(404, 'RESEARCH_NOT_FOUND', 'That paper no longer exists.', null)
  const forbidden = () => new ApiError(403, 'ACCESS_FORBIDDEN', 'You do not have permission to do that.', null)
  const find = (id: string | undefined) => {
    const row = st.research.find(r => r.id === id)
    if (!row) throw notFound()
    return row
  }
  const own = (row: Dto) => { if (row.researcherId !== ME.id) throw forbidden() }

  const dto = (row: Dto): Dto => ({
    ...row,
    currentUserReacted: st.reacted.has(row.id),
    currentUserSaved: st.saved.has(row.id),
    commentCount: st.comments.filter(c => c.researchId === row.id).length,
    tags: [...(row.tags || [])],
  })
  /* The JS adapter infers `kind` as a plain string; the contract pins the literal. */
  const card = (row: Dto) => researchFrom(dto(row)) as ResearchCard
  const savedCard = (row: Dto) => ({ ...researchFrom(dto(row)), savedAt: iso(0) }) as ResearchCard
  const page = <T>(rows: T[], p = 0, size = 20) => rows.slice(p * size, p * size + size)
  const published = () => st.research.filter(r => r.status === 'PUBLISHED' && r.visibility !== 'PRIVATE')
  const newest = (rows: Dto[], field = 'publishedAt') => [...rows].sort((a, b) => String(b[field] || b.createdAt).localeCompare(String(a[field] || a.createdAt)))

  /* The publish gate: checklist, then the (fake) classifier. */
  const publishRow = (row: Dto) => {
    if (row.status === 'PUBLISHED') throw new ApiError(409, 'ALREADY_PUBLISHED', 'This paper is already published.', null)
    if (!String(row.title || '').trim() || !String(row.abstractText || '').trim()) {
      throw new ApiError(400, 'VALIDATION_FAILED', 'A title and an abstract are required to publish.', {
        fieldErrors: [{ field: !row.title ? 'title' : 'abstractText', message: 'Required to publish.' }],
      })
    }
    const text = `${row.title}\n${row.abstractText}\n${row.description || ''}`
    if (/\bblockme\b/i.test(text)) throw new ApiError(400, 'CONTENT_REJECTED', 'This content cannot be published.', null)
    if (/\bholdme\b/i.test(text)) return row            // held: 200, still DRAFT
    row.status = 'PUBLISHED'
    row.publishedAt = now()
    return row
  }
  const transition = (id: string, from: string[], to: string, code = 'INVALID_STATE') => {
    const row = find(id); own(row)
    if (!from.includes(row.status)) throw new ApiError(409, code, `A ${row.status.toLowerCase()} paper cannot move to ${to.toLowerCase()}.`, null)
    row.status = to
    return dto(row)
  }

  const parseData = (form: any): Dto => {
    try { return JSON.parse(typeof form?.get === 'function' ? String(form.get('data') || '{}') : '{}') } catch { return {} }
  }

  const topComments = (id: string) => st.comments.filter(c => c.researchId === id && !c.parentId)
  const commentDto = (c: Dto): Dto => ({
    ...c, myReaction: st.likedComments.has(c.id) ? 'LIKE' : null,
    replies: st.comments.filter(r => r.parentId === c.id).map(r => ({ ...r, myReaction: st.likedComments.has(r.id) ? 'LIKE' : null, replies: [] })),
  })
  const findComment = (id: string, cid: string) => {
    find(id)
    const c = st.comments.find(x => x.id === cid && x.researchId === id)
    if (!c) throw new ApiError(404, 'COMMENT_NOT_FOUND', 'That comment no longer exists.', null)
    return c
  }

  return {
    /* ---- read / feeds ---- */
    async feed({ page: p = 0, size = 20 } = {}) { return delay(page(newest(published()), p, size).map(card)) },
    async following({ page: p = 0, size = 20 } = {}) { return delay(page(newest(published().filter(r => r.researcherId !== ME.id)), p, size).map(card)) },
    async byResearcher(researcherId, { page: p = 0, size = 20 } = {}) {
      return delay(page(newest(published().filter(r => r.researcherId === researcherId)), p, size).map(card))
    },
    async get(id) { const row = find(id); row.viewCount += 0; return delay(dto(row)) },
    async bySlug(slug) {
      const row = st.research.find(r => r.slug === slug)
      if (!row) throw notFound()
      return delay(dto(row))
    },
    async byShareToken(token) {
      const row = st.research.find(r => `tok-${r.id}` === token)
      if (!row) throw notFound()
      return delay(dto(row))
    },

    /* ---- search / tags ---- */
    async byTags(tags, { page: p = 0, size = 20 } = {}) {
      const wanted = (Array.isArray(tags) ? tags : String(tags).split(',')).map(t => t.trim().toLowerCase()).filter(Boolean)
      return delay(page(newest(published().filter(r => wanted.some(w => r.tags.includes(w)))), p, size).map(card))
    },
    async trendingTags(limit = 20) {
      const counts = new Map<string, number>()
      for (const r of published()) for (const t of r.tags) counts.set(t, (counts.get(t) || 0) + 1)
      return delay([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t))
    },

    /* ---- lifecycle ---- */
    async create(form) {
      const data = parseData(form)
      if (!String(data.title || '').trim()) {
        throw new ApiError(400, 'VALIDATION_FAILED', 'A title is required.', { fieldErrors: [{ field: 'title', message: 'A title is required.' }] })
      }
      if (st.research.some(r => r.researcherId === ME.id && r.title.toLowerCase() === data.title.trim().toLowerCase())) {
        throw new ApiError(409, 'RESEARCH_DUPLICATE', 'You already have a paper with this title.', null)
      }
      const id = nextId('r')
      const row: Dto = {
        id, slug: String(data.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), ircId: nibrasCode(st.seq),
        researcherId: ME.id, researcherUsername: ME.username, researcherFullName: ME.fullName, researcherRole: 'SCHOLAR',
        title: data.title.trim(), abstractText: data.abstractText || '', description: data.description || '',
        bodyFormat: data.bodyFormat || 'PLAIN', visibility: data.visibility || 'PUBLIC', keywords: data.keywords || '',
        tags: data.tags || [], citation: data.citation || '', status: 'DRAFT', publishedAt: null, createdAt: now(),
        scheduledPublishAt: data.scheduledPublishAt || null,
        commentsEnabled: data.commentsEnabled !== false, downloadsEnabled: data.downloadsEnabled !== false,
        viewCount: 0, downloadCount: 0, reactionCount: 0, commentCount: 0, saveCount: 0, citationCount: 0, shareCount: 0,
        mediaFiles: [], contributors: [], sources: [],
      }
      st.research.unshift(row)
      return delay(dto(row))
    },
    async update(id, req) {
      const row = find(id); own(row)
      Object.assign(row, req)
      return delay(dto(row))
    },
    async publish(id) { const row = find(id); own(row); return delay(dto(publishRow(row))) },
    async unpublish(id) { return delay(transition(id, ['PUBLISHED'], 'DRAFT')) },
    async archive(id) { return delay(transition(id, ['PUBLISHED', 'DRAFT'], 'ARCHIVED')) },
    async retract(id) { return delay(transition(id, ['PUBLISHED'], 'RETRACTED')) },
    async unretract(id) {
      const row = find(id); own(row)
      if (row.status !== 'RETRACTED') throw new ApiError(409, 'INVALID_STATE', 'Only a retracted paper can be republished.', null)
      row.status = 'DRAFT'
      return delay(dto(publishRow(row)))
    },
    async remove(id) {
      const row = find(id); own(row)
      st.research.splice(st.research.indexOf(row), 1)
      st.comments = st.comments.filter(c => c.researchId !== id)
      return delay(null)
    },

    /* ---- media / cover / promo ---- */
    async uploadVideoPromo(id) { const row = find(id); own(row); row.videoPromoUrl = `mock://promo/${id}.mp4`; return delay(dto(row)) },
    async removeVideoPromo(id) { const row = find(id); own(row); row.videoPromoUrl = null; return delay(dto(row)) },
    async uploadCover(id) { const row = find(id); own(row); row.coverImageUrl = `mock://cover/${id}.jpg`; return delay(dto(row)) },
    async removeCover(id) { const row = find(id); own(row); row.coverImageUrl = null; return delay(dto(row)) },
    async addMedia(id, _form, query = {}) {
      const row = find(id); own(row)
      row.mediaFiles = [...row.mediaFiles, {
        id: nextId('m'), mediaType: 'DOCUMENT', originalFileName: 'upload.pdf', mimeType: 'application/pdf', fileSize: 1024,
        caption: query.caption || '', displayOrder: row.mediaFiles.length,
      }]
      return delay(dto(row))
    },
    async editMedia(id, mediaId, req) {
      const row = find(id); own(row)
      const m = row.mediaFiles.find((x: Dto) => x.id === mediaId)
      if (!m) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'That file no longer exists.', null)
      Object.assign(m, req)
      return delay(dto(row))
    },
    async deleteMedia(id, mediaId) {
      const row = find(id); own(row)
      row.mediaFiles = row.mediaFiles.filter((x: Dto) => x.id !== mediaId)
      return delay(null)
    },

    /* ---- sources / contributors ---- */
    async sources(id) { return delay((find(id).sources as Dto[]).map(sourceFrom)) },
    async editSource(id, sourceId, req) {
      const row = find(id); own(row)
      const s = row.sources.find((x: Dto) => x.id === sourceId)
      if (!s) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'That source no longer exists.', null)
      Object.assign(s, req)
      return delay(s)
    },
    async uploadSourceFile(id, sourceId) {
      const row = find(id); own(row)
      const s = row.sources.find((x: Dto) => x.id === sourceId)
      if (!s) throw new ApiError(404, 'SOURCE_NOT_FOUND', 'That source no longer exists.', null)
      Object.assign(s, { originalFileName: 'source.pdf', mimeType: 'application/pdf' })
      return delay(s)
    },
    async contributors(id) { return delay([...find(id).contributors].map(c => ({ ...c }))) },
    async addContributor(id, req) {
      const row = find(id); own(row)
      if (req.userId === ME.id) throw new ApiError(400, 'CONTRIBUTOR_IS_OWNER', 'You are already the author.', null)
      if (row.contributors.some((c: Dto) => c.userId === req.userId)) throw new ApiError(409, 'DUPLICATE_CONTRIBUTOR', 'That person is already a contributor.', null)
      const c = { id: nextId('c'), userId: req.userId, fullName: req.username || 'Contributor', username: req.username || 'contributor', role: req.role || 'CONTRIBUTOR', displayOrder: row.contributors.length, contributionNote: req.contributionNote ?? null, addedAt: now() }
      row.contributors.push(c)
      return delay(c)
    },
    async replaceContributors(id, list) {
      const row = find(id); own(row)
      row.contributors = list.map((c, i) => ({ id: nextId('c'), userId: c.userId, fullName: c.username || 'Contributor', username: c.username || 'contributor', role: c.role || 'CONTRIBUTOR', displayOrder: i, contributionNote: c.contributionNote ?? null, addedAt: now() }))
      return delay(row.contributors)
    },
    async editContributor(id, cid, req) {
      const row = find(id); own(row)
      const c = row.contributors.find((x: Dto) => x.id === cid)
      if (!c) throw new ApiError(404, 'CONTRIBUTOR_NOT_FOUND', 'That contributor no longer exists.', null)
      Object.assign(c, req)
      return delay(c)
    },
    async deleteContributor(id, cid) {
      const row = find(id); own(row)
      row.contributors = row.contributors.filter((x: Dto) => x.id !== cid)
      return delay(null)
    },

    /* ---- dashboard ---- */
    async myDrafts({ page: p = 0, size = 20 } = {}) {
      return delay(page(newest(st.research.filter(r => r.researcherId === ME.id && r.status === 'DRAFT'), 'createdAt'), p, size).map(card))
    },
    async myAll({ page: p = 0, size = 20 } = {}) {
      return delay(page(newest(st.research.filter(r => r.researcherId === ME.id), 'createdAt'), p, size).map(card))
    },

    /* ---- reactions ---- */
    async react(id) { const row = find(id); if (!st.reacted.has(id)) { st.reacted.add(id); row.reactionCount += 1 } return delay(dto(row)) },
    async unreact(id) { const row = find(id); if (st.reacted.delete(id)) row.reactionCount = Math.max(0, row.reactionCount - 1); return delay(dto(row)) },
    async reactionBreakdown(id) { return delay({ LIKE: find(id).reactionCount }) },

    /* ---- save / bookmark ---- */
    async save(id, collection = 'Default') {
      const row = find(id)
      if (!st.saved.has(id)) row.saveCount += 1
      st.saved.set(id, collection)
      return delay(dto(row))
    },
    async unsave(id) {
      const row = find(id)
      if (st.saved.delete(id)) row.saveCount = Math.max(0, row.saveCount - 1)
      return delay(dto(row))
    },
    async mySaved({ page: p = 0, size = 20 } = {}) { return delay(page(st.research.filter(r => st.saved.has(r.id)), p, size).map(savedCard)) },
    async mySavedCollection(name, { page: p = 0, size = 20 } = {}) {
      return delay(page(st.research.filter(r => st.saved.get(r.id) === name), p, size).map(savedCard))
    },
    async savedCollections() { return delay([...new Set(st.saved.values())].sort()) },
    async renameCollection(oldName, newName) {
      if (!String(newName || '').trim()) throw new ApiError(400, 'VALIDATION_FAILED', 'A collection needs a name.', { fieldErrors: [{ field: 'newName', message: 'A collection needs a name.' }] })
      for (const [k, v] of st.saved) if (v === oldName) st.saved.set(k, newName)
      return delay(null)
    },

    /* ---- comments ---- */
    async comments(id, { page: p = 0, size = 20 } = {}) {
      find(id)
      const all = topComments(id)
      const totalPages = Math.max(1, Math.ceil(all.length / size))
      return delay({ content: page(all, p, size).map(commentDto), totalElements: all.length, totalPages, number: p, size, last: p + 1 >= totalPages })
    },
    async addComment(id, content, parentId = null) {
      const row = find(id)
      if (!row.commentsEnabled) throw new ApiError(403, 'COMMENTS_DISABLED', 'Comments are turned off for this paper.', null)
      if (!String(content || '').trim()) throw new ApiError(400, 'VALIDATION_FAILED', 'A comment cannot be empty.', { fieldErrors: [{ field: 'content', message: 'A comment cannot be empty.' }] })
      if (parentId) findComment(id, parentId)
      const c: Dto = { id: nextId('rc'), researchId: id, userId: ME.id, userFullName: ME.fullName, userUsername: ME.username, content: String(content).trim(), parentId, likeCount: 0, myReaction: null, isEdited: false, isHidden: false, createdAt: now() }
      st.comments.push(c)
      return delay(commentDto(c))
    },
    async addCommentUpload(id) { return this.addComment(id, 'Attachment') },
    async editComment(id, cid, content) {
      const c = findComment(id, cid)
      if (c.userId !== ME.id) throw forbidden()
      Object.assign(c, { content, isEdited: true })
      return delay(commentDto(c))
    },
    async deleteComment(id, cid) {
      const c = findComment(id, cid)
      if (c.userId !== ME.id && find(id).researcherId !== ME.id) throw forbidden()
      st.comments = st.comments.filter(x => x.id !== cid && x.parentId !== cid)
      return delay(null)
    },
    async hideComment(id, cid) { const c = findComment(id, cid); own(find(id)); c.isHidden = true; return delay(commentDto(c)) },
    async unhideComment(id, cid) { const c = findComment(id, cid); own(find(id)); c.isHidden = false; return delay(commentDto(c)) },
    async reactComment(id, cid) { const c = findComment(id, cid); if (!st.likedComments.has(cid)) { st.likedComments.add(cid); c.likeCount += 1 } return delay(commentDto(c)) },
    async unreactComment(id, cid) { const c = findComment(id, cid); if (st.likedComments.delete(cid)) c.likeCount = Math.max(0, c.likeCount - 1); return delay(commentDto(c)) },

    /* ---- views / downloads / share / cite ---- */
    async recordView(id) { find(id).viewCount += 1; return delay(null) },
    async download(id, mediaId) {
      const row = find(id)
      if (row.status !== 'PUBLISHED') throw new ApiError(409, 'NOT_PUBLISHED', 'Only published papers can be downloaded.', null)
      /* No paper restricts its files (owner, 2026-12-27) — mirrors the server's recordDownload. */
      row.downloadCount += 1
      return delay({ url: `https://files.nibras.example/${id}/${mediaId ?? 'paper'}`, downloadCount: row.downloadCount })
    },
    async shareLink(id) {
      const row = find(id)
      return delay({ shortUrl: `https://nibras.example/r/${id}`, canonicalUrl: `https://nibras.example/research/${row.slug}`, token: `tok-${id}`, shareCount: row.shareCount })
    },
    async recordShare(id) { const row = find(id); row.shareCount += 1; return delay({ shareCount: row.shareCount }) },
    async cite(id) { const row = find(id); row.citationCount += 1; return delay({ citation: row.citation, citationCount: row.citationCount }) },
  }
}

export function createMockGateways(): Partial<Gateways> {
  return { research: createResearchMock() }
}
