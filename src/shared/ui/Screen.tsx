/* =========================================================
   Screen chrome — the header, the safe-area frame, the
   segmented control and the top tab bar.

   expo-router's own header is not used anywhere in this app.
   Almost every screen here needs something the stock header
   cannot do — an avatar and a presence line in the title, a
   trailing row of three icon buttons, a live-count badge — so
   there is one header component and `headerShown: false`
   throughout. One header beats a stock one plus twenty
   overrides.

   QELAT chrome (DESIGN.md §6): the header is a solid
   `headerBg` plate — never blurred, never shadowed. Its
   bottom edge is the drawn DOUBLE RULE; the large-title
   variant carries the WARP RULE and may lay the brick course
   behind itself. Depth is line-work, not elevation.
   ========================================================= */
import React from 'react'
import {
  RefreshControl, ScrollView, StyleSheet, View,
  type ScrollViewProps, type StyleProp, type ViewStyle,
} from 'react-native'
import { KeyboardAwareScrollView, KeyboardStickyView, useKeyboardState } from 'react-native-keyboard-controller'
import Animated, { Easing, LinearTransition, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  consumedBy, footerPadding, NOTHING_CONSUMED, remainingInsets,
  type Consumed, type Edge, type Insets,
} from '@/shared/ui/screenInsets'
import { useRouter } from 'expo-router'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { contentClamp, motion, setback, space } from '@/shared/theme/tokens'
import { Text } from '@/shared/ui/Text'
import { Icon, type IconName } from '@/shared/ui/Icon'
import { Touchable } from '@/shared/ui/Touchable'
import { IconButton } from '@/shared/ui/Button'
import { Badge } from '@/shared/ui/Chip'
import { BrickCourse, DoubleRule, WarpRule } from '@/shared/ui/ornaments'
import { sameBox, slideDuration, thumbBoxFor, type CellBox } from '@/shared/ui/segmentedGeometry'

const masonry = Easing.bezier(...motion.out)

/* ---------------------------------------------------------
   Screen — the frame. Owns the background colour and the
   safe-area padding so no screen re-derives them. The ground
   is clay (`bg`); media containers letterbox on #000, never
   on the ground — clay casts photos.
   --------------------------------------------------------- */

/** Which system-bar edges the nearest <Screen> above this point already padded for. */
const ScreenInsetsContext = React.createContext<Consumed>(NOTHING_CONSUMED)

/** The insets a hand-built piece of chrome (a custom header, a toolbar) still has to pad for: the
 *  device's safe area minus whatever an enclosing <Screen edges> already consumed, and with the
 *  bottom inset dropped while the keyboard is open. Prefer <Header>/<ScreenFooter>; use this only
 *  when the chrome is bespoke. */
export function useScreenInsets(): Insets {
  const raw = useSafeAreaInsets()
  const consumed = React.useContext(ScreenInsetsContext)
  const keyboardVisible = useKeyboardState(k => k.isVisible)
  return remainingInsets(raw, consumed, keyboardVisible)
}

export interface ScreenProps {
  children?: React.ReactNode
  /** `sunken` for grouped/settings screens, `plain` for feeds and readers. */
  background?: 'plain' | 'sunken' | 'elevated' | 'transparent'
  /** Which system-bar edges the screen pads for — ONCE, natively. Use `['top','bottom']` on every
   *  screen that draws its own header and/or fixed bottom bar (composers, edit screens, onboarding,
   *  full-window modal routes): on Android 16 (edge-to-edge) nothing else keeps them out from under
   *  the status bar and the navigation bar. Leave it off when a shared <Header> owns the top and the
   *  tab bar owns the bottom. `left`/`right` are for landscape cutouts. A <Header> inside a screen
   *  that consumed `top` does not pad again, and <ScreenFooter> does not pad for a consumed `bottom`.
   *
   *  Native `SafeAreaView` measures where the view REALLY sits, so on an iPhone modal sheet (which
   *  starts below the status bar) the top inset is 0 and nothing doubles. */
  edges?: Edge[]
  style?: StyleProp<ViewStyle>
}

