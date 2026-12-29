/* =========================================================
   Q&A server-state hooks (TanStack Query via the app's thin
   wrappers). Reads go through the gateway registry (`api.qna`),
   so they run unchanged against HTTP or the in-memory mock.

   Loading / error / offline: queries report `loading`,
   `refreshing`, `error`; the QueryClient pauses a fetch while
   offline and resumes on reconnect. Writes use the default
   `networkMode: 'online'` — a vote tapped offline is HELD (the
   optimistic row stays) and replays when the connection
   returns, rather than failing outright.
   ========================================================= */
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import {
  answerQuestion, askQuestion, setQuestionSaved, voteAnswer,
  type AnswerDraft, type AskDraft,
} from '../services/useCases'
import type { AnswerView, QuestionView } from '../types'

export const qnaKeys = {
  all: ['qna'] as const,
  feeds: () => ['qna', 'feed'] as const,
  feed: () => ['qna', 'feed', 'home'] as const,
  question: (id: string) => ['qna', 'question', id] as const,
  answers: (questionId: string) => ['qna', 'answers', questionId] as const,
  reanswers: (questionId: string, answerId: string) => ['qna', 'reanswers', questionId, answerId] as const,
  saved: (collection?: string) => ['qna', 'saved', collection ?? '*'] as const,
  collections: () => ['qna', 'saved-collections'] as const,
}

/** Cursor-paginated home feed. */
export function useQnaFeed() {
  return useApiInfinite<QuestionView>(qnaKeys.feed(), (cursor, signal) =>
    api.qna.feed({ cursor, signal }))
}

export function useQuestion(id: string | undefined) {
  return useApiQuery<QuestionView>(qnaKeys.question(id ?? ''), () => api.qna.get(id as string), { enabled: !!id })
}

export function useAnswers(questionId: string | undefined, size = 20) {
  return useApiQuery<AnswerView[]>(
    qnaKeys.answers(questionId ?? ''),
    signal => api.qna.answers(questionId as string, { size, signal }),
    { enabled: !!questionId },
  )
}

export function useSavedCollections() {
  return useApiQuery<string[]>(qnaKeys.collections(), () => api.qna.savedCollections())
}

/** Ask a question; refreshes every feed on success. */
export function useAskQuestion() {
  return useApiMutation<AskDraft, QuestionView>(
    draft => askQuestion(api.qna, draft),
    { invalidate: [qnaKeys.feeds()] },
  )
}

/** Post an answer / reanswer; refreshes the thread and the question counters. */
export function usePostAnswer(questionId: string) {
  return useApiMutation<AnswerDraft, AnswerView>(
    draft => answerQuestion(api.qna, questionId, draft),
    { invalidate: [qnaKeys.answers(questionId), qnaKeys.question(questionId)] },
  )
}

/* ---------------------------------------------------------
   Optimistic vote. Snapshot the answers cache, flip the row,
   roll back on failure, then reconcile with the server.
   --------------------------------------------------------- */

interface VoteVars { answerId: string; like: boolean }
type Snapshot = { key: QueryKey; prev: AnswerView[] | undefined }

export function useVoteAnswer(questionId: string) {
  const qc = useQueryClient()
  const key = qnaKeys.answers(questionId)
  return useApiMutation<VoteVars, { liked: boolean; likes: number }>(
    ({ answerId, like }) => voteAnswer(api.qna, questionId, answerId, like),
    {
      onMutate: async ({ answerId, like }): Promise<Snapshot> => {
        await qc.cancelQueries({ queryKey: key })
        const prev = qc.getQueryData<AnswerView[]>(key)
        qc.setQueryData<AnswerView[]>(key, rows => rows?.map(a => a.id !== answerId || a._liked === like ? a : {
          ...a, _liked: like, myReaction: like ? 'LIKE' : null, likes: Math.max(0, a.likes + (like ? 1 : -1)),
        }))
        return { key, prev }
      },
      onError: (_e, _v, ctx) => {
        const snap = ctx as Snapshot | undefined
        if (snap) qc.setQueryData(snap.key, snap.prev)
      },
      onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
    },
  )
}

/* Optimistic bookmark on the question detail cache. */
interface SaveVars { saved: boolean; collection?: string }

export function useSaveQuestion(questionId: string) {
  const qc = useQueryClient()
  const key = qnaKeys.question(questionId)
  return useApiMutation<SaveVars, boolean>(
    ({ saved, collection }) => setQuestionSaved(api.qna, questionId, saved, collection),
    {
      onMutate: async ({ saved }) => {
        await qc.cancelQueries({ queryKey: key })
        const prev = qc.getQueryData<QuestionView>(key)
        qc.setQueryData<QuestionView>(key, q => q && { ...q, saved, saves: Math.max(0, q.saves + (saved === q.saved ? 0 : saved ? 1 : -1)) })
        return { prev }
      },
      onError: (_e, _v, ctx) => {
        const prev = (ctx as { prev?: QuestionView } | undefined)?.prev
        if (prev) qc.setQueryData(key, prev)
      },
      onSettled: () => {
        void qc.invalidateQueries({ queryKey: key })
        void qc.invalidateQueries({ queryKey: qnaKeys.saved() })
        void qc.invalidateQueries({ queryKey: qnaKeys.collections() })
      },
    },
  )
}
