/* =========================================================
   The preview strip: what is about to be sent, before it is.

   Picking used to send on the spot. Now the picks land here
   first — a strip of thumbnails the user can reorder or remove,
   ONE caption for the whole batch (spec §4.1), and the limits
   (count, caption, per-file size, blocked types) judged up front
   so nothing is uploaded only to be refused.

   The strip is a plain horizontal ScrollView, not a list: it
   holds at most ten items.
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Field, Icon, ListRow, Sheet, Text, Touchable } from '@/shared/ui'
import { CHAT_LIMITS, checkSelection, kindOfFile, limitMessage, type LimitProblem } from '@/features/messaging/lib/chatLimits'
import { displayFileName, fileGlyph, fileSizeLabel } from '@/features/messaging/lib/fileDisplay'

const nameOf = (a: any) => String(a?.fileName || a?.name || 'file')
const mimeOf = (a: any) => String(a?.mimeType || (typeof a?.type === 'string' && a.type.includes('/') ? a.type : '') || '')

export function AttachPreviewSheet({
  visible, assets, onClose, onSend, onAddMore, busy, initialCaption = '', onDraftChange, allowViewOnce = false,
}: {
  /** BF1: a SINGLE photo may go as view-once (not in message requests or saved messages). */
  allowViewOnce?: boolean
  visible: boolean
  assets: any[]
  /** Caption to start from when the picks come back from a saved draft. */
  initialCaption?: string
  /** Every change to the strip (order, removals, caption) — the caller persists it as a draft. */
  onDraftChange?: (items: any[], caption: string) => void
  onClose: () => void
  /** The accepted items, in the order shown, and the caption (may be empty). */
  onSend: (assets: any[], caption: string, opts?: { viewOnce?: boolean }) => void
  onAddMore?: () => void
  busy?: boolean
}) {
  const t = useTheme()
  const c = t.colors
  const [items, setItems] = React.useState<any[]>(assets)
  const [caption, setCaption] = React.useState(initialCaption)
  const [viewOnce, setViewOnce] = React.useState(false)

  /* A fresh pick replaces the list; the caption survives only within one open. Reset while rendering (React's
     derived-state idiom) rather than in an effect, so the sheet never paints the previous pick for a frame. */
  const [seen, setSeen] = React.useState<{ visible: boolean; assets: any[] }>({ visible, assets })
  if (seen.visible !== visible || (visible && seen.assets !== assets)) {
    setSeen({ visible, assets })
    if (visible) { setItems(assets); setCaption(initialCaption); setViewOnce(false) }
  }

  /* Persist what is on the strip while it is open, so closing it (or the app dying) keeps the selection. */
  const draftCb = React.useRef(onDraftChange)
  React.useEffect(() => { draftCb.current = onDraftChange }, [onDraftChange])
  React.useEffect(() => {
    if (visible) draftCb.current?.(items, caption)
  }, [visible, items, caption])

  const { accepted, problems } = React.useMemo(
    () => checkSelection(items.map(a => ({ ...a, name: nameOf(a), mimeType: mimeOf(a) })), { caption }),
    [items, caption],
  )
  const bad = new Map<number, LimitProblem>()
  problems.forEach(p => { if (p.index != null) bad.set(p.index, p) })
  const captionProblem = problems.find(p => p.code === 'CAPTION_TOO_LONG')

  const move = (i: number, d: -1 | 1) => setItems(prev => {
    const j = i + d
    if (j < 0 || j >= prev.length) return prev
    const next = prev.slice(); [next[i], next[j]] = [next[j], next[i]]
    return next
  })
  const remove = (i: number) => setItems(prev => prev.filter((_, k) => k !== i))

  const canSend = accepted.length > 0 && !captionProblem && !busy
  /* Exactly one photo — the server refuses anything else (400 VIEW_ONCE_KIND). */
  const onceEligible = allowViewOnce && items.length === 1 && kindOfFile(mimeOf(items[0]), nameOf(items[0])) === 'IMAGE'
  const sendOnce = onceEligible && viewOnce
  const send = () => {
    if (!canSend) return
    /* `accepted` carries the checked clones; map back to the original assets, keeping order. */
    const ok = new Set(accepted.map(a => a.uri))
    onSend(items.filter((a, i) => ok.has(a.uri) && !bad.has(i)), caption.trim(), sendOnce ? { viewOnce: true } : undefined)
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={items.length === 1 ? 'Send 1 item' : `Send ${items.length} items`}
      maxHeightRatio={0.85}
      footer={(
        <View style={styles.footer}>
          <Button label={accepted.length ? `Send ${accepted.length}` : 'Send'} onPress={send} disabled={!canSend} loading={busy} size="lg" block />
        </View>
      )}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {items.map((a, i) => {
          const kind = kindOfFile(mimeOf(a), nameOf(a))
          const problem = bad.get(i)
          return (
            <View key={`${a.uri}:${i}`} style={styles.cell}>
              <View style={[styles.tile, { backgroundColor: c.surfaceSunken, borderColor: problem ? c.danger : c.border }]}>
                {kind === 'IMAGE' || kind === 'VIDEO' ? (
                  <Image source={{ uri: a.uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={nameOf(a)} />
                ) : (
                  <View style={styles.fileFace}>
                    <Icon name="file" size={26} color={c.textMuted} />
                    <Text variant="micro" tone="muted" align="center">{fileGlyph(nameOf(a), mimeOf(a)).toUpperCase()}</Text>
                  </View>
                )}
                {kind === 'VIDEO' ? <View style={styles.playBadge}><Icon name="play" size={14} color={c.textOnAccent} filled /></View> : null}
                <Touchable
                  onPress={() => remove(i)}
                  feedback="dim"
                  noAutoHitSlop
                  hitSlop={8}
                  accessibilityLabel={`Remove ${nameOf(a)}`}
                  style={[styles.x, { backgroundColor: c.overlayChip }]}
                >
                  <Icon name="close" size={14} color={c.overlayText} />
                </Touchable>
              </View>
              <Text variant="micro" tone={problem ? 'danger' : 'muted'} align="ui" numberOfLines={1} ellipsizeMode="middle" style={styles.cap}>
                {displayFileName(nameOf(a), 16)}
              </Text>
              <Text variant="micro" tone="faint" align="ui">{fileSizeLabel(a.fileSize ?? a.size)}</Text>
              <View style={styles.reorder}>
                <Touchable onPress={() => move(i, -1)} disabled={i === 0} feedback="dim" noAutoHitSlop hitSlop={8} accessibilityLabel={`Move ${nameOf(a)} earlier`}>
                  <Icon name={t.isRTL ? 'forward' : 'back'} size={16} color={i === 0 ? c.textFaint : c.textMuted} />
                </Touchable>
                <Touchable onPress={() => move(i, 1)} disabled={i === items.length - 1} feedback="dim" noAutoHitSlop hitSlop={8} accessibilityLabel={`Move ${nameOf(a)} later`}>
                  <Icon name={t.isRTL ? 'back' : 'forward'} size={16} color={i === items.length - 1 ? c.textFaint : c.textMuted} />
                </Touchable>
              </View>
            </View>
          )
        })}
        {onAddMore && items.length < CHAT_LIMITS.maxAttachments ? (
          <Touchable onPress={onAddMore} feedback="dim" noAutoHitSlop accessibilityLabel="Add more" style={[styles.tile, styles.add, { borderColor: c.border }]}>
            <Icon name="add" size={26} color={c.accentInk} />
          </Touchable>
        ) : null}
      </ScrollView>

      <View style={styles.body}>
        <Field
          label="Caption"
          value={caption}
          onChangeText={setCaption}
          placeholder="Add a caption (one for all)"
          multiline
          maxLength={CHAT_LIMITS.captionChars + 100}
          error={captionProblem ? limitMessage(captionProblem) : undefined}
        />
        {onceEligible ? (
          <ListRow
            title="View once"
            subtitle="It disappears after it’s opened. Screenshots can’t be prevented."
            accessory={{ kind: 'switch', value: viewOnce, onValueChange: setViewOnce }}
          />
        ) : null}
        {problems.filter(p => p.code !== 'CAPTION_TOO_LONG').map((p, i) => (
          <Text key={i} variant="footnote" tone="danger" align="ui">{limitMessage(p)}</Text>
        ))}
        <Text variant="micro" tone="faint" align="ui">
          Up to {CHAT_LIMITS.maxAttachments} files · photos 25 MB · videos 30 MB · files 50 MB
        </Text>
      </View>
    </Sheet>
  )
}

const TILE = 92
const styles = StyleSheet.create({
  strip: { paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.sm2 },
  cell: { width: TILE, gap: 2 },
  tile: { width: TILE, height: TILE, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  fileFace: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  playBadge: { position: 'absolute', start: 6, bottom: 6, width: 22, height: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,33,71,0.72)' },
  x: { position: 'absolute', top: 4, end: 4, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  cap: { marginTop: 2 },
  reorder: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 2 },
  add: { alignItems: 'center', justifyContent: 'center', borderStyle: 'dashed' },
  body: { paddingHorizontal: space.xl, paddingBottom: space.md, gap: space.sm },
  footer: { paddingHorizontal: space.xl, paddingVertical: space.md },
})
