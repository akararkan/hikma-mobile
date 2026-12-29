/* =========================================================
   In-memory Q&A adapter (previews + tests).

   Implements QnaGateway against a seeded, deterministic store.
   No network, no React, no src/mocks. It stores WIRE DTOs and
   maps them with the real adapters on the way out, so the
   shapes the screens see — and the methods that deliberately
   hand back RAW DTOs (edit, react, save …) — match the
   HTTP driver exactly. Mutations change the store; error paths
   throw ApiError with the codes the screens branch on.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { answerFrom, attachmentFrom, questionFrom, sourceFrom } from '@/shared/api/adapters.js'
import type { QnaGateway } from '../types'

const ME = { id: 'u-mock-me', username: 'mock.me', fullName: 'Mock Me' }
const BASE = Date.parse('2026-06-01T12:00:00.000Z')

type Dto = Record<string, any>

interface Store {
  clock: number
  seq: number
  questions: Dto[]
  answers: Dto[]
  attachments: Dto[]
  sources: Dto[]
  /** questionId -> collection name */
  saved: Map<string, string>
  /** `${answerId}` the current user liked */
  liked: Set<string>
}

const iso = (offsetMin: number) => new Date(BASE + offsetMin * 60_000).toISOString()

function seedStore(): Store {
  const q = (id: string, authorId: string, username: string, full: string, title: string, body: string, mins: number, extra: Dto = {}): Dto => ({
    id, authorId, authorUsername: username, authorFullName: full, title, body,
    status: 'OPEN', answerCount: 0, viewCount: 20 + mins, saveCount: 0, isSaved: false,
    answersLocked: false, maxAnswers: null, acceptsNewAnswers: true,
    tags: [], keywords: '', createdAt: iso(-mins), updatedAt: iso(-mins), ...extra,
  })
  const a = (id: string, questionId: string, authorId: string, username: string, full: string, body: string, mins: number, extra: Dto = {}): Dto => ({
    id, questionId, authorId, authorUsername: username, authorFullName: full, body,
    reactionCount: 0, myReaction: null, parentAnswerId: null, replyCount: 0,
    edited: false, deleted: false, createdAt: iso(-mins), updatedAt: iso(-mins),
    attachments: [], sources: [], ...extra,
  })
  return {
    clock: 0, seq: 100,
    questions: [
      q('q-1', 'u-amina', 'amina.tahir', 'Amina Tahir', 'When a clear text exists, can maslaha still narrow how it is applied?',
        'A committee is reading a ruling narrowly on public-interest grounds. Is that narrowing the text or its ratio?', 600,
        { tags: ['usul', 'maslaha'], keywords: 'maslaha, nass', answerCount: 2, status: 'ANSWERED' }),
      q('q-2', ME.id, ME.username, ME.fullName, 'How do I read a mursal hadith chain in a printed edition?',
        'The editor marks the break but I cannot tell which transmitter is missing.', 240, { tags: ['hadith'], viewCount: 61 }),
      q('q-3', 'u-karwan', 'karwan.s', 'Karwan Saeed', 'Which edition of the commentary should a seminar adopt?',
        'We are choosing between the Cairo print and the Istanbul reprint.', 90, { tags: ['manuscripts'], answersLocked: true, acceptsNewAnswers: false }),
    ],
    answers: [
      a('a-1', 'q-1', 'u-yusuf', 'yusuf.mubarak', 'Yusuf al-Mubarak', 'The distinction that settles most of these files is between narrowing the illa and narrowing the nass.', 500,
        { reactionCount: 4, replyCount: 1 }),
      a('a-2', 'q-1', 'u-zeynep', 'zeynep.k', 'Zeynep Kaya', 'I would add that the committee should record its reasoning in the minutes.', 420),
      a('a-3', 'q-1', ME.id, ME.username, ME.fullName, 'Agreed — a fixed checklist works well.', 380, { parentAnswerId: 'a-1', replyToAnswerId: 'a-1' }),
    ],
    attachments: [],
    sources: [
      { id: 's-1', answerId: 'a-1', sourceType: 'MANUAL', title: 'al-Muwafaqat, vol. 2', citationText: 'al-Shatibi, al-Muwafaqat fi usul al-shari\'a', displayOrder: 0, createdAt: iso(-495) },
    ],
    saved: new Map(),
    liked: new Set(),
  }
}

