/* =========================================================
   TagAssistBar — the composer's tag help (spec §4.7), shown under
   the caption field:

     · tappable AUTO-TAG chips from the draft caption (the engine
       suggests; the author decides — nothing is added on its own),
     · a quiet warning for a tag in the caption that is limited,
       under review, or can't be used, BEFORE the post is sent,
     · the "specific tags work better than many generic ones" hint,
     · a note when more than 30 tags are typed (only 30 are kept).

   Requests are debounced (700 ms of quiet), best-effort and silent
   on failure: tag help must never get in the way of writing, and on
   an older server (no v2) the bar simply renders nothing.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { Chip, ChipRail, Icon, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { MAX_TAGS, appendTag, extractHashtags } from '@/shared/lib/hashtags'
import { useEngineOn } from '../services/gate'
import { useSearchText } from '../hooks/useSearchText'
import { isolate } from '../lib/highlight'
import type { AutoTagSuggestion } from '../types/engine'

const QUIET_MS = 700
const MIN_CHARS = 8

type Warning = { key: string; status: 'RESTRICTED' | 'PENDING_REVIEW' | 'BANNED' | 'HIDDEN' }

export function TagAssistBar({ text, onChange }: { text: string; onChange: (next: string) => void }) {
  const t = useTheme()
  const c = t.colors
  const { s } = useSearchText()
  const engineOn = useEngineOn()
  const tags = React.useMemo(() => extractHashtags(text, 1000), [text])
  /* Results are stored WITH the caption they were computed for and shown only
     while it still matches, so there is no "reset" setState in the effect
     (stale chips for an edited caption simply stop being shown). */
  const [res, setRes] = React.useState<{ sig: string; auto: AutoTagSuggestion[]; warnings: Warning[] } | null>(null)

  /* The caption sans trailing whitespace is the request's identity, so typing a
     space or tapping a chip (which only appends a tag) does not re-ask. */
  const sig = text.trim()
  const hasTags = tags.length > 0
  React.useEffect(() => {
    if (!engineOn || sig.length < MIN_CHARS) return
    const ctl = new AbortController()
    const id = setTimeout(() => {
      void (async () => {
        const [sug, chk] = await Promise.allSettled([
          api.tagEngine.autoSuggest(sig, { signal: ctl.signal }),
          hasTags ? api.tagEngine.check({ caption: sig }, { signal: ctl.signal }) : Promise.resolve(null),
        ])
        if (ctl.signal.aborted) return
        const map = chk.status === 'fulfilled' && chk.value ? chk.value.tags : {}
        setRes({
          sig,
          auto: sug.status === 'fulfilled' ? sug.value.slice(0, 8) : [],
          warnings: Object.entries(map)
            .filter(([, st]) => st === 'RESTRICTED' || st === 'PENDING_REVIEW' || st === 'BANNED' || st === 'HIDDEN')
            .map(([key, st]) => ({ key, status: st as Warning['status'] })),
        })
      })()
    }, QUIET_MS)
    return () => { clearTimeout(id); ctl.abort() }
  }, [sig, engineOn, hasTags])

  const live = res && res.sig === sig ? res : null
  const auto = live?.auto ?? []
  const warnings = live?.warnings ?? []

  if (!engineOn) return null

  /* Suggestions already typed are not suggestions. */
  const have = new Set(tags.map(x => x.key))
  const chips = auto.filter(a => !have.has(a.key.toLowerCase()))

  return (
    <View style={styles.wrap}>
      {chips.length ? (
        <View style={{ marginHorizontal: -t.layout.screenPadding }}>
          <Text variant="caption" tone="muted" caps={false} style={{ paddingHorizontal: t.layout.screenPadding, paddingBottom: space.xs2 }}>
            {s('tags.composer.suggestions')}
          </Text>
          <ChipRail>
            {chips.map(a => <Chip key={a.key} size="sm" icon="hash" label={a.displayName} onPress={() => onChange(appendTag(text, a.key))} />)}
          </ChipRail>
        </View>
      ) : null}

      {warnings.map(w => {
        const banned = w.status === 'BANNED' || w.status === 'HIDDEN'
        const key = banned ? 'tags.composer.warn.banned' : w.status === 'PENDING_REVIEW' ? 'tags.composer.warn.pending' : 'tags.composer.warn.restricted'
        return (
          <View key={w.key} style={styles.line} accessibilityRole="alert">
            <Icon name={banned ? 'block' : 'info'} size={14} color={banned ? c.danger : c.textMuted} />
            <Text variant="footnote" tone={banned ? 'danger' : 'muted'} style={styles.flex}>{s(key, { tag: isolate(`#${w.key}`) })}</Text>
          </View>
        )
      })}

      {tags.length > MAX_TAGS ? (
        <Text variant="footnote" tone="muted">{s('tags.composer.too_many')}</Text>
      ) : null}

      {tags.length ? <Text variant="caption" tone="faint" caps={false}>{s('tags.hint.specific')}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm, paddingVertical: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  flex: { flex: 1 },
})
