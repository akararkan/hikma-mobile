/* =========================================================
   LayoutRow — the "Layout" row on the post details screen (create-flow brief §3.6):
   the current layout's name and a tiny preview; tapping opens the layout sheet.
   Inside the accepted range it reads "Original shape" (the row still exists).
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { DisclosureIcon, Text, Touchable } from '@/shared/ui'
import { resolveMediaLayout, type LayoutFeatures } from '@/shared/lib/mediaLayout'
import { applyChoice, choiceToOptions, reconcileChoice, sanitizeFits, type LayoutChoice, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { MediaLayoutView } from '@/features/media/components/MediaLayoutView'

export interface LayoutRowProps {
  media: readonly LayoutMediaItem[]
  choice: LayoutChoice
  onPress: () => void
  features?: LayoutFeatures
}

export function LayoutRow({ media, choice, onPress, features }: LayoutRowProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const eff = React.useMemo(() => sanitizeFits(reconcileChoice(choice, media), media), [choice, media])
  const res = React.useMemo(
    () => resolveMediaLayout(applyChoice(media, eff), { ...choiceToOptions(eff, { features }), viewportHeight: 844 }, 390),
    [media, eff, features],
  )
  if (!media.length) return null

  const multi = media.length > 1
  const name = multi
    ? tr(`mediaLayout.layout${res.mode === 'MOSAIC' ? 'Mosaic' : res.mode === 'GRID' ? 'Grid' : 'Carousel'}`)
    : res.option === 'ORIGINAL'
      ? tr('mediaLayout.originalShape')
      : tr(`mediaLayout.option${res.option === 'FIT' ? 'Fit' : res.option === 'FILL' ? 'Fill' : res.option === 'EXPAND' ? 'Expand' : res.option === 'PAN' ? 'Pan' : 'Split'}`)

  return (
    <Touchable
      onPress={onPress}
      feedback="dim"
      accessibilityRole="button"
      accessibilityLabel={`${tr('mediaLayout.title')}: ${name}`}
      style={[styles.row, { borderColor: c.separator }]}
    >
      <View style={[styles.mini, { backgroundColor: c.surfaceSunken }]}>
        <MediaLayoutView width={48} media={media.slice(0, 5)} options={choiceToOptions(eff, { features })} recyclingKey="layout-row" onOpen={() => {}} radius={4} />
      </View>
      <View style={styles.text}>
        <Text variant="subhead" caps={false}>{tr('mediaLayout.title')}</Text>
        <Text variant="footnote" tone="muted" caps={false}>{name}</Text>
      </View>
      <DisclosureIcon size={16} color={c.textFaint} />
    </Touchable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  mini: { width: 48, minHeight: 48, borderRadius: 4, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
})
