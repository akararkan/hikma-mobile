/* A name or tag field's advisory check: after 600 ms without typing, `blocked` is true when the server calls it block,
   with the line "This name can't be used. Please choose another." Fails open. See ../lib/fieldCheck. */
import React from 'react'
import { checkText } from '../services/checkText'
import type { CheckSurface } from '../lib/check'
import { IDLE, createFieldChecker, type FieldVerdict } from '../lib/fieldCheck'
import { useTextmodText } from './useTextmodText'

export function useFieldCheck(surface: CheckSurface, text: string, enabled = true): { blocked: boolean; checking: boolean; message: string | null } {
  const { t } = useTextmodText()
  const [verdict, setVerdict] = React.useState<FieldVerdict>(IDLE)
  const checker = React.useRef<ReturnType<typeof createFieldChecker> | null>(null)
  if (checker.current === null) checker.current = createFieldChecker({ check: checkText, onChange: setVerdict })
  React.useEffect(() => () => checker.current?.dispose(), [])
  React.useEffect(() => { checker.current?.update(surface, text, enabled) }, [surface, text, enabled])
  return {
    blocked: verdict.state === 'blocked',
    checking: verdict.state === 'checking',
    message: verdict.key ? t(verdict.key) : null,
  }
}
