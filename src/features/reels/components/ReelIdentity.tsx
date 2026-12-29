/* =========================================================
   The creator line (Reels Viewer §3, §4, §5.4):

     (avatar) @handle [badge] · 3d   [Follow]

   · `@handle` is ONE isolated left-to-right run (LRI…PDI), so
     the '@' never jumps to the far side inside an RTL line.
   · The handle is the only thing that shrinks: it is capped at
     ~55% of the stage and ellipsizes at its end; the badge, the
     date and the pill keep their size (flexShrink 0).
   · The badge comes ONLY from the server's `verified` flag and
     is brand blue on the stage (cerulean — the on-dark blue).
   · The date is the short label (publishLabel), re-rendered by
     the ONE shared minute clock; tapping it reveals the full
     date line underneath, which is also what a reader hears.
   · The pill: Follow / Follow back / Requested, or nothing
     (own reel, already following, unknown). A fresh follow shows
     a check and "Following" for a beat, then fades out — the
     pill never stays as an unfollow trap (§5.4: unfollowing
     lives in More and on the profile).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import { Avatar, Icon, Text, Touchable, fireHaptic } from '@/shared/ui'
import { STAGE, TEXT_SHADOW } from '@/features/reels/components/skin'
import { useMinuteTick } from '@/features/reels/hooks/useMinuteTick'
import {
  cleanHandle, followPill, fullPublishDate, handleRun, identityA11y, publishLabel, viewerLang,
  type FollowPill,
} from '@/features/reels/lib/viewerText'
import { REEL_TEXT, reelText } from '@/features/reels/lib/viewerStrings'

export interface ReelIdentityProps {
  authorId: string
  handle: string
  fullName: string
  avatarUrl: string | null
  verified: boolean
  hasActiveStory?: boolean
  publishedAt: string | null
  /** Replaces the date for the creator's own unpublished reel ("Processing", "Under review"). */
  statusLabel?: string | null
  isMine: boolean
  signedIn: boolean
  isFollowing: boolean | null
  followState?: string | null
  stageWidth: number
  onAuthor: () => void
  onFollow: () => void
  /** Tapping "Requested" (private account): offer to withdraw the request. */
  onCancelRequest?: () => void
}

