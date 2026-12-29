/* =========================================================
   Explore for a guest (docs/guest/BRIEF.md 4.1, 6): a search box,
   popular people and trending tags. Search covers people and tags
   only (never posts, never shop). Nothing about the search text is
   stored or logged: it lives in this component and in the query of
   one request.

   Debounced 350 ms; fewer than two characters never leaves the
   phone (the client refuses it).
   ========================================================= */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { api } from '@/shared/api'
import { Chip, Header, Screen, SearchField, Spinner, Text } from '@/shared/ui'
import { space } from '@/shared/theme/tokens'
import { PagesNotice } from '../components/PagesState'
import { PersonRow } from '../components/PersonRow'
import { openGuestSettings } from '../lib/gateBus'
import { useGuestText } from '../lib/useGuestText'
import type { GuestAuthor, GuestFailure, GuestTag } from '../types'

type Lists = { people: GuestAuthor[]; tags: GuestTag[] }
type Phase = { kind: 'loading' } | { kind: 'ready' } | { kind: 'fail'; failure: GuestFailure }

export function GuestExploreView() {
  const { t } = useGuestText()
  const router = useRouter()
  const [q, setQ] = React.useState('')
  const [browse, setBrowse] = React.useState<Lists>({ people: [], tags: [] })
  const [found, setFound] = React.useState<Lists | null>(null)
  const [phase, setPhase] = React.useState<Phase>({ kind: 'loading' })
  const [nonce, setNonce] = React.useState(0)
  const query = q.trim()
  const searching = query.length >= 2

  React.useEffect(() => {
    let live = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- (re)loading starts as a state, then the answer arrives
    setPhase({ kind: 'loading' })
    void Promise.all([api.guest.popularPeople(), api.guest.trendingTags()]).then(([p, g]) => {
      if (!live) return
      if (!p.ok && !g.ok) { setPhase({ kind: 'fail', failure: p.failure }); return }
      setBrowse({ people: p.ok ? [...p.value.items] : [], tags: g.ok ? [...g.value.items] : [] })
      setPhase({ kind: 'ready' })
    })
    return () => { live = false }
  }, [nonce])

  React.useEffect(() => {
    if (!searching) { setFound(null); return }
    let live = true
    const timer = setTimeout(() => {
      void Promise.all([api.guest.searchPeople(query), api.guest.searchTags(query)]).then(([p, g]) => {
        if (!live) return
        setFound({ people: p.ok ? [...p.value.items] : [], tags: g.ok ? [...g.value.items] : [] })
      })
    }, 350)
    return () => { live = false; clearTimeout(timer) }
  }, [query, searching])

  const shown: Lists = searching && found ? found : browse
  const tagsRow = (tags: readonly GuestTag[]) => (
    <View style={styles.chips}>
      {tags.map(g => (
        <Chip key={g.tag} label={`#${g.displayName}`} onPress={() => router.push(`/tags/${encodeURIComponent(g.tag)}` as Href)} />
      ))}
    </View>
  )

  return (
    <Screen background="plain">
      <Header title={t('tab.explore')} actions={[{ icon: 'settings', onPress: openGuestSettings, label: t('settings.open') }]} />
      <View style={styles.search}>
        <SearchField value={q} onChangeText={setQ} placeholder={t('discover.search')} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {query.length === 1 ? <Text variant="footnote" tone="muted" style={styles.hint}>{t('discover.results.short')}</Text> : null}
        {phase.kind === 'loading' && !searching ? <Spinner size="large" /> : null}
        {phase.kind === 'fail' && !searching
          ? <PagesNotice state={phase.failure.kind} retryAfterSec={phase.failure.kind === 'rate_limited' ? phase.failure.retryAfterSec : undefined} onRetry={() => setNonce(n => n + 1)} empty={{ title: t('discover.results.none') }} />
          : null}
        {searching && found && !shown.people.length && !shown.tags.length
          ? <Text variant="callout" tone="muted" style={styles.hint}>{t('discover.results.none')}</Text> : null}
        {shown.tags.length ? (
          <View>
            <Text variant="headline" style={styles.section} accessibilityRole="header" align="ui">{searching ? t('discover.results.tags') : t('discover.tags')}</Text>
            {tagsRow(shown.tags)}
          </View>
        ) : null}
        {shown.people.length ? (
          <View>
            <Text variant="headline" style={styles.section} accessibilityRole="header" align="ui">{searching ? t('discover.results.people') : t('discover.people')}</Text>
            {shown.people.map(p => <PersonRow key={p.id} person={p} />)}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: space.md2, paddingVertical: space.sm },
  body: { paddingBottom: space.huge },
  section: { paddingHorizontal: space.md2, paddingTop: space.lg, paddingBottom: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.md2 },
  hint: { paddingHorizontal: space.md2, paddingVertical: space.sm },
})
