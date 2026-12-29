/* =========================================================
   EngineTrending — the v2 "Trending" block on Browse: tags by
   velocity (distinct users AND authors, moderated server-side,
   admin pins first) and trending searches. Renders nothing while
   loading or when the engine has nothing, so it can never push
   the rest of Browse around or show an error where there is no
   data (an empty trending list is normal on a young platform).
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { Chip, ChipRail, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useEngineTrending } from '../hooks/engine'
import { useEngineOn } from '../services/gate'
import { useSearchText } from '../hooks/useSearchText'

export function EngineTrending({ enabled = true, onTag, onSearch }: {
  enabled?: boolean; onTag: (key: string) => void; onSearch: (q: string) => void
}) {
  const t = useTheme()
  const { s, count } = useSearchText()
  const on = useEngineOn()
  const r = useEngineTrending('any', enabled && on)
  const tags = r.data?.tags ?? []
  const searches = r.data?.searches ?? []
  if (!on || (!tags.length && !searches.length)) return null
  return (
    <View style={{ paddingTop: space.lg, gap: space.sm }}>
      <Text variant="headline" style={{ paddingHorizontal: t.layout.screenPadding }}>{s('search.trending')}</Text>
      {tags.length ? (
        <ChipRail>
          {tags.slice(0, 12).map(x => (
            <Chip key={x.key} label={`${x.displayName} · ${count(x.postCount)}`} icon={x.pinned ? 'pin' : 'trending'} onPress={() => onTag(x.key)} />
          ))}
        </ChipRail>
      ) : null}
      {searches.length ? (
        <ChipRail>{searches.slice(0, 8).map(q => <Chip key={q} label={q} icon="search" onPress={() => onSearch(q)} />)}</ChipRail>
      ) : null}
    </View>
  )
}