export function Screen({ children, background = 'plain', edges, style }: ScreenProps) {
  const t = useTheme()
  const parent = React.useContext(ScreenInsetsContext)
  const edgeKey = edges ? edges.join(',') : ''
  const consumed = React.useMemo(
    () => consumedBy(edgeKey ? (edgeKey.split(',') as Edge[]) : undefined, parent),
    [edgeKey, parent],
  )
  const bg =
    background === 'sunken' ? t.colors.bgSunken
      : background === 'elevated' ? t.colors.bgElevated
        : background === 'transparent' ? 'transparent'
          : t.colors.bg
  const frame = [{ flex: 1, backgroundColor: bg }, style]
  return (
    <ScreenInsetsContext.Provider value={consumed}>
      {edges && edges.length > 0 ? (
        <SafeAreaView edges={edges} style={frame}>{children}</SafeAreaView>
      ) : (
        <View style={frame}>{children}</View>
      )}
    </ScreenInsetsContext.Provider>
  )
}

/* ---------------------------------------------------------
   ScreenFooter — a fixed bottom bar (composer toolbar, submit bar, action bar). Pads for the
   navigation bar / home indicator exactly once, drops that padding while the keyboard is up, and
   (optionally) rides the keyboard. Replaces every hand-rolled `position:'absolute', bottom:0` bar and
   every `style={{ paddingBottom: insets.bottom }}` spacer.
   --------------------------------------------------------- */

export interface ScreenFooterProps {
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
  /** Ride the keyboard with keyboard-controller's sticky view. Needed on screens whose window does
   *  not resize for the keyboard (iOS, and Android when the screen scrolls under it). Default off:
   *  a footer in a flex column simply sits above a resized window. */
  rideKeyboard?: boolean
  /** The bar's own colour (so the nav-bar band reads as part of the bar, not as a gap). */
  background?: string
}

export function ScreenFooter({ children, style, rideKeyboard = false, background }: ScreenFooterProps) {
  const t = useTheme()
  const raw = useSafeAreaInsets()
  const consumed = React.useContext(ScreenInsetsContext)
  const keyboardVisible = useKeyboardState(k => k.isVisible)
  const pad = footerPadding(raw, consumed, keyboardVisible)
  const body = (
    <View style={[{ paddingBottom: pad, backgroundColor: background ?? t.colors.bg }, style]}>{children}</View>
  )
  return rideKeyboard ? <KeyboardStickyView offset={{ closed: 0, opened: 0 }}>{body}</KeyboardStickyView> : body
}

/* ---------------------------------------------------------
   Header.
   --------------------------------------------------------- */

export interface HeaderAction {
  icon: IconName
  onPress: () => void
  label: string
  badge?: number | null
  tone?: 'default' | 'accent' | 'danger'
  filled?: boolean
}

export interface HeaderProps {
  title?: string
  subtitle?: string
  /** Replaces the title block entirely — a conversation's avatar + name, a
   *  search field. */
  titleNode?: React.ReactNode
  back?: boolean | (() => void)
  /** A close × instead of a back chevron — for modally-presented screens. */
  closeButton?: boolean
  actions?: (HeaderAction | null | false)[]
  /** For content that scrolls beneath (pass `floating`). QELAT never blurs:
   *  the plate is the near-solid `headerBg` either way, so this is kept only
   *  so call sites need no edits. */
  translucent?: boolean
  floating?: boolean
  /** Show the DOUBLE RULE bottom edge — the drawn chrome line that replaced
   *  the hairline (and every shadow). Off for headers over media; callers
   *  that flip it on scroll offset get the scroll-past-8pt rule. Ignored
   *  when `large` is set — large headers take the rule from `collapsed`. */
  border?: boolean
  large?: boolean
  /** Large-title collapse (§6): at rest the large header carries the WARP
   *  RULE only. Callers flip this on scroll past 8pt — the large title folds
   *  away, the bar title takes over and the DOUBLE RULE lands on the edge. */
  collapsed?: boolean
  onTitlePress?: () => void
  /** For a header sitting on top of imagery: white glyphs, no background. */
  overlay?: boolean
  /** `soft` seats every trailing action on the quiet accent-wash circle —
   *  for root headers whose icons must read as buttons at a glance. */
  actionSurface?: 'none' | 'soft'
  style?: StyleProp<ViewStyle>
  /** A row rendered under the title — filter chips, a segmented control. */
  below?: React.ReactNode
}

