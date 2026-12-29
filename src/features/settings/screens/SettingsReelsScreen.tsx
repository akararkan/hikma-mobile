/* =========================================================
   Reels — creator defaults (backend REELS_VIEWER.md v2 §C:
   GET / PUT /api/v1/reels/settings).

   What NEW reels allow by default: downloads (a watermarked
   copy, never the clean original) and remixes (side by side).
   Both start OFF. Existing reels keep their own setting — the
   reel's ⋯ menu changes one reel at a time — and the copy says
   so, because a default that silently rewrote old reels would
   be a surprise nobody asked for.

   An older server has no such endpoint (404): the screen says
   the options aren't available instead of showing switches that
   would do nothing.
   ========================================================= */
import React from 'react'
import { api, errorText } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import {
  EmptyState, ErrorState, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SkeletonList, toast,
} from '@/shared/ui'
import type { ReelCreatorSettings } from '@/features/reels/types/gateway'

const isOld = (e: any) => e?.status === 404 || e?.status === 405 || e?.httpStatus === 404 || e?.httpStatus === 405

export default function SettingsReelsScreen() {
  const settings = useAsync<ReelCreatorSettings | null>(
    () => api.reels.creatorSettings().catch((e: any) => { if (isOld(e)) return null; throw e }),
    { deps: [] },
  )
  const [saving, setSaving] = React.useState<keyof ReelCreatorSettings | null>(null)

  const set = async (key: keyof ReelCreatorSettings, value: boolean) => {
    const previous = settings.data
    if (!previous || saving) return
    setSaving(key)
    settings.setData({ ...previous, [key]: value })
    try {
      settings.setData(await api.reels.setCreatorSettings({ [key]: value }))
    } catch (e) {
      settings.setData(previous)
      toast.error(errorText(e, 'Could not change that setting.'))
    } finally {
      setSaving(null)
    }
  }

  if (settings.loading) {
    return <Screen background="sunken"><Header back title="Reels" /><SkeletonList count={3} /></Screen>
  }
  if (settings.error) {
    return <Screen background="sunken"><Header back title="Reels" /><ErrorState error={settings.error} onRetry={settings.reload} /></Screen>
  }
  if (!settings.data) {
    return (
      <Screen background="sunken">
        <Header back title="Reels" />
        <EmptyState icon="reels" title="Not available yet" message="Download and remix settings arrive with a newer version of the server." />
      </Screen>
    )
  }

  const s = settings.data
  return (
    <Screen background="sunken">
      <Header back title="Reels" />
      <ScreenScroll refreshing={settings.refreshing} onRefresh={settings.refresh}>
        <GroupLabel>For new reels</GroupLabel>
        <RowGroup>
          <ListRow
            title="Allow downloads"
            subtitle="People can save a copy marked with your @handle"
            icon="download"
            iconTone="accent"
            disabled={saving === 'allowDownload'}
            accessory={{ kind: 'switch', value: s.allowDownload, disabled: !!saving, onValueChange: v => { void set('allowDownload', v) } }}
          />
          <ListRow
            title="Allow remixes"
            subtitle="People can post their clip side by side with yours"
            icon="video"
            iconTone="accent"
            disabled={saving === 'allowRemix'}
            accessory={{ kind: 'switch', value: s.allowRemix, disabled: !!saving, onValueChange: v => { void set('allowRemix', v) } }}
          />
        </RowGroup>
        <GroupFooter>
          These are the defaults for reels you post from now on. Reels you already posted keep their own setting —
          change one from its ⋯ menu.
        </GroupFooter>
      </ScreenScroll>
    </Screen>
  )
}
