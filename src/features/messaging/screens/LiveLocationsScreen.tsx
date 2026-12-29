/* =========================================================
   Everywhere I am sharing my live location.

   Always reachable (the banner opens it, Chat settings link to
   it): every active share with its own Stop and Extend, and
   Stop all. The list is the SERVER's (GET /live-locations/active)
   so a share started on another device shows up too.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useChatActions } from '@/features/messaging/hooks/ChatContext'
import { remainingLabel, LIVE_DURATIONS } from '@/features/messaging/lib/liveLocation'
import { chatError } from '@/features/messaging/services/chatErrors'
import { extendShare, refreshShares, stopAllShares, stopShare, useLiveShares } from '@/features/messaging/services/liveShare'
import { space } from '@/shared/theme/tokens'
import {
  ActionSheet, Button, Callout, ConfirmSheet, EmptyState, GroupFooter, Header, ListRow, RowGroup, Screen, ScreenScroll, toast, useSheetState,
} from '@/shared/ui'

export default function LiveLocationsScreen() {
  const shares = useLiveShares()
  const { getConvo } = useChatActions()
  const confirmAll = useSheetState()
  const extend = useSheetState<string>()
  const [now, setNow] = React.useState(() => Date.now())
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    let alive = true
    const first = setTimeout(() => { refreshShares().catch(() => {}).finally(() => { if (alive) setLoading(false) }) }, 0)
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => { alive = false; clearTimeout(first); clearInterval(id) }
  }, [])

  return (
    <Screen background="sunken">
      <Header back title="Live location" />
      <ScreenScroll>
        <View style={styles.pad}>
          <Callout tone="info">
            Only your latest position is kept — no trail. Updates are sent while Nibras is open; when it’s closed, people see
            the last position marked as not recently updated.
          </Callout>
        </View>

        {shares.length === 0 && !loading ? (
          <EmptyState icon="location" title="You’re not sharing your location" message="When you share live location in a chat, it shows up here." />
        ) : (
          <RowGroup inset={16}>
            {shares.map(s => {
              const convo: any = getConvo?.(s.conversationId)
              return (
                <ListRow
                  key={s.sessionId}
                  title={convo?.displayTitle || 'Chat'}
                  subtitle={`${remainingLabel(new Date(s.endsAt).getTime(), now)}${s.approximate ? ' · approximate' : ''}`}
                  icon="location"
                  onPress={() => extend.open(s.sessionId)}
                  accessory={{ kind: 'value', text: 'Manage' }}
                />
              )
            })}
          </RowGroup>
        )}

        {shares.length > 0 ? (
          <View style={styles.pad}>
            <Button label="Stop all" variant="danger" onPress={() => confirmAll.open()} block />
          </View>
        ) : null}
        <GroupFooter>You can also stop from the blue banner at the top of any screen.</GroupFooter>
      </ScreenScroll>

      <ActionSheet
        visible={extend.visible}
        onClose={extend.close}
        title="Live location"
        actions={[
          ...LIVE_DURATIONS.map(d => ({
            label: `Extend: ${d.label} from now`,
            icon: 'clock' as const,
            onPress: () => { void extendShare(String(extend.payload), d.seconds).catch(e => toast.error(chatError(e, 'Could not extend'))) },
          })),
          { label: 'Stop sharing', icon: 'close' as const, destructive: true, onPress: () => { void stopShare(String(extend.payload)) } },
        ]}
      />

      <ConfirmSheet
        visible={confirmAll.visible}
        onClose={confirmAll.close}
        title="Stop sharing everywhere?"
        message="Everyone you’re sharing with will see that your live location ended."
        confirmLabel="Stop all"
        destructive
        onConfirm={() => { confirmAll.close(); void stopAllShares() }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({ pad: { paddingHorizontal: space.lg, paddingVertical: space.md } })
