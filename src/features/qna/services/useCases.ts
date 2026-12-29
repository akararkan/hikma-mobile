/* =========================================================
   Q&A use cases — dependency-injected, React-free.

   Each takes the gateway CONTRACT as its first argument, so the
   same function runs against the HTTP driver, the in-memory mock
   or a test double. They distil rules that used to live inside
   screens: what a question draft must contain, how the answer
   limit selector maps to `maxAnswers`, how links are joined
   (the wire wants ONE comma-separated string), and how a raw
   reaction response is reduced to what a row needs.
   Validation failures throw the same `ApiError(400,
   VALIDATION_FAILED, …)` envelope the server sends, so screens'
   existing `fieldErrorMap` handling covers both.
   ========================================================= */
import { ApiError } from '@/shared/api/http.js'
import type {
  AnswerView, CreateAnswerRequest, QnaGateway, QuestionView, SourceRequest,
} from '../types'

const MAX_TAGS = 30
const MAX_TAG_LEN = 100

function invalid(field: string, message: string): never {
  throw new ApiError(400, 'VALIDATION_FAILED', message, { fieldErrors: [{ field, message }] })
}

/** Mirror of the server's tag normalisation: trim, strip leading '#', lowercase, dedupe, cap. */
export function normalizeQuestionTags(tags: readonly string[] | undefined): string[] {
  const seen = new Set<string>()
  for (const raw of tags || []) {
    const t = String(raw || '').trim().replace(/^#+/, '').toLowerCase().slice(0, MAX_TAG_LEN)
    if (t) seen.add(t)
    if (seen.size >= MAX_TAGS) break
  }
  return [...seen]
}

/** The ask-screen limit selector -> `maxAnswers`. 'none' = uncapped. */
export function resolveMaxAnswers(mode: 'none' | 'custom' | string, custom = 10): number | null {
  if (mode === 'none') return null
  if (mode === 'custom') return Math.max(1, Math.trunc(custom) || 1)
  const n = Number(mode)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null
}

export interface AskDraft {
  title: string
  body: string
  tags?: string[]
  keywords?: string
  answersLocked?: boolean
  /** Already resolved; use `resolveMaxAnswers` for the selector. */
  maxAnswers?: number | null
}

/** Validate a draft and publish it. Resolves to the created (mapped) question. */
export async function askQuestion(gw: QnaGateway, draft: AskDraft): Promise<QuestionView> {
  const title = draft.title?.trim() || ''
  const body = draft.body?.trim() || ''
  if (!title) invalid('title', 'A title is required.')
  if (!body) invalid('body', 'A body is required.')
  const tags = normalizeQuestionTags(draft.tags)
  return gw.create({
    title,
    body,
    tags: tags.length ? tags : undefined,
    keywords: draft.keywords?.trim() || undefined,
    answersLocked: !!draft.answersLocked,
    maxAnswers: draft.maxAnswers ?? null,
  })
}

export interface AnswerDraft {
  body: string
  /** One link per entry; joined into the single comma-separated wire string. */
  links?: string[]
  sources?: SourceRequest[]
  voiceDurationSeconds?: number
  /** Set to post a reanswer (a reply to an answer) instead of a top-level answer. */
  parentAnswerId?: string | null
}

/** Post an answer, or a reanswer when `parentAnswerId` is set. */
export async function answerQuestion(gw: QnaGateway, questionId: string, draft: AnswerDraft): Promise<AnswerView> {
  const body = draft.body?.trim() || ''
  if (!body) invalid('body', 'Answer text is required.')
  const links = (draft.links || []).map(l => l.trim()).filter(Boolean)
  const req: CreateAnswerRequest = {
    body,
    links: links.length ? links.join(',') : undefined,
    sources: draft.sources?.length ? draft.sources : undefined,
    voiceDurationSeconds: draft.voiceDurationSeconds,
  }
  return draft.parentAnswerId
    ? gw.postReanswer(questionId, draft.parentAnswerId, req)
    : gw.postAnswer(questionId, req)
}

export interface VoteResult { liked: boolean; likes: number }

/** Like / unlike an answer. Reduces the RAW answer DTO to what a row needs. */
export async function voteAnswer(gw: QnaGateway, questionId: string, answerId: string, like: boolean): Promise<VoteResult> {
  const raw = like ? await gw.react(questionId, answerId) : await gw.unreact(questionId, answerId)
  return { liked: raw?.myReaction === 'LIKE', likes: Number(raw?.reactionCount) || 0 }
}

/** Bookmark / un-bookmark a question. Resolves to the authoritative `saved` flag. */
export async function setQuestionSaved(gw: QnaGateway, questionId: string, saved: boolean, collection?: string): Promise<boolean> {
  const raw = saved ? await gw.save(questionId, collection) : await gw.unsave(questionId)
  return !!raw?.isSaved
}
