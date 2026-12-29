/* =========================================================
   FollowButton — the 32pt control on every people row. Not a
   pill: the Button primitive gives it the sm setback (8/2), and
   the only pills left in the app are unread counters and LIVE
   badges (DESIGN.md §8.9).

   The one rule worth stating out loud: the initial state comes
   from `GET /users/{id}/social-status`, NEVER from
   `user.isFollowing`. The adapter documents that flag as false
   on every list row, and a button that reads it renders
   "Follow" for people you already follow.

   The status lives in the app's ONE relationship store
   (components/profile/useSocialStatus). This button used to keep
   a private Map of its own, which bought two bugs: it was never
   cleared on sign-out — signOut only emits SIGNED_OUT in-process,
   there is no bundle reload — so account B read account A's
   edges, and following someone from their profile left every
   search row still saying "Follow". Different chrome, same
   store: only the Spinner placeholder is ours.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { errorText, isRateLimited } from '@/shared/api'
import { useAuthGate } from '@/shared/session/AuthContext'
import { useCooldown } from '@/shared/hooks/useCooldown'
import { Button, ConfirmSheet, Spinner, toast, useSheetState } from '@/shared/ui'
import { useSocialStatus } from '@/features/profiles/components/useSocialStatus'
import { followUiOf } from '@/features/profiles/components/followState'
import { setFollow } from '@/features/profiles/components/followActions'

export interface FollowButtonProps {
  userId: string
  /** What to show until the shared status lands, when the caller already
   *  knows (a profile screen). Never written back into the store. */
  initial?: boolean
  size?: 'sm' | 'md'
  onChange?: (following: boolean) => void
  /** Ask before unfollowing — used for verified or large accounts. */
  confirmUnfollow?: boolean
  name?: string
}

export function FollowButton({
  userId, initial, size = 'sm', onChange, confirmUnfollow, name,
}: FollowButtonProps) {
  const gate = useAuthGate()
  const confirm = useSheetState()
  const [cooldown, startCooldown] = useCooldown() as [number, (e: any) => boolean]

  /* Keyed on userId, so a recycled row reads the new account's edge out of the
     store instead of keeping the previous person's face. `error` is not
     surfaced: a status that will not load must not block the row, and the
     un-followed face is the recoverable guess (the write is idempotent at
     worst) where the followed one is not. */
  const { status, error } = useSocialStatus(gate === 'allow' ? userId : null)
  const following = status ? status.isFollowing : error ? false : (initial ?? null)
  /* Private accounts: a pending request reads "Requested"; "Follow back" when they follow you. */
  const ui = status ? followUiOf(status) : null
  const requested = ui === 'requested'
  const confirmCancel = useSheetState()

  const [busy, setBusy] = React.useState(false)
  const alive = React.useRef(true)
  React.useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const apply = async (next: boolean) => {
    setBusy(true)
    onChange?.(next)
    try {
      /* The shared write (followActions.setFollow) adopts `updatedStatus` into the
         one relationship store, so the profile behind this row agrees without a
         second request; a private account comes back as a request. */
      await setFollow(userId, next, { wasFollowing: !!following })
    } catch (e: any) {
      onChange?.(!next)
      if (alive.current) {
        if (isRateLimited(e)) startCooldown(e)
        toast.error(errorText(e))
      }
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  /* A control that 401s is worse than no control. */
  if (gate !== 'allow') return null

  if (following === null) {
    return <View style={{ width: 84, height: 32, justifyContent: 'center' }}><Spinner /></View>
  }

  const label = cooldown > 0 ? `${cooldown}s`
    : following ? 'Following'
      : requested ? 'Requested'
        : ui === 'follow_back' ? 'Follow back' : 'Follow'

  return (
    <>
      <Button
        label={label}
        size={size === 'md' ? 'md' : 'sm'}
        variant={following || requested ? 'secondary' : 'primary'}
        loading={busy}
        disabled={cooldown > 0}
        haptic="light"
        onPress={() => {
          if (requested) confirmCancel.open()
          else if (following && confirmUnfollow) confirm.open()
          else void apply(!following)
        }}
        style={{ minWidth: size === 'md' ? 104 : 88, justifyContent: 'center' }}
        accessibilityLabel={following ? `Unfollow ${name || 'this account'}` : requested ? `Cancel follow request to ${name || 'this account'}` : `Follow ${name || 'this account'}`}
      />
      <ConfirmSheet
        visible={confirm.visible}
        onClose={confirm.close}
        title={name ? `Unfollow ${name}?` : 'Unfollow?'}
        message="Their posts will stop appearing in your following feed."
        confirmLabel="Unfollow"
        destructive
        onConfirm={() => { confirm.close(); void apply(false) }}
      />
      <ConfirmSheet
        visible={confirmCancel.visible}
        onClose={confirmCancel.close}
        title="Cancel follow request?"
        message="They won't be told. You can ask to follow them again later."
        confirmLabel="Cancel request"
        onConfirm={() => { confirmCancel.close(); void apply(false) }}
      />
    </>
  )
}
