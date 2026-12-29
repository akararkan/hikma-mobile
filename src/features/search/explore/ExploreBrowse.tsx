/* =========================================================
   Explore — the BROWSE body (what you see before you type).

   The topic chip row is pinned ABOVE one virtualized list (2026-12-25: it
   used to be a sticky row 0 inside the list, and on iOS a pull-to-refresh
   left the sticky copy and the row itself both on screen — the "duplicated
   tags" bug). On "All" the list opens with a row of shortcuts; under it
   the grid arrives as mosaic BLOCKS (fixed heights, see explorePlan),
   with a shelf — trending, people, reels, questions & research — after
   every few blocks, and the directory last. The search field lives in the
   screen header above all of it, so it is always one tap away.

   Why blocks and not a masonry of tiles: a block's height is a pure
   function of the width, so FlashList never measures a thing and an image
   (or a skeleton → content swap) can never move the rows below it.

   What it asks the server for is in exploreData.ts — only existing
   endpoints. Tapping a tile pushes the viewer; back returns to this very
   list at the same offset (the tab stays mounted).
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list'
import { useFocusEffect, useRouter } from 'expo-router'
import { errorText } from '@/shared/api'
import { useAuthGate } from '@/shared/session/AuthContext'
import { useTabBarClearance } from '@/shared/hooks/useTabBarClearance'
import { useAfterInteractions } from '@/shared/hooks/useAfterInteractions'
import { useAsync, useEvent } from '@/shared/hooks/useAsync'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { useTabRetap } from '@/shared/navigation/tabEvents'
import { mayAutoPlayVideos } from '@/features/media/services/mediaPrefs'
import { EmptyState, ErrorState, Spinner, Text, Touchable, fireHaptic, toast } from '@/shared/ui'
import { href } from '@/features/search/components/pushHit'
import { followUiOf, setFollow, type FollowUi } from '@/features/profiles/components/followActions'
import {
  GRID_GAP, GRID_PAD, MosaicBlock, SkeletonBlock,
} from '@/features/search/explore/ExploreTiles'
import { ExploreHero, HERO_COUNT } from '@/features/search/explore/ExploreHero'
import {
  DirectorySection, DiscoverySection, PeopleSection, ReelsSection, ShortcutsSection, TrendingSection,
} from '@/features/search/explore/ExploreSections'
import {
  ALL_CHIP, blockHeight, buildChips, composeRows, pickFeatured, planBlocks, resolveChip,
  type DiscoveryCard, type ExploreChip, type ExploreRow, type ExploreTile, type Qualified, type SectionId, type TileBlock,
} from '@/features/search/explore/explorePlan'
import {
  fetchDiscovery, fetchPeople, fetchPopularReels, fetchPopularSearches, fetchTrendingPills,
  readStoredChip, storeChip, useExploreGrid, useExploreImpressions, type PersonCard,
} from '@/features/search/explore/exploreData'
import { isPostDeleted, subscribeToPostDeletes, subscribeToPostRestores } from '@/features/feeds/components/postTombstones'

type Row =
  | { type: 'shortcuts'; key: 'shortcuts' }
  | { type: 'hero'; key: 'hero' }
  | ExploreRow
  | { type: 'skeleton'; key: string; kind: 'FEATURE_START' | 'FEATURE_END' | 'TRIPLE' }
  | { type: 'state'; key: 'state'; variant: 'empty' | 'error' }

/* The loading layout follows the REAL plan — four blocks with the shelves in their real slots — so when the first page
   lands the rows above the fold are already where they will stay and nothing below them jumps. */
const SKELETON_PLAN: TileBlock[] = (['FEATURE_START', 'TRIPLE', 'FEATURE_END', 'TRIPLE'] as const)
  .map((kind, i) => ({ id: `sk${i}`, kind, tiles: [] }))
const skeletonRows = (onlyDirectory: boolean): Row[] =>
  composeRows(SKELETON_PLAN, onlyDirectory ? { sections: new Set<SectionId>(['directory']) } : {}).map(r =>
    r.type === 'block' ? ({ type: 'skeleton', key: `sk-${r.block.id}`, kind: r.block.kind as 'FEATURE_START' | 'FEATURE_END' | 'TRIPLE' }) : r)
const SKELETON_ALL = skeletonRows(false)
const SKELETON_TAG = skeletonRows(true)

const MAX_WIDTH = 720
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 150 } as const
const getKey = (r: Row) => r.key
const getType = (r: Row) =>
  r.type === 'block' ? `block:${r.block.kind}` : r.type === 'section' ? `section:${r.section}` : r.type === 'skeleton' ? `skeleton:${r.kind}` : r.type

