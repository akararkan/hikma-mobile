/* =========================================================
   LayoutOptionsSheet — "how should this show up in the feed?" (create-flow brief §6.3, §6.5, §4.5).

   An AppSheet (half · full) with a LIVE preview on top and the choices below.
   The preview draws through MediaLayoutView — the same component and the same
   pure function as the real feed — so it is exactly what followers will see.

   Three preview tabs (§6.6): Feed card · Profile tile · Full view.

   One picture outside the accepted range → Fit (default) · Fill · Expand · Pan · (Split, behind the
   Phase-3 flag), each with a thumbnail of ITS result and a one-line plain-language description.
   One picture inside the range → "Original shape": nothing to choose.
   Several pictures → Layout (Carousel · Grid · Mosaic), Frame (First · Tallest · Square · Wide),
   and a list with per-item Fit/Fill, move up/down (the button alternative to drag), description, remove.

   Reset returns to the defaults. Done applies and closes.

   Opening it (the create flow's `/create/post/layout` step and the details screen's Layout row):

     const { openLayoutSheet, layoutSheet } = useLayoutSheet({ features })
     const choice = await openLayoutSheet(media, initialChoice)   // LayoutChoice | null (dismissed)
     return <>…{layoutSheet}</>

   `LayoutEditor` is the same content without the sheet, for a full page.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { AppSheet, Button, Chip, Field, Icon, ReorderStrip, Text, Touchable } from '@/shared/ui'
import {
  availableSingleOptions, containRect, coverCell, measureItem, resolveMediaLayout,
  type Focal, type LayoutCell, type LayoutFeatures, type LayoutMode, type FrameMode, type SingleOption,
} from '@/shared/lib/mediaLayout'
import {
  applyChoice, choiceToOptions, initialChoice, isCustomised, reconcileChoice, sanitizeFits, toLayoutItem,
  type ItemChoice, type LayoutChoice, type LayoutMediaItem,
} from '@/features/media/lib/layoutItems'
import { MediaLayoutView } from '@/features/media/components/MediaLayoutView'
import { MediaCell } from '@/features/media/components/MediaCell'

type PreviewTab = 'feed' | 'grid' | 'viewer'

export interface LayoutEditorProps {
  media: readonly LayoutMediaItem[]
  choice: LayoutChoice
  onChoice: (next: LayoutChoice) => void
  features?: LayoutFeatures
  /** Item list controls; each is hidden when its handler is absent. */
  onMove?: (from: number, to: number) => void
  onRemove?: (index: number) => void
  onAltText?: (index: number, text: string) => void
  /** "Share as a Reel" when a lone portrait video qualifies. */
  onSuggestReel?: () => void
}

const OPTION_KEY: Record<SingleOption, 'optionFit' | 'optionFill' | 'optionExpand' | 'optionPan' | 'optionSplit'> = {
  FIT: 'optionFit', FILL: 'optionFill', EXPAND: 'optionExpand', PAN: 'optionPan', SPLIT: 'optionSplit',
}
const LAYOUT_KEY: Record<LayoutMode, 'layoutCarousel' | 'layoutGrid' | 'layoutMosaic'> = {
  CAROUSEL: 'layoutCarousel', GRID: 'layoutGrid', MOSAIC: 'layoutMosaic',
}
const FRAME_KEY: Record<FrameMode, 'frameFirst' | 'frameTallest' | 'frameSquare' | 'frameLandscape'> = {
  FIRST: 'frameFirst', TALLEST: 'frameTallest', SQUARE: 'frameSquare', LANDSCAPE: 'frameLandscape',
}
const FRAME_MODES: FrameMode[] = ['FIRST', 'TALLEST', 'SQUARE', 'LANDSCAPE']

/* The choice, kept valid for the CURRENT items (items can change underneath it). */
function useEffective(media: readonly LayoutMediaItem[], choice: LayoutChoice): LayoutChoice {
  return React.useMemo(() => sanitizeFits(reconcileChoice(choice, media), media), [choice, media])
}

