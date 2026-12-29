/* =========================================================
   AppSheet — THE bottom sheet (create-flow brief §4).

   One component for everything that slides up from the bottom:
   action menus, confirmations, pickers, comments, the create hub,
   the layout-options sheet, every story sheet. `Sheet`, `ActionSheet`
   and `ConfirmSheet` (ui/Sheet.tsx) are thin wrappers over this, so
   no feature builds its own.

   WHAT IT ADDS TO THE OLD SHEET
     · detents — `fit` (height of content), `half` (~50%) and
       `full` (~92%, below the status bar) — any subset; drag snaps
       to the nearest, a fast flick (~500 px/s) moves one detent in
       the flick direction (appSheetLogic.ts, unit-tested).
     · scroll handoff, rubber band past the top detent, soft
       resistance before dismiss, nesting depth <= 2.
     · keyboard: the footer rides above it; a text field in a sheet
       below `full` grows it to `full`, and closing the keyboard
       restores the previous detent.
     · modal / non-modal. Non-modal draws no scrim and leaves the
       screen behind usable (story replies, the sticker tray); it is
       rendered IN PLACE (not in a native Modal), so declare it
       inside the screen it belongs to.
     · `pauseHost` — a story/video host pauses while any sheet is
       open (ui/sheetHost.tsx).
     · >= 840 px wide it becomes a centred panel (same component).
     · accessibility: the handle is a real button ("Drag to resize")
       that cycles detents, a screen-reader step action, announced
       open + detent changes, `accessibilityViewIsModal`, focus moved
       to the title, a visible Close button, reduced motion -> fade.

   COORDINATES. In fixed mode the plate is laid out at the height of
   its tallest detent and moved with translateY; `offset` is how far
   it is pushed down from fully expanded (0 = tallest). A plain `fit`
   sheet keeps the old natural layout (height from content, capped).

   BRAND. QELAT chrome is unchanged: `surfaceRaised` plate, the 18/0
   setback, the ziggurat crown as the handle (36x4 pill), the double
   rule under the title. No yellow in any state.
   ========================================================= */
import React from 'react'
import {
  BackHandler, Keyboard, Modal, Platform, ScrollView, StyleSheet, View, useWindowDimensions,
  type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle,
} from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useDockInset } from '@/shared/hooks/useDockInset'
import { announce, focusOn } from '@/shared/theme/announce'
import { motion, setback, space, zIndex } from '@/shared/theme/tokens'
import { Text } from '@/shared/ui/Text'
import { Icon } from '@/shared/ui/Icon'
import { Touchable, fireHaptic } from '@/shared/ui/Touchable'
import { DoubleRule, ZigguratCrown } from '@/shared/ui/ornaments'
import { useSheetHost } from '@/shared/ui/sheetHost'
import {
  FULL_RATIO, NATIVE_DISMISS_MS, PANEL_MAX_WIDTH, constrainDrag, createSheetStack, cycleDetent, fullHeight, openDelay,
  plateHeight, presentationFor, resolveSnap, resolveStops, stepDetent, stopIndexFor, stopOffsets,
  type Detent, type DetentStop,
} from '@/shared/ui/appSheetLogic'

export type { Detent } from '@/shared/ui/appSheetLogic'

/* Masonry ease (motion.out): fast arrival, dead stop. Module scope so gesture
   worklets capture the factory instead of rebuilding it. No spring: a sheet
   feels heavy, so it does not bounce (§4.7). */
const MASONRY = Easing.bezier(...motion.out)

/* One stack for the whole app: depth is about what is on screen, not which
   screen declared it. */
const stack = createSheetStack()
let lastOpenEndsAt = 0
/** When the last closing MODAL sheet's native window is gone; a new sheet must not present before then (iOS). */
let lastCloseEndsAt = 0
const OPEN_MS = 240      // §4.7: open/close 200–300 ms
const CLOSE_MS = 220
const SNAP_MS = 170      // §4.7: detent snaps 150–200 ms

/** Where the title bar's Close button sits. The brief puts it on the START side
 *  (it mirrors with the layout); flip this one constant to move every sheet. */
const CLOSE_SIDE: 'start' | 'end' = 'start'