export function ExploreBrowse({ engineOn, onSearch }: { engineOn: boolean; onSearch: (q: string) => void }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const gate = useAuthGate()
  const bottomPad = useTabBarClearance()
  const { width: windowWidth } = useWindowDimensions()
  const width = Math.min(windowWidth, MAX_WIDTH)
  const ready = useAfterInteractions()
  const listRef = React.useRef<FlashListRef<Row>>(null)

  /* ---------- chips ---------- */
  const pills = useAsync(fetchTrendingPills)
  const chips = React.useMemo(() => buildChips(pills.data), [pills.data])
  const [selected, setSelected] = React.useState<string | null>(() => readStoredChip())
  /* Until the leaderboard answers, a remembered tag chip is trusted as it is — fetching "All" first and then switching
     would be a wasted request and a flash of the wrong grid. */
  const chip: ExploreChip = pills.data
    ? resolveChip(selected, chips)
    : selected && selected !== 'all' ? { key: selected.toLowerCase(), label: `#${selected}`, tag: selected } : ALL_CHIP
  const pickChip = (next: ExploreChip) => {
    if (next.key === chip.key) return
    fireHaptic('select')
    setSelected(next.key)
    storeChip(next.key)
    listRef.current?.scrollToOffset({ offset: 0, animated: false })
  }

  /* ---------- grid ---------- */
  const grid = useExploreGrid(chip, engineOn)
  /* A post deleted anywhere in the app (its detail screen, a reel's menu) leaves the grid at once. */
  const [deletes, bumpDeletes] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => { const offs = [subscribeToPostDeletes(() => bumpDeletes()), subscribeToPostRestores(() => bumpDeletes())]; return () => { for (const off of offs) off() } }, [])
  const liveTiles = React.useMemo(
    () => grid.tiles.filter(tl => !isPostDeleted(tl.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `deletes` is the re-filter signal
    [grid.tiles, deletes],
  )
  const showAll = grid.ended || (!grid.loading && !grid.loadingMore && grid.tiles.length < 6)
  /* "All" opens on a featured carousel made of the grid's first posts (when there are enough to spare); the mosaic
     continues with the rest, so nothing shows twice. */
  const heroTiles = React.useMemo(
    () => (!chip.tag && liveTiles.length > HERO_COUNT ? liveTiles.slice(0, HERO_COUNT) : []),
    [chip.tag, liveTiles],
  )
  const gridTiles = React.useMemo(() => (heroTiles.length ? liveTiles.slice(heroTiles.length) : liveTiles), [liveTiles, heroTiles.length])
  const { blocks } = React.useMemo(() => planBlocks(gridTiles, showAll), [gridTiles, showAll])

  /* ---------- shelves ---------- */
  const searches = useAsync(fetchPopularSearches, { enabled: ready && engineOn, deps: [engineOn] })
  const people = useAsync(fetchPeople, { enabled: ready && gate === 'allow', deps: [gate] })
  const reels = useAsync(fetchPopularReels, { enabled: ready })
  const discovery = useAsync(fetchDiscovery, { enabled: ready })
  const [followed, setFollowed] = React.useState<Record<string, FollowUi>>({})

  const toggleFollow = React.useCallback(async (p: PersonCard) => {
    const before: FollowUi = followed[p.id] ?? (p.isFollowing ? 'following' : 'follow')
    const on = before === 'following' || before === 'requested'
    const show = (st: any) => setFollowed(m => ({ ...m, [p.id]: followUiOf(st) }))
    fireHaptic('light')
    try {
      show(await setFollow(p.id, !on, { wasFollowing: before === 'following', onOptimistic: show }))
    } catch (e) {
      setFollowed(m => ({ ...m, [p.id]: before }))
      toast.error(errorText(e))
    }
  }, [followed])

  /* ---------- rows ---------- */
  const rows: Row[] = React.useMemo(() => {
    /* The shortcuts belong to "All", like the shelves; a topic chip opens straight onto its grid. */
    /* The hero row is there from the first frame (a placeholder card while the grid loads): a row inserted ABOVE the
       content later would be kept off screen by the list's scroll anchoring and never seen. */
    const head: Row[] = chip.tag ? [] : [{ type: 'hero', key: 'hero' }, { type: 'shortcuts', key: 'shortcuts' }]
    if (grid.loading) {
      return [...head, ...(chip.tag ? SKELETON_TAG : SKELETON_ALL)]
    }
    if (!grid.tiles.length) {
      return [...head, { type: 'state', key: 'state', variant: grid.error ? 'error' : 'empty' }, ...composeRows([], chip.tag ? { sections: new Set<SectionId>(['directory']) } : {})]
    }
    /* A topic chip shows only that topic's grid: the shelves are the "All" experience. */
    return [...head, ...composeRows(blocks, chip.tag ? { sections: new Set<SectionId>(['directory']) } : {})]
  }, [grid.loading, grid.tiles.length, grid.error, blocks, chip.tag])

  /* ---------- featured preview + impressions ---------- */
  const [focused, setFocused] = React.useState(true)
  useFocusEffect(React.useCallback(() => { setFocused(true); return () => setFocused(false) }, []))
  const autoplayOk = focused && !t.prefs.reducedMotion && mayAutoPlayVideos()
  const [featuredPick, setFeaturedPick] = React.useState<string | null>(null)
  /* Derived, not synced: a blur or a preference flip simply stops the preview. */
  const featuredKey = autoplayOk ? featuredPick : null
  const impressions = useExploreImpressions()
  const reportImpressions = gate === 'allow' && !chip.tag
  const visible = React.useRef<Qualified[]>([])
  const positions = React.useMemo(() => new Map(grid.tiles.map((tl, i) => [tl.key, i])), [grid.tiles])

  /* One stable function for FlashList (a changing onViewableItemsChanged is an error), reading the latest state. */
  const onViewable = useEvent(({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
    const ids: string[] = []
    const seen: Qualified[] = []
    for (const v of viewableItems) {
      const r = v.item as Row | undefined
      if (r && r.type === 'block') {
        ids.push(r.block.id)
        for (const tl of r.block.tiles) seen.push({ key: tl.key, position: positions.get(tl.key) ?? 0 })
      }
    }
    visible.current = seen
    const next = pickFeatured(blocks, ids)
    setFeaturedPick(prev => (prev === next ? prev : next))
  })

  React.useEffect(() => {
    if (!focused) return
    const id = setInterval(() => {
      const q = impressions.tracker.update(visible.current, Date.now())
      if (q.length && reportImpressions) impressions.queue.note(q)
    }, 500)
    return () => { clearInterval(id); impressions.tracker.restart() }
  }, [focused, impressions, reportImpressions])

  /* ---------- actions ---------- */
  const open = React.useCallback((tile: ExploreTile) => router.push(href(tile.path)), [router])
  const openCard = React.useCallback((card: DiscoveryCard) => router.push(href(card.path)), [router])

  const refreshAll = React.useCallback(() => {
    impressions.tracker.reset()
    void grid.refresh(); void pills.refresh(); void reels.refresh(); void discovery.refresh()
    if (gate === 'allow') void people.refresh()
  }, [grid, pills, reels, discovery, people, gate, impressions])
  const scrollRef = React.useRef(0)
  useTabRetap('explore', () => {
    if (scrollRef.current < 8) { refreshAll(); return }
    listRef.current?.scrollToOffset({ offset: 0, animated: true })
  })

  /* ---------- render ---------- */
  const renderItem = ({ item }: { item: Row }) => {
    switch (item.type) {
      case 'hero':
        return <ExploreHero tiles={heroTiles} loading={grid.loading} width={width} onOpen={open} />
      case 'shortcuts':
        return (
          <ShortcutsSection
            onGo={to => {
              if (to === 'reels') router.navigate(href('/reels'))
              else router.push(href(to === 'people' ? '/search/people' : to === 'tags' ? '/tags' : to === 'research' ? '/research' : '/qna'))
            }}
          />
        )
      case 'block':
        return <MosaicBlock block={item.block} width={width} featuredKey={featuredKey} onOpen={open} />
      case 'skeleton':
        return <SkeletonBlock kind={item.kind} width={width} />
      case 'state':
        return item.variant === 'error' ? (
          <ErrorState error={grid.error} onRetry={() => { void grid.reload() }} />
        ) : (
          <EmptyState
            icon="gallery"
            title={chip.tag ? tr('explore.emptyTagged', { tag: chip.tag }) : tr('explore.emptyAll')}
            message={chip.tag ? tr('explore.emptyTaggedBody') : tr('explore.emptyAllBody')}
            actionLabel={chip.tag ? tr('explore.showEverything') : tr('explore.refresh')}
            onAction={() => { if (chip.tag) pickChip(ALL_CHIP); else void grid.reload() }}
          />
        )
      case 'section':
        switch (item.section) {
          case 'trending':
            return (
              <TrendingSection
                pills={pills.data}
                searches={searches.data ?? []}
                loading={!ready || pills.loading}
                onTag={tag => router.push(href(`/tags/${encodeURIComponent(tag)}`))}
                onSearch={onSearch}
                onSeeAll={() => router.push(href('/tags'))}
              />
            )
          case 'people':
            return gate === 'allow' ? (
              <PeopleSection
                people={people.data}
                loading={!ready || people.loading}
                states={followed}
                onPerson={p => router.push(href(`/u/${p.id}`))}
                onToggleFollow={p => { void toggleFollow(p) }}
                onSeeAll={() => router.push(href('/suggestions'))}
              />
            ) : null
          case 'reels':
            return <ReelsSection reels={reels.data} loading={!ready || reels.loading} onOpen={open} onSeeAll={() => router.navigate(href('/reels'))} />
          case 'discovery':
            return (
              <DiscoverySection
                cards={discovery.data}
                loading={!ready || discovery.loading}
                onOpen={openCard}
                onMore={kind => router.push(href(kind === 'RESEARCH' ? '/research' : '/qna'))}
              />
            )
          case 'directory':
            return (
              <DirectorySection
                onGo={to => router.push(href(to === 'people' ? '/search/people' : to === 'sounds' ? '/sounds' : to === 'tags' ? '/tags' : to === 'research' ? '/research' : '/qna'))}
              />
            )
        }
        return null
    }
  }

  const footer = grid.loadingMore ? (
    <View style={styles.footer}><Spinner /></View>
  ) : grid.ended && grid.tiles.length ? (
    <View style={styles.footer}>
      <Text variant="footnote" tone="muted" align="center">{tr('explore.caughtUp')}</Text>
    </View>
  ) : null

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <ChipRow chips={chips} selected={chip.key} loading={pills.loading && !pills.data} onPick={pickChip} />
      <FlashList
        ref={listRef}
        data={rows}
        renderItem={renderItem}
        keyExtractor={getKey}
        getItemType={getType}
        onEndReached={() => { void grid.loadMore() }}
        onEndReachedThreshold={1.2}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onScroll={e => { scrollRef.current = e.nativeEvent.contentOffset.y }}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingBottom: bottomPad, alignSelf: 'center', width: '100%', maxWidth: MAX_WIDTH, backgroundColor: c.bg }}
        refreshControl={<RefreshControl refreshing={grid.refreshing} onRefresh={refreshAll} tintColor={c.textMuted} colors={[c.accent]} />}
        extraData={featuredKey}
      />
    </View>
  )
}

