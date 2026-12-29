/* =========================================================
   Text moderation v2: the author-facing half of the contract (docs/moderation/DESIGN.md 2 and 5).

   `textmod` is a NEW gateway key. `moderation` is the staff console and keeps its own.
   Nothing here carries a word, a reason, a score or a language back to the person.
   ========================================================= */
import type { CheckSurface } from '../lib/check'

export interface TextCheckBody { surface: CheckSurface; text: string; parentId?: string; lang?: string }
export interface TextCheckOptions { signal?: AbortSignal; deadlineMs?: number }

/** `open` | `upheld` | `overturned` (the driver only ever returns those). */
export type AppealStatus = string

/** One line of "Your recent decisions" (GET /api/v1/moderation/my-decisions). No text, never. */
export interface DecisionRow {
  id: string
  decisionId: string
  surface: string
  action: string
  createdAt: string | null
  appealable: boolean
  appealStatus: AppealStatus | null
  /** Present when the server sends it with the row. */
  appealId: string | null
}
export interface DecisionPage { items: DecisionRow[]; nextCursor: string | null }

export interface AppealResult { appealId: string; status: AppealStatus }
export interface AppealAnswer { appealId: string; status: AppealStatus; answerKey: string | null }

export interface TextmodGateway {
  /** The advisory check. The raw answer (the caller reads it with `readOutcome`). May throw: the caller fails open. */
  check(body: TextCheckBody, opts?: TextCheckOptions): Promise<unknown>
  myDecisions(args?: { limit?: number; cursor?: string | null; signal?: AbortSignal }): Promise<DecisionPage>
  /** 201 {appealId, status}; 409 one exists; 404 not yours / not appealable. */
  appeal(args: { decisionId: string; note?: string }): Promise<AppealResult>
  appealStatus(appealId: string, opts?: { signal?: AbortSignal }): Promise<AppealAnswer>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    textmod: TextmodGateway
  }
}
