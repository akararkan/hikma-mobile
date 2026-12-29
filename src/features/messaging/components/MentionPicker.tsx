/* =========================================================
   @mention picker — a strip above the composer.

   Opens only on a real `@token` (start of text or after
   whitespace — so an e-mail address never opens it), filters the
   group's members, and inserts `@handle `. `@everyone` is offered
   to admins only (the server refuses it for members) and the
   strip says it rings the whole group.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Icon, Text, Touchable } from '@/shared/ui'

export interface MentionCandidate { userId: string; handle: string; fullName: string; _author?: any }

export function MentionPicker({
  query, members, canMentionEveryone, onPick,
}: {
  query: string
  members: MentionCandidate[]
  canMentionEveryone: boolean
  onPick: (handle: string) => void
}) {
  const t = useTheme()
  const c = t.colors
  const q = query.toLowerCase()
  const hits = React.useMemo(
    () => members.filter(m => !q || m.handle.toLowerCase().includes(q) || m.fullName.toLowerCase().includes(q)).slice(0, 12),
    [members, q],
  )
  const showEveryone = canMentionEveryone && (!q || 'everyone'.startsWith(q))
  if (!hits.length && !showEveryone) return null

  return (
    <View style={[styles.wrap, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityLabel="Mention someone">
      <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {showEveryone ? (
          <Touchable onPress={() => onPick('everyone')} feedback="dim" noAutoHitSlop accessibilityLabel="Mention everyone in the group" style={styles.item}>
            <View style={[styles.everyone, { backgroundColor: c.accentSoft }]}><Icon name="people" size={16} color={c.accentText} /></View>
            <Text variant="footnote" align="ui" weight="600">everyone</Text>
          </Touchable>
        ) : null}
        {hits.map(m => (
          <Touchable key={m.userId} onPress={() => onPick(m.handle.replace(/^@/, ''))} feedback="dim" noAutoHitSlop accessibilityLabel={`Mention ${m.fullName}`} style={styles.item}>
            <Avatar uri={m._author?.avatar ?? m._author?.avatarUrl ?? null} name={m.fullName} seed={m.userId} size="xs" />
            <View>
              <Text variant="footnote" align="ui" weight="600" numberOfLines={1}>{m.fullName}</Text>
              <Text variant="micro" tone="muted" align="ui" numberOfLines={1}>{m.handle.startsWith('@') ? m.handle : `@${m.handle}`}</Text>
            </View>
          </Touchable>
        ))}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderWidth: StyleSheet.hairlineWidth, marginBottom: space.xs2 },
  row: { padding: space.xs2, gap: space.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, paddingHorizontal: space.xs2, minHeight: 40 },
  everyone: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
})
