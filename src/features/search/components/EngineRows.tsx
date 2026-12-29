/* =========================================================
   Rows of the v2 results list: content, person, tag, tag card,
   related chips and the support card. All render from the
   response ALONE — no per-row fetch (twenty rows that each
   hydrate themselves are how a search screen gets slower than
   the search).

   React.memo'd and handed identity-stable callbacks: these are
   recycled FlashList cells.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Avatar, Button, Chip, ChipRail, Icon, NumericText, Text, Touchable, TouchableRow } from '@/shared/ui'
import { RemoteImage } from '@/shared/ui/RemoteImage'
import * as Linking from '@/shared/device/linking'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { FollowButton } from '@/features/search/components/FollowButton'
import { SearchHighlightText } from '@/features/search/components/SearchHighlightText'
import { rangesFor } from '../lib/highlight'
import { MATCHED_ON_KEY, SUPPORT_CARD_TEXT } from '../lib/strings'
import { useSearchText } from '../hooks/useSearchText'
import type { EngineContentItem, EnginePerson, TagCard, TagRef } from '../types/engine'

const fmtDuration = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`)

/** Where a content hit opens: reels in the reel viewer, everything else on the post screen. */
export const contentPath = (i: Pick<EngineContentItem, 'contentType' | 'id'>) =>
  i.contentType === 'REEL' ? `/reels/${i.id}` : `/posts/${i.id}`

/* ---------------------------------------------------------
   Content (post / reel)
   --------------------------------------------------------- */

export interface ContentRowProps {
  item: EngineContentItem
  position: number
  onOpen: (item: EngineContentItem, position: number) => void
  onTag: (key: string) => void
  /** Long-press: the app's post menu (Edit and Delete for the owner). */
  onMenu?: (item: EngineContentItem) => void
}

export const EngineContentRow = React.memo(function EngineContentRow({ item, position, onOpen, onTag, onMenu }: ContentRowProps) {
  const t = useTheme()
  const c = t.colors
  const { s } = useSearchText()
  const reel = item.contentType === 'REEL'
  const w = 64
  const h = reel ? 86 : 64
  const handle = item.author?.handle ? `@${item.author.handle}` : ''
  /* The most specific layer that matched; caption is the default, so it is
     only worth naming when it is NOT the only one. */
  const layer = item.matchedOn.find(m => m !== 'caption') ?? item.matchedOn[0]
  const layerKey = layer ? MATCHED_ON_KEY[layer] : undefined
  const social = item.social?.label === 'FRIEND_LIKED'

  const label = [
    reel ? 'Reel' : 'Post', handle, item.caption.slice(0, 80),
  ].filter(Boolean).join(', ')

  return (
    <View>
      <TouchableRow onPress={() => onOpen(item, position)} onLongPress={onMenu ? () => onMenu(item) : undefined} accessibilityLabel={label}>
        <View style={[styles.row, { paddingHorizontal: t.layout.screenPadding }]}>
          <View style={[styles.thumb, { width: w, height: h, ...setback(t.shape.chip), backgroundColor: c.surfaceSunken }]}>
            <RemoteImage
              source={item.thumbnailUrl}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              fallback="glyph"
              fallbackIcon={reel ? 'play' : 'file'}
              recyclingKey={item.id}
            />
            {reel ? (
              <View style={[styles.durationPill, { backgroundColor: c.overlayChip }]}>
                <Icon name="play" size={10} color={c.overlayText} filled />
                {item.durationSec != null ? <NumericText variant="micro" color={c.overlayText}>{fmtDuration(item.durationSec)}</NumericText> : null}
              </View>
            ) : null}
          </View>

          <View style={styles.body}>
            <View style={styles.metaLine}>
              {item.author ? <Avatar size={20} name={item.author.displayName} seed={item.author.id} uri={item.author.avatarUrl} /> : null}
              <Text variant="footnote" tone="muted" numberOfLines={1} style={styles.flex}>
                {[item.author?.displayName, handle].filter(Boolean).join(' · ')}
              </Text>
            </View>

            {item.caption ? (
              <SearchHighlightText text={item.caption} ranges={rangesFor(item.highlights, 'caption')} variant="subhead" numberOfLines={3} />
            ) : null}

            {item.tags.length ? (
              <View style={styles.tagRow}>
                {item.tags.slice(0, 3).map(tag => (
                  <Touchable
                    key={tag}
                    onPress={() => onTag(tag)}
                    feedback="dim"
                    accessibilityRole="link"
                    accessibilityLabel={`Tag ${tag}`}
                  >
                    <Text variant="footnote" tone="accent">#{tag}</Text>
                  </Touchable>
                ))}
              </View>
            ) : null}

            {layerKey || social ? (
              <View style={styles.metaLine}>
                {layerKey ? <Text variant="caption" tone="faint" caps={false}>{s(layerKey)}</Text> : null}
                {social ? <Text variant="caption" tone="accent" caps={false}>{s('search.friend_liked')}</Text> : null}
              </View>
            ) : null}
          </View>
        </View>
      </TouchableRow>
    </View>
  )
})

