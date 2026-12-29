/* =========================================================
   Like (answers only) / delete, with their optimism and their exact
   rollbacks. Imported by both the detail screen and the thread
   screen so the two cannot drift.

   The like path coalesces on a 700ms window. There is one
   reaction type in this domain and the limiter is 30 per 10
   seconds; a double-tap that fired two requests would spend a
   fifteenth of that budget undoing itself.
   ========================================================= */
import React from 'react'
import { codeOf, errorText, isNotFound, isRateLimited } from '@/shared/api'
import { useCooldown } from '@/shared/hooks/useCooldown'
import { qna } from '@/features/qna/components/api'
import { fireHaptic, toast } from '@/shared/ui'
import { emitQna } from '@/features/qna/components/events'
import { recomputeAcceptsNewAnswers } from '@/features/qna/components/gate'
import { toAnswer, type AnswerView, type QuestionView } from '@/features/qna/components/types'

export interface AnswerActionHost {
  patchAnswer: (answerId: string, parentAnswerId: string | null, fn: (a: AnswerView) => AnswerView) => void
  removeAnswer: (answerId: string, parentAnswerId: string | null) => void
  patchQuestion: (fn: (q: QuestionView) => QuestionView) => void
}

interface PendingLike {
  timer: ReturnType<typeof setTimeout>
  start: boolean
  startLikes: number
  target: boolean
  parent: string | null
}

export function useAnswerActions(questionId: string | undefined, host: AnswerActionHost) {
  const [likeCooldown, startLikeCooldown] = useCooldown() as [number, (e: unknown) => boolean]

  const hostRef = React.useRef(host)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: `hostRef` is refreshed during render so callbacks read the newest value without being re-created
  hostRef.current = host
  const pending = React.useRef(new Map<string, PendingLike>())

  React.useEffect(() => () => {
    for (const p of pending.current.values()) clearTimeout(p.timer)
    pending.current.clear()
  }, [])

  const applyLike = React.useCallback((id: string, parent: string | null, liked: boolean, likes: number) => {
    hostRef.current.patchAnswer(id, parent, a => ({ ...a, _liked: liked, myReaction: liked ? 'LIKE' : null, likes }))
  }, [])

  const commitLike = React.useCallback(async (id: string) => {
    const entry = pending.current.get(id)
    if (!entry || !questionId) return
    pending.current.delete(id)
    /* Back where it started — the taps cancelled out, so no request at all. */
    if (entry.target === entry.start) return

    try {
      const raw = entry.target
        ? await qna.react(questionId, id)
        : await qna.unreact(questionId, id)
      /* RAW QuestionAnswerResponse — the module does not map these two. */
      const fresh = toAnswer(raw)
      applyLike(id, entry.parent, fresh.myReaction === 'LIKE', fresh.likes)
    } catch (e: any) {
      applyLike(id, entry.parent, entry.start, entry.startLikes)
      if (isRateLimited(e)) { startLikeCooldown(e); return }
      if (isNotFound(e)) {
        /* Deleted under us — dropping the row is more honest than an error. */
        hostRef.current.removeAnswer(id, entry.parent)
        return
      }
      if (codeOf(e) === 'ANSWER_REACTION_BLOCKED_RELATIONSHIP') { toast.error(errorText(e)); return }
      toast.error(errorText(e))
    }
  }, [questionId, applyLike, startLikeCooldown])

  const toggleLike = React.useCallback((answer: AnswerView, next: boolean) => {
    /* Replies (comments) carry no reactions — only a top-level answer can be liked. */
    if (answer.parentAnswerId || likeCooldown > 0) return
    fireHaptic('light')
    const prev = pending.current.get(answer.id)
    const start = prev ? prev.start : answer._liked
    const startLikes = prev ? prev.startLikes : answer.likes
    if (prev) clearTimeout(prev.timer)

    applyLike(answer.id, answer.parentAnswerId, next, Math.max(0, startLikes + (next === start ? 0 : next ? 1 : -1)))

    const timer = setTimeout(() => { void commitLike(answer.id) }, 700)
    pending.current.set(answer.id, { timer, start, startLikes, target: next, parent: answer.parentAnswerId })
  }, [likeCooldown, applyLike, commitLike])

  const removeAnswerRow = React.useCallback(async (answer: AnswerView) => {
    if (!questionId) return false
    try {
      await qna.deleteAnswer(questionId, answer.id)
      hostRef.current.removeAnswer(answer.id, answer.parentAnswerId)
      if (answer.parentAnswerId) {
        const parent = answer.parentAnswerId
        hostRef.current.patchAnswer(parent, null, a => ({ ...a, replyCount: Math.max(0, a.replyCount - 1) }))
      } else {
        hostRef.current.patchQuestion(q => {
          const count = Math.max(0, q.answers - 1)
          const nextQ: QuestionView = {
            ...q,
            answers: count,
            status: count === 0 && q.status === 'ANSWERED' ? 'OPEN' : q.status,
          }
          return { ...nextQ, acceptsNewAnswers: recomputeAcceptsNewAnswers(nextQ) }
        })
      }
      emitQna('answer:deleted', { questionId, answerId: answer.id, parentAnswerId: answer.parentAnswerId })
      toast.ok('Deleted')
      return true
    } catch (e: any) {
      if (isNotFound(e)) {
        hostRef.current.removeAnswer(answer.id, answer.parentAnswerId)
        return true
      }
      toast.error(errorText(e))
      return false
    }
  }, [questionId])

  return { likeCooldown, toggleLike, removeAnswerRow }
}
