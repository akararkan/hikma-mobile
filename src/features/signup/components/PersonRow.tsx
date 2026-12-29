/* One suggested person: avatar, name, @username, why they are shown, and a Follow button. Never a phone number; the reason line is the server's key ("From your contacts"). */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { space } from '@/shared/theme/tokens'
import { Avatar, Button, Text, VerifiedMark } from '@/shared/ui'
import { reasonLine, type SuggestedAccount, type SuggestFollow } from '@/features/suggestions/lib/suggestion'
import { useOnboardingText } from '../lib/useOnboardingText'

export function PersonRow({ account, follow, onFollow }: { account: SuggestedAccount; follow: SuggestFollow; onFollow: () => void }) {
  const { t: tr } = useOnboardingText()
  const reason = reasonLine(account.reason)
  const on = follow === 'following' || follow === 'requested'
  return (
    <View style={styles.row}>
      {/* The row reads as one sentence; the button stays its own control. */}
      <View accessible accessibilityLabel={tr('onb.follow.a11y', { name: account.displayName, username: account.username, reason })} style={styles.who}>
        <Avatar uri={account.avatarUrl} name={account.displayName} seed={account.id} size={48} />
        <View style={styles.text}>
          <View style={styles.nameLine}>
            <Text variant="bodyStrong" align="auto" numberOfLines={1} style={styles.shrink}>{account.displayName}</Text>
            {account.verified ? <VerifiedMark size={13} /> : null}
          </View>
          <Text variant="footnote" tone="muted" align="auto" numberOfLines={1}>@{account.username}</Text>
          <Text variant="footnote" tone="muted" align="ui" numberOfLines={2}>{reason}</Text>
        </View>
      </View>
      <Button
        label={follow === 'following' ? tr('onb.follow.following') : follow === 'requested' ? tr('onb.follow.requested') : tr('onb.follow.follow')}
        onPress={onFollow}
        variant={on ? 'secondary' : 'primary'}
        size="sm"
        style={styles.button}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  text: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  shrink: { flexShrink: 1 },
  button: { minWidth: 92 },
})
