/* /create/post/details — caption, tags, audience, settings, Share (spec §3.6).
   Share enqueues the upload and returns at once; the feed tracker carries the progress. */
import React from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { ListRow, RowGroup, SegmentedControl, Text, fireHaptic, toast } from '@/shared/ui'
import { TagAssistBar } from '@/features/search/components'
import { useModeratedSubmit } from '@/features/textmod'
import { flow } from '../services/flow'
import { useFlow } from '../hooks/useFlow'
import { CAPTION_LIMIT, ratioLabel } from '../lib/steps.ts'
import { StepFrame } from '../components/StepFrame'

type Audience = 'PUBLIC' | 'FOLLOWERS' | 'ONLY_ME'

export default function CreatePostDetailsScreen() {
  const t = useTheme()
  const c = t.colors
  const { t: tr } = useTranslation()
  const router = useRouter()
  const f = useFlow()
  const d = f.data
  const [loc, setLoc] = React.useState(Boolean(d.locationName))
  const reasonKey = flow.blockReason()
  const reason = reasonKey === 'EMPTY' ? tr('create.details.why.empty')
    : reasonKey === 'CAPTION_LONG' ? tr('create.details.why.captionLong')
      : reasonKey === 'MISSING' ? tr('create.details.why.missing')
        : reasonKey === 'TOO_LARGE' ? tr('create.details.why.tooLarge') : null

  /* Text moderation v2: the caption is checked when Share is tapped (700 ms, fail open); the upload runs later in the
     background, so a block or hold at that point is shown by the job tracker. */
  const mod = useModeratedSubmit({ placement: 'sheet' })

  const share = () => {
    const r = flow.submit()
    if (!r) return
    fireHaptic('success')
    /* Back to the app immediately; the tracker at the top of the feed shows the real progress. */
    router.dismissAll?.()
    router.replace('/' as never)
    if (r.duplicate) toast.info(tr('job.uploading'))
  }

  const setSetting = (k: 'commentsOff' | 'hideLikeCount' | 'allowDownload', v: boolean) => flow.update({ settings: { ...d.settings, [k]: v } })
  const layout = d.layout as { mode?: string } | null
  const first = d.items[0]

  return (
    <StepFrame kind="POST" step="details" title={tr('create.details.title')} primary={{ label: tr('create.details.share'), onPress: () => { void mod.guard({ surface: 'caption', text: d.caption }, share) }, disabled: !!reasonKey || mod.locked, loading: mod.checking }} reason={reason}>
      {mod.node}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.pad}>
        <TextInput
          value={d.caption} onChangeText={v => flow.update({ caption: v })} multiline maxLength={CAPTION_LIMIT + 200}
          placeholder={tr('create.details.caption')} placeholderTextColor={c.placeholder}
          accessibilityLabel={tr('create.details.caption')}
          style={[styles.caption, { color: c.text, backgroundColor: c.surfaceSunken, borderColor: c.border }]}
        />
        <View style={styles.count}><Text variant="footnote" tone={d.caption.length > CAPTION_LIMIT ? 'danger' : 'muted'}>{d.caption.length}/{CAPTION_LIMIT}</Text></View>
        <TagAssistBar text={d.caption} onChange={v => flow.update({ caption: v })} />

        <Text variant="caption" tone="muted" style={styles.label}>{tr('create.details.audience')}</Text>
        <SegmentedControl<Audience>
          value={(['PUBLIC', 'FOLLOWERS', 'ONLY_ME'].includes(d.audience) ? d.audience : 'PUBLIC') as Audience}
          onChange={v => flow.update({ audience: v })}
          options={[{ value: 'PUBLIC', label: tr('create.details.everyone') }, { value: 'FOLLOWERS', label: tr('create.details.followers') }, { value: 'ONLY_ME', label: tr('create.details.onlyMe') }]}
        />

        {d.items.length ? (
          <RowGroup>
            <ListRow
              title={tr('create.layout.row')}
              subtitle={d.items.length === 1 ? (first?.width && first?.height ? `${tr('create.layout.original')} · ${ratioLabel(first.width, first.height)}` : tr('create.layout.original')) : `${layout?.mode ? layout.mode.charAt(0) + layout.mode.slice(1).toLowerCase() : 'Carousel'}`}
              icon="grid" accessory={{ kind: 'chevron' }} onPress={() => { flow.setStep('layout'); router.push('/create/post/layout' as never) }}
            />
          </RowGroup>
        ) : null}

        <Text variant="caption" tone="muted" style={styles.label}>{tr('create.details.settings')}</Text>
        <RowGroup>
          <ListRow title={tr('create.details.location')} icon="location" accessory={{ kind: 'switch', value: loc, onValueChange: v => { setLoc(v); if (!v) flow.update({ locationName: undefined }) } }} />
          {loc ? (
            <View style={styles.locWrap}>
              <TextInput
                value={d.locationName ?? ''} onChangeText={v => flow.update({ locationName: v || undefined })} placeholder={tr('create.details.location')}
                placeholderTextColor={c.placeholder} accessibilityLabel={tr('create.details.location')}
                style={[styles.loc, { color: c.text, backgroundColor: c.surfaceSunken, borderColor: c.border }]}
              />
            </View>
          ) : null}
          <ListRow title={tr('create.details.commentsOff')} icon="comment" accessory={{ kind: 'switch', value: d.settings.commentsOff, onValueChange: v => setSetting('commentsOff', v) }} />
          <ListRow title={tr('create.details.hideLikes')} icon="heart" accessory={{ kind: 'switch', value: d.settings.hideLikeCount, onValueChange: v => setSetting('hideLikeCount', v) }} />
          <ListRow title={tr('create.details.allowDownload')} icon="download" accessory={{ kind: 'switch', value: d.settings.allowDownload, onValueChange: v => setSetting('allowDownload', v) }} />
        </RowGroup>
      </ScrollView>
    </StepFrame>
  )
}

const styles = StyleSheet.create({
  pad: { padding: space.md, gap: space.sm },
  caption: { minHeight: 120, padding: space.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, fontSize: 16, textAlignVertical: 'top' },
  count: { alignItems: 'flex-end' },
  label: { marginTop: space.sm },
  locWrap: { paddingHorizontal: space.md, paddingBottom: space.sm },
  loc: { minHeight: 44, paddingHorizontal: space.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, fontSize: 15 },
})
