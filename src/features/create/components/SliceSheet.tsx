/* =========================================================
   SliceSheet — "Cut into slides" for a very tall (or very wide) picture.

   The author SEES the cut lines over the picture, can change how many slides,
   and only then confirms (create-flow brief §6.3 "an overlay showing the cut
   lines before confirming"). The cut itself is services/sliceImage.ts; the
   maths is lib/slices.ts (unit-tested). One AppSheet, like every sheet.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { AppSheet } from '@/shared/ui/AppSheet'
import { Button, Text, toast } from '@/shared/ui'
import { LAYOUT_LIMITS } from '@/shared/lib/mediaLayout'
import type { DraftItem } from '../lib/drafts.ts'
import { cutFractions, maxSlides, planSlices } from '../lib/slices.ts'
import { cutIntoSlices } from '../services/sliceImage'

export function SliceSheet({ item, itemsInPost, onClose, onDone }: {
  item: DraftItem | null
  itemsInPost: number
  onClose: () => void
  onDone: (slices: DraftItem[]) => void
}) {
  const c = useTheme().colors
  const { t: tr } = useTranslation()
  const room = maxSlides(itemsInPost, LAYOUT_LIMITS.maxItems)
  const base = item?.width && item?.height ? planSlices(item.width, item.height, { itemsInPost }) : null
  /* A new picture starts from the recommended count: the choice is keyed to the picture it was made for
     (render-phase reset, React's derived-state idiom — no effect). */
  const [pick, setPick] = React.useState<{ id: string | undefined; count: number | null }>({ id: item?.id, count: null })
  if (pick.id !== item?.id) setPick({ id: item?.id, count: null })
  const count = pick.count
  const setCount = (n: number | null) => setPick({ id: item?.id, count: n })
  const [busy, setBusy] = React.useState(false)
  const [box, setBox] = React.useState({ w: 0, h: 0 })

  if (!item || !item.width || !item.height || !base) return null
  const plan = planSlices(item.width, item.height, { itemsInPost, count: count ?? base.count }) ?? base
  const ratio = item.width / item.height
  // fit the picture into the measured stage, never cropped, true shape
  const stageW = box.w || 280
  const stageH = box.h || 320
  const w = Math.min(stageW, stageH * ratio)
  const h = w / ratio
  const lines = cutFractions(plan)
  const shape = ratio < 1 ? tr('create.edit.splitTall') : tr('create.edit.splitWide')

  const confirm = async () => {
    if (busy) return
    setBusy(true)
    try { onDone(await cutIntoSlices(item, plan)) }
    catch { toast.error(tr('create.edit.splitFailed')) }
    finally { setBusy(false) }
  }

  return (
    <AppSheet
      visible
      onClose={() => { if (!busy) onClose() }}
      title={tr('create.edit.splitTitle')}
      detents={['full']}
      dismissible={!busy}
      footer={<Button label={busy ? tr('create.edit.splitWorking') : tr('create.edit.splitConfirm', { count: plan.count })} onPress={() => { void confirm() }} loading={busy} />}
    >
      <View style={styles.body}>
        <Text variant="callout" color={c.textSecondary}>{tr('create.edit.splitInfo', { shape, count: plan.count })}</Text>
        <View style={styles.stage} onLayout={e => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
          <View style={{ width: w, height: h }} accessible accessibilityLabel={tr('create.edit.splitSlides', { count: plan.count })}>
            <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
            {lines.map(f => (
              <View
                key={f} pointerEvents="none"
                style={plan.axis === 'y'
                  ? [styles.lineY, { top: h * f - 1 }]
                  : [styles.lineX, { left: w * f - 1 }]}
              >
                <View style={[styles.core, plan.axis === 'y' ? { height: 2 } : { width: 2 }, { backgroundColor: c.overlayText }]} />
              </View>
            ))}
          </View>
        </View>
        <View style={styles.stepper}>
          <Button label={tr('create.edit.splitFewer')} variant="secondary" size="sm" disabled={plan.count <= 2 || busy} onPress={() => setCount(plan.count - 1)} />
          <Text variant="headline" color={c.text}>{tr('create.edit.splitSlides', { count: plan.count })}</Text>
          <Button label={tr('create.edit.splitMore')} variant="secondary" size="sm" disabled={plan.count >= room || busy} onPress={() => setCount(plan.count + 1)} />
        </View>
        {room < 10 ? <Text variant="footnote" color={c.textMuted}>{tr('create.edit.splitRoom', { max: room })}</Text> : null}
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  body: { padding: space.md, gap: space.md },
  stage: { height: 320, alignItems: 'center', justifyContent: 'center' },
  lineY: { position: 'absolute', start: 0, end: 0, height: 4, justifyContent: 'center' },
  lineX: { position: 'absolute', top: 0, bottom: 0, width: 4, alignItems: 'center' },
  core: { alignSelf: 'stretch' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
})
