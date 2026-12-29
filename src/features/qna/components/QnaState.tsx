/* =========================================================
   The four states, shaped for this domain.

   `QnaErrorView` is the only error renderer the Q&A screens
   use, and it branches strictly on the errors.js predicates in
   a fixed order. Two of those branches are load-bearing:

     · isNotFound → the QUIET panel with no retry. A block edge
       in either direction 404s a question, so this copy must
       never say "blocked" — existence is deliberately hidden.
     · isBlocked  → moderationText VERBATIM, no retry, nothing
       decorated. Naming a rule or highlighting a phrase would
       be an oracle for probing the classifier.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { useGateText } from '@/features/qna/components/useGateText'
import { StyleSheet, View } from 'react-native'
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  cooldownSecondsFrom, errorText, isNetworkError, isNotFound, isRateLimited, isTransient,
} from '@/shared/api'
import { isBlocked, moderationText } from '@/features/moderation/services/moderationLabels'
import { Button, Callout, Icon, Skeleton, Text, type IconName } from '@/shared/ui'
import type { GateReason } from '@/features/qna/components/gate'
import { CARD_COVER_RADIUS, CARD_PAD } from '@/features/qna/components/QuestionCard'
import { FEED_RULE, feedPlate, plateColors } from '@/features/feeds/components/plate'

/* ---------------------------------------------------------
   Skeletons. Every loading state in the domain is one of
   these — never a spinner, because the shapes here are tall
   and a centred spinner reads as "broken" on a tall screen.
   --------------------------------------------------------- */

export type SkeletonKind = 'questionCard' | 'answerCard' | 'hero' | 'sourceRow' | 'attachmentGrid' | 'searchRow'

export function QnaSkeletons({ kind, count = 4 }: { kind: SkeletonKind; count?: number }) {
  const t = useTheme()

  if (kind === 'attachmentGrid') {
    return (
      <View style={[styles.grid, { padding: t.layout.screenPadding }]}>
        {Array.from({ length: count * 3 }, (_, i) => (
          <Skeleton key={i} height={104} radius={10} style={styles.tile} />
        ))}
      </View>
    )
  }

  return (
    <View>
      {kind === 'hero' ? <HeroSkeleton /> : null}
      {Array.from({ length: count }, (_, i) => {
        if (kind === 'questionCard') return <QuestionCardSkeleton key={i} withCover={i === 0} />
        if (kind === 'sourceRow') return <SourceRowSkeleton key={i} />
        if (kind === 'searchRow') return <SearchRowSkeleton key={i} />
        return <AnswerCardSkeleton key={i} />
      })}
    </View>
  )
}

/* Matches the real card BLOCK FOR BLOCK (QuestionCard.tsx owns the constants): the square full-width plate
   with its painted seam, the 16:9 edge-to-edge cover, a title block of two 26pt lines, a 2-line excerpt, the
   hashtag line, the 36pt asker row, the 1pt rule and the 32pt stats row. The first skeleton of a feed carries
   the cover frame so the list does not jump when covers arrive; the rest carry the "Question" badge row. */
function QuestionCardSkeleton({ withCover }: { withCover?: boolean }) {
  const t = useTheme()
  return (
    <View style={[feedPlate, plateColors(t.colors), { paddingBottom: space.sm2 }]}>
      {withCover ? (
        <View style={{ aspectRatio: 16 / 9, borderRadius: CARD_COVER_RADIUS, backgroundColor: t.colors.surfaceSunken }} />
      ) : null}
      <View style={{ paddingHorizontal: CARD_PAD, paddingTop: withCover ? space.md2 : space.md }}>
      {withCover ? null : (
        <View style={[styles.rowCenter, { height: 26, gap: space.sm, marginBottom: space.sm2 }]}>
          <Skeleton width={96} height={26} radius={13} />
        </View>
      )}
      <View style={{ height: 52, justifyContent: 'center', gap: space.sm }}>
        <Skeleton width="88%" height={16} />
        <Skeleton width="60%" height={16} />
      </View>
      <View style={{ height: 46, marginTop: space.xs2, justifyContent: 'center', gap: space.sm2 }}>
        <Skeleton width="96%" height={11} />
        <Skeleton width="72%" height={11} />
      </View>
      <View style={[styles.rowCenter, { height: 22, marginTop: space.sm2, gap: space.md }]}>
        <Skeleton width={64} height={12} />
        <Skeleton width={80} height={12} />
      </View>
      <View style={[styles.rowCenter, { height: 36, marginTop: space.md, gap: space.sm }]}>
        <Skeleton circle width={32} height={32} />
        <View style={{ flex: 1, gap: space.xs2 }}>
          <Skeleton width="38%" height={11} />
          <Skeleton width="26%" height={9} />
        </View>
      </View>
      <View
        style={[
          styles.rowCenter,
          { height: 32 + space.sm2 + FEED_RULE, marginTop: space.md, paddingTop: space.sm2, gap: space.lg, borderTopWidth: FEED_RULE, borderTopColor: t.colors.separator },
        ]}
      >
        <Skeleton width={36} height={11} />
        <Skeleton width={36} height={11} />
        <View style={{ flex: 1 }} />
        <Skeleton width={72} height={32} radius={8} />
      </View>
      </View>
    </View>
  )
}

