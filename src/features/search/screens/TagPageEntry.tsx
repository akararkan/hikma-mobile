/* =========================================================
   TagPageEntry — chooses between the v2 tag page and the legacy
   one for `/tags/{tag}`.

     v2 engine on, tag known to it   → TagPageV2Screen
     engine off / older server       → legacy screen
     v2 answers 404 TAG_NOT_FOUND    → legacy screen (the legacy
        hashtag system, which also holds Q&A and research tags,
        has its own empty/not-found state)
     `?legacy=1`                     → legacy screen (the "Questions
        and research with this tag" link)

   KNOWN GAP (reported, not hidden): v2 answers 404 for a BANNED or
   HIDDEN tag exactly as for an unknown one, so this fallback would
   still show the legacy feed for a tag the v2 policy banned. The
   legacy hashtag system is untouched by the engine; closing this
   needs the backend to gate the legacy tag routes on v2 tag status.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { api, isNotFound } from '@/shared/api'
import { useApiQuery } from '@/shared/query/hooks'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { ErrorState, Header, Screen, Skeleton } from '@/shared/ui'
import { meansNoEngine } from '../lib/engineGate'
import { engineKeys } from '../hooks/engine'
import { useEngineOn } from '../services/gate'
import TagPageV2Screen from './TagPageV2Screen'

export default function TagPageEntry({ Legacy }: { Legacy: React.ComponentType }) {
  const t = useTheme()
  const params = useLocalSearchParams<{ tag?: string; legacy?: string }>()
  const key = String(params.tag ?? '')
  const engineOn = useEngineOn()
  const forceLegacy = params.legacy === '1'

  const head = useApiQuery(
    engineKeys.tag(key),
    signal => api.tagEngine.page(key, { signal }),
    { enabled: engineOn && !forceLegacy && !!key, retry: false, staleTime: 60_000 },
  )

  if (forceLegacy || !engineOn || !key) return <Legacy />
  if (head.loading && !head.data) {
    return (
      <Screen>
        <Header back title={`#${key}`} border />
        <View style={{ padding: t.layout.screenPadding, gap: 16 }}><Skeleton height={28} width="60%" /><Skeleton height={64} /><Skeleton height={64} /></View>
      </Screen>
    )
  }
  if (head.error && !head.data) {
    if (isNotFound(head.error) || meansNoEngine(head.error)) return <Legacy />
    return <Screen><Header back title={`#${key}`} border /><ErrorState error={head.error} onRetry={() => void head.reload()} /></Screen>
  }
  if (!head.data) return <Legacy />
  return <TagPageV2Screen header={head.data} onReload={() => void head.reload()} />
}
