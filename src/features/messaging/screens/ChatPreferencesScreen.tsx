/* =========================================================
   Chat preferences: what downloads by itself, who may add me
   to groups, blur, link previews, voice speed.

   Defaults (spec §2.7): photos and voice download on Wi-Fi and
   mobile data; videos and documents on Wi-Fi only. Nothing is
   ever fetched automatically for someone you don't follow while
   "blur media" is on — revealing is the user's decision.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useChatPrefsV2, updateChatPrefs } from '@/features/messaging/services/chatPrefsStore'
import { chatError } from '@/features/messaging/services/chatErrors'
import { useLiveShares } from '@/features/messaging/services/liveShare'
import { space } from '@/shared/theme/tokens'
import {
  GroupFooter, GroupLabel, Header, ListRow, RowGroup, Screen, ScreenScroll, SegmentedControl, Text, toast,
} from '@/shared/ui'
import type { ChatPrefs, WhoCanAddMe } from '@/features/messaging/types/chatPlus'

const TYPES: { key: keyof ChatPrefs['autodownload']; label: string }[] = [
  { key: 'photos', label: 'Photos' },
  { key: 'voice', label: 'Voice messages' },
  { key: 'video', label: 'Videos' },
  { key: 'document', label: 'Documents' },
]

const WHO: { value: WhoCanAddMe; label: string }[] = [
  { value: 'EVERYONE', label: 'Everyone' },
  { value: 'FRIENDS', label: 'Friends' },
  { value: 'NOBODY', label: 'Nobody' },
]

const SPEEDS = [
  { value: '1', label: '1×' },
  { value: '1.5', label: '1.5×' },
  { value: '2', label: '2×' },
]

export default function ChatPreferencesScreen() {
  const router = useRouter()
  const prefs = useChatPrefsV2()
  const live = useLiveShares()

  const save = React.useCallback(async (patch: Parameters<typeof updateChatPrefs>[0]) => {
    try { await updateChatPrefs(patch) }
    catch (e) { toast.error(chatError(e, 'Could not save that setting')) }
  }, [])

  return (
    <Screen background="sunken">
      <Header back title="Chats" />
      <ScreenScroll>
        <GroupLabel>Automatic download</GroupLabel>
        {TYPES.map(t => (
          <View key={t.key}>
            <RowGroup inset={16}>
              <ListRow
                title={`${t.label} · Wi-Fi`}
                accessory={{
                  kind: 'switch',
                  value: prefs.autodownload[t.key].wifi,
                  onValueChange: next => { void save({ autodownload: { [t.key]: { wifi: next } } }) },
                }}
              />
              <ListRow
                title={`${t.label} · Mobile data`}
                accessory={{
                  kind: 'switch',
                  value: prefs.autodownload[t.key].mobile,
                  onValueChange: next => { void save({ autodownload: { [t.key]: { mobile: next } } }) },
                }}
              />
            </RowGroup>
          </View>
        ))}
        <GroupFooter>Photos and voice messages download on both by default. Videos and documents wait for Wi-Fi.</GroupFooter>

        <GroupLabel>Groups</GroupLabel>
        <RowGroup inset={16}>
          <View style={styles.segmentRow}>
            <Text variant="body" align="ui">Who can add me to groups</Text>
            <SegmentedControl
              options={WHO}
              value={prefs.whoCanAddMe}
              onChange={v => { void save({ whoCanAddMe: v as WhoCanAddMe }) }}
              style={{ marginTop: space.sm }}
            />
            <Text variant="footnote" tone="muted" align="ui" style={{ marginTop: space.xs2 }}>
              If someone can’t add you directly, they send an invitation you can accept or decline.
            </Text>
          </View>
        </RowGroup>

        <GroupLabel>Media and links</GroupLabel>
        <RowGroup inset={16}>
          <ListRow
            title="Blur media from people I don’t follow"
            subtitle="It stays blurred and isn’t downloaded until you tap it."
            accessory={{ kind: 'switch', value: prefs.blurUnknownMedia, onValueChange: next => { void save({ blurUnknownMedia: next }) } }}
          />
          <ListRow
            title="Link previews"
            subtitle="Nibras fetches the page for you, so the site never sees your address."
            accessory={{ kind: 'switch', value: prefs.linkPreviews, onValueChange: next => { void save({ linkPreviews: next }) } }}
          />
        </RowGroup>

        <GroupLabel>Voice messages</GroupLabel>
        <RowGroup inset={16}>
          <View style={styles.segmentRow}>
            <Text variant="body" align="ui">Default playback speed</Text>
            <SegmentedControl
              options={SPEEDS}
              value={String(prefs.voiceSpeed)}
              onChange={v => { void save({ voiceSpeed: Number(v) as 1 | 1.5 | 2 }) }}
              style={{ marginTop: space.sm }}
            />
          </View>
        </RowGroup>

        <GroupLabel>Location</GroupLabel>
        <RowGroup inset={16}>
          <ListRow
            title="Live location"
            subtitle="See everywhere you’re sharing, and stop at any time"
            icon="location"
            accessory={{ kind: 'value', text: live.length ? `${live.length} active` : 'None' }}
            onPress={() => router.push('/chat/live-locations' as any)}
          />
        </RowGroup>
      </ScreenScroll>
    </Screen>
  )
}

const styles = StyleSheet.create({
  segmentRow: { paddingHorizontal: space.lg, paddingVertical: space.md },
})
