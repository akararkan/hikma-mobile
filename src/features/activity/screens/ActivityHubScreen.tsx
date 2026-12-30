/* =========================================================
   Your activity: the hub (brief §3, §5).

   A calm index of what the user did, by kind, with counts. One tap
   opens one list. The controls (pause, auto-delete, download) sit
   at the bottom, beside the list they act on, and the "only you can
   see this" note sits at the top.

   Cold open: the cached summary shows at once and is refreshed
   behind it (stale-while-revalidate). Pull to refresh reloads the
   counts. A count shows a skeleton pill until it is known.
   ========================================================= */
import React from 'react'
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { api, isNetworkError } from '@/shared/api'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import {
  AppSheet, Button, GroupLabel, Header, Icon, ListRow, RowGroup, Screen, Skeleton, Text, Touchable, toast,
  type IconName,
} from '@/shared/ui'
import { useScreenInsets } from '@/shared/ui'
import { countLabel } from '../lib/format'
import { useActivityText } from '../lib/useActivityText'
import { useManageText } from '../lib/useManageText'
import { featureMissing } from '@/features/posts/lib/deleted'
import { usePostText } from '@/features/posts/hooks/usePostText'
import type { ActivityKey } from '../lib/strings'
import { activityV2, type ActivityCategory, type ActivitySummary } from '../services/v2'
import { readCachedSummary, removalQueue, writeCachedSummary } from '../hooks/useActivityList'

const AUTO_DELETE: readonly (number | null)[] = [null, 30, 90, 180, 365]
const autoKey = (d: number | null): ActivityKey => (d == null ? 'activity.autoDelete.off' : (`activity.autoDelete.${d}` as ActivityKey))
/** Counts older than this are refreshed quietly when the hub comes back into view. */
const STALE_MS = 60_000

interface CatRow { key: ActivityCategory | 'saves'; icon: IconName; label: ActivityKey; route: string; noCount?: boolean }
const GROUPS: { label: ActivityKey; rows: CatRow[] }[] = [
  { label: 'activity.group.watched', rows: [
    { key: 'reels', icon: 'reels', label: 'activity.cat.reels', route: '/activity/reels' },
    { key: 'posts', icon: 'eye', label: 'activity.cat.posts', route: '/activity/posts' },
  ] },
  { label: 'activity.group.interactions', rows: [
    { key: 'likes', icon: 'heart', label: 'activity.cat.likes', route: '/activity/likes' },
    { key: 'comments', icon: 'comment', label: 'activity.cat.comments', route: '/activity/comments' },
    /* Decision 2: Saved already has its own page; the hub links to it instead of building a second one. */
    { key: 'saves', icon: 'bookmark', label: 'activity.cat.saves', route: '/saved' },
  ] },
  { label: 'activity.group.searches', rows: [
    /* Search keeps its own server history (/api/v1/search/history) and screen; the activity log stopped receiving
       searches, so a second list here would stay empty. Same rule as Saved: link, don't build twice. */
    { key: 'searches', icon: 'search', label: 'activity.cat.searches', route: '/search/history', noCount: true },
  ] },
]