/* ---------------------------------------------------------
   Person
   --------------------------------------------------------- */

export const EnginePersonRow = React.memo(function EnginePersonRow({ person, onOpen }: { person: EnginePerson; onOpen: (p: EnginePerson) => void }) {
  const t = useTheme()
  return (
    <TouchableRow onPress={() => onOpen(person)} accessibilityLabel={`${person.displayName}, @${person.handle}`}>
      <View style={[styles.row, styles.center, { paddingHorizontal: t.layout.screenPadding }]}>
        <Avatar size={44} name={person.displayName} seed={person.id} uri={person.avatarUrl} />
        <View style={styles.body}>
          <View style={styles.metaLine}>
            <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>{person.displayName}</Text>
            {person.verified ? <Icon name="verified" size={14} color={t.colors.accentInk} filled /> : null}
          </View>
          <Text variant="footnote" tone="muted" numberOfLines={1}>@{person.handle}</Text>
        </View>
        <FollowButton userId={person.id} name={person.displayName} />
      </View>
    </TouchableRow>
  )
})

/* ---------------------------------------------------------
   Tag row + tag card
   --------------------------------------------------------- */

export const EngineTagRow = React.memo(function EngineTagRow({ tag, onOpen }: { tag: TagRef; onOpen: (key: string) => void }) {
  const t = useTheme()
  const { sc } = useSearchText()
  return (
    <TouchableRow onPress={() => onOpen(tag.key)} accessibilityLabel={`Tag ${tag.key}, ${sc('tag.page.posts', tag.postCount)}`}>
      <View style={[styles.row, styles.center, { paddingHorizontal: t.layout.screenPadding }]}>
        <View style={[styles.disc, { backgroundColor: t.colors.accentSoft }]}><Icon name="hash" size={18} color={t.colors.accentInk} /></View>
        <View style={styles.body}>
          <Text variant="bodyStrong" numberOfLines={1}>{tag.displayName}</Text>
          <Text variant="footnote" tone="muted">{sc('tag.page.posts', tag.postCount)}</Text>
        </View>
        <StatusHint status={tag.status} />
      </View>
    </TouchableRow>
  )
})

export function StatusHint({ status }: { status: string }) {
  const { s } = useSearchText()
  if (status === 'RESTRICTED') return <Text variant="caption" tone="muted" caps={false}>{s('tag.status.restricted')}</Text>
  if (status === 'PENDING_REVIEW') return <Text variant="caption" tone="muted" caps={false}>{s('tag.status.pending')}</Text>
  return null
}