export interface AppSheetControls {
  /** Close without a result. */
  close: () => void
  /** Return a value to the caller (`onResult`), then close. */
  submit: (value: unknown) => void
  detent: Detent
  setDetent: (d: Detent) => void
  /** 1 = first sheet, 2 = opened over another. */
  depth: number
}

const ControlsContext = React.createContext<AppSheetControls | null>(null)

/** For content inside a sheet: close it, hand a value back, or resize it. */
export function useAppSheetControls(): AppSheetControls {
  const c = React.useContext(ControlsContext)
  if (!c) throw new Error('useAppSheetControls must be used inside an <AppSheet>')
  return c
}

export interface AppSheetProps<R = unknown> {
  visible: boolean
  onClose: () => void
  /** Required for accessibility; hidden visually when `hideTitle`. */
  title: string
  hideTitle?: boolean
  subtitle?: string
  /** Allowed snap heights, any subset. Default ['fit']. */
  detents?: readonly Detent[]
  initialDetent?: Detent
  /** true: scrim + focus trap. false: screen behind stays usable (rendered in place). */
  modal?: boolean
  /** Swipe, scrim tap, Android back, Close button. false for a critical step. */
  dismissible?: boolean
  /** Drag handle (default true). */
  handle?: boolean
  /** Sticky slot under the title bar. */
  header?: React.ReactNode
  /** Sticky slot above the keyboard; holds the primary actions. */
  footer?: React.ReactNode
  scrollable?: boolean
  contentStyle?: StyleProp<ViewStyle>
  onDetentChange?: (detent: Detent) => void
  onResult?: (result: R) => void
  /** Pause the surrounding host (story viewer…). 'auto' = pause when a host exists. */
  pauseHost?: boolean | 'auto'
  /** Grow to the tallest detent while the keyboard is open. Default true. */
  growOnKeyboard?: boolean
  closeSide?: 'start' | 'end'
  /** Natural-layout cap as a fraction of the screen (legacy `Sheet.maxHeightRatio`). */
  maxHeightRatio?: number
  /** No handle and no title bar — full-bleed content (menus, confirms, pickers). */
  bare?: boolean
  /** 'glass': a near-opaque Oxford-night plate (no blur library is installed, so it is layered
   *  translucent fills + a sky hairline) with a light scrim, for sheets that sit over media and
   *  bring their OWN header and light text (the reel caption panel). Default 'solid' = unchanged. */
  surface?: 'solid' | 'glass'
  /** false: keep the handle but draw no title bar (the title is then screen-reader only). Default true. */
  titleBar?: boolean
  /** Screen-reader focus lands here when the sheet opens, instead of on the title (a destructive confirm points it at Cancel). */
  initialFocusRef?: React.RefObject<View | null>
  children?: React.ReactNode
}

