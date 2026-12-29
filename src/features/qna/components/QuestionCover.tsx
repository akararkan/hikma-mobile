/* =========================================================
   A question's cover picture — ONE renderer for the feed card,
   the detail hero, and the composer's live preview, so what the
   author previews is exactly what readers see.

   · The box is RESERVED from the ratio before a single byte
     arrives (aspectRatio on the frame) — a list of covers never
     shifts under the reader's thumb.
   · The placeholder is the server's thumbhash / blurhash, then its
     dominant colour, then the sunken surface. Never a spinner.
   · The image URL comes from the variants map (`feed` for the
     card, `large` for the hero) and falls back to the original.
   · A recycled FlashList row keeps its mounted instance, so the
     "failed" flag is reset in the render phase when the source moves.
   · Only the OWNER ever sees a moderation note ("Under review"): the
     server sends a status to the owner alone, and while a cover is
     being reviewed it sends no url — the reserved frame shows a calm
     placeholder instead of a hole.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { withAlpha } from '@/shared/theme/colors'
import { Icon, Text } from '@/shared/ui'
import { pickImageUrl, placeholderOf, type ImageUse } from '@/shared/lib/imageVariants'
import type { QuestionCover as Cover } from '@/features/qna/components/types'
import { coverNotice } from '@/features/qna/lib/qnaView'

export interface QuestionCoverProps {
  cover: Cover
  /** 'feed' → the card; 'large' → the hero. */
  use?: Extract<ImageUse, 'feed' | 'large' | 'thumb'>
  /** width / height of the reserved frame. */
  ratio: number
  /** Only the owner is told about moderation; pass true from the owner's own screens. */
  isOwner?: boolean
  /** Already-picked local picture (composer preview) — wins over `cover.url`. */
  localUri?: string | null
  radius?: number
  /** A 1px inner hairline so a light picture never bleeds into a light card (card/preview; the full-bleed hero omits it). */
  bordered?: boolean
  style?: StyleProp<ViewStyle>
  children?: React.ReactNode
}

function QuestionCoverBase({ cover, use = 'feed', ratio, isOwner, localUri, radius = 0, bordered = false, style, children }: QuestionCoverProps) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const src = localUri || (cover.url ? pickImageUrl(cover.variants, use, cover.url) : '')

  const [failed, setFailed] = React.useState<string | null>(null)
  const [seen, setSeen] = React.useState(src)
  if (seen !== src) { setSeen(src); setFailed(null) }
  const broke = failed !== null && failed === src

  const placeholder = placeholderOf({ thumbhash: cover.thumbhash, blurhash: cover.blurHash })
  const notice = coverNotice(cover.status, !!isOwner)

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={tr('qna.cover.a11y')}
      style={[
        { aspectRatio: ratio, overflow: 'hidden', borderRadius: radius, backgroundColor: cover.dominantColor || c.surfaceSunken },
        style,
      ]}
    >
      {src && !broke ? (
        <Image
          source={{ uri: src }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          placeholder={placeholder}
          placeholderContentFit="cover"
          transition={t.prefs.reducedMotion ? 0 : 160}
          cachePolicy="memory-disk"
          recyclingKey={src}
          onError={() => setFailed(src)}
          accessible={false}
        />
      ) : notice ? null : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Icon name={src ? 'gallery' : 'hourglass'} size={26} color={c.textFaint} />
        </View>
      )}
      {notice ? (
        <View style={[styles.note, { backgroundColor: c.overlayChip }]}>
          <Icon name={notice === 'review' ? 'hourglass' : 'shield'} size={13} color={c.overlayText} />
          <Text variant="caption" weight="600" color={c.overlayText} align="ui" numberOfLines={1} style={styles.noteText}>
            {notice === 'review' ? tr('qna.cover.underReview') : tr('qna.cover.notApproved')}
          </Text>
        </View>
      ) : null}
      {bordered ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: withAlpha(c.text, 0.1) }]} />
      ) : null}
      {children}
    </View>
  )
}

export const QuestionCover = React.memo(QuestionCoverBase)

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  note: {
    position: 'absolute', start: space.sm2, bottom: space.sm2,
    flexDirection: 'row', alignItems: 'center', gap: space.xs2,
    paddingHorizontal: space.sm2, paddingVertical: space.xs2, borderRadius: 999, maxWidth: '88%',
  },
  noteText: { flexShrink: 1 },
})
