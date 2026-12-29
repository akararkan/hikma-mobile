/* =========================================================
   ComposeFab — the one "make something" affordance.

   This app creates several different things (post, reel, story,
   research paper, question). A single "New post" button hides
   most of them, so the FAB opens the ONE Create hub — an
   AppSheet owned by features/create (CreateHubHost), opened
   through shared/navigation/createHubStore. Long-press opens it
   too, for fast access on repeat use.

   It is a FAB rather than a tab because it is an action, not a
   destination — a chooser sitting behind a tab reads as a tab
   that failed to load. QELAT dress: a 56pt lapis plate with
   the fab setback (crowned 18 / rooted 8), a drawn 1px edge
   and letterpress press — no shadow, no glow. It sits 16pt
   above the solid tab bar and slides off-screen while a list
   is scrolling down, which is the only time it is in the way.
   ========================================================= */
import React from 'react'
import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { openCreateHub } from '@/shared/navigation/createHubStore'
import { Icon, Touchable, fireHaptic } from '@/shared/ui'

const FAB_SIZE = 56

export interface ComposeFabProps {
  /** Drive from the list's scroll direction: 1 visible, 0 tucked away. */
  visible?: boolean
  /** Extra bottom offset when the screen has its own bar above the tabs. */
  bottomOffset?: number
}

export function ComposeFab({ visible = true, bottomOffset = 0 }: ComposeFabProps) {
  const t = useTheme()
  const c = t.colors
  const insets = useSafeAreaInsets()

  /* Letterpress: the Touchable seats the plate 1pt; the fill swap to the
     pressed role belongs to the owner (kiln rule: dark BRIGHTENS). */
  const [pressed, setPressed] = React.useState(false)

  const bottom = insets.bottom + t.layout.tabBarHeight + 16 + bottomOffset

  /* Hide-on-scroll: translateY off-screen riding the sheet spring (a big
     travel earns the softer settle) — no scale, no fade; plates move, they
     do not shrink. Reduced motion cuts. */
  const shown = useSharedValue(1)
  React.useEffect(() => {
    if (t.prefs.reducedMotion) shown.value = visible ? 1 : 0
    else shown.value = withSpring(visible ? 1 : 0, t.motion.sheetSpring)
  }, [visible])   // eslint-disable-line react-hooks/exhaustive-deps

  const anim = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - shown.value) * (bottom + FAB_SIZE) }],
  }))

  /* The plate never scales (DESIGN.md §8.2) — the + glyph dips instead,
     the same licence the tab icons hold. */
  const press = useSharedValue(0)
  const iconAnim = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.1 }] }))
  const seat = (down: boolean) => {
    setPressed(down)
    if (t.prefs.reducedMotion) press.value = down ? 1 : 0
    else press.value = withSpring(down ? 1 : 0, t.motion.spring)
  }

  return (
    <>
      <Animated.View
        pointerEvents={visible ? 'box-none' : 'none'}
        style={[
          styles.wrap,
          { bottom, zIndex: t.zIndex.fab },
          anim,
        ]}
      >
        <Touchable
          onPress={() => { fireHaptic('medium'); openCreateHub() }}
          onLongPress={() => { fireHaptic('medium'); openCreateHub() }}
          onPressIn={() => seat(true)}
          onPressOut={() => seat(false)}
          feedback="scale"
          noAutoHitSlop
          accessibilityLabel="Create"
          style={[
            styles.fab,
            setback(t.shape.fab),
            {
              backgroundColor: pressed ? c.accentPressed : c.accent,
              borderWidth: t.rule.course,
              borderColor: c.accentPressed,
            },
          ]}
        >
          <Animated.View style={iconAnim}>
            <Icon name="add" size={28} color={c.textOnAccent} />
          </Animated.View>
        </Touchable>
      </Animated.View>

    </>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', right: 16, left: 16, alignItems: 'flex-end' },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    /* iOS-only smoothing on the setback corners; inert on Android. */
    borderCurve: 'continuous',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md2, paddingHorizontal: space.xl, paddingVertical: space.md2 },
  glyph: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  flex: { flex: 1 },
})
