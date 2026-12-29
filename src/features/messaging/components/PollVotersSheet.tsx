/* =========================================================
   Who voted for what — NAMED polls only.

   An anonymous poll answers 403 ANONYMOUS_POLL, and the card
   never offers the link for one. The list is the server's,
   grouped by option; the viewer sees names, never anything the
   server withheld.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { chatError } from '@/features/messaging/services/chatErrors'
import { space } from '@/shared/theme/tokens'
import { Avatar, Sheet, Spinner, Text, toast } from '@/shared/ui'

export function PollVotersSheet({
  visible, onClose, messageId, options,
}: { visible: boolean; onClose: () => void; messageId: string | null; options: { index: number; text: string }[] }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Who voted" maxHeightRatio={0.8}>
      {/* Keyed by message: each open mounts a fresh body that fetches once, so there is no reset-in-an-effect. */}
      {visible && messageId ? <VotersBody key={messageId} messageId={messageId} options={options} onClose={onClose} /> : null}
    </Sheet>
  )
}

function VotersBody({
  messageId, options, onClose,
}: { messageId: string; options: { index: number; text: string }[]; onClose: () => void }) {
  const [data, setData] = React.useState<Record<string, { userId: string; username: string; fullName: string }[]> | null>(null)

  React.useEffect(() => {
    let alive = true
    api.chatPlus.groups.pollVoters(messageId)
      .then(d => { if (alive) setData(d) })
      .catch(e => { toast.error(chatError(e, 'Could not load the voters')); onClose() })
    return () => { alive = false }
  }, [messageId, onClose])

  return (
    <View style={styles.body}>
      {!data ? <Spinner /> : options.map(o => {
        const people = data[String(o.index)] || []
        return (
          <View key={o.index} style={styles.group}>
            <Text variant="subhead" weight="600" align="auto">{o.text} · {people.length}</Text>
            {people.length === 0 ? <Text variant="footnote" tone="faint" align="ui">No votes</Text> : people.map(p => (
              <View key={p.userId} style={styles.person}>
                <Avatar name={p.fullName || p.username} seed={p.userId} size="xs" />
                <Text variant="footnote" align="auto">{p.fullName || p.username}</Text>
              </View>
            ))}
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.lg },
  group: { gap: space.xs2 },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
})
