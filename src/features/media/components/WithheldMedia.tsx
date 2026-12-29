/* =========================================================
   WithheldMedia — the quiet tile that stands where a picture
   or video the server has not approved yet would be.

   The adapter marks such media `withheld` (the post row carried
   no url for it); this component never receives, and never tries
   to build, a URL. Everyone sees the same tile ("Under review").
   The OWNER additionally gets the status line and, for a
   restriction, the appeal action (MediaReviewNotice) — the server
   answers that read for the owner and moderators only.
   ========================================================= */
import { MediaReviewNotice } from '@/features/media/components/MediaReviewNotice'
import { WITHHELD_PUBLIC_COPY } from '@/features/media/services/mediaModeration'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text } from '@/shared/ui'
import React from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

export interface WithheldMediaProps {
  assetId?: string | null
  /** Width / height, when the server told us (keeps the layout from jumping when the file is approved). */
  ratio?: number | null
  radius?: number
  /** The file became public: re-read the row. */
  onCleared?: () => void
  style?: StyleProp<ViewStyle>
}

export function WithheldMedia({ assetId, ratio, radius = 8, onCleared, style }: WithheldMediaProps) {
  const t = useTheme()
  const [cleared, setCleared] = React.useState(false)
  const r = ratio && Number.isFinite(ratio) && ratio > 0 ? Math.min(16 / 9, Math.max(4 / 5, ratio)) : 16 / 10
  return (
    <View style={style}>
      <View
        accessible
        accessibilityLabel={WITHHELD_PUBLIC_COPY.badge}
        style={{
          width: '100%',
          aspectRatio: r,
          borderRadius: radius,
          overflow: 'hidden',
          backgroundColor: t.colors.surfaceSunken,
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.xs,
        }}
      >
        <Icon name="lock" size={22} color={t.colors.textFaint} />
        <Text variant="footnote" tone="muted">{cleared ? 'Approved. Refresh to see it.' : WITHHELD_PUBLIC_COPY.badge}</Text>
      </View>
      {assetId ? <MediaReviewNotice assetId={assetId} onCleared={() => { setCleared(true); onCleared?.() }} style={{ marginTop: space.sm }} /> : null}
    </View>
  )
}
