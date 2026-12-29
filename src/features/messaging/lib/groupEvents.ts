/* Group events: pure display rules (no React Native — unit-tested). Backend CHAT_GROUPS.md §11. */
import type { EventView, RsvpResponse } from '../types/chatPlus'

/** The answers each kind accepts, in display order. */
export function answersFor(kind: EventView['kind']): { value: RsvpResponse; label: string }[] {
  return kind === 'MEETING_POINT'
    ? [{ value: 'CONFIRMED', label: 'I’ll be there' }, { value: 'NOT_GOING', label: 'Can’t make it' }]
    : [{ value: 'GOING', label: 'Going' }, { value: 'MAYBE', label: 'Maybe' }, { value: 'NOT_GOING', label: 'Not going' }]
}

export function countsLine(e: Pick<EventView, 'kind' | 'counts'>): string {
  const n = (k: RsvpResponse) => Number(e.counts?.[k] || 0)
  if (e.kind === 'MEETING_POINT') return `${n('CONFIRMED')} confirmed`
  return `${n('GOING')} going · ${n('MAYBE')} maybe`
}
