/* =========================================================
   EmojiPicker — the chat's emoji grid (docs/chat/BRIEF.md §14).

   · Every emoji this platform's standard set has, from the
     generated table (emoji/emojiData.ts): faces, people,
     families, keycaps and every flag the standard lists.
   · Recently used first (this device only, never sent anywhere).
   · Search by English name, and flags by country name.
   · Square cells and tabs, like the rest of chat. Phones keep
     the system emoji keyboard too; this grid is what web and PC
     have, and what "more reactions" opens everywhere.
   ========================================================= */
import React from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import { Text, Touchable, Sheet } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { storage } from '@/shared/storage/storage'
import { EMOJI_GROUPS, EMOJI_NAMES } from '@/features/messaging/emoji/emojiData'
import { searchEmoji } from '@/features/messaging/emoji/emojiSearch'
import { isExcludedEmoji } from '@/features/messaging/emoji/excludedEmoji'

const CELL = 44
const RECENT_KEY = 'chat.emoji.recent'
const RECENT_MAX = 24

type Row = { kind: 'head'; key: string; label: string } | { kind: 'row'; key: string; cells: string[] }

function readRecent(): string[] {
  try {
    const v = JSON.parse(storage.getItem(RECENT_KEY) || '[]')
    /* A pick saved before the exclusions (excludedEmoji.ts) is not offered again. */
    return Array.isArray(v) ? v.filter(x => typeof x === 'string' && !isExcludedEmoji(x)).slice(0, RECENT_MAX) : []
  } catch { return [] }
}

function remember(e: string) {
  const next = [e, ...readRecent().filter(x => x !== e)].slice(0, RECENT_MAX)
  try { storage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* a full store only loses the recent row */ }
}


function chunk(list: readonly string[], cols: number, prefix: string): Row[] {
  const rows: Row[] = []
  for (let i = 0; i < list.length; i += cols) rows.push({ kind: 'row', key: `${prefix}${i}`, cells: list.slice(i, i + cols) })
  return rows
}

export function EmojiPicker({ onPick, height = 360 }: { onPick: (emoji: string) => void; height?: number }) {
  const t = useTheme()
  const c = t.colors
  const [width, setWidth] = React.useState(0)
  const [query, setQuery] = React.useState('')
  const [recent, setRecent] = React.useState<string[]>(readRecent)
  const [active, setActive] = React.useState<string | null>(null)
  const list = React.useRef<FlashListRef<Row>>(null)
  const cols = Math.max(6, Math.floor((width || CELL * 8) / CELL))

  const { rows, heads } = React.useMemo(() => {
    const out: Row[] = []
    const at: Record<string, number> = {}
    if (query.trim()) {
      const hits = searchEmoji(query)
      out.push({ kind: 'head', key: 'h-search', label: hits.length ? 'Results' : 'No emoji found' })
      out.push(...chunk(hits, cols, 's'))
      return { rows: out, heads: at }
    }
    if (recent.length) {
      at.recent = out.length
      out.push({ kind: 'head', key: 'h-recent', label: 'Recently used' }, ...chunk(recent, cols, 'r'))
    }
    for (const g of EMOJI_GROUPS) {
      at[g.key] = out.length
      out.push({ kind: 'head', key: `h-${g.key}`, label: g.label }, ...chunk(g.emoji, cols, g.key))
    }
    return { rows: out, heads: at }
  }, [query, recent, cols])

  const pick = React.useCallback((e: string) => {
    remember(e)
    setRecent(readRecent())
    onPick(e)
  }, [onPick])

  const jump = (key: string) => {
    setActive(key)
    const index = heads[key]
    if (index != null) list.current?.scrollToIndex({ index, animated: !t.prefs.reducedMotion })
  }

  const tabs = [
    ...(recent.length ? [{ key: 'recent', glyph: '🕘', label: 'Recently used' }] : []),
    ...EMOJI_GROUPS.map(g => ({ key: g.key, glyph: g.emoji[0] ?? '?', label: g.label })),
  ]

  return (
    <View style={{ height, gap: space.xs2 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search emoji" // l10n-ok: English-only for now (owner, 2026-12-26); joins the chat catalog with its translations
        placeholderTextColor={c.placeholder}
        accessibilityLabel="Search emoji" // l10n-ok: English-only for now (owner, 2026-12-26)
        autoCorrect={false}
        style={[styles.search, { color: c.text, backgroundColor: c.surfaceSunken, borderColor: c.border }]}
      />
      {!query.trim() ? (
        <View style={styles.tabs} accessibilityRole="tablist">
          {tabs.map(tab => (
            <Touchable
              key={tab.key}
              onPress={() => jump(tab.key)}
              feedback="dim"
              noAutoHitSlop
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active === tab.key }}
              style={[styles.tab, active === tab.key && { borderBottomColor: c.accent }]}
            >
              <Text style={styles.tabGlyph}>{tab.glyph}</Text>
            </Touchable>
          ))}
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <FlashList
          ref={list}
          data={rows}
          keyExtractor={r => r.key}
          getItemType={r => r.kind}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => item.kind === 'head' ? (
            <Text variant="caption" tone="muted" style={styles.head}>{item.label}</Text>
          ) : (
            <View style={styles.row}>
              {item.cells.map(e => (
                <Touchable
                  key={e}
                  onPress={() => pick(e)}
                  feedback="dim"
                  noAutoHitSlop
                  accessibilityLabel={EMOJI_NAMES[e] || e}
                  style={styles.cell}
                >
                  <Text
                    style={styles.glyph}
                    allowFontScaling={false} // l10n-ok: a fixed 44pt cell; large text would clip the glyph, the grid reflows by width
                  >
                    {e}
                  </Text>
                </Touchable>
              ))}
            </View>
          )}
        />
      </View>
    </View>
  )
}

/** The picker in a sheet: a bottom sheet on phones, a centred panel on wide screens. */
export function EmojiSheet({ visible, onClose, onPick, title = 'Emoji', closeOnPick = false }: {
  visible: boolean
  onClose: () => void
  onPick: (emoji: string) => void
  title?: string
  closeOnPick?: boolean
}) {
  const handle = React.useCallback((e: string) => {
    onPick(e)
    if (closeOnPick) onClose()
  }, [onPick, onClose, closeOnPick])
  return (
    <Sheet visible={visible} onClose={onClose} title={title} maxHeightRatio={0.7} scrollable={false}>
      {visible ? <EmojiPicker onPick={handle} /> : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  search: { height: 40, paddingHorizontal: space.md, borderWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: 'row', flexWrap: 'wrap' },
  tab: { width: CELL, height: 36, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabGlyph: { fontSize: 20, lineHeight: 26 },
  head: { paddingTop: space.sm, paddingBottom: space.xs, paddingHorizontal: space.xs },
  row: { flexDirection: 'row' },
  cell: { width: CELL, height: CELL, alignItems: 'center', justifyContent: 'center' },
  glyph: { fontSize: 28, lineHeight: 34 },
})
