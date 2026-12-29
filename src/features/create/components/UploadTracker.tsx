/* =========================================================
   UploadTracker — the slim card above the feed (spec §5.5).

   Up to three jobs, then "+N more". Needs-attention jobs come
   first. Tap a row for the details sheet. It is a labeled
   region; progress is announced politely every 10 % and on
   every state change, never every percent.
   ========================================================= */
import React from 'react'
import { AccessibilityInfo, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, space } from '@/shared/theme/tokens'
import { Icon, Text, Touchable, useAppSheet } from '@/shared/ui'
import { useTracker } from '../hooks/usePublishQueue'
import { useJobActions } from '../hooks/useJobActions'
import { useJobEta } from '../hooks/useJobEta'
import { jobView } from '../lib/jobView.ts'
import { shouldAnnounce } from '../lib/progress.ts'
import type { PublishJob } from '../lib/jobTypes.ts'
import { JobBar, toneColor } from './ProgressBits'
import { UploadDetailsSheet } from './UploadDetailsSheet'

export function UploadTracker({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t: tr } = useTranslation()
  const router = useRouter()
  const { shown, extra } = useTracker(3)
  const sheet = useAppSheet<string>()

  if (!shown.length) return null
  return (
    <>
      <View
        accessible={false}
        accessibilityLabel={tr('tracker.region')}
        accessibilityRole="summary"
        accessibilityLiveRegion="polite"
        style={[styles.wrap, style]}
      >
        {shown.map(job => <TrackerRow key={job.id} job={job} onOpen={() => sheet.open(job.id)} />)}
        {extra > 0 ? (
          <Touchable onPress={() => router.push('/create/uploads' as never)} feedback="tint" accessibilityRole="button" style={styles.more}>
            <Text variant="footnote" tone="accent">{tr('tracker.more', { count: extra })}</Text>
          </Touchable>
        ) : null}
      </View>
      <UploadDetailsSheet sheet={sheet} />
    </>
  )
}

function TrackerRow({ job, onOpen }: { job: PublishJob; onOpen: () => void }) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const view = jobView(job)
  const actions = useJobActions(job).slice(0, 2)
  const eta = useJobEta(job)

  /* Polite announcements: on a state change and every 10 %. */
  const prev = React.useRef({ pct: view.pct, state: job.state })
  React.useEffect(() => {
    const next = { pct: view.pct, state: job.state }
    if (shouldAnnounce(prev.current, next)) {
      AccessibilityInfo.announceForAccessibility(tr('tracker.announce', { label: tr(view.labelKey), pct: view.pct }))
    }
    prev.current = next
  }, [view.pct, view.labelKey, job.state, tr])

  const count = job.items.length
  const label = `${tr(view.kindKey)}${count > 1 ? ` ×${count}` : ''}`
  const tone = toneColor(c, view.tone)

  return (
    <View style={[styles.card, setback(t.shape.card), { backgroundColor: c.surfaceRaised, borderColor: c.border }]}>
      <Touchable
        onPress={onOpen} feedback="tint" noAutoHitSlop style={styles.main}
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${tr(view.labelKey)}${view.determinate ? `. ${view.pct}%` : ''}`}
        accessibilityHint={tr('tracker.details')}
      >
        <View style={[styles.thumb, { backgroundColor: c.surfaceSunken }]}>
          {job.thumbUri ? <Image source={{ uri: job.thumbUri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="upload" size={20} color={c.textMuted} />}
        </View>
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text variant="subhead" numberOfLines={1} style={styles.flex}>{label}</Text>
            {view.determinate ? <Text variant="footnote" tone="muted">{view.pct}%</Text> : null}
          </View>
          <Text variant="footnote" numberOfLines={1} style={{ color: tone }}>
            {tr(view.labelKey)}{eta ? ` · ${tr(eta.unit === 'seconds' ? 'job.eta.seconds' : 'job.eta.minutes', { count: eta.value })}` : ''}
          </Text>
          {view.indeterminate || view.determinate || view.frozen ? (
            <JobBar pct={view.pct} indeterminate={view.indeterminate} tone={view.tone} style={styles.bar} />
          ) : null}
        </View>
      </Touchable>
      <View style={styles.actions}>
        {actions.map(a => (
          <Touchable key={a.action} onPress={a.onPress} feedback="tint" haptic="light" accessibilityRole="button" accessibilityLabel={a.label} style={styles.action}>
            <Icon name={a.icon} size={20} color={a.tone === 'danger' ? c.textMuted : c.accent} />
          </Touchable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs2 },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm },
  thumb: { width: 44, height: 44, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 2, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs2 },
  flex: { flex: 1, minWidth: 0 },
  bar: { marginTop: 4 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
})
