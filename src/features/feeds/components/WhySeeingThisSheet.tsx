/* =========================================================
   WhySeeingThisSheet — "Why am I seeing this?"

   Every suggestion can be explained in plain words, and every
   explanation comes with the controls that act on it: show fewer
   like this, mute that friend's activity, or open the
   feed preferences. The reasons are re-checked by the server when you
   ask — a friend who has since stopped sharing is not named.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { useFeedText } from '@/features/feeds/services/feedText'
import { space } from '@/shared/theme/tokens'
import { Callout, GroupFooter, ListRow, RowGroup, Sheet, SkeletonList, Text, toast } from '@/shared/ui'

interface Why {
  reasons: { code: string; i18nKey: string; params?: Record<string, any> }[]
  controls: { id: string; i18nKey: string; params?: Record<string, any> }[]
}

export function WhySeeingThisSheet({
  visible, onClose, postId, onFeedback, contentType,
}: {
  visible: boolean
  onClose: () => void
  postId: string | null
  /** RESEARCH / QUESTION items explain themselves through the type-neutral endpoint. */
  contentType?: 'POST' | 'RESEARCH' | 'QUESTION'
  /** Called after a control that changes the feed, so the screen can drop the row. */
  onFeedback?: (kind: 'SHOW_FEWER' | 'MUTE_FRIEND_ACTIVITY', postId: string) => void
}) {
  const router = useRouter()
  const text = useFeedText()
  /* Keyed by the post it was fetched for, so a stale answer for another post
     is never shown and nothing has to be cleared synchronously. */
  const [res, setRes] = React.useState<{ id: string; why?: Why; failed?: boolean } | null>(null)
  const current = res && res.id === postId ? res : null
  const why = current?.why ?? null
  const failed = !!current?.failed

  React.useEffect(() => {
    if (!visible || !postId) return
    let alive = true
    ;(api.feed.why(postId, contentType) as Promise<Why>)
      .then(w => { if (alive) setRes({ id: postId, why: w }) })
      .catch(() => { if (alive) setRes({ id: postId, failed: true }) })
    return () => { alive = false }
  }, [visible, postId, contentType])

  const run = async (id: string, params?: Record<string, any>) => {
    if (!postId) return
    try {
      if (id === 'SHOW_FEWER') {
        await api.feed.feedback({ postId, kind: 'SHOW_FEWER', scope: 'POST', contentType })
        toast.ok("We'll show fewer posts like this")
        onFeedback?.('SHOW_FEWER', postId)
      } else if (id === 'MUTE_FRIEND_ACTIVITY' && params?.actorId) {
        await api.feed.muteFriendActivity(String(params.actorId))
        toast.ok('Friend activity muted')
        onFeedback?.('MUTE_FRIEND_ACTIVITY', postId)
      } else if (id === 'MANAGE_PREFERENCES') {
        router.push('/settings/privacy/activity-sharing')
      }
      onClose()
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Why am I seeing this?">
      <View style={styles.body}>
        {!why && !failed ? <SkeletonList count={3} /> : null}
        {failed ? <Callout tone="info" title="Couldn't load the reason">Try again in a moment.</Callout> : null}
        {why ? (
          <>
            {why.reasons.map(r => (
              <Text key={r.code} variant="body" style={styles.reason}>{text(r.i18nKey, r.params)}</Text>
            ))}
            <RowGroup>
              {/* Topics were removed from the app (owner, 2026-12-26): a server "mute this topic" control is not offered. */}
              {why.controls.filter(ctl => ctl.id !== 'MUTE_TOPIC').map(ctl => (
                <ListRow
                  key={ctl.id}
                  title={text(ctl.i18nKey, ctl.params) || ctl.id}
                  icon={ctl.id === 'MANAGE_PREFERENCES' ? 'settings' : ctl.id === 'MUTE_FRIEND_ACTIVITY' ? 'people' : 'minus'}
                  accessory={{ kind: 'chevron' }}
                  onPress={() => { void run(ctl.id, ctl.params) }}
                />
              ))}
            </RowGroup>
            <GroupFooter>Hiding or muting only changes what you see. Nobody is told.</GroupFooter>
          </>
        ) : null}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingBottom: space.md, gap: space.sm2 },
  reason: { paddingHorizontal: space.md, paddingTop: space.xs2 },
})
