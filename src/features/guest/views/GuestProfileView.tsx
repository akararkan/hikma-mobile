/* =========================================================
   A public profile for a guest (docs/guest/BRIEF.md 4.1, 5.3):
   exactly nine fields (id, username, name, picture, bio, verified,
   the three counts), the person's public posts, and the numbers of
   followers and following WITHOUT lists. Follow and Message open
   the gate; there is no menu, no block, no report here (report is
   gated too, from the post).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api, assetUrl } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Button, Header, Icon, Screen, Spinner, Text } from '@/shared/ui'
import { GuestPostGrid } from '../components/GuestPostGrid'
import { PagesNotice } from '../components/PagesState'
import { useGuestPages } from '../hooks/useGuestPages'
import { openGuestSettings } from '../lib/gateBus'
import { openGuestShare } from '../lib/shareBus'
import { useGuestText } from '../lib/useGuestText'
import type { GuestFailure, GuestPost, GuestProfile } from '../types'

type Phase = { kind: 'loading' } | { kind: 'ready'; profile: GuestProfile } | { kind: 'fail'; failure: GuestFailure }

export function GuestProfileView({ username }: { username: string | null }) {
  const { t, tn } = useGuestText()
  const th = useTheme()
  const [phase, setPhase] = React.useState<Phase>({ kind: 'loading' })
  const [nonce, setNonce] = React.useState(0)

  React.useEffect(() => {
    if (!username) { setPhase({ kind: 'fail', failure: { kind: 'not_available' } }); return }
    let live = true
    setPhase({ kind: 'loading' })
    void api.guest.profile(username).then(res => {
      if (!live) return
      setPhase(res.ok ? { kind: 'ready', profile: res.value } : { kind: 'fail', failure: res.failure })
    })
    return () => { live = false }
  }, [username, nonce])

  const ready = phase.kind === 'ready' ? phase.profile : null
  const pages = useGuestPages<GuestPost>(
    cursor => api.guest.profilePosts(ready?.username ?? '', { cursor }), p => p.id,
    { enabled: !!ready, deps: [ready?.username] },
  )

  const header = ready ? (
    <View style={styles.head}>
      <Avatar uri={ready.avatarUrl ? assetUrl(ready.avatarUrl) : null} name={ready.displayName} seed={ready.id} size="xl" />
      <View style={styles.nameLine}>
        <Text variant="title2" serif weight="700" align="center" numberOfLines={2} accessibilityRole="header">{ready.displayName}</Text>
        {ready.verified ? <Icon name="verified" size={18} color={th.colors.accent} /> : null}
      </View>
      <Text variant="callout" tone="muted" align="center">@{ready.username}</Text>
      {ready.bio ? <Text variant="body" align="center" style={styles.bio}>{ready.bio}</Text> : null}
      <Text variant="subhead" tone="muted" align="center" style={styles.counts}>
        {[tn('profile.followers', ready.followersCount), tn('profile.following', ready.followingCount), tn('profile.postCount', ready.postsCount)].join('  ·  ')}
      </Text>
      <View style={styles.actions}>
        <Button label={t('profile.follow')} variant="primary" size="md" onPress={() => { requireAccount('follow', { kind: 'profile', id: ready.id }) }} style={styles.action} />
        <Button label={t('profile.message')} variant="secondary" size="md" onPress={() => { requireAccount('message', { kind: 'profile', id: ready.id }) }} style={styles.action} />
        <Button label={t('profile.share')} variant="secondary" size="md" onPress={() => openGuestShare({ kind: 'profile', username: ready.username, id: ready.id })} style={styles.action} />
      </View>
    </View>
  ) : null

  return (
    <Screen background="plain">
      <Header title={ready ? `@${ready.username}` : ''} back actions={[{ icon: 'settings', onPress: openGuestSettings, label: t('settings.open') }]} />
      {phase.kind === 'loading' ? <View style={{ paddingVertical: 48 }}><Spinner size="large" /></View> : null}
      {phase.kind === 'fail'
        ? <PagesNotice state={phase.failure.kind} retryAfterSec={phase.failure.kind === 'rate_limited' ? phase.failure.retryAfterSec : undefined} onRetry={() => setNonce(n => n + 1)} empty={{ title: t('unavailable.title') }} />
        : null}
      {ready && header ? <GuestPostGrid pages={pages} header={header} empty={{ title: t('profile.posts.empty') }} /> : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', paddingHorizontal: space.xl, paddingVertical: space.lg, gap: space.xs2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, marginTop: space.sm },
  bio: { marginTop: space.sm },
  counts: { marginTop: space.sm },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.md, alignSelf: 'stretch' },
  action: { flex: 1 },
})
