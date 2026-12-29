/* Per-item progress, sizes, current phase, Retry / Cancel (spec §5.5). One AppSheet at `half`, expandable. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { AppSheet, Button, Icon, Text } from '@/shared/ui'
import { useJob } from '../hooks/usePublishQueue'
import { useJobActions } from '../hooks/useJobActions'
import { useJobEta } from '../hooks/useJobEta'
import { formatBytes, jobView } from '../lib/jobView.ts'
import type { PublishJob } from '../lib/jobTypes.ts'
import { JobBar } from './ProgressBits'

interface SheetHandle { visible: boolean; payload: string | null; sheetProps: { visible: boolean; onClose: () => void; onResult: (r: unknown) => void } }

export function UploadDetailsSheet({ sheet }: { sheet: SheetHandle }) {
  const { t: tr } = useTranslation()
  const job = useJob(sheet.payload)
  return (
    <AppSheet {...sheet.sheetProps} title={tr('tracker.details')} detents={['half', 'full']} initialDetent="half" modal>
      {job ? <Body job={job} onDone={sheet.sheetProps.onClose} /> : null}
    </AppSheet>
  )
}

function Body({ job, onDone }: { job: PublishJob; onDone: () => void }) {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const view = jobView(job)
  const actions = useJobActions(job)
  const eta = useJobEta(job)
  const total = job.items.reduce((n, i) => n + i.bytesTotal, 0)
  const confirmed = job.items.reduce((n, i) => n + i.bytesConfirmed, 0)

  return (
    <View style={styles.pad}>
      <View style={styles.head}>
        <Text variant="headline" style={styles.flex}>{tr(view.kindKey)}</Text>
        {view.determinate ? <Text variant="headline">{view.pct}%</Text> : null}
      </View>
      <Text variant="subhead" tone="secondary">
        {tr(view.labelKey)}{eta ? ` · ${tr(eta.unit === 'seconds' ? 'job.eta.seconds' : 'job.eta.minutes', { count: eta.value })}` : ''}
      </Text>
      {view.indeterminate || view.determinate || view.frozen ? <JobBar pct={view.pct} indeterminate={view.indeterminate} tone={view.tone} height={6} style={styles.bar} /> : null}
      {total > 0 && job.state === 'UPLOADING' ? <Text variant="footnote" tone="muted">{formatBytes(confirmed)} / {formatBytes(total)}</Text> : null}
      {view.failKey ? <Text variant="callout" style={{ color: c.danger, marginTop: space.sm }}>{tr(view.failKey)}</Text> : null}
      {job.state === 'MODERATION_PENDING' ? <Text variant="callout" tone="secondary" style={{ marginTop: space.sm }}>{tr('job.reviewHint')}</Text> : null}
      {view.keepOpen ? <Text variant="footnote" tone="muted" style={{ marginTop: space.sm }}>{tr('job.keepOpen')}</Text> : null}

      {job.items.length ? (
        <View style={styles.items}>
          {job.items.map(it => (
            <View key={it.id} style={styles.item}>
              <Icon name={it.mediaKind === 'VIDEO' ? 'video' : 'image'} size={18} color={c.textMuted} />
              <View style={styles.flex}>
                <JobBar pct={it.bytesTotal > 0 ? (it.bytesConfirmed / it.bytesTotal) * 100 : 0} tone={it.state === 'FAILED' ? 'danger' : 'accent'} height={3} />
              </View>
              <Text variant="footnote" tone="muted">{formatBytes(it.bytesTotal)}</Text>
              {it.state === 'DONE' ? <Icon name="check" size={16} color={c.success} label={tr('job.published')} /> : null}
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.buttons}>
        {actions.map(a => (
          <Button key={a.action} label={a.label} icon={a.icon} variant={a.tone === 'danger' ? 'ghost' : 'tinted'} size="sm" onPress={() => { a.onPress(); if (a.action === 'cancel' || a.action === 'delete' || a.action === 'fix' || a.action === 'view') onDone() }} />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { padding: space.md, gap: space.xs2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1, minWidth: 0 },
  bar: { marginVertical: space.xs2 },
  items: { gap: space.sm, marginTop: space.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
})
