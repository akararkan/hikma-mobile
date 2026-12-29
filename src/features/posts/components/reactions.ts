/* Nibras's reactions (2026-12-26, owner): TWO — the heart (tap) and the
   FIRED HEART (hold; FireHeart.tsx draws it, stored as LOVE). The older
   INSIGHT / SUPPORT types other people may still carry are shown as the
   plain heart by `reactionOf`. No faces, and nothing yellow, amber or gold
   anywhere. The server stores the TYPE; this file owns how it looks. */
import type { IconName } from '@/shared/ui'
import type { Palette } from '@/shared/theme/colors'

export type ReactionType = 'LIKE' | 'LOVE' | 'INSIGHT' | 'SUPPORT'

export interface ReactionDef {
  type: ReactionType
  label: string
  icon: IconName
  /** Palette role, resolved against the active theme. */
  color: (c: Palette) => string
}

export const REACTIONS: ReactionDef[] = [
  { type: 'LIKE', label: 'Like', icon: 'heart', color: c => c.like },
  { type: 'LOVE', label: 'Fired heart', icon: 'heart', color: c => c.like },
]

export const reactionOf = (type?: string | null): ReactionDef =>
  REACTIONS.find(r => r.type === type) ?? REACTIONS[0]
