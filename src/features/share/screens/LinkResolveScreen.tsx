/* =========================================================
   Land an incoming share link (brief §12.2). The token is OPAQUE: the server
   (GET /links/{token}) decides what it points at AND whether THIS viewer may
   see it. Outcomes:

     ok           → replace with the content (post / reel / profile)
     unavailable  → the calm "This content isn't available" screen (deleted,
                    private, blocked, not approved — the server collapses them so
                    nothing about the item leaks, §12.2)
     legacy id    → older servers mint the post id as the token; a UUID goes
                    straight to the post screen, whose own 404 state covers a dead id
     error        → a retryable message (offline / server error), never a blank page
   ========================================================= */
import React from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Redirect, useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Screen, Text } from '@/shared/ui'
import { adapters, api } from '@/shared/api'
import { shareGateway } from '../services/shareApi'
import { useIsGuest } from '@/shared/session/guestMode'
import { resolutionHref, type LinkResolution } from '../lib/linkParse'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Phase = { kind: 'loading' } | { kind: 'done'; res: LinkResolution } | { kind: 'error' }

export function LinkResolveScreen({ kind }: { kind: 'post' | 'reel' }) {
  const { t } = useTranslation()
  const th = useTheme()
  const { token } = useLocalSearchParams<{ token: string }>()
  const value = decodeURIComponent(String(token || ''))
  /* A guest (no session) resolves the link anonymously through the public endpoint and never reaches the research fallback. */
  const guest = useIsGuest()
  const [phase, setPhase] = React.useState<Phase>({ kind: 'loading' })
  const [attempt, setAttempt] = React.useState(0)

  /* The two synchronous outcomes are DERIVED (no effect, no setState): an empty token is unavailable; on /p/ a UUID is the
     legacy post id that older servers mint as the token. Everything else asks the server. */
  const immediate = React.useMemo<LinkResolution | null>(() => (!value ? { status: 'unavailable' }
    : kind === 'post' && UUID.test(value) ? { status: 'ok', type: 'POST', id: value } : null), [value, kind])

  React.useEffect(() => {
    if (immediate) return
    let alive = true
    shareGateway.resolve(value, { guest })
      .then(async res => {
        /* `/r/{token}` is BOTH a reel link (backend contract §5.4) and this app's research short link: when the server does
           not know the token as a reel, try it as a research share token before giving up (a dead one lands on the calm screen). */
        if (res.status === 'unavailable' && kind === 'reel' && !guest) {
          try {
            const paper: any = adapters.researchDetailFrom(await api.research.byShareToken(value))
            if (paper?.id) { if (alive) setPhase({ kind: 'done', res: { status: 'ok', type: 'RESEARCH', id: String(paper.id) } }); return }
          } catch { /* not a research token either */ }
        }
        if (alive) setPhase({ kind: 'done', res })
      })
      .catch(() => { if (alive) setPhase({ kind: 'error' }) })
    return () => { alive = false }
  }, [value, kind, attempt, immediate, guest])

  if (immediate) return <Redirect href={resolutionHref(immediate, guest) as any} />
  if (phase.kind === 'done') return <Redirect href={resolutionHref(phase.res, guest) as any} />

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl }}>
        {phase.kind === 'loading' ? (
          <>
            <ActivityIndicator color={th.colors.accent} />
            <Text variant="body" tone="muted" align="center">{t('shareui.link.opening')}</Text>
          </>
        ) : (
          <>
            <Text variant="title3" align="center">{t('shareui.link.unavailableTitle')}</Text>
            <Button label={t('shareui.retry')} onPress={() => setAttempt(n => n + 1)} />
          </>
        )}
      </View>
    </Screen>
  )
}

export const PostLinkScreen = () => <LinkResolveScreen kind="post" />
export const ReelLinkScreen = () => <LinkResolveScreen kind="reel" />
export default PostLinkScreen
