/* =========================================================
   Report a message, a member or a whole group.

   Reasons are the platform's own (REPORT_REASONS). For a MESSAGE
   the reporter is asked — in plain words, with what is shared
   shown — whether the reviewer may also see up to three messages
   either side, because one line out of context is easy to
   misjudge. It is OFF until the reporter turns it on: private
   correspondence is never attached without a yes.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { api } from '@/shared/api'
import { REPORT_REASONS } from '@/features/settings'
import { chatError } from '@/features/messaging/services/chatErrors'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { space } from '@/shared/theme/tokens'
import { Button, Callout, Chip, Field, Icon, Sheet, Text, Touchable, toast } from '@/shared/ui'

export type ReportSubject =
  | { kind: 'MESSAGE'; conversationId: string; messageId: string }
  | { kind: 'MEMBER'; conversationId: string; userId: string; name: string }
  | { kind: 'GROUP'; conversationId: string; name: string }

export function ReportSheet({
  visible, onClose, subject,
}: { visible: boolean; onClose: () => void; subject: ReportSubject | null }) {
  const t = useTheme()
  const c = t.colors
  const [reason, setReason] = React.useState<string | null>(null)
  const [details, setDetails] = React.useState('')
  const [context, setContext] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const [wasVisible, setWasVisible] = React.useState(visible)
  if (wasVisible !== visible) {
    setWasVisible(visible)
    if (visible) { setReason(null); setDetails(''); setContext(false) }
  }

  const title = subject?.kind === 'MESSAGE' ? 'Report message' : subject?.kind === 'MEMBER' ? `Report ${subject.name}` : `Report ${subject?.name ?? 'group'}`

  const submit = async () => {
    if (!subject || !reason || busy) return
    setBusy(true)
    try {
      const body = { reason, details: details.trim() || undefined }
      if (subject.kind === 'MESSAGE') await api.chatPlus.reports.message(subject.messageId, { ...body, includeContext: context })
      else if (subject.kind === 'MEMBER') await api.chatPlus.reports.member(subject.conversationId, subject.userId, body)
      else await api.chatPlus.reports.conversation(subject.conversationId, body)
      toast.ok('Thanks, we’ll review it')
      onClose()
    } catch (e) {
      toast.error(chatError(e, 'Could not send your report'))
    } finally { setBusy(false) }
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={title} maxHeightRatio={0.9}>
      <View style={styles.body}>
        <Text variant="footnote" tone="muted" align="ui">What’s wrong?</Text>
        <View style={styles.chips}>
          {(REPORT_REASONS as string[][]).map(([value, label]) => (
            <Chip key={value} label={label} size="sm" selected={reason === value} onPress={() => setReason(value)} />
          ))}
        </View>

        <Field label="Details (optional)" value={details} onChangeText={setDetails} multiline maxLength={500} placeholder="Anything that helps a reviewer" />

        {subject?.kind === 'MESSAGE' ? (
          <Touchable
            onPress={() => setContext(v => !v)}
            feedback="dim"
            noAutoHitSlop
            accessibilityRole="checkbox"
            accessibilityState={{ checked: context }}
            style={styles.consent}
          >
            <Icon name={context ? 'checkCircle' : 'addCircle'} size={22} color={context ? c.accent : c.textFaint} filled={context} />
            <View style={styles.flex}>
              <Text variant="body" align="ui">Include nearby messages</Text>
              <Text variant="footnote" tone="muted" align="ui">
                A reviewer will also see up to 3 messages before and after this one. They are shared only with the moderation team.
              </Text>
            </View>
          </Touchable>
        ) : null}

        {subject?.kind === 'GROUP' ? (
          <Callout tone="info">Reports about a group are reviewed by the moderation team. The group is not told who reported it.</Callout>
        ) : null}

        <Button label="Send report" onPress={() => void submit()} disabled={!reason} loading={busy} size="lg" block />
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  consent: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  flex: { flex: 1 },
})
