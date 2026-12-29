/* =========================================================
   StoryActionsSheet — the ⋯ menu.

   Owner rows and non-owner rows are disjoint on purpose: no
   Delete for someone else's frame, no Report for your own. The
   error guide's rule is that you should never see an ownership
   403, because the control that produces one was never
   rendered.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ActionSheet, AppSheet, Text, Touchable, toast } from '@/shared/ui'
import { StyleSheet, View } from 'react-native'
import { api, errorText } from '@/shared/api'
import { REPORT_REASONS } from '@/features/settings'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { useAction } from '@/shared/hooks/useAsync'
import type { StoryRow } from '@/features/stories/components/storyVisual'

export interface StoryActionsSheetProps {
  visible: boolean
  onClose: () => void
  story: StoryRow | null
  isOwner: boolean
  onInsights?: () => void
  onAddToHighlight?: () => void
  onDelete?: () => void
  onProfile?: () => void
  onMute?: () => void
  onReport?: () => void
  onShare?: () => void
  onCopyLink?: () => void
  onSendMessage?: () => void
}

export function StoryActionsSheet({
  visible, onClose, story, isOwner,
  onInsights, onAddToHighlight, onDelete,
  onProfile, onMute, onReport, onShare, onCopyLink, onSendMessage,
}: StoryActionsSheetProps) {
  const { t: tr } = useTranslation()
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      actions={isOwner ? [
        { label: tr('stories.actions.insights'), icon: 'stats', onPress: () => onInsights?.() },
        { label: tr('stories.actions.addToHighlight'), icon: 'bookmark', onPress: () => onAddToHighlight?.() },
        { label: tr('stories.actions.sendInMessage'), icon: 'chat', onPress: () => onSendMessage?.(), hidden: !onSendMessage },
        { label: tr('stories.actions.share'), icon: 'share', onPress: () => onShare?.(), hidden: !onShare },
        { label: tr('stories.actions.delete'), icon: 'trash', destructive: true, onPress: () => onDelete?.() },
      ] : [
        { label: tr('stories.actions.viewProfile'), icon: 'person', onPress: () => onProfile?.() },
        { label: tr('stories.actions.muteStories'), icon: 'mutedBell', onPress: () => onMute?.() },
        { label: tr('stories.actions.sendInMessage'), icon: 'chat', onPress: () => onSendMessage?.(), hidden: !onSendMessage },
        { label: tr('stories.actions.share'), icon: 'share', onPress: () => onShare?.(), hidden: !onShare },
        { label: tr('stories.actions.copyLink'), icon: 'link', onPress: () => onCopyLink?.(), hidden: !onCopyLink },
        { label: tr('stories.actions.report'), icon: 'flag', destructive: true, onPress: () => onReport?.() },
      ]}
    />
  )
}

/* ---------------------------------------------------------
   Report — reason first, then one call.

   Deduped server-side: an open report for the same target and
   reason comes back as-is, so a second report is a success,
   not a conflict.
   --------------------------------------------------------- */

export function ReportStorySheet({
  visible, onClose, storyId,
}: { visible: boolean; onClose: () => void; storyId: string | null }) {
  const { t: tr } = useTranslation()
  const t = useTheme()
  const { run, pending } = useAction(
    /* targetRef is the MESSAGE-only Snowflake channel (settings.js safety.report)
       — a STORY id is a UUID and rides in targetId. */
    (reason: string) => api.settings.safety.report({ targetType: 'STORY', targetId: storyId, targetRef: undefined, reason, details: undefined }),
    {
      onSuccess: () => { onClose(); toast.ok(tr('stories.actions.reportThanks')) },
      onError: (e: any) => toast.error(errorText(e)),
    },
  )

  return (
    <AppSheet
      visible={visible}
      onClose={onClose}
      title={tr('stories.actions.reportTitle')}
      subtitle={tr('stories.actions.reportSubtitle')}
      detents={['half', 'full']}
      initialDetent="half"
    >
      <View style={{ paddingBottom: space.sm }}>
        {(REPORT_REASONS as [string, string][]).map(([value, label]) => (
          <Touchable
            key={value}
            onPress={() => { if (storyId) void run(value) }}
            disabled={pending || !storyId}
            feedback="tint"
            noAutoHitSlop
            style={[styles.reason, { borderBottomColor: t.colors.separator }]}
          >
            <Text variant="body" align="ui">{label}</Text>
          </Touchable>
        ))}
      </View>
    </AppSheet>
  )
}

const styles = StyleSheet.create({
  reason: { paddingHorizontal: space.xl, height: 52, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
})
