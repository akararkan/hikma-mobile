/* =========================================================
   CreateHubSheet — the one chooser (spec §3.2).

   An AppSheet at `fit`. At most four rows: Post, Reel, Story,
   and "Resume draft" only when a draft exists. Each row has an
   icon, a title and one line of help. The hub remembers
   nothing; it only chooses.

   Question and Research — which this app also creates — are
   not hub rows (the brief caps the hub at four): they sit as
   two quiet links under the rows so nothing that worked before
   is lost.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { AppSheet, Button, Icon, Text, Touchable, type IconName } from '@/shared/ui'
import { hubStore } from '../services/hubStore'
import { flow } from '../services/flow'
import { analytics } from '../services/analytics'
import { useAccountId } from '../hooks/usePublishQueue'
import { useDrafts } from '../hooks/useFlow'
import { useStore } from '../hooks/useStore'
import { routeFor } from '../lib/steps.ts'
import type { DraftKind } from '../lib/drafts.ts'

interface Row { key: 'post' | 'reel' | 'story' | 'draft'; icon: IconName; title: string; hint: string }

export function CreateHubHost() {
  const open = useStore(hubStore.subscribe, hubStore.isOpen)
  return <CreateHubSheet visible={open} onClose={hubStore.close} />
}

export function CreateHubSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const accountId = useAccountId()
  const drafts = useDrafts()
  const [conflict, setConflict] = React.useState<DraftKind | null>(null)
  const [pending, setPending] = React.useState<'post' | 'reel' | 'story' | null>(null)

  React.useEffect(() => { if (visible) analytics.hubOpened() }, [visible])

  const rows: Row[] = [
    { key: 'post', icon: 'edit', title: tr('create.post'), hint: tr('create.postHint') },
    { key: 'reel', icon: 'reels', title: tr('create.reel'), hint: tr('create.reelHint') },
    { key: 'story', icon: 'camera', title: tr('create.story'), hint: tr('create.storyHint') },
    ...(drafts.length ? [{ key: 'draft' as const, icon: 'history' as IconName, title: tr('create.resumeDraft'), hint: tr('create.resumeDraftHint') }] : []),
  ]

  const go = (href: string) => {
    onClose()
    /* Let the sheet finish leaving before the push — a navigation mid-dismiss strands the scrim on Android. */
    setTimeout(() => router.push(href as never), 110)
  }

  const choose = (key: Row['key']) => {
    if (key === 'draft') return go('/create/drafts')
    const kind = key.toUpperCase() as DraftKind
    const active = flow.active()
    if (active && active !== kind) { setPending(key); setConflict(active); return }
    go(routeFor(kind, kind === 'POST' ? 'pick' : kind === 'REEL' ? 'record' : 'camera'))
  }

  const resolve = (how: 'save' | 'discard') => {
    if (how === 'save') flow.saveAndClose(); else flow.discard()
    const key = pending
    setConflict(null); setPending(null)
    if (key) choose(key)
  }

  return (
    <>
      <AppSheet visible={visible} onClose={onClose} title={tr('create.title')} detents={['fit']} modal>
        <View style={{ paddingVertical: space.xs }}>
          {rows.map(r => (
            <Touchable key={r.key} onPress={() => choose(r.key)} feedback="tint" haptic="light" noAutoHitSlop style={styles.row}
              accessibilityRole="button" accessibilityLabel={`${r.title}. ${r.hint}`}>
              <View style={[styles.glyph, setback(t.shape.chip), { backgroundColor: c.accentSoft }]}>
                <Icon name={r.icon} size={21} color={c.accentText} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong" align="ui">{r.title}</Text>
                <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xxs }}>{r.hint}</Text>
              </View>
              <Icon name={t.isRTL ? 'back' : 'forward'} size={16} color={c.textFaint} />
            </Touchable>
          ))}
        </View>
        <View style={[styles.more, { borderTopColor: c.separator }]}>
          <Text variant="caption" tone="muted">{tr('create.moreWays')}</Text>
          <View style={styles.moreRow}>
            <Button label={tr('create.question')} icon="qna" variant="ghost" size="sm" onPress={() => go('/qna/ask')} />
            <Button label={tr('create.research')} icon="research" variant="ghost" size="sm" onPress={() => go('/research/compose')} />
          </View>
        </View>
      </AppSheet>

      <AppSheet visible={!!conflict} onClose={() => { setConflict(null); setPending(null) }} title={tr('create.leaveTitle')} detents={['fit']} modal>
        <View style={styles.pad}>
          <Text variant="body" tone="secondary">{tr('create.another')}</Text>
          <View style={styles.buttons}>
            <Button label={tr('create.saveDraft')} variant="primary" block onPress={() => resolve('save')} />
            <Button label={tr('create.discard')} variant="danger" block onPress={() => resolve('discard')} />
            <Button label={tr('create.keepEditing')} variant="ghost" block onPress={() => { setConflict(null); setPending(null) }} />
          </View>
        </View>
      </AppSheet>
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md2, paddingHorizontal: space.xl, paddingVertical: space.md2, minHeight: 56 },
  glyph: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  flex: { flex: 1, minWidth: 0 },
  more: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.xl, paddingVertical: space.sm, gap: space.xs2 },
  moreRow: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  pad: { padding: space.lg, gap: space.md },
  buttons: { gap: space.sm },
})
