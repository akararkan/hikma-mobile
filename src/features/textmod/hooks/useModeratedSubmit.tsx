/* =========================================================
   useModeratedSubmit: "on Post / Reply / Save: check, then nudge or go" (BRIEF 4.2), one helper for every composer.

       const mod = useModeratedSubmit({ onEdit: () => inputRef.current?.focus() })
       {mod.node}                                   // directly above the docked composer (placement 'inline')
       <Composer onSubmit={() => mod.guard({ surface: 'comment', text }, send)} busy={sending || mod.checking} />
     A form with a Save button uses { placement: 'sheet' } and renders `mod.node` at the screen root.

   `guard` asks the server (700 ms budget, fail open), and then
     · runs `proceed` at once for allow, limit, hold and block (the write decides again; a block is shown by the write),
     · or opens the nudge sheet. Edit stops (the keyboard stays open, nothing was sent). Post anyway runs `proceed`
       and remembers the text's hash so the same text is not nudged again this session.
   Never while typing; never for chat or search; no text is stored or logged. `proceed` keeps its own error handling:
   return `false` when the write failed so no care card follows.
   ========================================================= */
import React from 'react'
import { checkText } from '../services/checkText'
import { supportFlag } from '../services/supportConfig'
import { SPINNER_AFTER_MS, type CheckInput } from '../lib/check'
import { shouldShowSupportCard } from '../lib/gate'
import { runGuard } from '../lib/guardRun'
import { nudgedSession } from '../lib/session'
import { NudgeSheet, type NudgePlacement } from '../components/NudgeSheet'
import { SupportCard } from '../components/SupportCard'

type Proceed = () => unknown | Promise<unknown>
type Inputs = CheckInput | readonly CheckInput[]
export interface GuardOptions {
  /** The text as it is NOW. After "Post anyway" it is compared with what was checked; if it changed, it is checked
   *  again (so an edit made while the nudge was open is never posted unchecked). Optional: a frozen composer cannot
   *  change, so this is a second line of defence. */
  current?: () => Inputs
}
export interface ModeratedSubmit {
  /** Check, then nudge or go. Resolves when the whole thing is finished (after `proceed`, or after Edit). Never rejects.
   *  Several inputs (a profile with a changed bio AND a changed name) are checked one after the other; the first nudge
   *  stops there, and "Post anyway" moves on to the next. */
  guard: (input: CheckInput | readonly CheckInput[], proceed: Proceed, opts?: GuardOptions) => Promise<void>
  /** True once the check has taken more than a second (show a spinner only then). */
  checking: boolean
  /** True from the tap until the check and the nudge are finished: FREEZE the composer (input not editable, send
   *  disabled). Without it, the person could edit while the nudge is open and "Post anyway" would post the old text. */
  pending: boolean
  /** The same as `pending` (the name composers read: `editable={!mod.locked}`). */
  locked: boolean
  /** Render once: 'inline' (default) directly ABOVE the docked composer, 'sheet' at the root of a form screen. */
  node: React.ReactNode
}

export function useModeratedSubmit(opts: { onEdit?: () => void; placement?: NudgePlacement } = {}): ModeratedSubmit {
  const [nudging, setNudging] = React.useState(false)
  const [checking, setChecking] = React.useState(false)
  const [locked, setLocked] = React.useState(false)
  const [support, setSupport] = React.useState<{ url: string | null } | null>(null)

  const busyRef = React.useRef(false)
  const answer = React.useRef<((choice: 'edit' | 'post') => void) | null>(null)
  const alive = React.useRef(true)
  const onEdit = React.useRef(opts.onEdit)
  onEdit.current = opts.onEdit   // eslint-disable-line react-hooks/refs -- latest-value ref, read only when a button is pressed

  React.useEffect(() => {
    alive.current = true
    return () => { alive.current = false; answer.current?.('edit'); answer.current = null }
  }, [])

  const guard = React.useCallback(async (given: Inputs, proceed: Proceed, gopts: GuardOptions = {}): Promise<void> => {
    if (busyRef.current) return
    busyRef.current = true
    setLocked(true)
    let spinner: ReturnType<typeof setTimeout> | undefined
    try {
      const r = await runGuard(given, {
        check: checkText,
        nudged: nudgedSession,
        current: gopts.current,
        alive: () => alive.current,
        proceed,
        unlock: () => { if (alive.current) { setLocked(false); setNudging(false); setChecking(false) } },
        onEdit: () => { onEdit.current?.() },
        onChecking: on => {
          if (spinner) clearTimeout(spinner)
          if (on) spinner = setTimeout(() => { if (alive.current) setChecking(true) }, SPINNER_AFTER_MS)
          else if (alive.current) setChecking(false)
        },
        ask: () => new Promise<'edit' | 'post'>(resolve => {
          answer.current = (c) => { answer.current = null; if (alive.current) setNudging(false); resolve(c) }
          setNudging(true)
        }),
      })
      /* The care card: to the author only, after the write, and only when the server's config switches it on.
         The config read is capped so a slow settings call can never keep the composer waiting. */
      if (r.ended === 'ran' && r.ok !== false && alive.current && r.care) {
        const cfg = await Promise.race([supportFlag.get(), new Promise<{ enabled: false; url: null }>(res => setTimeout(() => res({ enabled: false, url: null }), 1500))])
        if (shouldShowSupportCard(r.care, cfg.enabled) && alive.current) setSupport({ url: cfg.url })
      }
    } finally {
      if (spinner) clearTimeout(spinner)
      busyRef.current = false
      if (alive.current) { setLocked(false); setNudging(false); setChecking(false) }
    }
  }, [])

  const node = (
    <>
      <NudgeSheet
        visible={nudging}
        placement={opts.placement ?? 'inline'}
        onEdit={() => answer.current?.('edit')}
        onPostAnyway={() => answer.current?.('post')}
      />
      <SupportCard visible={!!support} url={support?.url ?? null} onClose={() => setSupport(null)} />
    </>
  )

  return { guard, checking, pending: locked || nudging || checking, locked: locked || nudging || checking, node }
}
