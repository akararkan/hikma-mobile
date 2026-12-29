/* =========================================================
   Explore — the shelves between grid blocks.

     ShortcutsSection   a row of round shortcuts at the top of "All" (reels, research, questions, people, tags)
     TrendingSection    ranked topic cards with post counts (+ popular searches)
     PeopleSection      follow cards (the shared setFollow: "Requested" for private accounts)
     ReelsSection       a 9:16 carousel of reels
     DiscoverySection   questions & research as a picture rail — every member can publish both, so NO account-type labels
     DirectorySection   quick links

   A shelf keeps its reserved height while it loads and renders nothing once it has loaded EMPTY — a failed or empty
   leaderboard must not leave an orphan header, and must not take Explore down.

   2026-12-25 redesign: every header carries an icon plate and a one-line hint; trending is a numbered leaderboard
   (the top three on the drawn Oxford-Blue cover); questions & research are picture cards — the question's cover,
   or the drawn cover for a paper without one. Blues and white only, no yellow.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollView, StyleSheet, View } from 'react-native'
import { PatternCover } from '@/shared/ui/PatternCover'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  Avatar, Button, Chip, Divider, Icon, Skeleton, Text, Touchable, TouchableRow, VerifiedMark, formatCount, type IconName,
} from '@/shared/ui'
import { MediaTile } from '@/features/search/explore/ExploreTiles'
import type { DiscoveryCard, ExploreTile } from '@/features/search/explore/explorePlan'
import type { PersonCard, TrendingPill } from '@/features/search/explore/exploreData'
import type { FollowUi } from '@/features/profiles/components/followActions'

/* ---------- header ---------- */

export function SectionHeader({ title, subtitle, actionLabel, onAction }: {
  title: string; subtitle?: string; icon?: IconName; actionLabel?: string; onAction?: () => void
}) {
  const t = useTheme()
  return (
    <View style={[styles.header, { paddingHorizontal: t.layout.screenPadding }]}>
      <View style={styles.flex}>
        <Text variant="title3" weight="700" align="ui" accessibilityRole="header">{title}</Text>
        {subtitle ? <Text variant="footnote" tone="muted" align="ui">{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Touchable onPress={onAction} feedback="dim" accessibilityLabel={`${actionLabel}: ${title}`} style={styles.action}>
          <Text variant="subhead" weight="600" tone="accent">{actionLabel}</Text>
          <Icon name={t.isRTL ? 'back' : 'forward'} size={14} color={t.colors.accentText} />
        </Touchable>
      ) : null}
    </View>
  )
}

/* ---------- shortcuts ---------- */

export type ShortcutId = 'reels' | 'research' | 'qna' | 'people' | 'tags'

/** Light category cards at the top of "All": the places Explore can take you, one tap away. Three soft brand tints
    alternate so the row reads as a set, not as five identical blocks. */
export function ShortcutsSection({ onGo }: { onGo: (to: ShortcutId) => void }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  const tints = [c.accentSoft, c.scholarSoft, c.warningSoft]
  const items: { id: ShortcutId; icon: IconName; label: string }[] = [
    { id: 'reels', icon: 'reels', label: tr('explore.reels') },
    { id: 'research', icon: 'research', label: tr('explore.research') },
    { id: 'qna', icon: 'qna', label: tr('explore.questions') },
    { id: 'people', icon: 'people', label: tr('explore.people') },
    { id: 'tags', icon: 'hash', label: tr('explore.tags') },
  ]
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.shortcuts, { paddingHorizontal: t.layout.screenPadding }]}
      accessibilityRole="toolbar"
      accessibilityLabel={tr('explore.shortcuts')}
    >
      {items.map((it, i) => (
        <Touchable
          key={it.id}
          onPress={() => onGo(it.id)}
          feedback="scale"
          accessibilityRole="button"
          accessibilityLabel={it.label}
          style={[styles.shortcut, { backgroundColor: tints[i % tints.length] }]}
        >
          <View style={[styles.shortcutIcon, { backgroundColor: c.surface }]}>
            <Icon name={it.icon} size={18} color={c.accentText} />
          </View>
          <Text variant="subhead" weight="700" numberOfLines={1} color={c.accentText}>{it.label}</Text>
        </Touchable>
      ))}
    </ScrollView>
  )
}

