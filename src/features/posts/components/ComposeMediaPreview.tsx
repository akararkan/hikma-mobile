/* =========================================================
   Composer media preview (2026-12-25).

   The picked photos and videos, full width and in their own
   shape, drawn by the SAME renderer and layout maths as the feed
   card (media/MediaLayoutView + shared/lib/mediaLayout) — what the
   author sees here is what the feed shows.

     one item   the picture as it is, remove ✕ and crop on it
     several    the arrangement + a picker under it: Columns,
                Rows, Grid (four or more) and Slides. Each option
                is a small drawing of THIS post's tiles, made by
                the same maths, so the icon never lies.

   Reorder, remove and crop for several items stay in the
   thumbnail tray the screen draws under this.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Spinner, Text, Touchable, fireHaptic } from '@/shared/ui'
import { resolveMediaLayout } from '@/shared/lib/mediaLayout'
import { MediaLayoutView } from '@/features/media/components/MediaLayoutView'
import { choiceToOptions, type LayoutChoice, type LayoutMediaItem } from '@/features/media/lib/layoutItems'
import { layoutFromKey, layoutKeysFor, type ComposeLayoutKey } from '@/features/posts/lib/composeLayout'

const DIAGRAM = 34
const DIAGRAM_GAP = 2
const RADIUS = 12

const LABEL: Record<ComposeLayoutKey, string> = {
  COLUMNS: 'mediaLayout.layoutColumns',
  ROWS: 'mediaLayout.layoutRows',
  GRID: 'mediaLayout.layoutGrid',
  SLIDES: 'mediaLayout.layoutSlides',
}

export interface ComposeMediaPreviewProps {
  media: readonly LayoutMediaItem[]
  /** The choice the preview draws and the post will be saved with. */
  choice: LayoutChoice
  layoutKey: ComposeLayoutKey | null
  onLayoutKey: (key: ComposeLayoutKey) => void
  width: number
  viewportHeight: number
  publishing: boolean
  /** One item only: remove it / open the crop sheet (photos). */
  onRemoveOnly?: () => void
  onCropOnly?: () => void
  /** Tap on a picture (crop for photos). */
  onOpen?: (index: number) => void
  recyclingKey: string
}

export function ComposeMediaPreview({
  media, choice, layoutKey, onLayoutKey, width, viewportHeight, publishing, onRemoveOnly, onCropOnly, onOpen, recyclingKey,
}: ComposeMediaPreviewProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const keys = layoutKeysFor(media.length)
  const options = React.useMemo(() => choiceToOptions(choice), [choice])

  return (
    <View style={styles.wrap}>
      <View style={[styles.frame, { borderRadius: RADIUS, backgroundColor: c.surfaceSunken }]}>
        <MediaLayoutView
          media={media}
          options={options}
          width={width}
          viewportHeight={viewportHeight}
          radius={RADIUS}
          recyclingKey={recyclingKey}
          onOpen={index => onOpen?.(index)}
        />
        {media.length === 1 ? (
          publishing ? (
            <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.overlayChip, borderRadius: RADIUS }]} pointerEvents="none">
              <Spinner color={c.overlayText} />
            </View>
          ) : (
            <>
              {onRemoveOnly ? (
                <Touchable
                  onPress={onRemoveOnly} feedback="scale" hitSlop={8} accessibilityLabel={tr('mediaLayout.remove')}
                  style={[styles.disc, styles.discEnd, { backgroundColor: c.overlayChip }]}
                >
                  <Icon name="close" size={16} color={c.overlayText} />
                </Touchable>
              ) : null}
              {onCropOnly ? (
                <Touchable
                  onPress={onCropOnly} feedback="scale" hitSlop={8} accessibilityLabel={tr('create.edit.crop')}
                  style={[styles.disc, styles.discStart, { backgroundColor: c.overlayChip }]}
                >
                  <Icon name="crop" size={16} color={c.overlayText} />
                </Touchable>
              ) : null}
            </>
          )
        ) : null}
      </View>

      {keys.length ? (
        <View style={styles.picker} accessibilityRole="radiogroup" accessibilityLabel={tr('mediaLayout.layoutLabel')}>
          {keys.map(k => {
            const on = k === layoutKey
            return (
              <Touchable
                key={k}
                onPress={() => { if (!on) { fireHaptic('select'); onLayoutKey(k) } }}
                disabled={publishing}
                feedback="scale"
                accessibilityRole="radio"
                accessibilityState={{ selected: on, disabled: publishing }}
                accessibilityLabel={tr(LABEL[k])}
                style={[
                  styles.option,
                  { borderRadius: t.radius.sm, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accentSoft : 'transparent' },
                ]}
              >
                <LayoutDiagram layoutKey={k} count={media.length} rtl={t.dir === 'rtl'} color={on ? c.accent : c.textMuted} />
                <Text variant="footnote" weight={on ? '700' : '500'} color={on ? c.accentInk : c.textSecondary} numberOfLines={1}>
                  {tr(LABEL[k])}
                </Text>
              </Touchable>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

/** A small drawing of this post's tiles for one option — the same maths the feed uses. */
function LayoutDiagram({ layoutKey, count, rtl, color }: { layoutKey: ComposeLayoutKey; count: number; rtl: boolean; color: string }) {
  const rects = React.useMemo(() => {
    if (layoutKey === 'SLIDES') return null
    const { mode, arrangement } = layoutFromKey(layoutKey, count)
    const items = Array.from({ length: count }, () => ({ kind: 'IMAGE' as const, width: 1000, height: 1000 }))
    const r = resolveMediaLayout(items, { mode: mode === 'SINGLE' ? null : mode, arrangement, gap: DIAGRAM_GAP, rtl }, DIAGRAM)
    return r.cells.map(cell => ({ ...cell.rect, plus: cell.plus || 0 }))
  }, [layoutKey, count, rtl])

  if (!rects) {
    /* Slides: one picture with the next one peeking, and the page dots. */
    return (
      <View style={{ width: DIAGRAM, height: DIAGRAM }}>
        <View style={{ position: 'absolute', start: 0, top: 0, width: DIAGRAM - 8, height: DIAGRAM - 8, borderRadius: 3, backgroundColor: color }} />
        <View style={{ position: 'absolute', end: 0, top: 3, width: 5, height: DIAGRAM - 14, borderRadius: 2, backgroundColor: color, opacity: 0.45 }} />
        <View style={styles.dots}>
          {[1, 0.4, 0.4].map((o, i) => <View key={i} style={[styles.dot, { backgroundColor: color, opacity: o }]} />)}
        </View>
      </View>
    )
  }
  return (
    <View style={{ width: DIAGRAM, height: DIAGRAM }}>
      {rects.map((r, i) => (
        <View
          key={i}
          style={{ position: 'absolute', left: r.x, top: r.y, width: r.width, height: r.height, borderRadius: 2, backgroundColor: color, opacity: i === 0 ? 1 : 0.7 }} // l10n-ok: the maths already mirrored x for RTL, as MediaLayoutView
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: space.lg, marginTop: space.md2 },
  frame: { overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  disc: { position: 'absolute', top: space.sm2, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  discEnd: { end: space.sm2 },
  discStart: { start: space.sm2 },
  picker: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  option: {
    flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.sm2, paddingHorizontal: space.xs,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  dots: { position: 'absolute', bottom: 0, start: 0, width: DIAGRAM - 8, flexDirection: 'row', justifyContent: 'center', gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
})
