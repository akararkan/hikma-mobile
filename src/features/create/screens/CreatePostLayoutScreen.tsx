/* =========================================================
   /create/post/layout — how the media sits in the feed (§6).

   The composer preview and the real feed use the SAME layout
   function and the SAME renderer (media/MediaLayoutView, built
   on shared/lib/mediaLayout) — what the author previews is what
   followers see. Nothing is cropped unless the author chooses
   Fill. An item inside the accepted range shows "Original
   shape" and needs no options.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Chip, Text } from '@/shared/ui'
import { MediaLayoutView } from '@/features/media/components/MediaLayoutView'
import {
  initialChoice, reconcileChoice, sanitizeFits, isCustomised, choiceToOptions, type LayoutChoice, type LayoutMediaItem,
} from '@/features/media/lib/layoutItems'
import { acceptedSingleOptions, measureItem, type FrameMode } from '@/shared/lib/mediaLayout'
import { toLayoutItem } from '@/features/media/lib/layoutItems'
import { flow } from '../services/flow'
import { analytics } from '../services/analytics'
import { useFlow } from '../hooks/useFlow'
import { StepFrame } from '../components/StepFrame'

export default function CreatePostLayoutScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const f = useFlow()
  const items = f.data.items

  const media = React.useMemo<LayoutMediaItem[]>(() => items.map(i => ({
    type: i.mediaKind, url: i.uri, width: i.width ?? null, height: i.height ?? null, durationMs: i.durationMs ?? null, alt: i.altText ?? null,
  })), [items])

  const [choice, setChoice] = React.useState<LayoutChoice>(() => {
    const saved = f.data.layout as unknown as LayoutChoice | null
    return reconcileChoice(saved && Array.isArray((saved as LayoutChoice).items) ? saved : initialChoice(media, null), media)
  })
  /* Keep the choice valid as the items change (§8.11 / §8.12). */
  const valid = React.useMemo(() => sanitizeFits(reconcileChoice(choice, media), media), [choice, media])
  const frame = Math.min(width, 640) - space.md * 2
  const multi = items.length > 1
  const single = items.length === 1 ? toLayoutItem(media[0]!) : null
  const singleOptions = single ? acceptedSingleOptions(measureItem(single), single.kind === 'VIDEO') : []
  const outside = singleOptions.length > 1

  const commit = (next: LayoutChoice) => {
    setChoice(next)
    flow.update({ layout: next as unknown as Record<string, unknown> })
  }
  const set = (patch: Partial<LayoutChoice>) => commit({ ...valid, ...patch })
  const setFit = (fit: LayoutChoice['items'][number]['fitMode']) => commit({ ...valid, items: valid.items.map(i => ({ ...i, fitMode: fit })) })

  const next = () => {
    flow.update({ layout: valid as unknown as Record<string, unknown>, items: items.map((i, k) => ({ ...i, fitMode: valid.items[k]?.fitMode === 'FILL' ? 'FILL' : 'FIT', focal: valid.items[k]?.focal })) })
    flow.setStep('details'); analytics.stepCompleted('POST', 'layout')
    router.push('/create/post/details' as never)
  }

  const MODES = multi ? (items.length <= 4 ? ['CAROUSEL', 'GRID'] : ['CAROUSEL', 'MOSAIC']) as LayoutChoice['mode'][] : []
  const FRAMES: FrameMode[] = ['FIRST', 'TALLEST', 'SQUARE', 'LANDSCAPE']
  const label = (k: string) => k.charAt(0) + k.slice(1).toLowerCase()

  return (
    <StepFrame kind="POST" step="layout" title={tr('create.layout.title')} primary={{ label: tr('create.pick.next'), onPress: next, disabled: !items.length }}>
      <ScrollView contentContainerStyle={styles.pad}>
        <View style={[styles.preview, { backgroundColor: c.surfaceSunken }]}>
          <MediaLayoutView
            media={media} options={choiceToOptions(valid)} width={frame} recyclingKey={`compose:${f.flowId}`} showWarnings
            onFocalChange={(index, focal) => commit({ ...valid, items: valid.items.map((it, k) => (k === index ? { ...it, focal } : it)) })}
            onOpen={() => {}}
          />
        </View>

        {!outside && !multi ? <Text variant="callout" tone="secondary">{tr('create.layout.original')}</Text> : null}
        {outside ? (
          <>
            <Text variant="caption" tone="muted">{tr('create.layout.title')}</Text>
            <View style={styles.row}>
              {singleOptions.map(o => (
                <Chip key={o} label={label(o)} selected={valid.items[0]?.fitMode === o} onPress={() => { setFit(o as never); analytics.layoutChosen(o) }} />
              ))}
            </View>
          </>
        ) : null}
        {multi ? (
          <>
            <View style={styles.row}>{MODES.map(m => <Chip key={m} label={label(m)} selected={valid.mode === m} onPress={() => { set({ mode: m }); analytics.layoutChosen(m) }} />)}</View>
            {valid.mode === 'CAROUSEL' ? <View style={styles.row}>{FRAMES.map(m => <Chip key={m} label={label(m)} selected={valid.frameMode === m} onPress={() => set({ frameMode: m })} />)}</View> : null}
            <View style={styles.row}>
              <Chip label="Fit" selected={valid.items.every(i => i.fitMode !== 'FILL')} onPress={() => setFit('FIT')} />
              <Chip label="Fill" selected={valid.items.some(i => i.fitMode === 'FILL')} onPress={() => setFit('FILL')} />
            </View>
          </>
        ) : null}
        {isCustomised(valid, media) ? <Button label="Reset" variant="ghost" size="sm" onPress={() => commit(initialChoice(media, null))} style={{ alignSelf: 'flex-start' }} /> : null}
      </ScrollView>
    </StepFrame>
  )
}

const styles = StyleSheet.create({
  pad: { padding: space.md, gap: space.sm },
  preview: { borderRadius: 12, overflow: 'visible', padding: 0, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs2 },
})
