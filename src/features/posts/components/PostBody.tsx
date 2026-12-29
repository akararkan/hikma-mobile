/* =========================================================
   PostBody — a post or comment body with live #tags and
   @mentions, collapsed Instagram-style: clamped to N lines, and the
   caption TEXT is the control (tap to expand, tap again to collapse;
   there is no "Show more" label — see ExpandableCaption).

   Two renderers, on purpose:

   · collapsed  a single <Text> with numberOfLines, because
                that is the only thing RN can actually truncate.
                Tokens are nested <Text> spans, which stay
                pressable inside the truncation.
   · expanded   <RichText>, which honours the PLAIN | MARKDOWN |
                HTML contract (headings, quotes, lists) that a
                flat string cannot.

   Truncation is measured once by an absolutely-positioned copy
   with no line cap: `onTextLayout` on a capped <Text> reports
   the capped count on Android, so asking it directly would
   either never offer "Show more" or always offer it.

   That measure is the expensive half of a feed card (two text
   layouts, the second one uncapped), so it is paid at most once
   per (text, width, voice): the answer goes into a module-scope
   LRU and a recycled row that has seen this body before renders
   straight from it with no hidden copy at all. Everything the
   measure produces is also RESET when `plain` changes —
   FlashList hands a mounted instance the next item's props, so a
   `useState` line count would otherwise describe the previous
   post and an expanded body would stay open onto the next one.
   ========================================================= */
import React from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { ExpandableCaption, Text } from '@/shared/ui'
import { RichText, mentionSpans, toPlainText } from '@/shared/lib/richtext'

export interface PostBodyProps {
  text?: string | null
  /** PLAIN | MARKDOWN | HTML. Absent → detected by the richtext parser. */
  format?: string | null
  /** Collapse past this many lines and offer "Show more". 0 = never collapse. */
  numberOfLines?: number
  variant?: 'body' | 'callout' | 'subhead'
  reading?: boolean
  /** Post bodies read in the web app's serif voice; pass false for the odd
   *  chrome-adjacent use. */
  serif?: boolean
  onPressTag?: (tag: string) => void
  onPressMention?: (handle: string) => void
  /** A tap anywhere that is not a token — the card's own press target. */
  onPress?: () => void
  onLongPress?: () => void
  selectable?: boolean
  style?: StyleProp<ViewStyle>
}

/* Tags only. Kurdish and Arabic tags are ordinary letters to \p{L}, so this
   matches the server's tag grammar closely enough for a preview — the
   authoritative extraction happens server-side.

   Mentions are NOT here: their grammar lives in @/lib/richtext (MENTION_RE)
   because the server's rule guards the character before the `@`, which a
   split-and-keep pattern cannot express. */
const TAG_RE = /#[\p{L}\p{N}_]+/gu

/* ---------------------------------------------------------
   The line-count cache. Keyed by everything that can change the
   answer — the rendered width, the type voice, and the text —
   so two surfaces at different gutters never share a count.
   Capped and FIFO-evicted: a long session scrolls past thousands
   of bodies and an unbounded map would hold every one of them
   alive for the life of the app.
   --------------------------------------------------------- */
const LINE_CACHE = new Map<string, number>()
const LINE_CACHE_MAX = 400

function readLines(key: string | null): number | null {
  if (!key) return null
  return LINE_CACHE.get(key) ?? null
}

function writeLines(key: string | null, lines: number) {
  if (!key) return
  if (LINE_CACHE.size >= LINE_CACHE_MAX) {
    const oldest = LINE_CACHE.keys().next().value
    if (oldest !== undefined) LINE_CACHE.delete(oldest)
  }
  LINE_CACHE.set(key, lines)
}

