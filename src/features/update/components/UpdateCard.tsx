/* =========================================================
   The update card (docs/update/BRIEF.md 4.2 and 4.4): the content of
   the soft sheet, of the Settings row's sheet and of the sheet that
   "Check for updates" opens. One design, three places.

     [ N ]   navy N logo, 56 pt (the app icon: it reads on light and dark)
     title   (22 pt, semibold)  ·  Version x.y.z  ·  up to 5 lines with a check mark at the START
     Required from 12 January   only when a deadline was announced; muted, not red
     slim progress bar          only while Google Play downloads
     [ Update ]                 primary, full width
     Skip this version          only for the quiet nudge (never on the soft sheet)
     Later

   The lines are PLAIN TEXT: a Text, never Markdown, HTML or a link.
   Logical start/end only; wraps and scrolls at 200% text.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import type { Decision, VersionPolicy } from '@nibras/update-core'
import { Button, Icon, Text } from '@/shared/ui'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useAndroidDownload, useStartUpdate } from '../hooks/useUpdate'
import { formatDeadline } from '../lib/deadline'
import { notesFor } from '../lib/notes'
import { useUpdateText } from '../lib/useUpdateText'

export interface UpdateCardProps {
  policy: VersionPolicy
  decision: Decision
  /** `soft`: Update and Later. `nudge`: Update, Skip this version and Later. */
  variant: 'soft' | 'nudge'
  onLater: () => void
  onSkip?: () => void
  /** Pass the sheet's `canOpenStore`: false hides Update (no Apple id yet) and says so. */
  canOpenStore: boolean
}

export function UpdateCard({ policy, decision, variant, onLater, onSkip, canOpenStore }: UpdateCardProps) {
  const t = useTheme()
  const { t: tx, lang } = useUpdateText()
  const { start, opening } = useStartUpdate()
  const download = useAndroidDownload()
  const notes = notesFor(policy, lang)
  const showUpdate = decision.canUpdate && canOpenStore

  return (
    <View style={styles.column}>
      <Image
        source={require('../../../../assets/images/icon.png')}
        style={styles.logo}
        contentFit="contain"
        accessibilityLabel={tx('update.logo')}
      />
      <Text variant="title3" serif weight="600" align="ui" accessibilityRole="header" style={styles.title}>{tx('update.title')}</Text>
      <Text variant="footnote" tone="muted" align="ui">{tx('update.version', { version: policy.latest })}</Text>

      {notes.length ? (
        <View style={styles.notes} accessibilityRole="list">
          {notes.map((line, i) => (
            <View key={i} style={styles.note}>
              <Icon name="check" size={16} color={t.colors.accent} />
              {/* selectable is false and no link detection is asked for: an address in a note stays letters. */}
              <Text variant="callout" align="ui" style={styles.noteText} selectable={false}>{line}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {decision.deadline !== null ? (
        <Text variant="footnote" tone="muted" align="ui" style={styles.deadline}>
          {tx('update.deadline', { date: formatDeadline(decision.deadline, lang) })}
        </Text>
      ) : null}

      {download.phase === 'downloading' ? (
        <View
          style={styles.progress}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={tx('update.progress')}
          accessibilityValue={{ min: 0, max: 100, now: download.percent, text: tx('update.downloading', { percent: download.percent }) }}
        >
          <View style={[styles.track, { backgroundColor: t.colors.surfaceSunken }]}>
            <View style={[styles.fill, { backgroundColor: t.colors.accent, width: `${Math.max(2, download.percent)}%` }]} />
          </View>
          <Text variant="caption" caps={false} tone="muted" align="ui">{tx('update.downloading', { percent: download.percent })}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {showUpdate ? (
          <Button
            label={opening ? tx('update.opening') : tx('update.cta')}
            onPress={() => { void start(variant === 'soft' ? 'soft' : 'nudge') }}
            variant="primary"
            size="lg"
            block
            loading={opening}
            style={styles.primary}
          />
        ) : !canOpenStore ? (
          <Text variant="callout" tone="muted" align="ui">{tx('update.storeFail')}</Text>
        ) : null}
        {variant === 'nudge' && decision.canSkip && onSkip ? (
          <Button label={tx('update.skip')} onPress={onSkip} variant="ghost" size="lg" block />
        ) : null}
        <Button label={tx('update.later')} onPress={onLater} variant="ghost" size="lg" block />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.lg },
  logo: { width: 56, height: 56, marginBottom: space.md },
  title: { fontSize: 22, marginBottom: space.xs },
  notes: { marginTop: space.md, gap: space.sm },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  noteText: { flex: 1 },
  deadline: { marginTop: space.md },
  progress: { marginTop: space.md, gap: space.xs },
  track: { height: 4, width: '100%', overflow: 'hidden' },
  fill: { height: 4 },
  actions: { marginTop: space.lg, gap: space.sm },
  primary: { minHeight: 52 },
})