export function Header({
  title, subtitle, titleNode, back, closeButton, actions = [],
  translucent = false, floating = false, border = true, large = false,
  collapsed = false, onTitlePress, overlay = false, actionSurface = 'none',
  style, below,
}: HeaderProps) {
  const t = useTheme()
  const c = t.colors
  const insets = useSafeAreaInsets()
  /* A <Screen edges top> above already padded for the status bar — padding again would double it. */
  const topConsumed = React.useContext(ScreenInsetsContext).top
  const router = useRouter()
  const list = actions.filter(Boolean) as HeaderAction[]

  const fg = overlay ? c.overlayText : c.text
  const goBack = typeof back === 'function' ? back : () => { if (router.canGoBack()) router.back() }

  /* Large-title collapse: the display block stays MOUNTED and folds by
     height + opacity — unmounting it dropped the whole chrome by the block's
     height in one frame, mid-scroll, on every large-title screen. The inner
     block is never height-constrained, so its onLayout always reports the
     natural height; until the first report the wrapper stays 'auto' (screens
     start expanded — collapse is scroll-driven). t.ms() already turns the
     fold into a cut under reduced motion. Non-large headers never render the
     block, so nothing here moves for them.

     AND THIS ONE STAYS A HEIGHT — it is the exception, so do not convert it.
     The header is a FLOW sibling above the list on every large-title screen
     (`<Screen><Header/><FlashList/></Screen>`); the header's height is the
     only thing putting the list's first pixel where it is. A translateY would
     slide the block up behind the bar and leave the list exactly where it sat,
     which deletes the fold's whole purpose: the content is supposed to come
     WITH it. Buying the transform means making the header absolute and giving
     all nine of those screens a contentInset of the EXPANDED height plus a
     scroll range that no longer matches their content — a cross-file rewrite
     of the scroll contract, not a style change. What did leave is the work
     that bought nothing: `overflow` is a constant and belongs in a StyleSheet
     rather than being re-sent with every frame of the fold, and the fold no
     longer fires on mount (see below). */
  const largeH = useSharedValue(0)
  const largeOpen = useSharedValue(collapsed ? 0 : 1)
  const foldMs = t.ms(t.motion.fast)
  const folded = React.useRef(collapsed)
  React.useEffect(() => {
    /* Only on a CHANGE. This effect used to also fire on mount, spending
       150ms of animated height — Yoga, every frame, for the whole header
       subtree — folding `collapsed` to the identical `collapsed` while the
       push transition was still running. And it depended on the whole theme
       object, so any prefs or scheme change replayed that fold for free. */
    if (folded.current === collapsed) return
    folded.current = collapsed
    largeOpen.value = withTiming(collapsed ? 0 : 1, { duration: foldMs, easing: masonry })
  }, [collapsed, largeOpen, foldMs])
  const largeStyle = useAnimatedStyle(() => ({
    opacity: largeOpen.value,
    height: largeH.value > 0 ? largeH.value * largeOpen.value : ('auto' as const),
  }))

  const content = (
    <>
      <View style={[styles.bar, { height: t.layout.headerHeight, paddingHorizontal: space.xs2 }]}>
        {back || closeButton ? (
          /* IconButton, not a raw Touchable: icons answer presses with the
             0.92 scale + accentSofter wash (§6 IconButton) and wear the
             interactive accentText ink; over imagery they take the
             sanctioned overlayChip + overlayText treatment. */
          <IconButton
            name={closeButton ? 'close' : t.isRTL ? 'forward' : 'back'}
            onPress={goBack}
            accessibilityLabel={closeButton ? 'Close' : 'Go back'}
            size={closeButton ? 24 : 26}
            surface={overlay ? 'overlay' : 'none'}
          />
        ) : <View style={{ width: 8 }} />}

        <View style={styles.titleWrap}>
          {titleNode ?? (
            <Touchable
              onPress={onTitlePress}
              disabled={!onTitlePress}
              feedback={onTitlePress ? 'dim' : 'none'}
              noAutoHitSlop
              style={{ alignItems: 'stretch' }}
            >
              {/* Lora 700, start-aligned — the title reads as a running
                  head, not a centred caption. */}
              {title && (!large || collapsed) ? (
                <Text variant="headline" serif weight="700" align="ui" numberOfLines={1} color={fg}>{title}</Text>
              ) : null}
              {subtitle ? (
                <Text
                  variant="caption"
                  align="ui"
                  numberOfLines={1}
                  color={overlay ? c.overlayTextMuted : c.textMuted}
                  style={{ marginTop: space.xxs }}
                >
                  {subtitle}
                </Text>
              ) : null}
            </Touchable>
          )}
        </View>

        <View style={styles.actions}>
          {list.map((a, i) => (
            /* Interactive header icons wear IconButton's accentText default
               (§6) — no ink override except danger; on-media headers take
               the overlay surface instead of a colour swap. */
            <IconButton
              key={i}
              name={a.icon}
              onPress={a.onPress}
              accessibilityLabel={a.label}
              badge={a.badge}
              filled={a.filled}
              size={22}
              surface={overlay ? 'overlay' : actionSurface}
              /* 'accent' = the full Oxford navy — the ACTIVE half of a toggle
                 pair (Saved's grid/list); default stays the link-blue
                 interactive ink, so the two states finally read apart. */
              color={a.tone === 'danger' ? c.danger : a.tone === 'accent' ? c.accentInk : undefined}
            />
          ))}
          {!list.length ? <View style={{ width: 8 }} /> : null}
        </View>
      </View>

      {large && title ? (
        <Animated.View style={[styles.largeFold, largeStyle]}>
          <View
            onLayout={e => { largeH.value = e.nativeEvent.layout.height }}
            style={{ paddingHorizontal: t.layout.screenPadding, paddingBottom: space.sm, paddingTop: space.xxs }}
          >
            <Text variant="display" align="ui" numberOfLines={1} color={fg}>{title}</Text>
            <WarpRule style={{ marginTop: space.xs2 }} />
          </View>
        </Animated.View>
      ) : null}

      {below}
    </>
  )

  const frame: StyleProp<ViewStyle> = [
    floating ? styles.floating : null,
    { paddingTop: topConsumed ? 0 : insets.top, zIndex: t.zIndex.header },
    style,
  ]

  return (
    <View style={[frame, { backgroundColor: overlay ? 'transparent' : c.headerBg }]}>
      {/* Root (large) headers carry the brick-course band behind their
          content — one ground texture per screen lives here. */}
      {large && !overlay ? <BrickCourse /> : null}
      {content}
      {/* §6: the large variant carries the WARP RULE at rest; the DOUBLE RULE
          arrives only once the title has collapsed on scroll. */}
      {(large ? collapsed : border) && !overlay ? <DoubleRule /> : null}
    </View>
  )
}

