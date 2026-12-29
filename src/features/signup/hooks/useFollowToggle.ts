/* Follow buttons on a list of suggested accounts: the app's shared follow write (profiles/followActions), optimistic, rolled back with a message when refused. */
import React from 'react'
import { errorText } from '@/shared/api'
import { setFollow, followUiOf } from '@/features/profiles/components/followActions'
import { toast } from '@/shared/ui'
import type { SuggestedAccount, SuggestFollow } from '@/features/suggestions/lib/suggestion'

export function useFollowToggle(initial: Readonly<Record<string, SuggestFollow>> = {}) {
  const [status, setStatus] = React.useState<Record<string, SuggestFollow>>({ ...initial })
  const busy = React.useRef(new Set<string>())

  const toggle = React.useCallback((s: SuggestedAccount, current: SuggestFollow) => {
    if (busy.current.has(s.id)) return
    busy.current.add(s.id)
    const next = current === 'none'
    const show = (st: unknown) => {
      const ui = followUiOf(st as never)
      setStatus(m => ({ ...m, [s.id]: ui === 'following' ? 'following' : ui === 'requested' ? 'requested' : 'none' }))
    }
    setFollow(s.id, next, { wasFollowing: current === 'following', onOptimistic: show })
      .then(show)
      .catch(e => { setStatus(m => ({ ...m, [s.id]: current })); toast.error(errorText(e)) })
      .finally(() => { busy.current.delete(s.id) })
  }, [])

  const countFollowed = Object.values(status).filter(v => v === 'following' || v === 'requested').length
  return { status, toggle, countFollowed }
}
