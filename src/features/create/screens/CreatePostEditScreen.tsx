/* /create/post/edit — order, crop, alt text, remove (spec §3.3, §6.5). Reordering uses Earlier / Later buttons
   (every gesture has a button alternative, and switch / screen-reader users need no drag). */
import React from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Icon, ReorderStrip, Text, Touchable } from '@/shared/ui'
import { CropSheet, type CropResult } from '@/features/posts/components/CropSheet'
import { flow } from '../services/flow'
import { analytics } from '../services/analytics'
import { useFlow } from '../hooks/useFlow'
import { ratioLabel } from '../lib/steps.ts'
import { StepFrame } from '../components/StepFrame'
import { SliceSheet } from '../components/SliceSheet'
import { canSplit } from '../lib/slices.ts'
import { splitSlidesEnabled } from '../lib/flags.ts'

const ALT_MAX = 1000

export default function CreatePostEditScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const f = useFlow()
  const items = f.data.items
  const [crop, setCrop] = React.useState<string | null>(null)
  const [slice, setSlice] = React.useState<string | null>(null)
  const splitOn = splitSlidesEnabled()

  const applyCrop = (r: CropResult) => {
    const id = items.find(i => i.id === crop)?.id
    if (id) flow.patchItem(id, { uri: r.uri, width: r.width, height: r.height, bytes: undefined })
    setCrop(null)
  }
  const cropItem = items.find(i => i.id === crop)
  const sliceItem = items.find(i => i.id === slice) ?? null

  /* One picture becomes N: replace it in place, so the slides keep its position in the post. */
  const applySlices = (slices: typeof items) => {
    const at = items.findIndex(i => i.id === slice)
    if (at >= 0) {
      flow.setItems([...items.slice(0, at), ...slices, ...items.slice(at + 1)])
      analytics.stepCompleted('POST', 'split')
    }
    setSlice(null)
  }

  return (
    <StepFrame
      kind="POST" step="edit" title={tr('create.edit.title')}
      primary={{ label: tr('create.pick.next'), onPress: () => { flow.setStep('layout'); analytics.stepCompleted('POST', 'edit'); router.push('/create/post/layout' as never) }, disabled: !items.length }}
      reason={!items.length ? tr('create.pick.needOne') : null}
    >
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        {items.length > 1 ? (
          <View style={styles.order}>
            <Text variant="headline">{tr('create.edit.reorderTitle')}</Text>
            <Text variant="footnote" color={c.textMuted}>{tr('create.edit.reorderHelp')}</Text>
            <ReorderStrip
              tiles={items.map((it, i) => ({ id: it.id, uri: it.uri, label: `${it.mediaKind === 'VIDEO' ? tr('mediaLayout.video') : tr('mediaLayout.photo')} ${i + 1}` }))}
              onMove={(from, to) => flow.moveItem(from, to)}
              describe={(i, n, tile) => `${tile.label}. ${tr('create.edit.reorderItem', { n: i + 1, of: n })}`}
              announceMove={(label, position, of) => tr('create.edit.moved', { label, n: position, of })}
              actionEarlier={tr('create.edit.earlier')}
              actionLater={tr('create.edit.later')}
              hint={tr('create.edit.reorderHint')}
            />
          </View>
        ) : null}
        {items.map((it, i) => (
          <View key={it.id} style={[styles.card, { backgroundColor: c.surfaceRaised, borderColor: c.border }]}>
            <View style={[styles.media, { backgroundColor: c.surfaceSunken }]}>
              <Image source={{ uri: it.uri }} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel={it.altText || undefined} />
              {i === 0 ? <View style={[styles.tag, { backgroundColor: c.accent }]}><Text variant="micro" style={{ color: c.textOnAccent }}>{tr('create.edit.cover')}</Text></View> : null}
              {it.width && it.height ? <View style={[styles.ratio, { backgroundColor: c.overlayChip }]}><Text variant="footnote" style={{ color: c.overlayText }}>{ratioLabel(it.width, it.height)}</Text></View> : null}
              {it.mediaKind === 'VIDEO' ? <View style={styles.play}><Icon name="play" size={28} color={c.overlayText} /></View> : null}
            </View>
            <View style={styles.actions}>
              <Act icon="up" label={tr('create.edit.earlier')} disabled={i === 0} onPress={() => flow.moveItem(i, i - 1)} />
              <Act icon="down" label={tr('create.edit.later')} disabled={i === items.length - 1} onPress={() => flow.moveItem(i, i + 1)} />
              {it.mediaKind === 'IMAGE' ? <Act icon="crop" label={tr('create.edit.crop')} onPress={() => setCrop(it.id)} /> : null}
              <View style={styles.spacer} />
              <Act icon="trash" label={tr('create.edit.remove')} danger onPress={() => flow.removeItem(it.id)} />
            </View>
            {splitOn && it.mediaKind === 'IMAGE' && canSplit(it.width, it.height, { itemsInPost: items.length }) ? (
              <View style={styles.splitRow}><Button label={tr('create.edit.split')} variant="tinted" size="sm" onPress={() => setSlice(it.id)} /></View>
            ) : null}
            <TextInput
              value={it.altText ?? ''} onChangeText={v => flow.patchItem(it.id, { altText: v.slice(0, ALT_MAX) })}
              placeholder={tr('create.edit.alt')} placeholderTextColor={c.placeholder} multiline maxLength={ALT_MAX}
              accessibilityLabel={`${tr('create.edit.alt')}. ${tr('create.edit.altHint')}`}
              style={[styles.alt, { color: c.text, borderColor: c.border, backgroundColor: c.surfaceSunken, fontSize: 15 }]}
            />
          </View>
        ))}
      </ScrollView>
      <CropSheet visible={!!cropItem} uri={cropItem?.uri ?? null} onClose={() => setCrop(null)} onDone={applyCrop} />
      {sliceItem ? <SliceSheet item={sliceItem} itemsInPost={items.length} onClose={() => setSlice(null)} onDone={applySlices} /> : null}
    </StepFrame>
  )
}

function Act({ icon, label, onPress, disabled, danger }: { icon: 'up' | 'down' | 'crop' | 'trash'; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const c = useTheme().colors
  return (
    <Touchable onPress={onPress} disabled={disabled} feedback="tint" haptic="light" accessibilityRole="button" accessibilityLabel={label} style={[styles.act, disabled ? { opacity: 0.35 } : null]}>
      <Icon name={icon} size={20} color={danger ? c.danger : c.accentText} />
    </Touchable>
  )
}

const styles = StyleSheet.create({
  pad: { padding: space.md, gap: space.md },
  order: { gap: space.xs2 },
  splitRow: { paddingHorizontal: space.sm, alignItems: 'flex-start' },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  media: { height: 220 },
  tag: { position: 'absolute', top: space.sm, start: space.sm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  ratio: { position: 'absolute', end: space.sm, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: 10 },
  play: { position: 'absolute', alignSelf: 'center', top: '42%' },
  actions: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs2 },
  act: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  spacer: { flex: 1 },
  alt: { minHeight: 48, margin: space.sm, padding: space.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10 },
})