/* ---------- trending ---------- */


export function TrendingSection({ pills, searches, loading, onTag, onSearch, onSeeAll }: {
  pills: TrendingPill[] | null
  searches: string[]
  loading: boolean
  onTag: (tag: string) => void
  onSearch: (q: string) => void
  onSeeAll: () => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  if (!loading && !pills?.length && !searches.length) return null
  return (
    <View style={styles.section}>
      <SectionHeader title={tr('explore.trendingNow')} subtitle={tr('explore.trendingHint')} actionLabel={tr('explore.seeAll')} onAction={onSeeAll} />
      {/* A ranked list ("what's happening"): rank, tag, post count — the top three marked as rising. */}
      <View style={[styles.rankCard, { marginHorizontal: t.layout.screenPadding, backgroundColor: c.surface, borderColor: c.border }]}>
        {loading && !pills?.length
          ? [0, 1, 2, 3, 4].map(i => (
            <View key={i} style={styles.rankRow}><Skeleton width={180} height={18} radius={6} /></View>
          ))
          : pills?.slice(0, 5).map((p, i) => (
            <Touchable
              key={p.tag}
              onPress={() => onTag(p.tag)}
              feedback="dim"
              accessibilityLabel={`${tr('explore.rank', { n: i + 1 })}, ${p.label}, ${formatCount(p.count)} posts`}
              style={[styles.rankRow, i ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator } : null]}
            >
              <View style={[styles.rankNum, { backgroundColor: i < 3 ? c.accent : c.accentSoft }]}>
                <Text variant="subhead" weight="800" color={i < 3 ? '#FFFFFF' : c.accentText} caps={false}>{String(i + 1)}</Text>
              </View>
              <View style={styles.flex}>
                <Text variant="headline" weight="700" numberOfLines={1} caps={false} align="auto">{p.label}</Text>
                {p.count > 0 ? <Text variant="footnote" tone="muted" numberOfLines={1} caps={false}>{`${formatCount(p.count)} posts`}</Text> : null}
              </View>
              {i < 3 ? <Icon name="trending" size={18} color={c.accentText} /> : <Icon name={t.isRTL ? 'back' : 'forward'} size={16} color={c.textFaint} />}
            </Touchable>
          ))}
      </View>
      {searches.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.rail, { paddingHorizontal: t.layout.screenPadding, paddingTop: t.space.sm }]}
        >
          {searches.map(q => <Chip key={q} label={q} icon="search" size="sm" onPress={() => onSearch(q)} />)}
        </ScrollView>
      ) : null}
    </View>
  )
}

/* ---------- people ---------- */

const PERSON_W = 148

/* ---------- discovery card size ---------- */
const DISC_W = 232
const DISC_COVER = 130