/* ---------------------------------------------------------
   SegmentedControl — the two-to-four-way switch. Feed's
   For you / Following, the profile's grid tabs, search types.
   The track is a sunken setback well; one bordered `surface`
   thumb slides between cells on the masonry curve.
   --------------------------------------------------------- */

export interface SegmentedControlProps<T extends string> {
  options: { value: T; label: string; icon?: IconName; badge?: number }[]
  value: T
  onChange: (v: T) => void
  /** `pill` sits in a track (settings, filters); `underline` is a tab bar. */
  variant?: 'pill' | 'underline'
  scrollable?: boolean
  style?: StyleProp<ViewStyle>
}

export function SegmentedControl<T extends string>({
  options, value, onChange, variant = 'pill', scrollable = false, style,
}: SegmentedControlProps<T>) {
  const t = useTheme()
  const c = t.colors

  /* Thumb geometry comes from each cell's onLayout. Those x-coordinates are
     PHYSICAL, so the thumb positions with `left` deliberately — logical
     `start` would double-flip in RTL.

     The thumb's box is plain React STATE (segmentedGeometry.ts), not three shared values
     written from the JS thread. That older version painted nothing on the Android dev build
     (the pill's visibility hung on an opacity write landing in order), leaving the white
     on-accent label of the ACTIVE tab on the light track. State means the pill exists on the
     first committed frame after the active cell is measured; only the slide between cells is
     animated (a Reanimated layout transition), so a failed animation can never hide it.
     First placement snaps, later ones slide, reduced motion never slides. */
  const cells = React.useRef<Partial<Record<T, CellBox>>>({}).current
  const motionMs = t.ms(t.motion.normal)
  const [thumb, setThumb] = React.useState<{ box: CellBox | null; ms: number }>({ box: null, ms: 0 })

  const syncThumb = React.useCallback((v: T) => {
    const next = thumbBoxFor(cells, v)
    setThumb(prev => (sameBox(prev.box, next)
      ? prev
      : { box: next, ms: slideDuration(prev.box, next, motionMs) }))
  }, [cells, motionMs])

  React.useEffect(() => { syncThumb(value) }, [value, syncThumb])

  const segments = options.map(o => {
    const active = o.value === value
    if (variant === 'underline') {
      return (
        <Touchable
          key={o.value}
          onPress={() => onChange(o.value)}
          feedback="dim"
          haptic="select"
          noAutoHitSlop
          /* "tab", not "button": both platforms then announce position-in-set
             alongside `selected` (the TabBar rule). */
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          style={[
            styles.tab,
            scrollable ? { paddingHorizontal: space.lg } : { flex: 1 },
            { borderBottomColor: active ? c.accent : 'transparent' },
          ]}
        >
          {o.icon ? <Icon name={o.icon} size={17} color={active ? c.text : c.textMuted} filled={active} /> : null}
          <Text
            variant="subhead"
            weight={active ? '700' : '500'}
            tone={active ? 'default' : 'muted'}
            numberOfLines={1}
            align="center"
          >
            {o.label}
          </Text>
          {o.badge ? (
            /* The shared unread-counter Badge (sanctioned pill #1) — the
               recipe stays single-sourced in Chip.tsx, never re-drawn here. */
            <Badge count={o.badge} />
          ) : null}
        </Touchable>
      )
    }
    return (
      <Touchable
        key={o.value}
        onPress={() => onChange(o.value)}
        feedback="none"
        haptic="select"
        noAutoHitSlop
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        onLayout={e => {
          const { x, width } = e.nativeEvent.layout
          cells[o.value] = { x, width }
          if (o.value === value) syncThumb(o.value)
        }}
        style={[
          styles.seg,
          { flex: scrollable ? undefined : 1, paddingHorizontal: scrollable ? 15 : 8 },
        ]}
      >
        {/* The thumb is the Oxford plate — the selection must be readable
            from arm's length, so the active cell wears on-accent ink over
            the sliding navy thumb; unselected cells stay muted. */}
        {o.icon ? <Icon name={o.icon} size={15} color={active ? c.textOnAccent : c.textMuted} filled={active} /> : null}
        <Text
          variant="subhead"
          weight={active ? '700' : '500'}
          color={active ? c.textOnAccent : undefined}
          tone={active ? undefined : 'muted'}
          numberOfLines={1}
          align="center"
        >
          {o.label}
        </Text>
      </Touchable>
    )
  })

  if (variant === 'underline') {
    const bar = (
      <View
        style={[
          styles.tabBar,
          scrollable ? null : { justifyContent: 'space-between' },
          { borderBottomColor: c.separator },
        ]}
      >
        {segments}
      </View>
    )
    if (!scrollable) return <View style={style}>{bar}</View>
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={style} contentContainerStyle={{ minWidth: '100%' }}>
        {bar}
      </ScrollView>
    )
  }

  const track = (
    <View
      style={[
        styles.track,
        {
          backgroundColor: c.surfaceSunken,
          ...setback(t.shape.buttonMd),
          borderCurve: 'continuous' as const,
        },
        scrollable ? null : style,
      ]}
    >
      {thumb.box ? (
        <Animated.View
          pointerEvents="none"
          layout={thumb.ms ? LinearTransition.duration(thumb.ms).easing(masonry) : undefined}
          style={[
            styles.thumb,
            {
              /* The Oxford plate, not a white card: white-on-white was the
                 "which tab am I on?" complaint. Border matches the fill so the
                 geometry stays identical to the old bordered thumb. */
              backgroundColor: c.accent,
              borderWidth: t.rule.course,
              borderColor: c.accent,
              ...setback(t.shape.buttonSm),
              borderCurve: 'continuous' as const,
              left: thumb.box.x,
              width: thumb.box.width,
            },
          ]}
        />
      ) : null}
      {segments}
    </View>
  )
  /* UI-M-015: a `scrollable` pill used to lay its natural-width cells in a plain
     row — four labels on a 320pt phone (or at large text) ran off the screen
     with no way to reach them (Tags, invite options). It scrolls now, like the
     underline variant always did. The thumb still positions from each cell's
     onLayout x, which is relative to the track inside the scroll content. */
  if (!scrollable) return track
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={style} contentContainerStyle={{ minWidth: '100%' }}>
      {track}
    </ScrollView>
  )
}