function AnswerCardSkeleton() {
  const t = useTheme()
  return (
    <View
      style={[
        styles.card,
        { marginHorizontal: t.layout.screenPadding, borderColor: t.colors.border, borderRadius: t.radius.md },
      ]}
    >
      <View style={styles.rowCenter}>
        <Skeleton circle width={32} height={32} />
        <View style={{ flex: 1, gap: space.xs2, marginStart: space.sm2 }}>
          <Skeleton width="34%" height={10} />
          <Skeleton width="20%" height={9} />
        </View>
      </View>
      <Skeleton width="98%" height={11} style={{ marginTop: space.md2 }} />
      <Skeleton width="92%" height={11} style={{ marginTop: space.xs2 }} />
      <Skeleton width="55%" height={11} style={{ marginTop: space.xs2 }} />
      <View style={[styles.rowCenter, { marginTop: space.md2, gap: space.lg2 }]}>
        <Skeleton width={40} height={11} />
        <Skeleton width={40} height={11} />
      </View>
    </View>
  )
}

function HeroSkeleton() {
  const t = useTheme()
  return (
    <View style={{ padding: t.layout.screenPadding, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.separator }}>
      <View style={styles.rowCenter}>
        <Skeleton circle width={40} height={40} />
        <View style={{ flex: 1, gap: space.xs2, marginStart: space.sm2 }}>
          <Skeleton width="42%" height={12} />
          <Skeleton width="30%" height={10} />
        </View>
      </View>
      <Skeleton width="94%" height={20} style={{ marginTop: space.lg }} />
      <Skeleton width="66%" height={20} style={{ marginTop: space.sm }} />
      <Skeleton width="100%" height={11} style={{ marginTop: space.lg }} />
      <Skeleton width="97%" height={11} style={{ marginTop: space.sm }} />
      <Skeleton width="91%" height={11} style={{ marginTop: space.sm }} />
      <Skeleton width="48%" height={11} style={{ marginTop: space.sm }} />
      <View style={[styles.rowCenter, { marginTop: space.lg, gap: space.sm }]}>
        <Skeleton width={70} height={26} radius={999} />
        <Skeleton width={54} height={26} radius={999} />
        <Skeleton width={88} height={26} radius={999} />
      </View>
    </View>
  )
}

function SourceRowSkeleton() {
  const t = useTheme()
  return (
    <View
      style={[
        styles.rowCenter,
        {
          marginHorizontal: t.layout.screenPadding,
          marginTop: space.sm,
          padding: space.md2,
          borderRadius: t.radius.md,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: t.colors.border,
          gap: space.md,
        },
      ]}
    >
      <Skeleton width={36} height={36} radius={10} />
      <View style={{ flex: 1, gap: space.sm }}>
        <Skeleton width="58%" height={12} />
        <Skeleton width="82%" height={10} />
      </View>
    </View>
  )
}

function SearchRowSkeleton() {
  const t = useTheme()
  return (
    <View style={[styles.rowCenter, { padding: t.layout.screenPadding, gap: space.md }]}>
      <Skeleton width={32} height={32} radius={10} />
      <View style={{ flex: 1, gap: space.sm }}>
        <Skeleton width="76%" height={11} />
        <Skeleton width="40%" height={9} />
      </View>
    </View>
  )
}

/* ---------------------------------------------------------
   Empty block. One shape so nine lists cannot invent nine.
   --------------------------------------------------------- */

export function QnaEmptyState({
  glyph = 'qna', title, body, actionLabel, onAction, secondaryLabel, onSecondary, compact,
}: {
  glyph?: IconName
  title: string
  body?: string
  actionLabel?: string
  onAction?: () => void
  secondaryLabel?: string
  onSecondary?: () => void
  compact?: boolean
}) {
  const t = useTheme()
  return (
    <View style={[styles.center, { paddingHorizontal: space.xxxl, paddingVertical: compact ? 34 : 56, gap: space.xs2 }]}>
      <View
        style={[
          styles.center,
          {
            width: compact ? 52 : 68,
            height: compact ? 52 : 68,
            borderRadius: 999,
            backgroundColor: t.colors.accentSofter,
            marginBottom: space.md,
          },
        ]}
      >
        <Icon name={glyph} size={compact ? 24 : 30} color={t.colors.accentInk} />
      </View>
      <Text variant={compact ? 'headline' : 'title3'} align="center">{title}</Text>
      {body ? (
        <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 300, marginTop: space.xxs }}>{body}</Text>
      ) : null}
      {actionLabel ? (
        <Button label={actionLabel} onPress={onAction} variant="tinted" size="md" style={{ marginTop: space.lg }} />
      ) : null}
      {secondaryLabel ? (
        <Button label={secondaryLabel} onPress={onSecondary} variant="ghost" size="sm" style={{ marginTop: space.xxs }} />
      ) : null}
    </View>
  )
}