export function PeopleSection({ people, loading, states, onPerson, onToggleFollow, onSeeAll }: {
  people: PersonCard[] | null
  loading: boolean
  states: Record<string, FollowUi>
  onPerson: (p: PersonCard) => void
  onToggleFollow: (p: PersonCard) => void
  onSeeAll: () => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  if (!loading && !people?.length) return null
  return (
    <View style={styles.section}>
      <SectionHeader title={tr('explore.peopleToFollow')} subtitle={tr('explore.peopleHint')} actionLabel={tr('explore.seeAll')} onAction={onSeeAll} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.rail, { paddingHorizontal: t.layout.screenPadding, gap: t.space.md }]}
      >
        {loading && !people?.length
          ? [0, 1, 2].map(i => <Skeleton key={i} width={PERSON_W} height={196} radius={t.radius.md} />)
          : people?.map(p => {
            const ui: FollowUi = states[p.id] ?? (p.isFollowing ? 'following' : 'follow')
            return (
              <View key={p.id} style={[styles.person, { backgroundColor: c.surface, borderColor: c.border, borderRadius: t.radius.md }]}>
                <Touchable
                  onPress={() => onPerson(p)}
                  feedback="dim"
                  accessibilityLabel={`${p.name}${p.handle ? `, @${p.handle}` : ''}${p.verified ? `, ${tr('explore.verified')}` : ''}`}
                  style={styles.personTop}
                >
                  <Avatar uri={p.avatar} thumbhash={p.thumbhash} name={p.name} seed={p.id} size="xl" />
                  <View style={styles.nameRow}>
                    <Text variant="subhead" numberOfLines={1} align="center" style={styles.flexShrink}>{p.name}</Text>
                    {p.verified ? <VerifiedMark size={14} /> : null}
                  </View>
                  {p.handle ? (
                    <Text variant="footnote" tone="muted" numberOfLines={1} align="center" caps={false}>{`⁦@${p.handle}⁩`}</Text>
                  ) : null}
                  {p.reason ? <Text variant="micro" tone="faint" numberOfLines={1} align="center" caps={false}>{p.reason}</Text> : null}
                </Touchable>
                <Button
                  label={ui === 'requested' ? tr('explore.requested') : ui === 'following' ? tr('explore.following') : tr('explore.follow')}
                  size="sm"
                  variant={ui === 'follow' ? 'primary' : 'secondary'}
                  onPress={() => onToggleFollow(p)}
                  block
                />
              </View>
            )
          })}
      </ScrollView>
    </View>
  )
}

/* ---------- popular reels ---------- */

const REEL_W = 128
const REEL_H = 228

export function ReelsSection({ reels, loading, onOpen, onSeeAll }: {
  reels: ExploreTile[] | null
  loading: boolean
  onOpen: (t: ExploreTile) => void
  onSeeAll: () => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  if (!loading && !reels?.length) return null
  return (
    <View style={styles.section}>
      <SectionHeader title={tr('explore.popularReels')} subtitle={tr('explore.reelsHint')} actionLabel={tr('explore.seeAll')} onAction={onSeeAll} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.rail, { paddingHorizontal: t.layout.screenPadding, gap: t.space.sm }]}
      >
        {loading && !reels?.length
          ? [0, 1, 2, 3].map(i => <Skeleton key={i} width={REEL_W} height={REEL_H} radius={t.radius.md} />)
          : reels?.slice(0, 10).map(r => (
            <MediaTile key={r.key} tile={r} width={REEL_W} height={REEL_H} radius={t.radius.md} showHandle onOpen={onOpen} />
          ))}
      </ScrollView>
    </View>
  )
}

/* ---------- questions & research ---------- */

export function DiscoverySection({ cards, loading, onOpen, onMore }: {
  cards: DiscoveryCard[] | null
  loading: boolean
  onOpen: (c: DiscoveryCard) => void
  onMore: (kind: 'RESEARCH' | 'QUESTION') => void
}) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const c = t.colors
  if (!loading && !cards?.length) return null
  return (
    <View style={styles.section}>
      <SectionHeader title={tr('explore.questionsResearch')} subtitle={tr('explore.questionsResearchHint')} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.rail, { paddingHorizontal: t.layout.screenPadding, gap: t.space.md }]}
      >
        {loading && !cards?.length
          ? [0, 1].map(i => <Skeleton key={i} width={DISC_W} height={DISC_COVER + 84} radius={t.radius.md} />)
          : cards?.map(card => {
            const kindLabel = card.kind === 'RESEARCH' ? tr('explore.research') : tr('explore.question')
            const badge = (
              <View style={styles.discBadge}>
                <Icon name={card.kind === 'RESEARCH' ? 'research' : 'qna'} size={12} color="#FFFFFF" />
                <Text variant="caption" color="#FFFFFF">{kindLabel}</Text>
              </View>
            )
            return (
              <Touchable
                key={card.key}
                onPress={() => onOpen(card)}
                feedback="scale"
                accessibilityLabel={`${kindLabel}: ${card.title}${card.authorHandle ? tr('explore.bySuffix', { handle: card.authorHandle }) : ''}`}
                style={[styles.disc, { backgroundColor: c.surface, borderColor: c.border, borderRadius: t.radius.md }]}
              >
                {card.cover ? (
                  <View style={[styles.discCover, { backgroundColor: c.surfaceSunken }]}>
                    <RemoteImage source={card.cover} contentFit="cover" recyclingKey={card.cover} style={StyleSheet.absoluteFill} />
                    {badge}
                  </View>
                ) : (
                  <PatternCover seed={card.id} intensity={0.9} style={styles.discCover}>{badge}</PatternCover>
                )}
                <View style={styles.discBody}>
                  <Text variant="subhead" weight="600" numberOfLines={2} align="auto" serif={card.kind === 'RESEARCH'}>{card.title}</Text>
                  <Text variant="footnote" tone="muted" numberOfLines={1} align="ui" caps={false}>
                    {[card.authorName,
                      card.comments > 0 ? `${formatCount(card.comments)} ${card.kind === 'QUESTION' ? tr('explore.answersWord') : tr('explore.commentsWord')}` : '']
                      .filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </Touchable>
            )
          })}
      </ScrollView>
      <View style={{ paddingHorizontal: t.layout.screenPadding }}>
        <View style={styles.moreRow}>
          <Chip label={tr('explore.allResearch')} icon="research" size="sm" onPress={() => onMore('RESEARCH')} />
          <Chip label={tr('explore.allQuestions')} icon="qna" size="sm" onPress={() => onMore('QUESTION')} />
        </View>
      </View>
    </View>
  )
}

