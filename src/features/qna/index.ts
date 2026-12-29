/* Public API of the Q&A feature. Types, use cases, query keys and hooks only —
   screens and components are reached through the router, never imported from
   here (keeps the dependency graph acyclic). */
export type * from './types'
export {
  askQuestion, answerQuestion, voteAnswer, setQuestionSaved,
  normalizeQuestionTags, resolveMaxAnswers,
  type AskDraft, type AnswerDraft, type VoteResult,
} from './services/useCases'
export {
  qnaKeys, useQnaFeed, useQuestion, useAnswers, useSavedCollections,
  useAskQuestion, usePostAnswer, useVoteAnswer, useSaveQuestion,
} from './hooks/queries'