/* ---------------------------------------------------------
   Errors.
   --------------------------------------------------------- */

export function QnaErrorView({
  error, variant = 'page', onRetry, onBack, backLabel,
}: {
  error: any
  variant?: 'page' | 'inline' | 'banner'
  onRetry?: () => void
  onBack?: () => void
  backLabel?: string
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const missing = isNotFound(error)
  const blocked = isBlocked(error)
  const limited = isRateLimited(error)
  const [cooldown, setCooldown] = React.useState(() => (limited ? cooldownSecondsFrom(error) : 0))

  React.useEffect(() => {
    if (!limited) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derives local state from [error, limited]; the update must follow that change, so it runs in the effect
    setCooldown(cooldownSecondsFrom(error))
    const id = setInterval(() => setCooldown(s => (s > 0 ? s - 1 : 0)), 1000)
    return () => clearInterval(id)
  }, [error, limited])

  /* isTransient reads are worth exactly one automatic retry: the datastore
     answered 503, which is contractually a blip. More than one is a loop. */
  const autoRetried = React.useRef(false)
  React.useEffect(() => {
    if (!onRetry || !isTransient(error) || autoRetried.current) return
    autoRetried.current = true
    const id = setTimeout(onRetry, 3000)
    return () => clearTimeout(id)
  }, [error, onRetry])

  const message =
    blocked ? moderationText(error)
      : missing ? tr('qna.state.missingBody')
        : limited ? (cooldown > 0 ? tr('qna.state.tryAgainInSeconds', { count: cooldown }) : tr('qna.state.tryAgainNow'))
          : isTransient(error) ? tr('qna.state.transientBody')
            : errorText(error)

  const heading =
    blocked ? tr('qna.state.notPublished')
      : missing ? tr('qna.state.noLongerAvailable')
        : isNetworkError(error) ? tr('qna.state.offline')
          : limited ? tr('qna.state.slowDown')
            : tr('qna.state.wentWrong')

  /* A moderation refusal and a 404 both get NO retry: one is final, and the
     other would just 404 again. */
  const retryable = !!onRetry && !missing && !blocked

  if (variant === 'banner') {
    return (
      <Callout tone={blocked ? 'warning' : missing ? 'neutral' : 'danger'}>
        {message}
      </Callout>
    )
  }

  if (variant === 'inline') {
    return (
      <View style={[styles.rowCenter, { padding: space.md2, gap: space.sm2 }]}>
        <Icon
          name={isNetworkError(error) ? 'offline' : missing ? 'search' : 'error'}
          size={16}
          color={missing ? t.colors.textMuted : t.colors.danger}
        />
        <Text variant="footnote" tone={missing ? 'muted' : 'danger'} align="ui" style={{ flex: 1 }}>{message}</Text>
        {retryable ? (
          <Button
            label={limited && cooldown > 0 ? tr('qna.state.waitSeconds', { count: cooldown }) : tr('qna.state.retry')}
            onPress={onRetry}
            disabled={limited && cooldown > 0}
            variant="ghost"
            size="sm"
          />
        ) : null}
      </View>
    )
  }

  return (
    <View style={[styles.center, { paddingHorizontal: space.xxxl, paddingVertical: space.giant, gap: space.xs2 }]}>
      <View
        style={[
          styles.center,
          {
            width: 68,
            height: 68,
            borderRadius: 999,
            backgroundColor: missing || blocked ? t.colors.surfaceSunken : t.colors.dangerSoft,
            marginBottom: space.md,
          },
        ]}
      >
        <Icon
          name={blocked ? 'shield' : missing ? 'hourglass' : isNetworkError(error) ? 'offline' : limited ? 'hourglass' : 'error'}
          size={29}
          color={missing || blocked ? t.colors.textFaint : t.colors.danger}
        />
      </View>
      <Text variant="title3" align="center">{heading}</Text>
      <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 320, marginTop: space.xxs }}>{message}</Text>
      {retryable ? (
        <Button
          label={limited && cooldown > 0 ? tr('qna.state.retryInSeconds', { count: cooldown }) : tr('qna.state.tryAgain')}
          onPress={onRetry}
          disabled={limited && cooldown > 0}
          variant="tinted"
          icon="refresh"
          style={{ marginTop: space.lg }}
        />
      ) : null}
      {onBack ? (
        <Button label={backLabel ?? tr('qna.state.backToQna')} onPress={onBack} variant={retryable ? 'ghost' : 'tinted'} size="md" style={{ marginTop: retryable ? 4 : 16 }} />
      ) : null}
    </View>
  )
}

