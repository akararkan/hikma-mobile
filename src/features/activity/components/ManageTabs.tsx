/* =========================================================
   Your activity, manage page: the three tabs and the bulk bar.

   Tabs: Posts · Comments · Likes, each with its count under the
   name (so a count like "10K+" never squeezes the label, even at
   200% text). Tap to switch; the screen also switches on a swipe.
   Counts ignore unavailable items (the server's rule) and show
   "10K+" at the cap.

   Bulk bar: one action at the bottom while selecting: Delete
   (Posts, Comments, in the destructive colour) or Unlike (Likes).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Skeleton, Text, Touchable, useScreenInsets } from '@/shared/ui'
import { countLabel } from '../lib/format'
import { MANAGE_TABS, type ManageTab } from '../lib/manageWire'
import { useManageText } from '../lib/useManageText'
import type { ManageKey } from '../lib/manageStrings'

export interface ManageTabsProps {
  value: ManageTab
  onChange: (tab: ManageTab) => void
  counts: Partial<Record<ManageTab, number>> | null
  countCap: number
}

export function ManageTabs({ value, onChange, counts, countCap }: ManageTabsProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useManageText()
  return (
    <View accessibilityRole="tablist" accessibilityLabel={tr('manage.tabs')} style={[styles.tabs, { borderBottomColor: c.separator }]}>
      {MANAGE_TABS.map(tab => {
        const active = tab === value
        const n = counts?.[tab]
        const label = tr(`manage.tab.${tab}` as ManageKey)
        const shown = n == null ? null : countLabel(n, countCap)
        return (
          <Touchable
            key={tab}
            onPress={() => onChange(tab)}
            feedback="dim"
            haptic="select"
            noAutoHitSlop
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={shown ? `${label}, ${shown}` : label}
            style={[styles.tab, { borderBottomColor: active ? c.accent : 'transparent' }]}
          >
            <Text variant="subhead" weight={active ? '700' : '500'} tone={active ? 'default' : 'muted'} numberOfLines={1} align="center">{label}</Text>
            {shown != null ? (
              <Text variant="footnote" weight={active ? '700' : '500'} tone={active ? 'default' : 'muted'} numberOfLines={1} align="center">{shown}</Text>
            ) : <Skeleton width={28} height={12} radius={6} />}
          </Touchable>
        )
      })}
    </View>
  )
}

export function ManageBulkBar({ tab, count, busy, onAct }: { tab: ManageTab; count: number; busy?: boolean; onAct: () => void }) {
  const t = useTheme()
  const c = t.colors
  const insets = useScreenInsets()
  const { t: tr } = useManageText()
  const unlike = tab === 'likes'
  const label = tr(unlike ? 'manage.action.unlike' : 'manage.action.delete')
  return (
    <View style={[styles.bar, { backgroundColor: c.bg, borderTopColor: c.separator, paddingBottom: Math.max(insets.bottom, space.md), paddingHorizontal: t.layout.screenPadding }]}>
      <Button
        label={count > 0 ? `${label} (${count})` : label}
        icon={unlike ? 'heart' : 'trash'}
        variant={unlike ? 'secondary' : 'danger'}
        size="lg"
        block
        disabled={count === 0 || busy}
        onPress={onAct}
        accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2, borderBottomWidth: 2, paddingHorizontal: space.xs },
  bar: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
})