/* ---------- directory ---------- */

export function DirectorySection({ onGo }: { onGo: (to: 'people' | 'sounds' | 'tags' | 'research' | 'qna') => void }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const rows: { id: 'people' | 'sounds' | 'tags' | 'research' | 'qna'; icon: IconName; label: string }[] = [
    { id: 'people', icon: 'people', label: tr('explore.people') },
    { id: 'sounds', icon: 'music', label: tr('explore.sounds') },
    { id: 'tags', icon: 'hash', label: tr('explore.tags') },
    { id: 'research', icon: 'research', label: tr('explore.research') },
    { id: 'qna', icon: 'qna', label: tr('explore.questionsAnswers') },
  ]
  return (
    <View style={styles.section}>
      <SectionHeader title={tr('explore.browse')} />
      {rows.map((r, i) => (
        <React.Fragment key={r.id}>
          {i ? <Divider inset={56} /> : null}
          <TouchableRow onPress={() => onGo(r.id)} accessibilityLabel={r.label}>
            <View style={[styles.dir, { paddingHorizontal: t.layout.screenPadding }]}>
              <Icon name={r.icon} size={22} color={t.colors.textSecondary} />
              <Text variant="body" align="ui" style={styles.flex}>{r.label}</Text>
              <Icon name={t.isRTL ? 'back' : 'forward'} size={16} color={t.colors.textFaint} />
            </View>
          </TouchableRow>
        </React.Fragment>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  section: { paddingTop: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.xs },
  /* ≥ 44 pt: the word alone is 19 pt tall. */
  action: { minHeight: 44, minWidth: 44, flexDirection: 'row', gap: 2, justifyContent: 'flex-end', alignItems: 'center' },
  rail: { alignItems: 'stretch', gap: space.sm },
  shortcuts: { gap: space.sm2, paddingTop: space.lg, paddingBottom: space.md },
  shortcut: { width: 112, height: 88, borderRadius: 18, padding: space.md, justifyContent: 'space-between' },
  shortcutIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  rankCard: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', marginTop: space.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 62 },
  rankNum: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  disc: { width: DISC_W, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  discCover: { width: '100%', height: DISC_COVER },
  discBadge: {
    position: 'absolute', start: space.sm, bottom: space.sm, flexDirection: 'row', alignItems: 'center', gap: space.xs,
    height: 22, paddingHorizontal: space.sm, borderRadius: 11, backgroundColor: 'rgba(0,23,47,0.62)',
  },
  discBody: { padding: space.md, gap: space.xs, minHeight: 84 },
  person: { width: PERSON_W, padding: space.md, gap: space.sm, borderWidth: StyleSheet.hairlineWidth },
  personTop: { alignItems: 'center', gap: space.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  moreRow: { flexDirection: 'row', gap: space.sm, paddingTop: space.md },
  dir: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
})