/** The 403 wall. An ownership or role refusal is FINAL — it gets no retry and
 *  should not be reachable a second time. */
export function QnaRefusal({ title, body, onBack }: { title: string; body?: string; onBack?: () => void }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  return (
    <View style={[styles.center, { paddingHorizontal: space.xxxl, paddingVertical: space.giant, gap: space.xs2 }]}>
      <View style={[styles.center, { width: 68, height: 68, borderRadius: 999, backgroundColor: t.colors.surfaceSunken, marginBottom: space.md }]}>
        <Icon name="lock" size={28} color={t.colors.textFaint} />
      </View>
      <Text variant="title3" align="center">{title}</Text>
      {body ? <Text variant="callout" tone="muted" align="center" style={{ maxWidth: 320, marginTop: space.xxs }}>{body}</Text> : null}
      {onBack ? <Button label={tr('qna.state.back')} onPress={onBack} variant="tinted" style={{ marginTop: space.lg2 }} /> : null}
    </View>
  )
}

/* ---------------------------------------------------------
   GateBanner — why the composer is off.
   --------------------------------------------------------- */

export function GateBanner({ reason, copy, maxAnswers }: { reason: GateReason; copy?: string; maxAnswers?: number | null }) {
  const t = useTheme()
  const gateText = useGateText()
  const glyph: IconName = reason === 'LOCKED' ? 'lock' : reason === 'CAPPED' ? 'hourglass' : reason === 'ROLE' ? 'lock' : 'info'
  const text = gateText({ reason, copy }, maxAnswers)
  return (
    <View
      style={[
        styles.rowCenter,
        {
          minHeight: 44,
          paddingHorizontal: t.layout.screenPadding,
          paddingVertical: space.sm2,
          gap: space.sm2,
          backgroundColor: t.colors.warningSoft,
        },
      ]}
    >
      <Icon name={glyph} size={16} color={t.colors.warningText} />
      <Text variant="subhead" color={t.colors.warningText} align="ui" style={{ flex: 1 }}>{text}</Text>
    </View>
  )
}

/* ---------------------------------------------------------
   ConnectionDot — decorative by contract. An SSE failure has
   no envelope to read and must never become a toast.
   --------------------------------------------------------- */

export type ConnectionState = 'connected' | 'reconnecting' | 'offline' | 'mock'

export function ConnectionDot({ state }: { state: ConnectionState }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const color =
    state === 'connected' ? t.colors.online
      : state === 'reconnecting' ? t.colors.away
        : state === 'mock' ? t.colors.textFaint
          : t.colors.offline
  return (
    <View
      accessible
      accessibilityLabel={
        state === 'connected' ? tr('qna.state.liveOn')
          : state === 'reconnecting' ? tr('qna.state.liveReconnecting')
            : state === 'mock' ? tr('qna.state.liveMock')
              : tr('qna.state.liveOff')
      }
      style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, marginEnd: space.xs }}
    />
  )
}

/* ---------------------------------------------------------
   The hairline that says "still working" without stealing the
   list. A refresh over existing data must not blank it.
   --------------------------------------------------------- */

export function IndeterminateBar({ active, height = 3 }: { active: boolean; height?: number }) {
  const t = useTheme()
  const x = useSharedValue(0)
  /* Measured rather than a percentage transform: percentage translations are
     not portable across every reanimated/RN pairing, and a bar that throws is
     worse than one that waits a frame for its layout. */
  const [width, setWidth] = React.useState(0)

  React.useEffect(() => {
    if (!active || !width) { cancelAnimation(x); x.value = -width; return }
    if (t.prefs.reducedMotion) { x.value = 0; return }
    x.value = -width
    x.value = withRepeat(withTiming(width, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, false)
    return () => cancelAnimation(x)
  }, [active, width, t.prefs.reducedMotion, x])

  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))

  if (!active) return <View style={{ height }} />
  return (
    <View
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ height, overflow: 'hidden', backgroundColor: t.colors.accentSofter }}
    >
      <Animated.View style={[{ width: '45%', height: '100%', backgroundColor: t.colors.accent }, anim]} />
    </View>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  card: { padding: space.lg, borderWidth: StyleSheet.hairlineWidth, marginTop: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  tile: { width: '32%' },
})
