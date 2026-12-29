/* A person in a public list (popular people, people search): avatar, name, @handle. Opens the public profile. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { Avatar, Icon, Text, Touchable } from '@/shared/ui'
import { assetUrl } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import type { GuestAuthor } from '../types'
import { useGuestText } from '../lib/useGuestText'

export function PersonRow({ person }: { person: GuestAuthor }) {
  const router = useRouter()
  const t = useTheme()
  const { t: tx } = useGuestText()
  return (
    <Touchable
      onPress={() => router.push(`/u/${person.username}` as Href)}
      accessibilityRole="button"
      accessibilityLabel={`${person.displayName}${person.verified ? `, ${tx('profile.verified')}` : ''}, @${person.username}`}
      style={styles.row}
    >
      <Avatar uri={person.avatarUrl ? assetUrl(person.avatarUrl) : null} name={person.displayName} seed={person.id} size="md" />
      <View style={styles.text}>
        <View style={styles.nameLine}>
          <Text variant="headline" numberOfLines={1} style={styles.name} align="ui">{person.displayName}</Text>
          {person.verified ? <Icon name="verified" size={15} color={t.colors.accent} /> : null}
        </View>
        <Text variant="subhead" tone="muted" numberOfLines={1} align="ui">@{person.username}</Text>
      </View>
    </Touchable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md2, paddingVertical: space.sm2, minHeight: 56 },
  text: { flex: 1 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  name: { flexShrink: 1 },
})