/* ---------------------------------------------------------
   RefreshableScroll — a ScrollView pre-wired with the app's
   refresh control colours. Lists use FlashList; static
   screens use this.

   KEYBOARD-AWARE, not RN's ScrollView: RN does not scroll a
   focused TextInput into view on iOS, and under Android
   edge-to-edge `adjustResize` no longer resizes the root — so
   a Field near the end of a long static screen (the "type
   @handle to confirm" on account deletion, the Save under
   live/manage) sat UNDER the keyboard with nothing left to
   scroll. KeyboardProvider is already mounted in _layout, so
   this is a drop-in. Horizontal rails opt out: a code-block
   scroller has no keyboard contract and the avoidance maths
   is vertical.
   --------------------------------------------------------- */

export function ScreenScroll({
  children, refreshing, onRefresh, contentContainerStyle, bottomOffset = 24, ...rest
}: ScrollViewProps & { refreshing?: boolean; onRefresh?: () => void; bottomOffset?: number }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  /* Spread into both branches rather than picking a component in a variable:
     one union-typed element loses prop checking for every call site. */
  const common: ScrollViewProps = {
    keyboardShouldPersistTaps: 'handled',
    showsVerticalScrollIndicator: false,
    /* `contentClamp` first so a caller's own contentContainerStyle can still
       override it. A no-op on every phone — 720pt only binds on a tablet or an
       unfolded foldable, where a full-bleed settings list otherwise runs its
       rows the whole width of the slab. */
    contentContainerStyle: [contentClamp, { paddingBottom: insets.bottom + space.xxl + space.xs }, contentContainerStyle],
    refreshControl: onRefresh ? (
      <RefreshControl
        refreshing={!!refreshing}
        onRefresh={onRefresh}
        tintColor={t.colors.textMuted}
        colors={[t.colors.accent]}
        progressBackgroundColor={t.colors.surface}
      />
    ) : undefined,
  }
  if (rest.horizontal) {
    return <ScrollView {...common} {...rest}>{children}</ScrollView>
  }
  return (
    <KeyboardAwareScrollView bottomOffset={bottomOffset} {...common} {...rest}>
      {children}
    </KeyboardAwareScrollView>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center' },
  navBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  titleWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: space.xs },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.xxs },
  floating: { position: 'absolute', top: 0, left: 0, right: 0 },
  /* The fold's clip. Constant, so it never rides an animated frame. */
  largeFold: { overflow: 'hidden' },
  track: { flexDirection: 'row', padding: space.xs, gap: space.xs },
  seg: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs2, height: 34 },
  /* Physical `left`: positioned from measured onLayout x (see above). */
  thumb: { position: 'absolute', top: 3, bottom: 3, left: 0 },
  tabBar: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs2,
    paddingVertical: space.md,
    borderBottomWidth: 2,
  },
})
