/* =========================================================
   The advisory check before a text is posted (docs/moderation/DESIGN.md 2, BRIEF 4.2).

   `POST /api/v1/moderation/text/check` answers {decisionId, action, messageKey, supportCard, appealable}. This module
   is the pure half: it prepares the text, races the call against a 700 ms budget, and turns EVERY problem into
   "allow". The write endpoint decides again, so a check that fails, times out, is throttled (429), is refused (401)
   or does not exist (an older server: 404) must never stop a person from posting.

   Nothing here logs, stores or returns the text. The transport is injected, so the node tests need no network.
   ========================================================= */
import { prepareText, type Surface } from '@nibras/textmod-core'

/** The surfaces the check endpoint accepts. `chat` and `search` are never checked from the app (DESIGN.md 2). */
export type CheckSurface = Exclude<Surface, 'chat' | 'search'>
export const CHECK_SURFACES: readonly CheckSurface[] = ['username', 'display_name', 'tag', 'bio', 'caption', 'comment', 'reply']

/** What the app waits for the check (BRIEF 4.2: "700 ms budget"). */
export const CHECK_BUDGET_MS = 700
/** A spinner shows only after this long (BRIEF 4.2: "only after 1 second"). */
export const SPINNER_AFTER_MS = 1000
/** Names and tags are also checked after this long without typing, as normal field validation (BRIEF 4.2). */
export const FIELD_DEBOUNCE_MS = 600

/** `allow|nudge|limit|hold|block` (an `escalate` from an old server is read as `block`). */
export type CheckAction = 'allow' | 'nudge' | 'limit' | 'hold' | 'block'
const ACTIONS = new Set<string>(['allow', 'nudge', 'limit', 'hold', 'block'])

export interface CheckInput {
  surface: CheckSurface
  text: string
  /** The comment being replied to; the server also derives this. */
  parentId?: string | null
  /** A hint only (the composer's language); omitted when unknown. */
  lang?: string | null
}

export interface CheckOutcome {
  action: CheckAction
  messageKey: string | null
  supportCard: boolean
  appealable: boolean
  decisionId: string | null
  /** True when the call did not give an answer (any error, slow, throttled): the post just goes through. */
  failedOpen: boolean
}

export const ALLOW: CheckOutcome = Object.freeze({
  action: 'allow', messageKey: null, supportCard: false, appealable: false, decisionId: null, failedOpen: false,
}) as CheckOutcome

const FAILED_OPEN: CheckOutcome = Object.freeze({ ...ALLOW, failedOpen: true }) as CheckOutcome

export interface CheckTransportOptions {
  /** Aborted when the budget runs out. */
  signal: AbortSignal
  /** For the HTTP layer's own deadline (the same budget). */
  deadlineMs: number
}
export type CheckTransport = (
  body: { surface: CheckSurface; text: string; parentId?: string; lang?: string },
  opts: CheckTransportOptions,
) => Promise<unknown>

/** Reads the server's body. Anything unexpected is "allow": an unknown action must never become a block. */
export function readOutcome(body: unknown): CheckOutcome {
  if (!body || typeof body !== 'object') return FAILED_OPEN
  const b = body as Record<string, unknown>
  const raw = typeof b.action === 'string' ? b.action.toLowerCase() : ''
  const action: CheckAction | null = raw === 'escalate' ? 'block' : ACTIONS.has(raw) ? (raw as CheckAction) : null
  if (!action) return FAILED_OPEN
  return {
    action,
    messageKey: typeof b.messageKey === 'string' ? b.messageKey : null,
    supportCard: b.supportCard === true,
    appealable: b.appealable === true,
    decisionId: b.decisionId == null ? null : String(b.decisionId),
    failedOpen: false,
  }
}

/** True when this surface is one the app asks the server about. */
export function isCheckSurface(surface: string): surface is CheckSurface {
  return (CHECK_SURFACES as readonly string[]).includes(surface)
}

/**
 * Ask the server what it thinks of this text, within the budget. NEVER throws and NEVER rejects.
 * Empty or too-long text, a surface that is not checked, a slow answer, a 429, a 401, a 404, a network error
 * and a broken body all give `allow` (the write endpoint has its own validation and decides again).
 */
export async function checkText(
  input: CheckInput,
  transport: CheckTransport,
  budgetMs: number = CHECK_BUDGET_MS,
): Promise<CheckOutcome> {
  try {
    if (!isCheckSurface(input.surface)) return ALLOW
    const prepared = prepareText(input.text)
    if (!prepared.ok) return ALLOW
    const body: { surface: CheckSurface; text: string; parentId?: string; lang?: string } = {
      surface: input.surface,
      text: prepared.value,
    }
    if (input.parentId) body.parentId = String(input.parentId)
    if (input.lang) body.lang = input.lang

    const ctl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<CheckOutcome>(resolve => {
      timer = setTimeout(() => { ctl.abort(); resolve(FAILED_OPEN) }, budgetMs)
    })
    const call = Promise.resolve()
      .then(() => transport(body, { signal: ctl.signal, deadlineMs: budgetMs }))
      .then(readOutcome, () => FAILED_OPEN)
    try {
      return await Promise.race([call, slow])
    } finally {
      if (timer) clearTimeout(timer)
    }
  } catch {
    return FAILED_OPEN
  }
}
