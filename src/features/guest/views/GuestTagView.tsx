/* =========================================================
   A tag page for a guest: the public posts with that tag in the
   normal post card, and a Follow control that opens the gate
   (the core gates `follow` on tags; the target is a safe key,
   lib/tagKey.ts, while the tag itself rides in the return path).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { space } from '@/shared/theme/tokens'
import { Button, Header, Screen, Text } from '@/shared/ui'
import { GuestPostList } from '../components/GuestPostList'
import { useGuestPages } from '../hooks/useGuestPages'
import { tagTargetKey } from '../lib/tagKey'
import { useGuestText } from '../lib/useGuestText'
import type { GuestPost } from '../types'

export function GuestTagView({ tag }: { tag: string | null }) {
  const { t } = useGuestText()
  const name = (tag ?? '').replace(/^#/, '')
  const key = tagTargetKey(name)
  const pages = useGuestPages<GuestPost>(cursor => api.guest.tag(name, { cursor }), p => p.id, { enabled: !!name, deps: [name] })
  /* The tag as it is written (İstanbul, not istanbul): read off the posts that carry it; the route text stands in until one loads. */
  const written = pages.items.flatMap(p => p.tags).find(x => x.tag === name.toLowerCase() || x.tag === name)?.displayName
  const shownName = written || name
  return (
    <Screen background="plain">
      <Header title={shownName ? `#${shownName}` : t('tag.title')} back />
      <GuestPostList
        pages={pages}
        empty={{ title: t('tag.empty') }}
        header={key ? (
          <View style={styles.bar}>
            <Text variant="headline" numberOfLines={1} style={styles.name} align="ui">{`#${shownName}`}</Text>
            <Button label={t('profile.follow')} variant="primary" size="md" accessibilityLabel={t('tag.follow')} onPress={() => { requireAccount('follow', { kind: 'tag', id: key }) }} />
          </View>
        ) : null}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md2, paddingVertical: space.sm2 },
  name: { flex: 1 },
})