export function AppSheet<R = unknown>({
  visible, onClose, title, hideTitle = false, subtitle,
  detents = ['fit'], initialDetent, modal = true, dismissible = true, handle = true,
  header, footer, scrollable = true, contentStyle, onDetentChange, onResult,
  pauseHost = 'auto', growOnKeyboard = true, closeSide = CLOSE_SIDE,
  maxHeightRatio = FULL_RATIO, bare = false, titleBar: showTitleBar = true, surface = 'solid', initialFocusRef, children,
}: AppSheetProps<R>) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const id = React.useId()
  const insets = useSafeAreaInsets()
  const dock = useDockInset()
  const { width: winW, height: screenH } = useWindowDimensions()
  const panel = presentationFor(winW) === 'panel'
  const reduced = t.prefs.reducedMotion
  const glass = surface === 'glass'

  /* Durations resolve on the JS side and are captured by the worklets: t.ms is
     a plain closure and must never run on the UI thread. */
  const openMs = t.ms(OPEN_MS)
  const closeMs = t.ms(CLOSE_MS)
  const snapMs = t.ms(SNAP_MS)

  const natural = !panel && detents.length === 1 && detents[0] === 'fit'
  const needsMeasure = !natural && !panel && detents.includes('fit')

  /* ---- state ---- */
  const [mounted, setMounted] = React.useState(false)
  const [ready, setReady] = React.useState(false)
  const [contentH, setContentH] = React.useState<number | null>(null)
  const [kbH, setKbH] = React.useState(0)
  const startDetent: Detent = initialDetent ?? detents[0] ?? 'fit'
  const [detentName, setDetentName] = React.useState<Detent>(startDetent)
  const [liveMsg, setLiveMsg] = React.useState('')
  const [depth, setDepth] = React.useState(1)

  /* ---- shared values ---- */
  const y = useSharedValue(screenH)
  const scrim = useSharedValue(0)
  const fade = useSharedValue(reduced ? 0 : 1)
  const dismissing = useSharedValue(false)
  const scrollY = useSharedValue(0)
  const startY = useSharedValue(0)
  const canDrag = useSharedValue(true)
  const atTop = useSharedValue(true)

  /* ---- geometry ---- */
  /* `detents` is a fresh array literal at most call sites, so its CONTENT is the memo key. */
  const detentKey = detents.join(',')
  const stops = React.useMemo(
    () => resolveStops(natural || panel ? ['fit'] : (detentKey.split(',') as Detent[]), { screenH, topInset: insets.top, keyboardH: kbH, contentH }),
    [natural, panel, detentKey, screenH, insets.top, kbH, contentH],
  )
  const fullH = fullHeight({ screenH, topInset: insets.top, keyboardH: kbH })
  const plateH = plateHeight(stops)
  const offsets = React.useMemo(() => (natural || panel ? [0] : stopOffsets(stops)), [natural, panel, stops])
  const topOff = offsets[0]
  const lowestOff = offsets[offsets.length - 1]
  const dismissY = natural || panel ? screenH : plateH + Math.max(dock, 0) + 24
  const stopIdx = stopIndexFor(stops, detentName)            // stops are ascending by height
  const targetOffset = natural || panel ? 0 : offsets[offsets.length - 1 - stopIdx]
  const draggable = !panel

  /* Refs the JS callbacks read without re-subscribing. */
  const latest = React.useRef({ onClose, onDetentChange, onResult, stops, detentName, dismissible })
  React.useEffect(() => {
    latest.current = { onClose, onDetentChange, onResult, stops, detentName, dismissible }
  })
  const titleRef = React.useRef<View>(null)
  const opened = React.useRef(false)
  const measure = React.useRef({ plate: 0, body: 0, inner: 0 })

  const host = useSheetHost()
  const pausesHost = pauseHost === true || (pauseHost === 'auto' && !!host)

  /* ---- lifecycle: open ---- */
  React.useEffect(() => {
    if (!visible) return
    const { depth: d, exceeded } = stack.push(id)
    setDepth(d)    // eslint-disable-line react-hooks/set-state-in-effect -- registers the sheet's nesting depth in the step that mounts it
    if (exceeded && __DEV__) {
      console.warn(`[AppSheet] "${title}" is nesting level ${d}. Maximum depth is 2 — a third sheet is a design smell; make it a page.`)
    }
    const now = Date.now()
    const wait = openDelay(now, lastOpenEndsAt, lastCloseEndsAt)   // waits for the first's animation and for a closing modal to be gone
    lastOpenEndsAt = now + wait + openMs
    const timer = setTimeout(() => setMounted(true), wait)
    return () => clearTimeout(timer)
  }, [visible])   // eslint-disable-line react-hooks/exhaustive-deps

  /* Pause the host for as long as the sheet is on screen. */
  React.useEffect(() => {
    if (!visible || !pausesHost || !host) return
    host.acquire(id)
    return () => host.release(id)
  }, [visible, pausesHost, host, id])

  /* Content measured (or not needed): the open animation may start. */
  React.useEffect(() => {
    if (!mounted || ready) return
    if (!needsMeasure || contentH !== null) {
      setReady(true)    // eslint-disable-line react-hooks/set-state-in-effect -- the open animation starts in the step the content has measured
      return
    }
    const id2 = setTimeout(() => setReady(true), 80)   // never wait on a measurement forever
    return () => clearTimeout(id2)
  }, [mounted, ready, needsMeasure, contentH])

  React.useEffect(() => {
    if (!mounted || !ready || !visible || opened.current) return
    opened.current = true
    dismissing.set(false)
    scrim.set(withTiming(1, { duration: openMs }))
    if (reduced) {
      y.set(targetOffset)
      fade.set(0)
      fade.set(withTiming(1, { duration: t.ms(motion.fast) }))
    } else {
      y.set(screenH)
      y.set(withTiming(targetOffset, { duration: openMs, easing: MASONRY }))
    }
    setLiveMsg(`${title} ${tr('sheet.opened')}`)
    announce(`${title} ${tr('sheet.opened')}`)
    const f = setTimeout(() => focusOn(initialFocusRef?.current ?? titleRef.current), openMs + 60)
    return () => clearTimeout(f)
  }, [mounted, ready, visible])   // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- lifecycle: close ---- */
  React.useEffect(() => {
    if (visible || !mounted) return
    if (modal) lastCloseEndsAt = Math.max(lastCloseEndsAt, Date.now() + closeMs + 30 + NATIVE_DISMISS_MS)
    scrim.set(withTiming(0, { duration: closeMs }))
    if (!dismissing.get()) {
      if (reduced) fade.set(withTiming(0, { duration: t.ms(motion.fast) }))
      else y.set(withTiming(dismissY, { duration: closeMs, easing: MASONRY }))
    }
    const done = setTimeout(() => {
      stack.remove(id)
      opened.current = false
      measure.current = { plate: 0, body: 0, inner: 0 }
      setMounted(false)
      setReady(false)
      setContentH(null)
      setDetentName(startDetent)
    }, closeMs + 30)
    return () => clearTimeout(done)
  }, [visible, mounted])   // eslint-disable-line react-hooks/exhaustive-deps

  /* A sheet that unmounts without closing must not strand the stack. */
  React.useEffect(() => () => { stack.remove(id) }, [id])

  /* ---- re-sync when geometry changes under an open sheet (measure, rotation, keyboard) ---- */
  React.useEffect(() => {
    if (!opened.current || !visible || dismissing.get()) return
    if (reduced) y.set(targetOffset)
    else y.set(withTiming(targetOffset, { duration: snapMs, easing: MASONRY }))
  }, [targetOffset, screenH])   // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- Android back: only the top sheet answers, and only if dismissible ---- */
  React.useEffect(() => {
    if (!visible) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!stack.isTop(id)) return false
      if (latest.current.dismissible) latest.current.onClose()
      return true
    })
    return () => sub.remove()
  }, [visible, id])

  /* ---- keyboard: grow to the tallest detent, restore afterwards ---- */
  const beforeKeyboard = React.useRef<Detent | null>(null)
  React.useEffect(() => {
    if (!visible) return
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const show = Keyboard.addListener(showEvt, e => {
      setKbH(e.endCoordinates?.height ?? 0)
      const s = latest.current.stops
      if (growOnKeyboard && s.length > 1 && !natural) {
        const top = s[s.length - 1].detent
        if (latest.current.detentName !== top) {
          beforeKeyboard.current = latest.current.detentName
          setDetentName(top)
        }
      }
    })
    const hide = Keyboard.addListener(hideEvt, () => {
      setKbH(0)
      if (beforeKeyboard.current) {
        setDetentName(beforeKeyboard.current)
        beforeKeyboard.current = null
      }
    })
    return () => { show.remove(); hide.remove() }
  }, [visible, growOnKeyboard, natural])

  /* ---- actions ---- */
  const requestClose = React.useCallback(() => { latest.current.onClose() }, [])

  const label = React.useCallback((s: readonly { detent: Detent }[], d: Detent) => {
    const i = stopIndexFor(s as readonly DetentStop[], d)
    if (s.length < 2) return ''
    if (i === s.length - 1) return tr('sheet.expanded')
    if (i === 0) return tr('sheet.collapsed')
    return tr('sheet.half')
  }, [tr])

  const commitDetent = React.useCallback((next: Detent) => {
    if (next === latest.current.detentName) return
    setDetentName(next)
    beforeKeyboard.current = null
    fireHaptic('select')
    latest.current.onDetentChange?.(next)
    const msg = label(latest.current.stops, next)
    if (msg) { setLiveMsg(msg); announce(msg) }
  }, [label])

  const commitIndex = React.useCallback((offsetIdx: number) => {
    const s = latest.current.stops
    const stop = s[s.length - 1 - offsetIdx]
    if (stop) commitDetent(stop.detent)
  }, [commitDetent])

  const goTo = React.useCallback((d: Detent) => {
    const s = latest.current.stops
    const idx = stopIndexFor(s, d)
    const off = stopOffsets(s)[s.length - 1 - idx]
    if (reduced) y.set(off)
    else y.set(withTiming(off, { duration: snapMs, easing: MASONRY }))
    commitDetent(s[idx].detent)
  }, [reduced, snapMs, commitDetent, y])

  const controls = React.useMemo<AppSheetControls>(() => ({
    close: requestClose,
    submit: value => { latest.current.onResult?.(value as R); requestClose() },
    detent: detentName,
    setDetent: goTo,
    depth,
  }), [requestClose, detentName, goTo, depth])

  /* ---- gestures ----
     Deliberately NOT memoized (same reasoning as the old Sheet): one instance,
     rebuilt on open/close; every candidate dep is a shared value the hook lint
     would rather we did not write to. */
  const bodyScroll = React.useMemo(() => Gesture.Native(), [])

  const makePan = (fromBody: boolean) => Gesture.Pan()
    .enabled(draggable)
    .activeOffsetY([-10, 10])
    .onBegin(() => {
      startY.set(y.get())
      /* A drag that starts mid-list scrolls the list; only a drag from the top
         of the list moves the sheet. Header and footer drags always move it. */
      canDrag.set(!fromBody || scrollY.get() <= 0)
      atTop.set(y.get() <= topOff + 1)
    })
    .onUpdate(e => {
      if (!canDrag.get()) return
      /* At the tallest detent an upward drag from the body is the list's. */
      if (fromBody && atTop.get() && e.translationY < 0) return
      y.set(constrainDrag(startY.get() + e.translationY, topOff, lowestOff, dismissible))
    })
    .onEnd(e => {
      if (!canDrag.get()) return
      if (fromBody && atTop.get() && e.translationY < 0 && y.get() <= topOff + 1) return
      const r = resolveSnap({ offsets, dismissOffset: dismissY, y: y.get(), velocityY: e.velocityY, dismissible })
      if (r.kind === 'dismiss') {
        /* Committed: fly out from where the finger let go; the flag keeps the
           close effect from retiming an exit that is already in flight. */
        dismissing.set(true)
        y.set(withTiming(dismissY, { duration: snapMs, easing: MASONRY }))
        runOnJS(requestClose)()
      } else {
        y.set(withTiming(offsets[r.index], { duration: reduced ? 1 : snapMs, easing: MASONRY }))
        runOnJS(commitIndex)(r.index)
      }
    })

  /* The gesture builders only capture callbacks (`requestClose`, `commitIndex`);
     the refs those read are touched when a gesture FIRES, never during render. */
  // eslint-disable-next-line react-hooks/refs -- see above
  const panHead = makePan(false)
  // eslint-disable-next-line react-hooks/refs -- see above
  const panFoot = makePan(false)
  // eslint-disable-next-line react-hooks/refs -- see above
  const panBody = makePan(true).simultaneousWithExternalGesture(bodyScroll)

  const plateStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
    opacity: reduced ? fade.get() : 1,
  }))
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: scrim.get() * interpolate(y.get(), [lowestOff, dismissY], [1, 0], 'clamp'),
  }))

  if (!mounted) return null

  /* ---- measurement (fixed mode with a `fit` detent) ---- */
  const remeasure = () => {
    const m = measure.current
    if (!needsMeasure || !m.plate || !m.body || !m.inner) return
    const chrome = m.plate - m.body
    const next = Math.round(chrome + m.inner)
    setContentH(cur => (cur !== null && Math.abs(cur - next) < 2 ? cur : next))
  }

  const barVisible = showTitleBar && !bare
  const closeButton = dismissible && barVisible ? (
    <Touchable
      onPress={requestClose}
      feedback="scale"
      noAutoHitSlop
      accessibilityRole="button"
      accessibilityLabel={tr('sheet.close')}
      style={styles.closeBtn}
    >
      <Icon name="close" size={20} color={c.accentText} />
    </Touchable>
  ) : null

  const handleBtn = handle && !bare ? (
    <Touchable
      onPress={() => goTo(cycleDetent(latest.current.stops, latest.current.detentName))}
      feedback="none"
      noAutoHitSlop
      hitSlop={{ top: 14, bottom: 14, left: 60, right: 60 }}
      accessible={stops.length > 1 && draggable}
      importantForAccessibility={stops.length > 1 && draggable ? 'yes' : 'no-hide-descendants'}
      accessibilityRole="adjustable"
      accessibilityLabel={tr('sheet.dragToResize')}
      accessibilityValue={{ text: label(stops, detentName) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => {
        const dir = e.nativeEvent.actionName === 'increment' ? 1 : -1
        goTo(stepDetent(latest.current.stops, latest.current.detentName, dir))
      }}
      style={styles.grabberWrap}
    >
      <ZigguratCrown />
    </Touchable>
  ) : null

  const titleBar = barVisible ? (
    <>
      <View style={[styles.titleBar, closeSide === 'end' && { flexDirection: 'row-reverse' }]}>
        {closeButton}
        <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title} style={{ flex: 1 }}>
          {hideTitle ? (
            <Text variant="title3" style={styles.hiddenTitle}>{title}</Text>
          ) : (
            <>
              {/* §6 Sheet: titles are title3 Lora 700 — the explicit weight keeps
                  both script paths on the 700 face. */}
              <Text variant="title3" serif weight="700" align="ui">{title}</Text>
              {subtitle ? <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xxs }}>{subtitle}</Text> : null}
            </>
          )}
        </View>
      </View>
      <DoubleRule />
    </>
  ) : (
    /* A bare sheet has no visible title bar; the title is still the screen reader's anchor. */
    <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={title} style={styles.hiddenTitle} />
  )

  const Body = scrollable ? ScrollView : View
  const bodyProps = scrollable
    ? {
      bounces: false,
      keyboardShouldPersistTaps: 'handled' as const,
      showsVerticalScrollIndicator: false,
      contentContainerStyle: { paddingBottom: space.sm },
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { scrollY.set(e.nativeEvent.contentOffset.y) },
      scrollEventThrottle: 16,
    }
    : {}

  const inner = (
    <View
      onLayout={e => { measure.current.inner = e.nativeEvent.layout.height; remeasure() }}
      style={contentStyle}
    >
      {children}
    </View>
  )
  const body = (
    <Body
      {...(bodyProps as any)}
      onLayout={(e: { nativeEvent: { layout: { height: number } } }) => { measure.current.body = e.nativeEvent.layout.height; remeasure() }}
      style={natural ? { flexShrink: 1 } : { flex: 1, minHeight: 0 }}
    >
      {inner}
    </Body>
  )

  const footerNode = footer ? (
    <GestureDetector gesture={panFoot}>
      <View
        style={{
          padding: t.layout.screenPadding,
          paddingBottom: Math.max(dock, 12),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: c.separator,
        }}
      >
        {footer}
      </View>
    </GestureDetector>
  ) : null

  const plate = (
    <ControlsContext.Provider value={controls}>
      <Animated.View
        accessibilityViewIsModal={modal}
        importantForAccessibility="yes"
        onAccessibilityEscape={dismissible ? requestClose : undefined}
        onLayout={e => { measure.current.plate = e.nativeEvent.layout.height; remeasure() }}
        style={[
          styles.plate,
          {
            backgroundColor: glass ? GLASS_PLATE : c.surfaceRaised,
            paddingBottom: footer ? 0 : Math.max(dock, 10),
          },
          glass ? styles.glassEdge : null,
          panel
            ? { ...styles.panel, width: Math.min(PANEL_MAX_WIDTH, winW - 48), maxHeight: Math.min(fullH, 720), borderRadius: t.radius.sheet }
            : { ...setback(t.shape.sheet), ...(natural ? { maxHeight: screenH * maxHeightRatio } : { height: plateH }) },
          plateStyle,
        ]}
      >
        {/* Second layer of the glass: an Oxford-blue tint that fades toward the top, under the content. */}
        {glass ? (
          <LinearGradient
            colors={GLASS_TINT}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <GestureDetector gesture={panHead}>
          <View>
            {handleBtn}
            {titleBar}
            {header}
          </View>
        </GestureDetector>

        <GestureDetector gesture={panBody}>
          <View style={natural ? { flexShrink: 1 } : { flex: 1, minHeight: 0 }}>
            {scrollable ? <GestureDetector gesture={bodyScroll}>{body}</GestureDetector> : body}
          </View>
        </GestureDetector>

        {footerNode}

        {/* Android announces detent changes through this live region; iOS goes
            through announce(). 1x1, never display:none (that is skipped). */}
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={liveMsg}
          style={styles.liveRegion}
        />
      </Animated.View>
    </ControlsContext.Provider>
  )

  const scrimNode = modal ? (
    <Animated.View
      pointerEvents="auto"
      style={[StyleSheet.absoluteFill, { backgroundColor: glass ? GLASS_SCRIM : c.sheetScrim }, scrimStyle]}
    >
      <Touchable
        onPress={dismissible ? requestClose : undefined}
        feedback="none"
        noAutoHitSlop
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={tr('sheet.close')}
        accessibilityElementsHidden={!dismissible}
      >
        <View />
      </Touchable>
    </Animated.View>
  ) : null

  /* The card rides the keyboard: a native Modal's window does not resize
     (statusBarTranslucent + edge-to-edge), so a sheet with a TextInput would
     otherwise keep its input UNDER the keyboard. */
  const layer = panel ? (
    <View style={[StyleSheet.absoluteFill, styles.panelLayer]} pointerEvents="box-none">{plate}</View>
  ) : (
    <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {plate}
    </KeyboardAvoidingView>
  )

  if (!modal) {
    /* Non-modal: rendered in place — the screen behind stays touchable outside the plate. */
    return (
      <View style={[StyleSheet.absoluteFill, { direction: t.dir, zIndex: zIndex.sheet }]} pointerEvents="box-none">
        {layer}
      </View>
    )
  }

  return (
    <Modal transparent visible animationType="none" onRequestClose={() => { if (dismissible) requestClose() }} statusBarTranslucent>
      {/* UI-M-001: a Modal is a separate root — it does not inherit the app's direction. */}
      <View style={[StyleSheet.absoluteFill, { direction: t.dir }]}>
        {scrimNode}
        {layer}
      </View>
    </Modal>
  )
}

/* ---------------------------------------------------------
   useAppSheet — the imperative opener, for sheets that carry
   a subject (a long-press target) or return a value.

     const sheet = useAppSheet<Post, Layout>()
     sheet.open(post)
     <AppSheet {...sheet.sheetProps} title="Layout">…</AppSheet>
     sheet.result  // last value the sheet submitted
   --------------------------------------------------------- */
export function useAppSheet<P = void, R = unknown>() {
  const [visible, setVisible] = React.useState(false)
  const [payload, setPayload] = React.useState<P | null>(null)
  const [result, setResult] = React.useState<R | null>(null)
  const open = React.useCallback((p?: any) => {
    /* A press event is not a payload — passing `open` straight to onPress must
       not park the synthetic event where the sheet expects its subject. */
    const value = p && typeof p === 'object' && 'nativeEvent' in p ? null : (p ?? null)
    setPayload(value as P | null)
    setResult(null)
    setVisible(true)
  }, [])
  const close = React.useCallback(() => setVisible(false), [])
  const onResult = React.useCallback((r: R) => setResult(r), [])
  return {
    visible, payload, result, open, close,
    /** Spread onto <AppSheet>: `visible`, `onClose` and `onResult`. */
    sheetProps: { visible, onClose: close, onResult } as { visible: boolean; onClose: () => void; onResult: (r: R) => void },
  }
}

/* The glass surface (reel caption panel): Oxford night #0A1422 at 97% (whatever plays or sits behind never shows
   through the text), an Oxford-blue tint on top, a sky hairline on the top edge, and a dim scrim that keeps the video
   visible above the panel but moves the eye to the text. */
const GLASS_PLATE = 'rgba(10,20,34,0.97)'
const GLASS_TINT = ['rgba(0,33,71,0.55)', 'rgba(0,33,71,0.10)'] as const
const GLASS_SCRIM = 'rgba(0,0,0,0.45)'

const styles = StyleSheet.create({
  glassEdge: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(185,214,242,0.32)', overflow: 'hidden' },
  plate: { position: 'absolute', start: 0, end: 0, bottom: 0, borderCurve: 'continuous' },
  panel: { position: 'relative', start: undefined, end: undefined, bottom: undefined, alignSelf: 'center' },
  panelLayer: { justifyContent: 'center', alignItems: 'center' },
  grabberWrap: { alignItems: 'center', paddingTop: space.sm, paddingBottom: space.xs2 },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.xxs,
    paddingBottom: space.sm,
    minHeight: 48,
  },
  /* 44x44: the brief's touch target (never below 24). */
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hiddenTitle: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  liveRegion: { position: 'absolute', width: 1, height: 1, opacity: 0.01 },
})
