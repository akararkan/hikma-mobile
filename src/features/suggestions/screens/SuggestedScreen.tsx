/* =========================================================
   SuggestedScreen — the full "Suggested for you" page, behind
   the Home strip's "See all" (docs/suggestions/BRIEF.md §4.1,
   §4.4). Two tabs:

   · For you — people you may know, ranked by the server
     (closeness first, a popular account every 4th card).
   · Popular — famous accounts you do not follow, biggest first.
     "Popular" is never paid: an ad would wear its own label.

   The same SuggestionCard as the strip, in a two-column grid;
   keyset pages as you scroll; skeleton, empty and error states;
   pull to refresh rebuilds the server's list.

   A suggestion push opens /suggestions?focus=<id> (§6.3): that
   account comes first when the server's list still holds it.
   The list is already checked by the server, so an account that
   is no longer eligible is simply absent and the normal list shows.
   ========================================================= */
import React from 'react'
import { FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuthGate } from '@/shared/session/AuthContext'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { EmptyState, ErrorState, Header, ListFooter, Screen, SegmentedControl, Text } from '@/shared/ui'
import { SuggestionCard, SuggestionCardSkeleton } from '../components/SuggestionCard'
import { useSuggestionActions } from '../components/useSuggestionActions'
import { useSuggestionList, type SuggestionList } from '../hooks/useSuggestionList'
import { focusFirst, type SuggestedAccount } from '../lib/suggestion'

type Tab = 'people' | 'popular'
const GUTTER = space.md2
const GAP = space.sm2
const MAX_COLUMNS = 4

const TEXT = {
  title: 'Suggested for you',
  forYou: 'For you',
  popular: 'Popular',
  peopleNote: 'Based on people you follow, people who follow you and what you engage with.',
  popularNote: 'Active accounts many people follow and engage with. Popular never means paid.',
  emptyTitle: 'No suggestions right now',
  emptyBody: 'Come back later.',
  emptyPopular: 'No popular accounts right now',
  search: 'Search for people',
  signIn: 'Sign in to see suggestions',
  signInBody: 'Suggestions are built from the people you follow.',
  signInAction: 'Sign in',
}

export default function SuggestedScreen() {
  const router = useRouter()
  const gate = useAuthGate()
  const params = useLocalSearchParams<{ focus?: string; tab?: string }>()
  const focus = typeof params.focus === 'string' ? params.focus : undefined
  const [tab, setTab] = React.useState<Tab>(params.tab === 'popular' ? 'popular' : 'people')
  const allow = gate === 'allow'
  const people = useSuggestionList('people', { limit: 20, enabled: allow })
  /* Popular loads the first time its tab opens, then stays. */
  const [popularOpened, setPopularOpened] = React.useState(params.tab === 'popular')
  const popular = useSuggestionList('popular', { limit: 20, enabled: allow && popularOpened })

  if (gate === 'deny') {
    return (
      <Screen>
        <Header back title={TEXT.title} />
        <EmptyState icon="people" title={TEXT.signIn} message={TEXT.signInBody} actionLabel={TEXT.signInAction}
          onAction={() => router.replace('/sign-in' as any)} />
      </Screen>
    )
  }

  return (
    <Screen>
      <Header
        back
        title={TEXT.title}
        below={
          <View style={styles.tabs}>
            <SegmentedControl<Tab>
              options={[{ value: 'people', label: TEXT.forYou }, { value: 'popular', label: TEXT.popular }]}
              value={tab}
              onChange={k => { setTab(k); if (k === 'popular') setPopularOpened(true) }}
            />
          </View>
        }
      />
      {tab === 'people'
        ? <Grid list={people} note={TEXT.peopleNote} empty={TEXT.emptyTitle} focus={focus} refreshable />
        : <Grid list={popular} note={TEXT.popularNote} empty={TEXT.emptyPopular} focus={focus} />}
    </Screen>
  )
}

function Grid({ list, note, empty, focus, refreshable }: {
  list: SuggestionList; note: string; empty: string; focus?: string; refreshable?: boolean
}) {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const actions = useSuggestionActions(list)
  const [refreshing, setRefreshing] = React.useState(false)
  const items = React.useMemo(() => focusFirst(list.items, focus), [list.items, focus])

  const columns = Math.max(2, Math.min(MAX_COLUMNS, Math.floor((width - GUTTER * 2 + GAP) / (150 + GAP))))
  const cardW = Math.floor((width - GUTTER * 2 - GAP * (columns - 1)) / columns)

  const renderItem = React.useCallback(({ item }: { item: SuggestedAccount }) => (
    <SuggestionCard s={item} width={cardW} onOpenProfile={actions.openProfile} onOpenStory={actions.openStory}
      onFollow={list.follow} onDismiss={list.dismiss} onMore={actions.openMore} />
  ), [cardW, actions.openProfile, actions.openStory, actions.openMore, list.follow, list.dismiss])

  const header = <Text variant="footnote" tone="muted" style={styles.note}>{note}</Text>

  if (list.status === 'idle' || list.status === 'loading') {
    return (
      <View style={styles.flex}>
        <View style={{ paddingHorizontal: GUTTER }}>{header}</View>
        <View style={[styles.skeletons, { gap: GAP }]}>
          {Array.from({ length: columns * 3 }, (_, i) => <SuggestionCardSkeleton key={i} width={cardW} />)}
        </View>
      </View>
    )
  }
  if (list.status === 'error') {
    return <ErrorState error={list.error} onRetry={() => { void list.reload() }} />
  }
  if (!list.items.length) {
    return (
      <EmptyState icon="people" title={empty} message={TEXT.emptyBody} actionLabel={TEXT.search}
        onAction={() => router.push('/search/people' as any)} />
    )
  }
  return (
    <>
      <FlatList
        key={columns}
        data={items}
        keyExtractor={s => s.id}
        numColumns={columns}
        renderItem={renderItem}
        ListHeaderComponent={header}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: insets.bottom + space.xl, gap: GAP }}
        onEndReached={list.loadMore}
        onEndReachedThreshold={0.6}
        ListFooterComponent={list.loadingMore ? <ListFooter loading /> : null}
        refreshControl={refreshable ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void list.reload({ refresh: true }).finally(() => setRefreshing(false)) }}
            tintColor={c.textMuted}
            colors={[c.accent]}
          />
        ) : undefined}
      />
      {actions.sheets}
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tabs: { paddingHorizontal: space.md2, paddingBottom: space.sm2 },
  note: { paddingTop: space.md, paddingBottom: space.md },
  skeletons: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: GUTTER },
})