export default function ActivityHubScreen() {
  const t = useTheme()
  const c = t.colors
  const router = useRouter()
  const insets = useScreenInsets()
  const { t: tr } = useActivityText()
  const { t: mtx } = useManageText()
  const { t: pt } = usePostText()

  const [summary, setSummary] = React.useState<ActivitySummary | null>(() => readCachedSummary())
  const [refreshing, setRefreshing] = React.useState(false)
  const [loadError, setLoadError] = React.useState<unknown>(null)
  const [saving, setSaving] = React.useState(false)
  const [privacyOpen, setPrivacyOpen] = React.useState(false)
  const [autoOpen, setAutoOpen] = React.useState(false)
  const loadedAt = React.useRef(0)
  /* Recently deleted: the row hides itself when the server has no such list (older backend). One tiny probe. */
  const [deletedOk, setDeletedOk] = React.useState(true)
  React.useEffect(() => {
    let live = true
    api.posts.deleted.list({ limit: 1 }).catch((e: unknown) => { if (live && featureMissing(e)) setDeletedOk(false) })
    return () => { live = false }
  }, [])

  const load = React.useCallback(async (quiet: boolean) => {
    if (!quiet) setRefreshing(true)
    try {
      const s = await activityV2.summary()
      loadedAt.current = Date.now()
      setSummary(s)
      setLoadError(null)
      writeCachedSummary(s)
    } catch (e) {
      setLoadError(e)
    } finally {
      if (!quiet) setRefreshing(false)
    }
  }, [])

  /* First open and every return: refresh only when the counts are older than a minute (brief §8). A removal
     that was waiting is sent first, so the counts it changes are right. */
  useFocusEffect(React.useCallback(() => {
    void removalQueue().resume()
    if (Date.now() - loadedAt.current > STALE_MS) void load(true)
    return () => { void removalQueue().flush() }
  }, [load]))

  const save = async (next: { historyPaused?: boolean; autoDeleteDays?: number | null }) => {
    if (!summary) return
    const before = summary
    const want = { historyPaused: next.historyPaused ?? summary.historyPaused, autoDeleteDays: next.autoDeleteDays !== undefined ? next.autoDeleteDays : summary.autoDeleteDays }
    setSummary({ ...summary, ...want })              // the switch moves at once; a failure moves it back
    setSaving(true)
    try {
      const s = await activityV2.saveSettings(want)
      const merged = { ...before, ...s }
      setSummary(merged)
      writeCachedSummary(merged)
    } catch {
      setSummary(before)
      toast.error(tr('activity.settingsFailed'))
    } finally {
      setSaving(false)
    }
  }

  const count = (key: CatRow['key']) => {
    const n = summary?.counts?.[key]
    if (n == null) {
      return summary
        ? { kind: 'chevron' as const }
        : { kind: 'custom' as const, node: <Skeleton width={36} height={14} radius={7} /> }
    }
    return { kind: 'value' as const, text: countLabel(n, summary?.countCap), chevron: true }
  }

  return (
    <Screen background="sunken">
      <Header back title={tr('activity.title')} border={false} />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(false)} tintColor={c.accent} colors={[c.accent]} />}
      >
        {/* Privacy note: one quiet line with a lock; tapping it explains who can see this page. */}
        <Touchable
          onPress={() => setPrivacyOpen(true)}
          feedback="dim"
          accessibilityRole="button"
          accessibilityLabel={tr('activity.privacyNote')}
          style={[styles.privacy, { paddingHorizontal: t.layout.screenPadding }]}
        >
          <Icon name="lock" size={14} color={c.textMuted} />
          <Text variant="footnote" tone="muted" align="ui">{tr('activity.privacyNote')}</Text>
          <Icon name="info" size={14} color={c.textFaint} />
        </Touchable>

        {summary?.historyPaused ? (
          <View style={[styles.banner, { marginHorizontal: t.layout.screenPadding, backgroundColor: c.accentSofter, borderColor: c.accentSoft }]}>
            <Icon name="pause" size={18} color={c.accentText} />
            <Text variant="callout" style={styles.bannerText} align="ui">{tr('activity.pausedBanner')}</Text>
            <Button label={tr('activity.turnOn')} size="sm" variant="tinted" loading={saving} onPress={() => void save({ historyPaused: false })} />
          </View>
        ) : null}

        {loadError && !summary ? (
          <View style={[styles.banner, { marginHorizontal: t.layout.screenPadding, backgroundColor: c.surface, borderColor: c.border }]}>
            <Icon name={isNetworkError(loadError) ? 'offline' : 'warning'} size={18} color={c.textSecondary} />
            <Text variant="callout" tone="secondary" style={styles.bannerText} align="ui">
              {isNetworkError(loadError) ? tr('activity.offline') : tr('activity.errorTitle')}
            </Text>
            <Button label={tr('activity.retry')} size="sm" variant="tinted" onPress={() => void load(false)} />
          </View>
        ) : null}

        {/* The top group: the page where posts, comments and likes are seen and managed (docs/activity-manage, D12). */}
        <RowGroup>
          <ListRow
            icon="edit"
            iconTone="accent"
            title={mtx('manage.hubRow')}
            subtitle={mtx('manage.hubRowHint')}
            minHeight={64}
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/activity/manage' as never)}
          />
        </RowGroup>

        {GROUPS.map(g => (
          <View key={g.label}>
            <GroupLabel>{tr(g.label)}</GroupLabel>
            <RowGroup>
              {g.rows.map(r => (
                <ListRow
                  key={r.key}
                  icon={r.icon}
                  iconTone="accent"
                  title={tr(r.label)}
                  accessory={r.noCount ? { kind: 'chevron' } : count(r.key)}
                  minHeight={56}
                  onPress={() => router.push(r.route as never)}
                />
              ))}
            </RowGroup>
          </View>
        ))}

        <GroupLabel>{tr('activity.group.manage')}</GroupLabel>
        <RowGroup>
          {deletedOk ? (
            <ListRow
              icon="trash"
              iconTone="neutral"
              title={pt('post.recentlyDeleted')}
              subtitle={pt('post.deletedHint')}
              minHeight={56}
              accessory={{ kind: 'chevron' }}
              onPress={() => router.push('/activity/deleted' as never)}
            />
          ) : null}
          <ListRow
            icon="pause"
            iconTone="neutral"
            title={tr('activity.pause')}
            subtitle={tr('activity.pauseHint')}
            minHeight={56}
            accessory={{ kind: 'switch', value: !!summary?.historyPaused, disabled: !summary || saving, onValueChange: v => void save({ historyPaused: v }) }}
          />
          <ListRow
            icon="history"
            iconTone="neutral"
            title={tr('activity.autoDelete')}
            minHeight={56}
            disabled={!summary}
            accessory={{ kind: 'value', text: tr(autoKey(summary?.autoDeleteDays ?? null)), chevron: true }}
            onPress={() => setAutoOpen(true)}
          />
          <ListRow
            icon="download"
            iconTone="neutral"
            title={tr('activity.export')}
            subtitle={tr('activity.exportHint')}
            minHeight={56}
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/settings/data' as never)}
          />
          <ListRow
            icon="list"
            iconTone="neutral"
            title={tr('activity.fullLog')}
            subtitle={tr('activity.fullLogHint')}
            minHeight={56}
            accessory={{ kind: 'chevron' }}
            onPress={() => router.push('/activity/log' as never)}
          />
        </RowGroup>
      </ScrollView>

      <AppSheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title={tr('activity.privacyTitle')}>
        <View style={{ paddingHorizontal: t.layout.screenPadding, paddingBottom: space.xl, gap: space.md }}>
          <Text variant="body" align="ui">{tr('activity.privacyBody')}</Text>
          <Text variant="callout" tone="secondary" align="ui">{tr('activity.privacyFeed')}</Text>
        </View>
      </AppSheet>

      <AppSheet visible={autoOpen} onClose={() => setAutoOpen(false)} title={tr('activity.autoDelete')}>
        <View style={{ paddingBottom: space.xl }}>
          <Text variant="callout" tone="secondary" align="ui" style={{ paddingHorizontal: t.layout.screenPadding, paddingBottom: space.md }}>
            {tr('activity.autoDeleteRule')}
          </Text>
          <RowGroup>
            {AUTO_DELETE.map(d => (
              <ListRow
                key={String(d)}
                title={tr(autoKey(d))}
                minHeight={52}
                accessory={{ kind: 'radio', checked: (summary?.autoDeleteDays ?? null) === d }}
                onPress={() => { setAutoOpen(false); if ((summary?.autoDeleteDays ?? null) !== d) void save({ autoDeleteDays: d }) }}
              />
            ))}
          </RowGroup>
        </View>
      </AppSheet>
    </Screen>
  )
}

const styles = StyleSheet.create({
  privacy: { flexDirection: 'row', alignItems: 'center', gap: space.xs2, paddingTop: space.xs, paddingBottom: space.sm, minHeight: 44 },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, marginTop: space.sm,
    borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
  },
  bannerText: { flex: 1 },
})