export const ReelIdentity = React.memo(function ReelIdentity(props: ReelIdentityProps) {
  const {
    authorId, handle, fullName, avatarUrl, verified, hasActiveStory, publishedAt, statusLabel,
    isMine, signedIn, isFollowing, followState, stageWidth, onAuthor, onFollow, onCancelRequest,
  } = props
  const t = useTheme()
  const lang = viewerLang(t.language)
  const now = useMinuteTick()
  const S = reelText(lang)

  /* Keyed local state — the pager RECYCLES this subtree onto another reel. */
  const [local, setLocal] = React.useState({ key: authorId + (publishedAt ?? ''), showFull: false, justFollowed: false })
  const key = authorId + (publishedAt ?? '')
  if (local.key !== key) setLocal({ key, showFull: false, justFollowed: false })

  React.useEffect(() => {
    if (!local.justFollowed) return
    const id = setTimeout(() => setLocal(s => ({ ...s, justFollowed: false })), 1400)
    return () => clearTimeout(id)
  }, [local.justFollowed])

  const pill: FollowPill = followPill({ isMine, signedIn, following: isFollowing, followState })
  const shortDate = statusLabel ? '' : publishLabel(publishedAt, now, lang)
  const longDate = fullPublishDate(publishedAt, lang)
  const a11y = identityA11y(handle, verified, publishedAt, now, lang)

  const tapFollow = () => {
    fireHaptic('light')
    if (pill === 'follow' || pill === 'follow_back') setLocal(s => ({ ...s, justFollowed: true }))
    onFollow()
  }

  const pillLabel = pill === 'follow' ? S.follow : pill === 'follow_back' ? S.followBack : pill === 'requested' ? S.requested : null

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.row} pointerEvents="box-none">
        <Avatar
          uri={avatarUrl}
          name={fullName}
          seed={authorId}
          size={30}
          ring={hasActiveStory ? 'unseen' : 'none'}
          onPress={onAuthor}
          accessibilityLabel={reelText(lang).openProfile.replace('{handle}', cleanHandle(handle))}
        />
        <Touchable
          onPress={onAuthor}
          feedback="dim"
          noAutoHitSlop
          accessibilityLabel={a11y}
          accessibilityHint={S.opensProfileHint}
          style={[styles.handleBox, { maxWidth: Math.round(stageWidth * 0.55) }]}
        >
          <Text
            variant="subhead"
            weight="600"
            color={STAGE.fg}
            numberOfLines={1}
            ellipsizeMode="tail"
            style={TEXT_SHADOW}
          >
            {handleRun(handle)}
          </Text>
        </Touchable>
        {verified ? (
          <View style={styles.fixed} accessible={false} importantForAccessibility="no-hide-descendants">
            <Icon name="verified" size={13} color={STAGE.badge} filled />
          </View>
        ) : null}
        {statusLabel ? (
          <Text variant="caption" weight="600" color={STAGE.fgMuted} numberOfLines={1} style={[TEXT_SHADOW, styles.fixed]}>
            {'· ' + statusLabel}
          </Text>
        ) : shortDate ? (
          <Touchable
            onPress={() => setLocal(s => ({ ...s, showFull: !s.showFull }))}
            feedback="dim"
            hitSlop={8}
            accessibilityLabel={reelText(lang).publishedFull.replace('{date}', longDate)}
            accessibilityHint={S.showFullDateHint}
            style={styles.fixed}
          >
            <Text variant="caption" weight="600" color={STAGE.fgMuted} numberOfLines={1} style={TEXT_SHADOW}>
              {'· ' + shortDate}
            </Text>
          </Touchable>
        ) : null}
        {pillLabel ? (
          <Touchable
            onPress={pill === 'requested' ? onCancelRequest : tapFollow}
            disabled={pill === 'requested' && !onCancelRequest}
            feedback="scale"
            noAutoHitSlop
            hitSlop={9}
            accessibilityRole="button"
            accessibilityLabel={`${pillLabel} ${cleanHandle(handle)}`}
            style={[styles.pill, styles.fixed, pill === 'requested' ? styles.pillQuiet : { backgroundColor: t.colors.accent }]}
          >
            <Text variant="caption" weight="700" color={STAGE.fg}>{pillLabel}</Text>
          </Touchable>
        ) : local.justFollowed ? (
          <Animated.View
            entering={t.prefs.reducedMotion ? undefined : FadeIn.duration(120)}
            exiting={t.prefs.reducedMotion ? undefined : FadeOut.duration(260)}
            style={[styles.pill, styles.fixed, styles.pillQuiet]}
            accessibilityLiveRegion="polite"
            accessibilityLabel={S.following}
          >
            <Icon name="check" size={12} color={STAGE.fg} />
            <Text variant="caption" weight="700" color={STAGE.fg}>{S.following}</Text>
          </Animated.View>
        ) : null}
      </View>
      {local.showFull && longDate ? (
        <Text variant="caption" color={STAGE.fgMuted} style={TEXT_SHADOW} accessibilityLiveRegion="polite">
          {reelText(lang).publishedFull.replace('{date}', longDate)}
        </Text>
      ) : null}
    </View>
  )
})

export { REEL_TEXT }

const styles = StyleSheet.create({
  wrap: { alignSelf: 'flex-start', maxWidth: '100%', gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', maxWidth: '100%' },
  handleBox: { flexShrink: 1, minHeight: 30, justifyContent: 'center' },
  fixed: { flexShrink: 0 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 28,
    paddingHorizontal: space.sm2,
    ...setback(shape.chip),
    borderCurve: 'continuous',
    marginStart: space.xxs,
  },
  pillQuiet: { backgroundColor: STAGE.glass, borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
})
