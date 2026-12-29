/* =========================================================
   SearchHighlightText — a caption with the server's match ranges
   painted in a soft OXFORD-BLUE tint (theme `searchHighlight`;
   never the usual yellow marker — brand rule, spec §0.9).

   · Ranges are UTF-16 [start,end) pairs over THIS exact string; the
     pure `highlightSegments` clamps and surrogate-aligns them, so
     hostile or stale ranges can only ever under-highlight.
   · A highlight is never the only cue: hit runs are also semibold,
     and the row names the matching layer ("Matches the caption").
   · Direction is the block's own: `Text` aligns by the first strong
     character, so an Arabic caption reads right-to-left inside an
     English UI and a Latin tag inside Arabic stays intact.
   ========================================================= */
import React from 'react'
import { Text, type TextProps } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { highlightSegments } from '../lib/highlight'

export interface SearchHighlightTextProps extends Pick<TextProps, 'variant' | 'tone' | 'numberOfLines' | 'weight'> {
  text: string
  ranges?: readonly (readonly number[])[] | null
}

export function SearchHighlightText({ text, ranges, variant = 'body', tone, numberOfLines, weight }: SearchHighlightTextProps) {
  const t = useTheme()
  const segments = React.useMemo(() => highlightSegments(text, ranges), [text, ranges])
  if (!segments.length) return null
  return (
    <Text variant={variant} tone={tone} weight={weight} numberOfLines={numberOfLines}>
      {segments.map((s, i) => s.hit ? (
        <Text key={i} variant={variant} tone={tone} weight="700" style={{ backgroundColor: t.colors.searchHighlight }}>{s.text}</Text>
      ) : s.text)}
    </Text>
  )
}
