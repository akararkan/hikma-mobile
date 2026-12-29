/* /create/uploads — the full queue, including paused and failed jobs (spec §5.5), and the Wi-Fi-only switch. */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { space } from '@/shared/theme/tokens'
import { Button, EmptyState, Header, ListRow, RowGroup, Screen, Text, useAppSheet } from '@/shared/ui'
import { publishQueue, setWifiOnly, wifiOnly } from '../services/publishQueue'
import { useJobs } from '../hooks/usePublishQueue'
import { UploadDetailsSheet } from '../components/UploadDetailsSheet'
import { JobBar } from '../components/ProgressBits'
import { jobView } from '../lib/jobView.ts'
import { TERMINAL } from '../lib/jobMachine.ts'

export default function CreateUploadsScreen() {
  const { t: tr } = useTranslation()
  const jobs = useJobs()
  const sheet = useAppSheet<string>()
  const [wifi, setWifi] = React.useState(wifiOnly())
  const list = [...jobs].reverse()
  const finished = jobs.filter(j => (TERMINAL as readonly string[]).includes(j.state))

  return (
    <Screen edges={['top']}>
      <Header title={tr('uploads.title')} back actions={finished.length ? [{ icon: 'trash', label: tr('uploads.clear'), onPress: () => finished.forEach(j => publishQueue.dismiss(j.id)) }] : []} />
      <ScrollView contentContainerStyle={styles.pad}>
        <RowGroup>
          <ListRow title={tr('uploads.wifiOnly')} description={tr('uploads.wifiOnlyHint')} icon="devices" accessory={{ kind: 'switch', value: wifi, onValueChange: v => { setWifi(v); setWifiOnly(v) } }} />
        </RowGroup>
        <Text variant="footnote" tone="muted" style={styles.note}>{tr('uploads.keepOpen')}</Text>
        {list.length === 0 ? <EmptyState icon="upload" title={tr('uploads.empty')} /> : null}
        {list.map(job => {
          const v = jobView(job)
          return (
            <View key={job.id}>
              <ListRow
                title={`${tr(v.kindKey)}${job.items.length > 1 ? ` ×${job.items.length}` : ''}`}
                subtitle={`${tr(v.labelKey)}${v.determinate ? ` · ${v.pct}%` : ''}`}
                icon="upload" iconTone={v.tone === 'danger' ? 'danger' : 'accent'} accessory={{ kind: 'chevron' }} onPress={() => sheet.open(job.id)}
              />
              {v.indeterminate || v.determinate || v.frozen ? <View style={styles.bar}><JobBar pct={v.pct} indeterminate={v.indeterminate} tone={v.tone} /></View> : null}
            </View>
          )
        })}
        {jobs.some(j => j.state === 'FAILED_RETRYABLE') ? <Button label={tr('job.action.retry')} icon="refresh" variant="tinted" onPress={() => jobs.filter(j => j.state === 'FAILED_RETRYABLE').forEach(j => publishQueue.retry(j.id))} style={{ marginTop: space.md }} /> : null}
      </ScrollView>
      <UploadDetailsSheet sheet={sheet} />
    </Screen>
  )
}

const styles = StyleSheet.create({ pad: { padding: space.md, gap: space.sm }, note: { paddingHorizontal: space.xs2 }, bar: { paddingHorizontal: space.lg, paddingBottom: space.sm } })
