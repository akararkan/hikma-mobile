/* A ghost tile for a post / reel that is still uploading, with its progress ring (spec §5.5, "Own profile grid").
   Rendered above the profile tabs, only for the owner, only while a POST or REEL job is going. */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Icon, Text } from '@/shared/ui'
import { useJobs } from '../hooks/usePublishQueue'
import { ACTIVE } from '../lib/jobMachine.ts'
import { jobView } from '../lib/jobView.ts'
import { ProgressRing, toneColor } from './ProgressBits'

export function OwnUploadGhost() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const jobs = useJobs().filter(j => (j.kind === 'POST' || j.kind === 'REEL') && (ACTIVE as readonly string[]).includes(j.state))
  if (!jobs.length) return null
  return (
    <View style={styles.row} accessibilityRole="summary" accessibilityLabel={tr('tracker.region')}>
      {jobs.slice(0, 3).map(job => {
        const v = jobView(job)
        return (
          <View key={job.id} style={[styles.tile, { backgroundColor: c.surfaceSunken, borderColor: c.border }]}
            accessible accessibilityLabel={`${tr(v.kindKey)}. ${tr(v.labelKey)}${v.determinate ? `. ${v.pct}%` : ''}`}>
            {job.thumbUri ? <Image source={{ uri: job.thumbUri }} style={[StyleSheet.absoluteFill, { opacity: 0.45 }]} contentFit="cover" /> : null}
            <ProgressRing size={40} stroke={3} pct={v.determinate ? v.pct : null} tone={v.tone}>
              <Icon name="upload" size={16} color={toneColor(c, v.tone)} />
            </ProgressRing>
            <Text variant="micro" style={styles.label} numberOfLines={1}>{tr(v.labelKey)}</Text>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingTop: space.sm },
  tile: { width: 84, height: 112, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 6 },
  label: { position: 'absolute', bottom: 6, start: 4, end: 4, textAlign: 'center' },
})
