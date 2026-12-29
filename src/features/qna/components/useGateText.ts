/* The composer gate's explanation, in the viewer's language.

   `gate.ts` is unit-tested under plain Node (no i18n, no `@/` alias), so it keeps returning its English `copy` and
   the REASON; this hook turns the reason into the translated line. Every surface that prints gate copy goes through
   it, so the banner, the docked bar and the compose screen cannot disagree. */
import { useTranslation } from 'react-i18next'
import type { GateReason, GateResult } from '@/features/qna/components/gate'

const KEY: Record<GateReason, string> = {
  LOCKED: 'qna.gate.locked',
  CLOSED: 'qna.gate.closed',
  CAPPED: 'qna.gate.capped',
  ROLE: 'qna.gate.role',
  SIGNED_OUT: 'qna.gate.signedOut',
}

export function useGateText(): (gate: Pick<GateResult, 'reason' | 'copy'>, maxAnswers?: number | null) => string {
  const { t } = useTranslation()
  return (gate, maxAnswers) => (gate.reason ? t(KEY[gate.reason], { count: maxAnswers ?? 0 }) : (gate.copy ?? ''))
}
