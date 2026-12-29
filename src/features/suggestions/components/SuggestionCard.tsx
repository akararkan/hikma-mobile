/* =========================================================
   SuggestionCard — THE card for a suggested account
   (docs/suggestions/BRIEF.md §4.2). The Home strip and the full
   page both use it; nothing else draws a suggestion.

   · The avatar is the app's Avatar with its story ring when the
     server says the account has an active story this viewer may
     watch (never for a private account). Grey once watched, the
     same rule as the story tray. Tapping the ring plays the
     story; tapping anything else opens the profile.
   · One reason line, from the server's key. Never "viewed you".
   · Follow → Following / Requested, optimistic.
   · ✕ hides it (Undo lives in the list); … opens the menu.
   The card is a plain box holding separate controls, because a
   pressable inside a pressable is a nested button on the web.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Avatar, Button, Icon, Skeleton, Text, Touchable, VerifiedMark } from '@/shared/ui'
import { isStoryUnseen } from '@/features/stories/services/storySeen.js'
import { useSeenVersion } from '@/features/stories/services/useSeenVersion'
import { reasonLine, type SuggestedAccount } from '../lib/suggestion'

export const CARD_W = 152
export const CARD_H = 222
const AVATAR = 68
/** A story frame never outlives a day: past that the ring is stale whatever the list said. */
const STORY_MAX_MS = 24 * 60 * 60 * 1000

const TEXT = {
  follow: 'Follow',
  following: 'Following',
  requested: 'Requested',
  more: (name: string) => `More options for ${name}`,
  hide: (name: string) => `Hide ${name}`,
  story: (name: string) => `Watch ${name}'s story`,
  profile: (name: string, reason: string) => `${name}. ${reason}. Open profile`,
}

export type StoryRingState = 'none' | 'unseen' | 'seen'

/** The ring for a card: only for a live story, grey once watched. */
export function ringOf(s: Pick<SuggestedAccount, 'id' | 'hasActiveStory' | 'storyAt' | 'isPrivate'>, now = Date.now()): StoryRingState {
  if (!s.hasActiveStory || s.isPrivate) return 'none'
  if (s.storyAt != null && now - s.storyAt > STORY_MAX_MS) return 'none'
  return isStoryUnseen(s.id, s.storyAt ?? 0) ? 'unseen' : 'seen'
}

export interface SuggestionCardProps {
  s: SuggestedAccount
  /** Fixed 152 in the strip; the page's grid passes its column width. */
  width?: number
  onOpenProfile(s: SuggestedAccount): void
  onOpenStory(s: SuggestedAccount): void
  onFollow(s: SuggestedAccount): void
  onDismiss(s: SuggestedAccount): void
  onMore(s: SuggestedAccount): void
}

export const SuggestionCard = React.memo(function SuggestionCard({
  s, width = CARD_W, onOpenProfile, onOpenStory, onFollow, onDismiss, onMore,
}: SuggestionCardProps) {
  const t = useTheme()
  const c = t.colors
  useSeenVersion()
  const ring = ringOf(s)
  const reason = reasonLine(s.reason)
  const following = s.followStatus === 'following'
  const requested = s.followStatus === 'requested'
  const motion = !t.prefs.reducedMotion

  return (
    <Animated.View
      testID="suggestion-card"
      layout={motion ? LinearTransition.duration(t.ms(220)) : undefined}
      exiting={motion ? FadeOut.duration(t.ms(180)) : undefined}
      style={[styles.card, { width, backgroundColor: c.surfaceSunken, borderColor: c.borderFaint, borderRadius: t.radius.md }]}
    >
      {ring !== 'none' ? (
        <Touchable testID="suggestion-story" onPress={() => onOpenStory(s)} feedback="scale" noAutoHitSlop accessibilityLabel={TEXT.story(s.displayName)}
          accessibilityRole="button" style={styles.avatar}>
          <Avatar uri={s.avatarUrl} name={s.displayName} seed={s.id} size={AVATAR} ring={ring} />
        </Touchable>
      ) : (
        <Touchable onPress={() => onOpenProfile(s)} feedback="scale" noAutoHitSlop accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants" style={styles.avatar}>
          <Avatar uri={s.avatarUrl} name={s.displayName} seed={s.id} size={AVATAR} />
        </Touchable>
      )}

      <Touchable testID="suggestion-profile" onPress={() => onOpenProfile(s)} feedback="dim" noAutoHitSlop accessibilityRole="button"
        accessibilityLabel={TEXT.profile(s.displayName, reason)} style={styles.who}>
        <View style={styles.nameLine}>
          <Text variant="subhead" weight="600" align="center" numberOfLines={1} style={styles.shrink}>{s.displayName}</Text>
          {s.verified ? <VerifiedMark size={12} /> : null}
        </View>
        <Text variant="caption" caps={false} tone="muted" align="center" numberOfLines={1} weight="400">@{s.username}</Text>
        <Text variant="footnote" tone="muted" align="center" numberOfLines={2} style={styles.reason}>{reason}</Text>
      </Touchable>

      <Button
        label={following ? TEXT.following : requested ? TEXT.requested : TEXT.follow}
        onPress={() => onFollow(s)}
        variant={following || requested ? 'secondary' : 'primary'}
        size="sm"
        block
        style={styles.follow}
      />

      {/* Last, so they sit above the profile area. */}
      <Touchable testID="suggestion-more" onPress={() => onMore(s)} feedback="dim" accessibilityLabel={TEXT.more(s.displayName)} hitSlop={8} style={[styles.corner, styles.start]}>
        <Icon name="more" size={15} color={c.textFaint} />
      </Touchable>
      <Touchable testID="suggestion-hide" onPress={() => onDismiss(s)} feedback="dim" accessibilityLabel={TEXT.hide(s.displayName)} hitSlop={8} style={[styles.corner, styles.end]}>
        <Icon name="close" size={14} color={c.textFaint} />
      </Touchable>
    </Animated.View>
  )
})

/** Same size as a card, so nothing moves when the list arrives. */
export function SuggestionCardSkeleton({ width = CARD_W }: { width?: number }) {
  const t = useTheme()
  const c = t.colors
  return (
    <View style={[styles.card, { width, backgroundColor: c.surfaceSunken, borderColor: c.borderFaint, borderRadius: t.radius.md }]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.avatar}><Skeleton circle width={AVATAR} height={AVATAR} /></View>
      <View style={[styles.who, { gap: space.xs2 }]}>
        <Skeleton width="72%" height={13} />
        <Skeleton width="48%" height={11} />
        <Skeleton width="80%" height={11} />
      </View>
      <View style={styles.follow}><Skeleton width="100%" height={32} /></View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    height: CARD_H,
    alignItems: 'center',
    paddingTop: space.lg,
    paddingHorizontal: space.sm2,
    paddingBottom: space.sm2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  avatar: { alignItems: 'center', justifyContent: 'center', width: AVATAR + 8, height: AVATAR + 8 },
  who: { alignSelf: 'stretch', alignItems: 'center', marginTop: space.xs2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' },
  shrink: { flexShrink: 1 },
  reason: { marginTop: space.xs },
  follow: { marginTop: 'auto', height: 32, alignSelf: 'stretch' },
  corner: { position: 'absolute', top: 4, width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  start: { start: 4 },
  end: { end: 4 },
})
