/* =========================================================
   SharedContentCard — a post / reel / profile shared INTO a chat
   (brief §21; contract §6 `MessageType.SHARE`).

   Header: author avatar + name + a small type label. Media: the thumbnail in
   its TRUE shape inside a reserved box (aspect from the metadata, so the list
   never shifts), a play mark + duration for reels, "1/N" for carousels.
   Caption: up to 2 lines. Tap: opens the content in its normal viewer — which
   re-checks access, so a card that lost visibility since it rendered still lands
   on the calm "not available" screen. Unavailable: a quiet line, no thumbnail,
   no author, no caption (nothing about the content leaks).
   Press: the app's letterpress seat (Touchable 'scale'), like every plate you can open. The kind sits on the
   picture as a pill (2026-12-26), so the header keeps it only for a profile, which has no picture.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { clientHrefOf } from '@/shared/push/clientHref.js'
import { session } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { radius, setback, shape, space } from '@/shared/theme/tokens'
import { Avatar, Icon, Text, Touchable } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { cardModel, type WireShare } from '@/features/messaging/lib/sharedCard'

export interface SharedContentCardProps {
  share: WireShare
  fg: string
  fgMuted: string
  width: number
  /** Own bubble (dark plate) vs incoming. */
  onDark: boolean
  /** A pending message request: media is withheld until accepted. */
  requestPending?: boolean
}

export function SharedContentCard({ share, fg, fgMuted, width, onDark, requestPending }: SharedContentCardProps) {
  const { t } = useTranslation()
  const th = useTheme()
  const router = useRouter()
  const model = React.useMemo(() => cardModel(share, { requestPending }), [share, requestPending])
  if (!model) return null

  const plate = onDark ? 'rgba(255,255,255,0.10)' : th.colors.surfaceSunken
  const kindLabel = t(model.kind === 'REEL' ? 'shareui.card.reel' : model.kind === 'PROFILE' ? 'shareui.card.profile' : 'shareui.card.post')

  if (!model.available) {
    return (
      <View
        accessible
        accessibilityLabel={t('chatui.unavailableCard')}
        style={[styles.card, { width, backgroundColor: plate }]}
      >
        <View style={styles.unavailable}>
          <Icon name="lock" size={18} color={fgMuted} />
          <Text variant="footnote" color={fgMuted} align="auto" style={styles.flex}>{t('chatui.unavailableCard')}</Text>
        </View>
      </View>
    )
  }

  const open = () => {
    const href = clientHrefOf(model.route ?? undefined, { meId: session.getUser()?.id ?? null })
    if (href) router.push(href as never)
  }
  const label = [model.authorName, kindLabel, model.caption].filter(Boolean).join(', ')
  const boxH = Math.min(width / model.aspect, 320)

  return (
    <Touchable feedback="scale" onPress={open} accessibilityRole="button" accessibilityLabel={label} noAutoHitSlop style={[styles.card, { width, backgroundColor: plate }]}>
      <View style={styles.header}>
        <Avatar uri={model.authorImage} name={model.authorName} seed={share.author?.id} size="xs" quiet />
        <Text variant="footnote" weight="700" color={fg} numberOfLines={1} align="auto" style={styles.flex}>{model.authorName}</Text>
        {model.kind === 'PROFILE' ? <Text variant="micro" color={fgMuted} align="auto">{kindLabel}</Text> : null}
      </View>
      {model.kind !== 'PROFILE' ? (
        <View style={[styles.media, { height: boxH, backgroundColor: th.colors.surfaceSunken }]}>
          {/* Cover, not contain: the box already has the media's own (clamped) shape, so only an extreme panorama
              loses an edge — no letterbox bars inside a chat bubble. */}
          {model.thumbnail ? <RemoteImage source={model.thumbnail} style={StyleSheet.absoluteFill} contentFit="cover" fallback="glyph" transition={140} cachePolicy="memory-disk" recyclingKey={model.thumbnail} /> : null}
          <View style={[styles.kindPill, { backgroundColor: th.colors.overlayChip }]} pointerEvents="none">
            <Icon name={model.kind === 'REEL' ? 'reels' : 'image'} size={12} color={th.colors.overlayText} />
            <Text variant="micro" weight="700" color={th.colors.overlayText}>{kindLabel}</Text>
          </View>
          {model.showPlay ? (
            <View style={[styles.play, { backgroundColor: th.colors.overlayChip }]} pointerEvents="none">
              <Icon name="play" size={20} color={th.colors.overlayText} filled />
            </View>
          ) : null}
          {model.duration ? (
            <View style={[styles.duration, { backgroundColor: th.colors.overlayChip }]} pointerEvents="none">
              <Text variant="micro" weight="700" color={th.colors.overlayText}>{model.duration}</Text>
            </View>
          ) : null}
          {model.carousel ? <View style={[styles.badge, { backgroundColor: th.colors.overlayChip }]} pointerEvents="none"><Text variant="micro" weight="700" color={th.colors.overlayText}>{model.carousel}</Text></View> : null}
        </View>
      ) : null}
      {model.caption ? <Text variant="footnote" color={fg} numberOfLines={2} align="auto" style={styles.caption}>{model.caption}</Text> : null}
    </Touchable>
  )
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', marginBottom: space.xs2, ...setback(shape.card), borderCurve: 'continuous' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm },
  media: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  play: { position: 'absolute', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22 },
  kindPill: {
    position: 'absolute', top: space.sm, start: space.sm, flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: space.sm, height: 22, borderRadius: radius.pill,
  },
  badge: { position: 'absolute', top: space.sm, end: space.sm, paddingHorizontal: space.sm, height: 22, borderRadius: radius.pill, justifyContent: 'center' },
  duration: { position: 'absolute', bottom: space.sm, end: space.sm, paddingHorizontal: space.sm, height: 22, borderRadius: radius.pill, justifyContent: 'center' },
  caption: { padding: space.sm },
  unavailable: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
})