export function PostBody({
  text, format, numberOfLines = 0, variant = 'body', reading, serif = true,
  onPressTag, onPressMention, onPress, onLongPress, selectable, style,
}: PostBodyProps) {
  const t = useTheme()
  const plain = React.useMemo(() => toPlainText(text, format), [text, format])

  /* The rendered width keys the line-count cache (the same text wraps differently at another gutter). It rides in
     state, set only when it changes, because the cache lookup is a render input. */
  const [width, setWidth] = React.useState(0)
  const key = width > 0 ? `${width}|${variant}|${reading ? 'r' : '-'}${serif ? 's' : '-'}|${plain}` : null

  if (!plain.trim()) return null

  const runs = (
    <Tokens
      text={plain}
      onPressTag={onPressTag}
      onPressMention={onPressMention}
      accent={t.colors.accentText}
    />
  )

  /* Instagram style: the collapsed caption is clamped with the platform ellipsis and the TEXT is the control — no
     "Show more" label. `numberOfLines = 0` means never collapse (detail screens). */
  return (
    <View style={style} onLayout={e => { const w = Math.round(e.nativeEvent.layout.width); setWidth(prev => (prev === w ? prev : w)) }}>
      <ExpandableCaption
        text={plain}
        runs={runs}
        lines={numberOfLines}
        variant={variant}
        reading={reading}
        serif={serif}
        knownLines={readLines(key)}
        onMeasured={n => writeLines(key, n)}
        onPress={onPress}
        onLongPress={onLongPress}
        expandedContent={
          <RichText
            body={text}
            format={format}
            reading={reading}
            serif={serif}
            selectable={selectable}
            onPressTag={onPressTag}
            onPressMention={onPressMention}
          />
        }
      />
    </View>
  )
}

/* Nested <Text> rather than a wrapper <View>: only a text child survives the
   parent's numberOfLines, and only a text child flows inline with the run.
   That constraint is why the shared GRAMMAR is imported rather than the
   shared component — MentionHighlightedText renders its own tree and would
   break truncation here, and it knows nothing about #tags.
   One pass, spans merged in order, so a body with both kinds stays a single
   run of nested text children. */
function Tokens({
  text, onPressTag, onPressMention, accent,
}: {
  text: string
  onPressTag?: (tag: string) => void
  onPressMention?: (handle: string) => void
  accent: string
}) {
  const t = useTheme()
  const parts = React.useMemo(() => {
    type Span = { start: number; end: number; kind: 'tag' | 'mention'; value: string; inert?: boolean }
    const spans: Span[] = mentionSpans(text).map(m => ({
      start: m.start,
      end: m.end,
      kind: 'mention' as const,
      value: m.handle,
      /* @followers is a broadcast sentinel, not a person: nothing to open. */
      inert: m.followersSentinel,
    }))
    // eslint-disable-next-line react-hooks/immutability -- resets a module-level global RegExp cursor before reuse (regex state, not React state)
    TAG_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TAG_RE.exec(text))) {
      spans.push({ start: m.index, end: m.index + m[0].length, kind: 'tag', value: m[0].slice(1) })
    }
    spans.sort((a, b) => a.start - b.start)

    const out: { key: string; text: string; span?: Span }[] = []
    let at = 0
    for (const s of spans) {
      /* Overlaps cannot happen between the two grammars, but a defensive skip
         costs nothing and keeps the slice arithmetic monotonic. */
      if (s.start < at) continue
      if (s.start > at) out.push({ key: `t${at}`, text: text.slice(at, s.start) })
      out.push({ key: `s${s.start}`, text: text.slice(s.start, s.end), span: s })
      at = s.end
    }
    if (at < text.length) out.push({ key: `t${at}`, text: text.slice(at) })
    return out
  }, [text])

  return (
    <>
      {parts.map(part => {
        if (!part.text) return null
        const s = part.span
        if (!s) return <Text key={part.key}>{part.text}</Text>
        /* Tokens carry the web's weight (tk-tag/tk-mention are 600). */
        if (s.inert) return <Text key={part.key} color={t.colors.warningText} weight="600">{part.text}</Text>
        const handler = s.kind === 'tag' ? onPressTag : onPressMention
        if (!handler) return <Text key={part.key} color={accent} weight="600">{part.text}</Text>
        return (
          <Text key={part.key} color={accent} weight="600" onPress={() => handler(s.value)} suppressHighlighting>
            {part.text}
          </Text>
        )
      })}
    </>
  )
}

