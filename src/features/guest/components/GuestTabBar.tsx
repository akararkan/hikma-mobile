/* =========================================================
   The tab bar a guest sees (docs/guest/BRIEF.md 4.2):

     Reels · Home · Explore · Create · Chats · Me

   Reels, Home and Explore are real tabs. Create, Chats and Me need
   an account: tapping them opens the gate sheet and the selected tab
   does NOT change (the bar keeps showing where the person is). Labels
   are always drawn, every target is at least 44 pt, and nothing is
   rounded. On Reels the bar is the black stage plate, as for members.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { requireAccount } from '@/shared/session/gatePort'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Crenellation, Icon, Text, Touchable, fireHaptic, type IconName } from '@/shared/ui'
import { emitTabRetap } from '@/shared/navigation/tabEvents'
import { STAGE } from '@/features/reels/components/skin'
import { openRouteGate } from '../lib/gateActions'
import { CORE } from '../lib/routeMap'
import type { GuestKey } from '../lib/strings'
import { useGuestText } from '../lib/useGuestText'

type Slot = { id: string; route: string | null; icon: IconName; label: GuestKey; gate: 'none' | 'create' | 'chats' | 'me' }

/* The order is the design: Reels first. `route: null` = Create, which is not a tab. */
const SLOTS: readonly Slot[] = [
  { id: 'reels', route: 'reels', icon: 'reels', label: 'tab.reels', gate: 'none' },
  { id: 'index', route: 'index', icon: 'home', label: 'tab.home', gate: 'none' },
  { id: 'explore', route: 'explore', icon: 'search', label: 'tab.explore', gate: 'none' },
  { id: 'create', route: null, icon: 'addCircle', label: 'tab.create', gate: 'create' },
  { id: 'chat', route: 'chat', icon: 'chat', label: 'tab.chats', gate: 'chats' },
  { id: 'profile', route: 'profile', icon: 'profile', label: 'tab.me', gate: 'me' },
]

const IMMERSIVE = { bg: STAGE.black, active: STAGE.fg, idle: STAGE.fgMuted } as const

export function GuestTabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme()
  const c = t.colors
  const insets = useSafeAreaInsets()
  const { t: tx } = useGuestText()
  const height = t.layout.tabBarHeight + Math.max(insets.bottom, 8)
  const active = state.routes[state.index]?.name ?? 'reels'
  const immersive = active === 'reels'

  const press = (slot: Slot) => {
    if (slot.gate === 'create') { fireHaptic('light'); requireAccount('create', null); return }
    if (slot.gate === 'chats') { fireHaptic('light'); openRouteGate(CORE.chats); return }
    if (slot.gate === 'me') { fireHaptic('light'); openRouteGate(CORE.me); return }
    const route = state.routes.find(r => r.name === slot.route)
    if (!route) return
    if (route.name === active) { if (emitTabRetap(route.name)) fireHaptic('light'); return }
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
    if (!event.defaultPrevented) { fireHaptic('select'); navigation.navigate(route.name as never) }
  }

  return (
    <View style={[styles.bar, immersive ? { backgroundColor: IMMERSIVE.bg } : { backgroundColor: c.tabBarBg, borderTopColor: c.separator, borderTopWidth: t.rule.course }]}>
      <View style={[styles.row, { height, paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
        {SLOTS.map(slot => {
          const focused = slot.route === active
          const color = immersive ? (focused ? IMMERSIVE.active : IMMERSIVE.idle) : focused ? c.accentInk : c.textMuted
          return (
            <Touchable
              key={slot.id}
              onPress={() => press(slot)}
              feedback="none"
              noAutoHitSlop
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={tx(slot.label)}
              style={styles.item}
            >
              {focused ? <View style={styles.cren} pointerEvents="none"><Crenellation color={immersive ? IMMERSIVE.active : undefined} /></View> : null}
              <Icon name={slot.icon} size={24} filled={focused} color={color} />
              <Text variant="micro" color={color} align="center" numberOfLines={1} style={styles.label}>{tx(slot.label)}</Text>
            </Touchable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', start: 0, end: 0, bottom: 0 },
  row: { flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: space.xxs },
  cren: { position: 'absolute', top: 0, alignSelf: 'center' },
  label: { maxWidth: '100%' },
})