/* ---------- the chip row ---------- */

const ChipRow = React.memo(function ChipRow({ chips, selected, loading, onPick }: {
  chips: ExploreChip[]; selected: string; loading: boolean; onPick: (c: ExploreChip) => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  /* Soft filled pills (2026-12-25): the chosen one in Oxford Blue with white text, the rest on a quiet grey — no
     outlines, no dot. */
  return (
    <View style={[styles.chipBar, { backgroundColor: c.bg }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.chips, { paddingHorizontal: t.layout.screenPadding }]}
        accessibilityRole="tablist"
      >
        {(loading ? chips.slice(0, 1) : chips).map(ch => {
          const on = ch.key === selected
          return (
            <Touchable
              key={ch.key}
              onPress={() => onPick(ch)}
              feedback="dim"
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={ch.key === 'all' ? tr('explore.allTopics') : tr('explore.topic', { tag: ch.label })}
              style={[styles.pill, { backgroundColor: on ? c.accent : c.surfaceSunken }]}
            >
              <Text variant="subhead" weight={on ? '700' : '600'} color={on ? '#FFFFFF' : c.text} numberOfLines={1} caps={false}>
                {ch.key === 'all' ? tr('explore.all') : ch.label}
              </Text>
            </Touchable>
          )
        })}
      </ScrollView>
    </View>
  )
})

/* Exported for the unit of "the height a block occupies" — the list never measures it. */
export const exploreBlockHeight = (kind: Parameters<typeof blockHeight>[0], width: number) =>
  blockHeight(kind, width - GRID_PAD * 2, GRID_GAP) + GRID_GAP

const styles = StyleSheet.create({
  screen: { flex: 1 },
  chipBar: { paddingTop: 4, paddingBottom: 8 },
  chips: { gap: 8, alignItems: 'center' },
  pill: { height: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingVertical: 24, alignItems: 'center' },
})