export function createQnaMock(): QnaGateway {
  const st = seedStore()
  const now = () => iso(++st.clock)
  const nextId = (p: string) => `${p}-${++st.seq}`
  const delay = <T>(v: T): Promise<T> => Promise.resolve(v)

  const notFound = (what: 'question' | 'answer' | 'attachment' | 'source') =>
    new ApiError(404, `${what.toUpperCase()}_NOT_FOUND`, `That ${what} no longer exists.`, null)
  const forbidden = () => new ApiError(403, 'ACCESS_FORBIDDEN', 'You do not have permission to do that.', null)
  const validation = (field: string, message: string) =>
    new ApiError(400, 'VALIDATION_FAILED', message, { fieldErrors: [{ field, message }] })

  const findQ = (id: string) => {
    const row = st.questions.find(x => x.id === id)
    if (!row) throw notFound('question')
    return row
  }
  const findA = (qid: string, aid: string) => {
    findQ(qid)
    const row = st.answers.find(x => x.id === aid && x.questionId === qid && !x.deleted)
    if (!row) throw notFound('answer')
    return row
  }
  const mineQ = (row: Dto) => { if (row.authorId !== ME.id) throw forbidden() }

  const qDto = (row: Dto): Dto => ({ ...row, isSaved: st.saved.has(row.id), tags: [...(row.tags || [])] })
  const aDto = (row: Dto): Dto => ({
    ...row,
    myReaction: st.liked.has(row.id) ? 'LIKE' : null,
    attachments: st.attachments.filter(x => x.answerId === row.id),
    sources: st.sources.filter(x => x.answerId === row.id),
  })
  const page = <T>(rows: T[], p = 0, size = 20) => rows.slice(p * size, p * size + size)
  const newestFirst = (rows: Dto[]) => [...rows].sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))

  const recount = (qid: string) => {
    const row = findQ(qid)
    const top = st.answers.filter(x => x.questionId === qid && !x.parentAnswerId && !x.deleted)
    row.answerCount = top.length
    row.status = top.length ? 'ANSWERED' : 'OPEN'
    const capped = row.maxAnswers != null && top.length >= row.maxAnswers
    row.acceptsNewAnswers = !row.answersLocked && !capped
  }

  const guardAnswering = (row: Dto) => {
    if (row.answersLocked) throw new ApiError(409, 'ANSWERS_LOCKED', 'The author has locked answers on this question.', null)
    if (row.status === 'CLOSED' || row.status === 'ARCHIVED') throw new ApiError(409, 'QUESTION_CLOSED', 'This question is closed.', null)
    if (row.maxAnswers != null && row.answerCount >= row.maxAnswers) {
      throw new ApiError(409, 'ANSWER_LIMIT_REACHED', 'This question has reached its answer limit.', null)
    }
  }

  const addAnswer = (qid: string, req: Dto, parentId: string | null): Dto => {
    const q = findQ(qid)
    if (!String(req?.body || '').trim()) throw validation('body', 'Answer text is required.')
    if (parentId) findA(qid, parentId)
    else guardAnswering(q)
    const row: Dto = {
      id: nextId('a'), questionId: qid, authorId: ME.id, authorUsername: ME.username, authorFullName: ME.fullName,
      body: String(req.body).trim(), reactionCount: 0, myReaction: null,
      parentAnswerId: parentId, replyToAnswerId: parentId, replyCount: 0, edited: false, deleted: false,
      links: req.links || null, voiceDurationSeconds: req.voiceDurationSeconds ?? null,
      createdAt: now(), updatedAt: now(),
    }
    st.answers.push(row)
    for (const s of req.sources || []) {
      st.sources.push({ id: nextId('s'), answerId: row.id, sourceType: s.sourceType || 'MANUAL', title: s.title || '', citationText: s.citationText || '', url: s.url, isbn: s.isbn, displayOrder: s.displayOrder ?? 0, createdAt: now() })
    }
    if (parentId) findA(qid, parentId).replyCount += 1
    recount(qid)
    return row
  }

  const removeAnswerTree = (qid: string, aid: string) => {
    const row = findA(qid, aid)
    if (row.authorId !== ME.id && findQ(qid).authorId !== ME.id) throw forbidden()
    row.deleted = true
    for (const child of st.answers.filter(x => x.parentAnswerId === aid)) child.deleted = true
    if (row.parentAnswerId) {
      const parent = st.answers.find(x => x.id === row.parentAnswerId)
      if (parent) parent.replyCount = Math.max(0, parent.replyCount - 1)
    }
    recount(qid)
  }

  const setLock = (id: string, locked: boolean) => {
    const row = findQ(id); mineQ(row)
    row.answersLocked = locked
    recount(id)
    return qDto(row)
  }

  return {
    /* ---- feeds / lifecycle ---- */
    async feed({ cursor, limit = 20 } = {}) {
      const all = newestFirst(st.questions)
      const start = cursor ? Number(cursor) : 0
      const slice = all.slice(start, start + limit)
      const end = start + slice.length
      return delay({ items: slice.map(r => questionFrom(qDto(r))), nextCursor: end < all.length ? String(end) : null, hasMore: end < all.length })
    },
    async list({ page: p = 0, size = 20 } = {}) { return delay(page(newestFirst(st.questions), p, size).map(r => questionFrom(qDto(r)))) },
    async following({ page: p = 0, size = 20 } = {}) {
      return delay(page(newestFirst(st.questions).filter(r => r.authorId !== ME.id), p, size).map(r => questionFrom(qDto(r))))
    },
    async mine({ page: p = 0, size = 20 } = {}) {
      return delay(page(newestFirst(st.questions).filter(r => r.authorId === ME.id), p, size).map(r => questionFrom(qDto(r))))
    },
    async get(id) { const row = findQ(id); row.viewCount += 1; return delay(questionFrom(qDto(row))) },
    async create(req) {
      if (!String(req?.title || '').trim()) throw validation('title', 'A title is required.')
      if (!String(req?.body || '').trim()) throw validation('body', 'A body is required.')
      const row: Dto = {
        id: nextId('q'), authorId: ME.id, authorUsername: ME.username, authorFullName: ME.fullName,
        title: req.title.trim(), body: req.body.trim(), status: 'OPEN', answerCount: 0, viewCount: 0, saveCount: 0,
        isSaved: false, answersLocked: !!req.answersLocked, maxAnswers: req.maxAnswers ?? null,
        acceptsNewAnswers: !req.answersLocked,
        tags: req.tags || [], keywords: req.keywords || '', createdAt: now(), updatedAt: now(),
      }
      st.questions.unshift(row)
      return delay(questionFrom(qDto(row)))
    },
    async edit(id, req) {
      const row = findQ(id); mineQ(row)
      if (req.title !== undefined && !String(req.title).trim()) throw validation('title', 'A title is required.')
      const { coverMediaId: _c, removeCover, ...rest } = req as Record<string, unknown>
      Object.assign(row, rest, { updatedAt: now() })
      if (removeCover) delete row.cover
      return delay(qDto(row))
    },
    async remove(id) {
      const row = findQ(id); mineQ(row)
      st.questions.splice(st.questions.indexOf(row), 1)
      st.answers = st.answers.filter(x => x.questionId !== id)
      st.saved.delete(id)
      return delay(null)
    },

    /* ---- answer controls ---- */
    async lockAnswers(id) { return delay(setLock(id, true)) },
    async unlockAnswers(id) { return delay(setLock(id, false)) },
    async answerLimit(id, maxAnswers) {
      const row = findQ(id); mineQ(row)
      row.maxAnswers = maxAnswers ?? null
      recount(id)
      return delay(qDto(row))
    },

    /* ---- answers & reanswers ---- */
    async answers(qid, { page: p = 0, size = 20, sort = 'top' } = {}) {
      findQ(qid)
      const byTime = (x: Dto, y: Dto) => String(x.createdAt).localeCompare(String(y.createdAt))
      /* Same ordering as the server (QNA_V2 §2): top = reactions desc then oldest; newest; oldest. */
      const top = st.answers.filter(x => x.questionId === qid && !x.parentAnswerId && !x.deleted)
        .sort((x, y) => (sort === 'newest' ? byTime(y, x) : sort === 'oldest' ? byTime(x, y) : (y.reactionCount - x.reactionCount) || byTime(x, y)))
      return delay(page(top, p, size).map(r => answerFrom(aDto(r))))
    },
    async postAnswer(qid, req) { return delay(answerFrom(aDto(addAnswer(qid, req, null)))) },
    async postAnswerUpload(qid) { return delay(answerFrom(aDto(addAnswer(qid, { body: 'Voice answer' }, null)))) },
    async reanswers(qid, aid, { page: p = 0, size = 50 } = {}) {
      findA(qid, aid)
      return delay(page(st.answers.filter(x => x.parentAnswerId === aid && !x.deleted), p, size).map(r => answerFrom(aDto(r))))
    },
    async postReanswer(qid, aid, req) { return delay(answerFrom(aDto(addAnswer(qid, req, aid)))) },
    async postReanswerUpload(qid, aid) { return delay(answerFrom(aDto(addAnswer(qid, { body: 'Voice reply' }, aid)))) },
    async editAnswer(qid, aid, body) {
      const row = findA(qid, aid)
      if (row.authorId !== ME.id) throw forbidden()
      if (!String(body || '').trim()) throw validation('body', 'Answer text is required.')
      Object.assign(row, { body: String(body).trim(), edited: true, editedAt: now(), updatedAt: now() })
      return delay(aDto(row))
    },
    async deleteAnswer(qid, aid) { removeAnswerTree(qid, aid); return delay(null) },

    /* ---- reactions (answers only) ---- */
    async react(qid, aid) {
      const row = findA(qid, aid)
      if (row.authorId === ME.id) throw new ApiError(403, 'ANSWER_REACTION_BLOCKED_RELATIONSHIP', 'You cannot react to your own answer.', null)
      if (!st.liked.has(aid)) { st.liked.add(aid); row.reactionCount += 1 }
      return delay(aDto(row))
    },
    async unreact(qid, aid) {
      const row = findA(qid, aid)
      if (st.liked.delete(aid)) row.reactionCount = Math.max(0, row.reactionCount - 1)
      return delay(aDto(row))
    },
    /* ---- attachments & sources ---- */
    async listAttachments(qid, aid) { findA(qid, aid); return delay(st.attachments.filter(x => x.answerId === aid).map(attachmentFrom)) },
    async addAttachment(qid, aid, _form, query = {}, opts) {
      const row = findA(qid, aid)
      if (row.authorId !== ME.id) throw forbidden()
      const at: Dto = {
        id: nextId('at'), answerId: aid, fileUrl: null, originalFileName: 'attachment.pdf', mimeType: 'application/pdf',
        mediaType: 'DOCUMENT', fileSize: 1024, caption: query.caption || '', displayOrder: query.displayOrder ?? 0, createdAt: now(),
      }
      st.attachments.push(at)
      opts?.onProgress?.(1)
      return delay(attachmentFrom(at))
    },
    async editAttachment(qid, aid, atId, req) {
      findA(qid, aid)
      const at = st.attachments.find(x => x.id === atId && x.answerId === aid)
      if (!at) throw notFound('attachment')
      Object.assign(at, req)
      return delay(attachmentFrom(at))
    },
    async deleteAttachment(qid, aid, atId) {
      findA(qid, aid)
      const i = st.attachments.findIndex(x => x.id === atId && x.answerId === aid)
      if (i < 0) throw notFound('attachment')
      st.attachments.splice(i, 1)
      return delay(null)
    },
    async listSources(qid, aid) { findA(qid, aid); return delay(st.sources.filter(x => x.answerId === aid).map(sourceFrom)) },
    async addSource(qid, aid, req) {
      findA(qid, aid)
      if (!String(req?.title || req?.url || req?.citationText || '').trim()) throw validation('title', 'A source needs a title or a link.')
      const s: Dto = { id: nextId('s'), answerId: aid, sourceType: req.sourceType || 'MANUAL', title: req.title || '', citationText: req.citationText || '', url: req.url, isbn: req.isbn, displayOrder: req.displayOrder ?? 0, createdAt: now() }
      st.sources.push(s)
      return delay(sourceFrom(s))
    },
    async editSource(qid, aid, sid, req) {
      findA(qid, aid)
      const s = st.sources.find(x => x.id === sid && x.answerId === aid)
      if (!s) throw notFound('source')
      Object.assign(s, req)
      return delay(sourceFrom(s))
    },
    async uploadSourceFile(qid, aid, sid) {
      findA(qid, aid)
      const s = st.sources.find(x => x.id === sid && x.answerId === aid)
      if (!s) throw notFound('source')
      Object.assign(s, { originalFileName: 'source.pdf', mimeType: 'application/pdf', fileSize: 2048 })
      return delay(sourceFrom(s))
    },
    async deleteSource(qid, aid, sid) {
      findA(qid, aid)
      const i = st.sources.findIndex(x => x.id === sid && x.answerId === aid)
      if (i < 0) throw notFound('source')
      st.sources.splice(i, 1)
      return delay(null)
    },

    /* ---- save / bookmark ---- */
    async save(qid, collection = 'Default') {
      const row = findQ(qid)
      if (!st.saved.has(qid)) row.saveCount += 1
      st.saved.set(qid, collection)
      return delay(qDto(row))
    },
    async unsave(qid) {
      const row = findQ(qid)
      if (st.saved.delete(qid)) row.saveCount = Math.max(0, row.saveCount - 1)
      return delay(qDto(row))
    },
    async mySaved({ page: p = 0, size = 20 } = {}) {
      return delay(page(st.questions.filter(r => st.saved.has(r.id)), p, size).map(r => questionFrom({ ...qDto(r), savedAt: iso(0) })))
    },
    async mySavedCollection(name, { page: p = 0, size = 20 } = {}) {
      return delay(page(st.questions.filter(r => st.saved.get(r.id) === name), p, size).map(r => questionFrom({ ...qDto(r), savedAt: iso(0) })))
    },
    async savedCollections() { return delay([...new Set(st.saved.values())].sort()) },
    async renameCollection(oldName, newName) {
      if (!String(newName || '').trim()) throw validation('newName', 'A collection needs a name.')
      for (const [k, v] of st.saved) if (v === oldName) st.saved.set(k, newName)
      return delay(null)
    },

    /* ---- share ---- */
    async shareLink(qid) {
      findQ(qid)
      return delay({ shortUrl: `https://nibras.example/q/${qid}`, canonicalUrl: `https://nibras.example/qna/${qid}`, token: `tok-${qid}`, shareCount: 0 })
    },
    async recordShare(qid) {
      findQ(qid)
      return delay({ shortUrl: `https://nibras.example/q/${qid}`, canonicalUrl: `https://nibras.example/qna/${qid}`, token: `tok-${qid}`, shareCount: 1 })
    },
  }
}

export function createMockGateways(): Partial<Gateways> {
  return { qna: createQnaMock() }
}
