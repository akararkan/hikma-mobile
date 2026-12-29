/* =========================================================
   ReactionSheet — the long-press reaction picker.

   Four words, not a wall of faces. A tap on Like in the bar still
   likes; a long press lands here to say HOW. Choosing the reaction
   you already have takes it back. The type is stored server-side; the
   like and its counter exist exactly once whichever you pick.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { withAlpha } from '@/shared/theme/colors'
import { space } from '@/shared/theme/tokens'
import { Icon, Sheet, Text, Touchable, fireHaptic } from '@/shared/ui'
import { REACTIONS, type ReactionType } from '@/features/posts/components/reactions'

export function ReactionSheet({
  visible, onClose, current, onPick,
}: {
  visible: boolean
  onClose: () => void
  current?: string | null
  onPick: (type: ReactionType) => void
}) {
  const t = useTheme()
  const c = t.colors
  return (
    <Sheet visible={visible} onClose={onClose} title="React" scrollable={false}>
      <View style={styles.row}>
        {REACTIONS.map(r => {
          const active = current === r.type
          const color = r.color(c)
          return (
            <Touchable
              key={r.type}
              feedback="dim"
              noAutoHitSlop
              accessibilityLabel={r.label}
              accessibilityState={{ selected: active }}
              onPress={() => { fireHaptic('light'); onPick(r.type); onClose() }}
              style={styles.cell}
            >
              <View style={[styles.disc, { backgroundColor: withAlpha(color, active ? 0.22 : 0.1), borderColor: active ? color : 'transparent' }]}>
                <Icon name={r.icon} size={26} color={color} filled={active} />
              </View>
              <Text variant="footnote" weight={active ? '600' : '400'} tone={active ? 'default' : 'secondary'}>{r.label}</Text>
            </Touchable>
          )
        })}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: space.md2, paddingHorizontal: space.sm },
  cell: { alignItems: 'center', gap: space.xs2, minWidth: 64, minHeight: 44 },
  disc: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
})