export const EngineTagCard = React.memo(function EngineTagCard({ tag, onOpen }: { tag: TagCard; onOpen: (key: string) => void }) {
  const t = useTheme()
  const { s, sc, lang } = useSearchText()
  const desc = tag.description?.[lang] ?? tag.description?.en ?? ''
  return (
    <View style={{ paddingHorizontal: t.layout.screenPadding, paddingVertical: space.md }}>
      <TouchableRow onPress={() => onOpen(tag.key)} accessibilityLabel={`Tag ${tag.key}`}>
        <View style={[styles.tagCard, { backgroundColor: t.colors.accentSoft, ...setback(t.shape.card) }]}>
          <View style={[styles.disc, { backgroundColor: t.colors.surface }]}><Icon name="hash" size={20} color={t.colors.accentInk} /></View>
          <View style={styles.body}>
            <Text variant="headline" numberOfLines={1}>{tag.displayName}</Text>
            <Text variant="footnote" tone="muted">
              {sc('tag.page.posts', tag.postCount)}{tag.trending ? ` · ${s('search.trending')}` : ''}
            </Text>
            {desc ? <Text variant="footnote" numberOfLines={2}>{desc}</Text> : null}
          </View>
          <Icon name="forward" size={16} color={t.colors.textMuted} />
        </View>
      </TouchableRow>
    </View>
  )
})

/* ---------------------------------------------------------
   Related searches / tags, support card
   --------------------------------------------------------- */

export function RelatedChips({ tags, searches, onTag, onSearch }: {
  tags: TagRef[]; searches: string[]; onTag: (key: string) => void; onSearch: (q: string) => void
}) {
  const t = useTheme()
  const { s } = useSearchText()
  if (!tags.length && !searches.length) return null
  return (
    <View style={{ paddingVertical: space.md, gap: space.sm }}>
      {searches.length ? (
        <>
          <Text variant="caption" tone="muted" caps={false} style={{ paddingHorizontal: t.layout.screenPadding }}>{s('search.related')}</Text>
          <ChipRail>{searches.slice(0, 8).map(q => <Chip key={q} label={q} icon="search" onPress={() => onSearch(q)} />)}</ChipRail>
        </>
      ) : null}
      {tags.length ? (
        <ChipRail>{tags.slice(0, 10).map(x => <Chip key={x.key} label={x.displayName} icon="hash" onPress={() => onTag(x.key)} />)}</ChipRail>
      ) : null}
    </View>
  )
}

/** The support card for sensitive queries. The WORDING is an owner decision
 *  prepared with qualified advice (spec §6/§16): until it is written into
 *  SUPPORT_CARD_TEXT the card renders nothing rather than inventing words
 *  for a sensitive moment. */
export function SupportCard({ card }: { card: { messageKey: string; title?: string | null; body?: string | null; linkUrl?: string | null; linkLabel?: string | null } }) {
  const t = useTheme()
  const { lang } = useSearchText()
  /* The server's wording (written by the owner in the admin panel) wins; the bundled table is the fallback. */
  const row = SUPPORT_CARD_TEXT[card.messageKey]
  const bundled = row ? (row as Record<string, string | undefined>)[lang] ?? row.en : null
  const title = card.title || null
  const text = card.body || bundled
  if (!title && !text) return null
  return (
    <View
      accessible
      accessibilityRole="summary"
      style={[styles.support, { marginHorizontal: t.layout.screenPadding, backgroundColor: t.colors.accentSoft, ...setback(t.shape.card) }]}
    >
      <Icon name="info" size={18} color={t.colors.accentInk} />
      <View style={styles.body}>
        {title ? <Text variant="subhead" weight="700" align="auto">{title}</Text> : null}
        {text ? <Text variant="subhead" align="auto">{text}</Text> : null}
        {card.linkUrl ? (
          <Button
            label={card.linkLabel || 'Get support'}
            variant="secondary"
            size="sm"
            onPress={() => { void Linking.openURL(String(card.linkUrl)) }}
          />
        ) : null}
      </View>
    </View>
  )
}

/** A compact action row used by empty states. */
export function InlineAction({ label, onPress }: { label: string; onPress: () => void }) {
  return <Button label={label} variant="secondary" size="sm" onPress={onPress} />
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.md, paddingVertical: space.md },
  center: { alignItems: 'center' },
  body: { flex: 1, gap: space.xs2 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  thumb: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  durationPill: { position: 'absolute', bottom: 4, start: 4, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 8 },
  disc: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tagCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  support: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.lg, marginTop: space.md },
})
