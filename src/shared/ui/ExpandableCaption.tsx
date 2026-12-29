/* =========================================================
   ExpandableCaption — the ONE caption control (Instagram style).

   · The caption is clamped to `lines` with the platform ellipsis. There is NO "See more" label or button:
     tapping the caption TEXT expands it (smoothly; a cut under reduced motion) and tapping it again collapses.
   · It is only a control when the full text really needs more than `lines` (an invisible twin with no clamp
     reports the true line count; `onTextLayout` on a clamped Text reports the clamped count on Android).
     A caption that fits is inert: the tap falls through to the host (a card opens its post).
   · Inline runs (#tags, @mentions) are nested <Text onPress> and keep their own taps — they never toggle.
   · Hosts that expand elsewhere (the Reels glass panel) pass `onExpand`: a tap then calls it instead of expanding in place.
   · Accessibility: role=button with an Expand/Collapse hint and `expanded` state, only while it is a control.
   · No yellow, logical direction (Text `align="auto"`), works at 200% font scale (clamping is by line, not by height).
   ========================================================= */
import React from 'react'
import { LayoutAnimation, Platform, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { captionA11y, captionOverflows, captionTap } from '@/shared/lib/captionToggle'
import { Text } from '@/shared/ui/Text'
import { Touchable } from '@/shared/ui/Touchable'

type TextVariant = React.ComponentProps<typeof Text>['variant']

export interface ExpandableCaptionProps {
  /** Plain text used for measuring (and rendered when no `runs` are given). */
  text: string
  /** Rich inline content (nested <Text> runs for tags/mentions). Defaults to `text`. */
  runs?: React.ReactNode
  /** Collapsed line count. 0 = never collapse. */
  lines?: number
  variant?: TextVariant
  color?: string
  weight?: React.ComponentProps<typeof Text>['weight']
  serif?: boolean
  reading?: boolean
  textStyle?: StyleProp<TextStyle>
  style?: StyleProp<ViewStyle>
  /** Rendered instead of the clamped text while expanded (e.g. a markdown renderer). Wrapped in the same toggle. */
  expandedContent?: React.ReactNode
  /** Controlled mode. */
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  /** Expand elsewhere (a panel/sheet): a tap on the overflowing text calls this instead of expanding in place. */
  onExpand?: () => void
  /** One-way expand (no collapse on a second tap). Default false. */
  oneWay?: boolean
  /** A tap on a caption that FITS (not a control) — usually the host card's press. */
  onPress?: () => void
  onLongPress?: () => void
  /** A known line count (a host cache) skips the twin; `onMeasured` reports a fresh one. */
  knownLines?: number | null
  onMeasured?: (lines: number) => void
  labels?: { expand: string; collapse: string }
  testID?: string
}

export function ExpandableCaption({
  text, runs, lines = 2, variant = 'body', color, weight, serif, reading, textStyle, style,
  expandedContent, expanded: expandedProp, onExpandedChange, onExpand, oneWay = false,
  onPress, onLongPress, knownLines = null, onMeasured, labels, testID,
}: ExpandableCaptionProps) {
  const th = useTheme()
  const { t } = useTranslation()
  const [inner, setInner] = React.useState(false)
  const [measured, setMeasured] = React.useState<{ text: string; lines: number | null }>({ text, lines: null })
  const expanded = expandedProp ?? inner

  /* Derived reset when the text changes (FlashList recycles instances): a stale count or an open caption must not
     leak onto the next item. */
  if (measured.text !== text) {
    setMeasured({ text, lines: null })
    if (expandedProp === undefined && inner) setInner(false)
  }

  const lineCount = knownLines ?? (measured.text === text ? measured.lines : null)
  const overflows = captionOverflows(lineCount, text, lines)
  const a11y = captionA11y(overflows, expanded, labels ?? { expand: t('caption.expand'), collapse: t('caption.collapse') })
  /* react-native-web renders role=button as a real <button>, which nests inside a card's own button (invalid DOM and a
     React warning). The web build is only the test renderer, so it keeps the hint/state and drops the role there. */
  const role = Platform.OS === 'web' ? undefined : a11y.role

  const toggle = () => {
    const act = captionTap(overflows, expanded, !oneWay)
    if (act === 'passthrough') { onPress?.(); return }
    if (onExpand && act === 'expand') { onExpand(); return }
    const next = act === 'expand'
    if (!th.prefs.reducedMotion) {
      try { LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity')) } catch { /* unsupported: cut */ }
    }
    if (expandedProp === undefined) setInner(next)
    onExpandedChange?.(next)
  }

  const body = runs ?? text
  const common = { variant, color, weight, serif, reading } as const
  /* A Text with no handler lets the touch fall through to the host Pressable, so only a control (or an explicit
     host press) gets one. */
  const handler = overflows || onPress ? toggle : undefined

  if (!text.trim() && !runs) return null

  return (
    <View style={style} testID={testID}>
      {expanded && expandedContent ? (
        /* Block content (markdown/HTML) cannot live inside a <Text>, so the tap target is a Touchable around it;
           tags/mentions inside keep their own handlers. */
        <Touchable
          feedback="none"
          noAutoHitSlop
          onPress={handler}
          onLongPress={onLongPress}
          accessibilityRole={role}
          accessibilityHint={a11y.hint}
          accessibilityState={a11y.state}
        >
          {expandedContent}
        </Touchable>
      ) : (
        <Text
          {...common}
          align="auto"
          numberOfLines={expanded || lines <= 0 ? undefined : lines}
          onPress={handler}
          onLongPress={onLongPress}
          suppressHighlighting
          accessibilityRole={role}
          accessibilityHint={a11y.hint}
          accessibilityState={a11y.state}
          style={textStyle}
        >
          {body}
        </Text>
      )}

      {/* The twin: invisible, never read aloud, only here to count the real lines. Skipped once a count is known. */}
      {lines > 0 && lineCount === null ? (
        <Text
          {...common}
          align="auto"
          style={[styles.twin, textStyle]}
          onTextLayout={e => {
            const n = e.nativeEvent.lines.length
            setMeasured({ text, lines: n })
            onMeasured?.(n)
          }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {text}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  twin: { position: 'absolute', left: 0, right: 0, opacity: 0, pointerEvents: 'none' },
})