export function LayoutEditor({ media, choice, onChoice, features, onMove, onRemove, onAltText, onSuggestReel }: LayoutEditorProps) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const [tab, setTab] = React.useState<PreviewTab>('feed')
  const [w, setW] = React.useState(0)
  const [altOpen, setAltOpen] = React.useState<number | null>(null)
  const eff = useEffective(media, choice)
  const multi = media.length > 1

  const applied = React.useMemo(() => media.map((m, i) => ({ ...m, fitMode: eff.items[i]?.fitMode ?? m.fitMode, focal: eff.items[i]?.focal ?? m.focal })), [media, eff])
  const options = React.useMemo(() => choiceToOptions(eff, { features }), [eff, features])
  const probe = React.useMemo(() => resolveMediaLayout(applyChoice(media, eff), { ...options, viewportHeight: 844 }, 390), [media, eff, options])

  const set = (patch: Partial<LayoutChoice>) => onChoice({ ...eff, ...patch })
  const setItem = (i: number, patch: Partial<ItemChoice>) =>
    onChoice({ ...eff, items: eff.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) })
  const setFocal = (i: number, focal: Focal) => setItem(i, { focal })

  const first = media[0]
  const choosable = !multi && first ? availableSingleOptions(measureItem(toLayoutItem(first)), first.type === 'VIDEO', features) : []

  /* Option rows each carry a small preview of THEIR result. */
  const optionRows: { id: string; name: string; hint: string; selected: boolean; onPress: () => void; mini: React.ReactNode }[] = []
  if (!multi && first) {
    for (const opt of choosable) {
      optionRows.push({
        id: opt, name: tr(`mediaLayout.${OPTION_KEY[opt]}`), hint: tr(`mediaLayout.${OPTION_KEY[opt]}Hint`),
        selected: probe.option === opt,
        onPress: () => setItem(0, { fitMode: opt }),
        mini: <MediaLayoutView width={64} media={[first]} options={{ option: opt, features }} recyclingKey={`opt:${opt}`} onOpen={() => {}} radius={6} />,
      })
    }
  }
  const layoutRows = multi
    ? probe.availableLayouts.map(mode => ({
        id: mode, name: tr(`mediaLayout.${LAYOUT_KEY[mode]}`), hint: tr(`mediaLayout.${LAYOUT_KEY[mode]}Hint`),
        selected: eff.mode === mode || (eff.mode === 'SINGLE' && mode === 'CAROUSEL'),
        onPress: () => set({ mode }),
        mini: <MediaLayoutView width={64} media={media.slice(0, 5)} options={{ mode, frameMode: eff.frameMode }} recyclingKey={`lay:${mode}`} onOpen={() => {}} radius={6} />,
      }))
    : []

  return (
    <View onLayout={e => setW(Math.round(e.nativeEvent.layout.width))} style={styles.editor}>
      {/* ---- live preview ---- */}
      <View style={styles.tabs} accessibilityRole="tablist">
        {(['feed', 'grid', 'viewer'] as const).map(k => (
          <Chip
            key={k}
            label={tr(`mediaLayout.preview${k === 'feed' ? 'Feed' : k === 'grid' ? 'Grid' : 'Viewer'}`)}
            selected={tab === k}
            onPress={() => setTab(k)}
            size="sm"
          />
        ))}
      </View>
      <View style={[styles.preview, { backgroundColor: c.surfaceSunken }]}>
        {w > 0 && first ? (
          tab === 'feed' ? (
            <MediaLayoutView
              width={Math.min(w - 48, 360)}
              media={applied}
              options={options}
              recyclingKey="layout-preview"
              onOpen={() => {}}
              onFocalChange={setFocal}
              showWarnings
              onSuggestReel={onSuggestReel}
              overflowVisible
              style={styles.previewInner}
            />
          ) : tab === 'grid' ? (
            <TilePreview item={applied[0]!} width={Math.min(w - 48, 150)} onFocal={f => setFocal(0, f)} />
          ) : (
            <FullPreview item={applied[0]!} width={Math.min(w - 48, 300)} />
          )
        ) : null}
      </View>

      {/* ---- the choices ---- */}
      {!multi && choosable.length === 0 ? (
        <View style={[styles.original, { borderColor: c.separator }]} accessible accessibilityLabel={`${tr('mediaLayout.originalShape')}. ${tr('mediaLayout.originalShapeHint')}`}>
          <Icon name="check" size={18} color={c.success} />
          <View style={styles.flex}>
            <Text variant="subhead" caps={false}>{tr('mediaLayout.originalShape')}</Text>
            <Text variant="footnote" tone="muted" caps={false}>{tr('mediaLayout.originalShapeHint')}</Text>
          </View>
        </View>
      ) : null}

      {optionRows.length ? <ChoiceList title={tr('mediaLayout.title')} rows={optionRows} /> : null}
      {layoutRows.length ? <ChoiceList title={tr('mediaLayout.layoutLabel')} rows={layoutRows} /> : null}

      {multi && eff.mode === 'CAROUSEL' ? (
        <View>
          <Text variant="caption" tone="muted" style={styles.sectionTitle}>{tr('mediaLayout.frameLabel')}</Text>
          <View style={styles.frames}>
            {FRAME_MODES.map(m => (
              <Chip
                key={m}
                label={tr(`mediaLayout.${FRAME_KEY[m]}`)}
                selected={eff.frameMode === m}
                onPress={() => set({ frameMode: m })}
                size="sm"
                accessibilityLabel={`${tr(`mediaLayout.${FRAME_KEY[m]}`)}. ${tr(`mediaLayout.${FRAME_KEY[m]}Hint`)}`}
              />
            ))}
          </View>
          <Text variant="footnote" tone="muted" caps={false} style={styles.frameHint}>{tr(`mediaLayout.${FRAME_KEY[eff.frameMode]}Hint`)}</Text>
        </View>
      ) : null}

      {/* ---- per-item controls ---- */}
      {multi ? (
        <View>
          <Text variant="caption" tone="muted" style={styles.sectionTitle}>{tr('mediaLayout.picturesHeader')}</Text>
          {onMove ? (
            <View style={styles.strip}>
              <Text variant="footnote" tone="muted" caps={false}>{tr('create.edit.reorderHelp')}</Text>
              <ReorderStrip
                tiles={media.map((m, i) => ({ id: `${i}:${m.url}`, uri: m.type === 'VIDEO' ? (m.poster ?? null) : m.url, label: `${m.type === 'VIDEO' ? tr('mediaLayout.video') : tr('mediaLayout.photo')} ${i + 1}` }))}
                onMove={onMove}
                describe={(i, n, tile) => `${tile.label}. ${tr('create.edit.reorderItem', { n: i + 1, of: n })}`}
                announceMove={(label, position, of) => tr('create.edit.moved', { label, n: position, of })}
                actionEarlier={tr('create.edit.earlier')}
                actionLater={tr('create.edit.later')}
                hint={tr('create.edit.reorderHint')}
              />
            </View>
          ) : null}
          {media.map((m, i) => (
            <View key={i} style={[styles.itemRow, { borderColor: c.separator }]}>
              <View style={styles.itemTop}>
                <View style={[styles.thumb, { backgroundColor: m.dominantColor || c.surfaceSunken }]}>
                  <MediaLayoutView width={44} media={[m]} options={{ option: 'FILL' }} recyclingKey={`it:${i}`} onOpen={() => {}} radius={6} />
                </View>
                <View style={styles.flex}>
                  <Text variant="subhead" caps={false}>{i === 0 ? tr('mediaLayout.cover') : `${i + 1}`}</Text>
                </View>
                <Chip label={tr('mediaLayout.itemFit')} selected={eff.items[i]?.fitMode !== 'FILL'} onPress={() => setItem(i, { fitMode: 'FIT' })} size="sm" />
                <Chip label={tr('mediaLayout.itemFill')} selected={eff.items[i]?.fitMode === 'FILL'} onPress={() => setItem(i, { fitMode: 'FILL' })} size="sm" />
              </View>
              <View style={styles.itemActions}>
                {onMove ? (
                  <>
                    <IconButton name="up" label={`${tr('mediaLayout.reorderHint')} ↑`} disabled={i === 0} onPress={() => onMove(i, i - 1)} />
                    <IconButton name="down" label={`${tr('mediaLayout.reorderHint')} ↓`} disabled={i === media.length - 1} onPress={() => onMove(i, i + 1)} />
                  </>
                ) : null}
                {onAltText ? <Button label={tr('mediaLayout.altText')} size="sm" variant="ghost" onPress={() => setAltOpen(altOpen === i ? null : i)} /> : null}
                {onRemove ? <IconButton name="trash" label={tr('mediaLayout.remove')} onPress={() => onRemove(i)} /> : null}
              </View>
              {onAltText && altOpen === i ? (
                <Field
                  label={tr('mediaLayout.altText')}
                  hint={tr('mediaLayout.altTextHint')}
                  value={m.alt || ''}
                  onChangeText={txt => onAltText(i, txt)}
                  multiline
                  maxLength={1000}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function IconButton({ name, label, onPress, disabled }: { name: 'up' | 'down' | 'trash'; label: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme()
  return (
    <Touchable onPress={onPress} disabled={disabled} feedback="dim" accessibilityRole="button" accessibilityLabel={label} style={styles.iconBtn}>
      <Icon name={name} size={20} color={disabled ? t.colors.textFaint : t.colors.text} />
    </Touchable>
  )
}

function ChoiceList({ title, rows }: { title: string; rows: { id: string; name: string; hint: string; selected: boolean; onPress: () => void; mini: React.ReactNode }[] }) {
  const t = useTheme()
  const c = t.colors
  return (
    <View>
      <Text variant="caption" tone="muted" style={styles.sectionTitle}>{title}</Text>
      {rows.map(r => (
        <Touchable
          key={r.id}
          onPress={r.onPress}
          feedback="dim"
          accessibilityRole="radio"
          accessibilityState={{ selected: r.selected }}
          accessibilityLabel={`${r.name}. ${r.hint}`}
          style={[styles.choice, { borderColor: r.selected ? c.accent : c.separator, backgroundColor: r.selected ? c.accentSofter : 'transparent' }]}
        >
          <View style={[styles.miniBox, { backgroundColor: c.surfaceSunken }]}>{r.mini}</View>
          <View style={styles.flex}>
            <Text variant="subhead" caps={false}>{r.name}</Text>
            <Text variant="footnote" tone="muted" caps={false}>{r.hint}</Text>
          </View>
          {r.selected ? <Icon name="check" size={18} color={c.accent} /> : <View style={styles.checkGap} />}
        </Touchable>
      ))}
    </View>
  )
}

/* Profile tile: a fixed 3:4 crop of the cover. Dragging adjusts the FOCAL point (the server stores one focal per item,
   so this also moves a Fill crop in the feed — recorded in docs/MEDIA_LAYOUT.md). */
function TilePreview({ item, width, onFocal }: { item: LayoutMediaItem; width: number; onFocal: (f: Focal) => void }) {
  const m = measureItem(toLayoutItem(item))
  const height = Math.round(width * (4 / 3))
  const { visible, image } = coverCell(m.ratio, width, height, item.focal)
  const cell: LayoutCell = {
    index: 0, itemIndex: 0, kind: item.type === 'VIDEO' ? 'VIDEO' : 'IMAGE',
    rect: { x: 0, y: 0, width, height }, fit: 'FILL', image, visible, backdrop: false, ratioKnown: m.known, tiny: false,
  }
  return <MediaCell cell={cell} item={item} index={0} total={1} recyclingKey="tile-preview" onFocalChange={onFocal} />
}

/* Full view: the whole picture, true shape, on black. */
function FullPreview({ item, width }: { item: LayoutMediaItem; width: number }) {
  const m = measureItem(toLayoutItem(item))
  const height = Math.round(width * 1.25)
  const image = containRect(m.ratio, width, height)
  const cell: LayoutCell = {
    index: 0, itemIndex: 0, kind: item.type === 'VIDEO' ? 'VIDEO' : 'IMAGE',
    rect: { x: 0, y: 0, width, height }, fit: 'FIT', image, visible: { x: 0, y: 0, w: 1, h: 1 }, backdrop: false, ratioKnown: m.known, tiny: false,
  }
  return <MediaCell cell={cell} item={{ ...item, dominantColor: '#000' }} index={0} total={1} recyclingKey="full-preview" />
}

/* ---------------------------------------------------------
   The sheet.
   --------------------------------------------------------- */

export interface LayoutOptionsSheetProps extends Omit<LayoutEditorProps, 'choice' | 'onChoice'> {
  visible: boolean
  initial: LayoutChoice
  onClose: () => void
  onApply: (choice: LayoutChoice) => void
}

export function LayoutOptionsSheet({ visible, initial, onClose, onApply, media, ...rest }: LayoutOptionsSheetProps) {
  const { t: tr } = useTranslation()
  const [choice, setChoice] = React.useState<LayoutChoice>(initial)
  const eff = useEffective(media, choice)
  const custom = isCustomised(eff, media)

  return (
    <AppSheet
      visible={visible}
      onClose={onClose}
      title={tr('mediaLayout.sheetTitle')}
      detents={['half', 'full']}
      initialDetent="half"
      modal
      scrollable
      footer={
        <View style={styles.footer}>
          {custom ? <Button label={tr('mediaLayout.reset')} variant="ghost" onPress={() => setChoice(initialChoice(media, null))} /> : <View />}
          <Button label={tr('mediaLayout.done')} onPress={() => { onApply(eff); onClose() }} />
        </View>
      }
    >
      <ScrollView scrollEnabled={false}>
        <LayoutEditor media={media} choice={eff} onChoice={setChoice} {...rest} />
      </ScrollView>
    </AppSheet>
  )
}

/* ---------------------------------------------------------
   Promise-style opener for the create flow.
   --------------------------------------------------------- */

interface OpenState {
  id: number
  media: readonly LayoutMediaItem[]
  initial: LayoutChoice
  resolve: (c: LayoutChoice | null) => void
}

export function useLayoutSheet(extra: Omit<LayoutEditorProps, 'media' | 'choice' | 'onChoice'> = {}) {
  const [open, setOpen] = React.useState<OpenState | null>(null)
  const counter = React.useRef(0)

  const openLayoutSheet = React.useCallback((media: readonly LayoutMediaItem[], initial?: LayoutChoice | null) => (
    new Promise<LayoutChoice | null>(resolve => {
      counter.current += 1
      setOpen({ id: counter.current, media, initial: initial ?? initialChoice(media, null), resolve })
    })
  ), [])

  const finish = (value: LayoutChoice | null) => {
    setOpen(cur => { cur?.resolve(value); return null })
  }

  const layoutSheet = open ? (
    <LayoutOptionsSheet
      key={open.id}
      visible
      media={open.media}
      initial={open.initial}
      onClose={() => finish(null)}
      onApply={choice => finish(choice)}
      {...extra}
    />
  ) : null

  return { openLayoutSheet, layoutSheet }
}

const styles = StyleSheet.create({
  strip: { gap: 8, marginBottom: 12 },
  flex: { flex: 1 },
  editor: { gap: 16, paddingBottom: 12 },
  tabs: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  preview: { borderRadius: 12, paddingVertical: 20, alignItems: 'center', justifyContent: 'center', minHeight: 160 },
  previewInner: { alignSelf: 'center' },
  original: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12 },
  sectionTitle: { marginBottom: 8 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8, minHeight: 64 },
  miniBox: { width: 64, minHeight: 48, borderRadius: 6, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  checkGap: { width: 18 },
  frames: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  frameHint: { marginTop: 8 },
  itemRow: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10, marginBottom: 8, gap: 8 },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  thumb: { width: 44, height: 44, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  itemActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
})
