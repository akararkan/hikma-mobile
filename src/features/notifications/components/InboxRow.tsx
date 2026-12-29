/* =========================================================
   One inbox row (brief §6.2), v2.

     avatar (single, or a stack of up to 3 for aggregated rows) · server-rendered sentence · relative time
     · trailing element on the END side: a true-shape thumbnail, OR inline Follow back / Accept / Decline.
     unread: a soft accent tint + an accent dot (never yellow).

   Inline actions are optimistic and idempotent: the first tap flips the local state at once, a second tap while in
   flight (or after) does nothing, and a failure rolls back with a message. ONE accessible element per row with a
   composed label and actions (open, delete, mark read). Actions live behind a visible ⋯ button (and long-press); there is NO horizontal swipe.
   Memoized: handlers are item-first, so the list hands every row the same function identities.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { api, errorText } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, space } from '@/shared/theme/tokens'
import { Avatar, AvatarStack, Button, IconButton, Text, Touchable, toast } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { setFollow } from '@/features/profiles/components/followActions'
import type { InboxItem } from '../lib/inboxModel'
import { relativeTime, rowAccessibilityLabel } from '../lib/text'

export interface InboxRowProps {
  item: InboxItem
  now: number
  onOpen: (item: InboxItem) => void
  onLongPress: (item: InboxItem) => void
  onDelete: (item: InboxItem) => void
  onMarkRead: (item: InboxItem) => void
}

type Act = 'idle' | 'working' | 'followed' | 'accepted' | 'declined'

export const InboxRow = React.memo(function InboxRow({ item, now, onOpen, onLongPress, onDelete, onMarkRead }: InboxRowProps) {
  const { t, i18n } = useTranslation()
  const th = useTheme()
  const c = th.colors
  const [act, setAct] = React.useState<Act>('idle')
  const lock = React.useRef(false)

  const time = relativeTime(t as never, item.createdAt, now, d => d.toLocaleDateString(i18n.language))
  const label = rowAccessibilityLabel(t as never, item.text, time, item.unread)
  const kind = item.actionable?.kind
  const target = item.actionable?.targetUserId

  /* Idempotent + optimistic: `lock` swallows a second tap; the state flips immediately; failure restores it. */
  const run = async (next: Act, fn: () => Promise<unknown>) => {
    if (lock.current || act !== 'idle') return
    lock.current = true
    setAct(next)
    try { await fn() } catch (e) { setAct('idle'); toast.error(errorText(e)) } finally { lock.current = false }
  }
  const followBack = () => target && run('followed', () => setFollow(target, true))
  const accept = () => target && run('accepted', () => api.users.approveFollowRequest(target))
  const decline = () => target && run('declined', () => api.users.declineFollowRequest(target))

  const actors = item.actors
  const lead = actors[0]

  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityActions={[
        { name: 'activate', label: t('notif.inbox.rowOpen') },
        { name: 'delete', label: t('notif.inbox.delete') },
        ...(item.unread ? [{ name: 'markRead', label: t('notif.inbox.markAllRead') }] : []),
      ]}
      onAccessibilityAction={e => {
        if (e.nativeEvent.actionName === 'activate') onOpen(item)
        else if (e.nativeEvent.actionName === 'delete') onDelete(item)
        else if (e.nativeEvent.actionName === 'markRead') onMarkRead(item)
      }}
      style={[styles.row, item.unread ? { backgroundColor: c.accentSofter } : null]}
    >
      <Touchable
        feedback="none" noAutoHitSlop
        onPress={() => onOpen(item)} onLongPress={() => onLongPress(item)}
        accessible={false} importantForAccessibility="no-hide-descendants"
        style={styles.main}
      >
        <View style={styles.avatar}>
          {actors.length > 1
            ? <AvatarStack users={actors.map(a => ({ id: a.id, avatarUrl: a.image, name: a.name }))} size={32} max={3} />
            : <Avatar uri={lead?.image} name={lead?.name} seed={lead?.id} size="md" quiet />}
        </View>
        <View style={styles.text}>
          <Text variant="callout" numberOfLines={3} align="auto" weight={item.unread ? '600' : '400'}>{item.text}</Text>
          <Text variant="footnote" tone="muted" align="auto">{time}</Text>
        </View>
        {item.unread ? <View style={[styles.dot, { backgroundColor: c.accent }]} accessibilityElementsHidden importantForAccessibility="no" /> : null}
      </Touchable>

      {/* Trailing element — END side, so it mirrors in RTL. */}
      {kind === 'FOLLOW_BACK' ? (
        act === 'idle' || act === 'working'
          ? <Button label={t('notif.inbox.followBack')} size="sm" variant="primary" quiet onPress={followBack} />
          : <Text variant="footnote" tone="muted">{t('notif.inbox.followed')}</Text>
      ) : kind === 'ACCEPT_DECLINE' ? (
        act === 'accepted' || act === 'declined'
          ? <Text variant="footnote" tone="muted">{t(act === 'accepted' ? 'notif.inbox.accepted' : 'notif.inbox.declined')}</Text>
          : (
            <View style={styles.pair}>
              <Button label={t('notif.inbox.accept')} size="sm" variant="primary" quiet onPress={accept} />
              <Button label={t('notif.inbox.decline')} size="sm" variant="secondary" quiet onPress={decline} />
            </View>
          )
      ) : item.thumbnailUrl ? (
        /* True shape in a reserved 48 box (contain): the list never shifts when the image arrives. */
        <View style={[styles.thumb, { backgroundColor: c.surfaceSunken }]}>
          <RemoteImage source={item.thumbnailUrl} style={StyleSheet.absoluteFill} contentFit="contain" fallback="hidden" />
        </View>
      ) : null}

      {/* The ONE place the row's actions live (no horizontal swipe): a visible ⋯ at the far END (mirrors in RTL).
          44-px target; quiet = no press highlight that sticks on touch. Long-press opens the same sheet. */}
      <IconButton
        name="more" size={20} quiet haptic="light"
        color={c.textMuted}
        accessibilityLabel={t('notif.inbox.moreOptions')}
        onPress={() => onLongPress(item)}
        style={styles.more}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  /* One fixed slot (a stack of 3 at 32 px is ≈72 wide): every row's text starts on the same line. */
  avatar: { width: 72, alignItems: 'flex-start' },
  text: { flex: 1, gap: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pair: { gap: space.xs },
  more: { width: 44, height: 44, marginEnd: -space.xs },
  thumb: { width: 48, height: 48, borderRadius: radius.sm, overflow: 'hidden' },
})
