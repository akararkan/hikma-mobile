/* =========================================================
   Group governance screens (docs/chat/CHAT_GROUPS.md §4):

     · Join requests   — approve / decline people who asked to join
     · Banned members  — who can't come back, and un-ban
     · Activity log    — who changed what, last 90 days, NO message content
     · My invitations  — groups that invited ME (accept / decline)

   Every list is the SERVER's, loaded fresh; every write confirms
   with the server's answer and says so when the server refuses
   (admins only, invite gone, group full). Names are isolated with
   bidi marks wherever they sit inside a sentence.
   ========================================================= */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { api } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import { chatError } from '@/features/messaging/services/chatErrors'
import { ChatErrorState } from '@/features/messaging/components/states'
import { useUserDirectory } from '@/features/messaging/components/userDirectory'
import { FSI, PDI } from '@/features/messaging/lib/fileDisplay'
import { space } from '@/shared/theme/tokens'
import {
  Avatar, Button, ConfirmSheet, EmptyState, GroupFooter, Header, ListRow, RowGroup, Screen, ScreenScroll, SkeletonList, toast,
  useSheetState,
} from '@/shared/ui'
import type { AuditRow, BanRow, InvitationRow, JoinRequestRow } from '@/features/messaging/types/chatPlus'

const iso = (s: string) => `${FSI}${s}${PDI}`
const when = (s?: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')

/* ---------------------------------------------------------
   Join requests
   --------------------------------------------------------- */

export function GroupJoinRequestsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const convId = String(id)
  const q = useAsync<JoinRequestRow[]>(() => api.chatPlus.groups.joinRequests(convId), { deps: [convId] })
  const [busy, setBusy] = React.useState<string | null>(null)

  const decide = async (r: JoinRequestRow, approve: boolean) => {
    setBusy(r.userId)
    try {
      await (approve ? api.chatPlus.groups.approve(convId, r.userId) : api.chatPlus.groups.decline(convId, r.userId))
      q.setData((prev: JoinRequestRow[] | null) => (prev || []).filter(x => x.userId !== r.userId))
      toast.ok(approve ? `${r.fullName || r.username} joined the group` : 'Request declined')
    } catch (e) { toast.error(chatError(e, 'Could not update that request')); q.reload() }
    finally { setBusy(null) }
  }

  return (
    <Screen background="sunken">
      <Header back title="Join requests" />
      {q.loading && !q.data ? <SkeletonList count={5} /> : q.error && !q.data ? (
        <ChatErrorState error={q.error} title="Could not load requests" onRetry={q.reload} />
      ) : !q.data?.length ? (
        <EmptyState title="No requests" message="When someone asks to join with an invite link that needs approval, they’ll show up here." />
      ) : (
        <ScreenScroll>
          <RowGroup inset={16}>
            {q.data.map(r => (
              <ListRow
                key={r.userId}
                title={r.fullName || r.username}
                subtitle={`@${r.username} · ${when(r.createdAt)}`}
                leading={<Avatar name={r.fullName || r.username} seed={r.userId} size={40} />}
                accessory={{
                  kind: 'custom',
                  node: (
                    <View style={styles.pair}>
                      <Button label="Decline" size="sm" variant="secondary" disabled={busy === r.userId} onPress={() => void decide(r, false)} />
                      <Button label="Approve" size="sm" loading={busy === r.userId} onPress={() => void decide(r, true)} />
                    </View>
                  ),
                }}
              />
            ))}
          </RowGroup>
          <GroupFooter>Approving adds them straight away. They are told either way.</GroupFooter>
        </ScreenScroll>
      )}
    </Screen>
  )
}

/* ---------------------------------------------------------
   Banned members
   --------------------------------------------------------- */

export function GroupBansScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const convId = String(id)
  const q = useAsync<BanRow[]>(() => api.chatPlus.groups.bans(convId), { deps: [convId] })
  const confirm = useSheetState<BanRow>()
  const [busy, setBusy] = React.useState(false)

  return (
    <Screen background="sunken">
      <Header back title="Banned members" />
      {q.loading && !q.data ? <SkeletonList count={4} /> : q.error && !q.data ? (
        <ChatErrorState error={q.error} title="Could not load the list" onRetry={q.reload} />
      ) : !q.data?.length ? (
        <EmptyState title="No one is banned" message="People you remove and ban can’t rejoin with a link. They appear here." />
      ) : (
        <ScreenScroll>
          <RowGroup inset={16}>
            {q.data.map(b => (
              <ListRow
                key={b.userId}
                title={b.fullName || b.username}
                subtitle={`@${b.username}${b.reason ? ` · ${b.reason}` : ''} · ${when(b.createdAt)}`}
                leading={<Avatar name={b.fullName || b.username} seed={b.userId} size={40} />}
                onPress={() => confirm.open(b)}
                accessory={{ kind: 'value', text: 'Unban' }}
              />
            ))}
          </RowGroup>
        </ScreenScroll>
      )}
      <ConfirmSheet
        visible={confirm.visible}
        onClose={confirm.close}
        title={`Unban ${confirm.payload?.fullName || confirm.payload?.username || ''}?`}
        message="They’ll be able to join again with an invite link. Nothing is sent to them."
        confirmLabel="Unban"
        loading={busy}
        onConfirm={async () => {
          const b = confirm.payload
          if (!b) return
          setBusy(true)
          try {
            await api.chatPlus.groups.unban(convId, b.userId)
            q.setData((prev: BanRow[] | null) => (prev || []).filter(x => x.userId !== b.userId))
            confirm.close()
          } catch (e) { toast.error(chatError(e, 'Could not unban')) }
          finally { setBusy(false) }
        }}
      />
    </Screen>
  )
}

/* ---------------------------------------------------------
   Activity log
   --------------------------------------------------------- */

const ACTIONS: Record<string, string> = {
  MEMBER_ADDED: 'added a member', MEMBER_REMOVED: 'removed a member', MEMBER_BANNED: 'banned a member', MEMBER_UNBANNED: 'unbanned a member',
  MEMBER_LEFT: 'left', MEMBER_JOINED: 'joined', ROLE_CHANGED: 'changed a role', OWNERSHIP_TRANSFERRED: 'transferred ownership',
  SETTINGS_CHANGED: 'changed group settings', INFO_CHANGED: 'changed the group info', INVITE_RESET: 'reset the invite link',
  INVITE_CREATED: 'created an invite link', MESSAGE_DELETED: 'deleted a message', MESSAGE_PINNED: 'pinned a message',
  MESSAGE_UNPINNED: 'unpinned a message', JOIN_APPROVED: 'approved a join request', JOIN_DECLINED: 'declined a join request',
  DISAPPEARING_CHANGED: 'changed the disappearing timer',
}
const actionText = (a: string) => ACTIONS[a] || a.replace(/_/g, ' ').toLowerCase()

export function GroupAuditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const convId = String(id)
  const [rows, setRows] = React.useState<AuditRow[]>([])
  const [more, setMore] = React.useState(true)
  const [err, setErr] = React.useState<any>(null)
  const [loading, setLoading] = React.useState(true)
  const dir = useAuditNames()

  const load = React.useCallback(async (before?: number) => {
    setLoading(true); setErr(null)
    try {
      const page = await api.chatPlus.groups.audit(convId, { beforeId: before, limit: 50 })
      setRows(prev => (before ? [...prev, ...page] : page))
      setMore(page.length >= 50)
      dir.watch(page.flatMap(r => [r.actorId, r.targetId]))
    } catch (e) { setErr(e) }
    finally { setLoading(false) }
  }, [convId, dir])

  React.useEffect(() => { const id = setTimeout(() => void load(), 0); return () => clearTimeout(id) }, [load])

  return (
    <Screen background="sunken">
      <Header back title="Activity log" />
      {err && !rows.length ? (
        <ChatErrorState error={err} title="Could not load the log" onRetry={() => void load()} />
      ) : !rows.length && !loading ? (
        <EmptyState title="Nothing yet" message="Changes to members, settings, pins and invite links are recorded here for 90 days." />
      ) : (
        <ScreenScroll>
          <RowGroup inset={16}>
            {rows.map(r => (
              <ListRow
                key={r.id}
                title={`${iso(dir.name(r.actorId))} ${actionText(r.action)}${r.targetId ? ` · ${iso(dir.name(r.targetId))}` : ''}`}
                subtitle={when(r.createdAt)}
              />
            ))}
          </RowGroup>
          {more ? <View style={styles.pad}><Button label="Load more" variant="secondary" loading={loading} onPress={() => void load(rows[rows.length - 1]?.id)} block /></View> : null}
          <GroupFooter>Kept for 90 days. The log records who did what — never message content.</GroupFooter>
        </ScreenScroll>
      )}
      {loading && !rows.length ? <SkeletonList count={6} /> : null}
    </Screen>
  )
}

/** Resolve actor/target ids to names through the shared chat user directory (one profile fetch per unknown id, ever). */
function useAuditNames() {
  const dir = useUserDirectory()
  return {
    watch: (ids: (string | null | undefined)[]) => dir.watchUsers(ids.filter(Boolean) as string[]),
    name: (id?: string | null) => (id ? dir.nameOf(String(id)) || 'Someone' : 'Someone'),
  }
}

/* ---------------------------------------------------------
   My invitations
   --------------------------------------------------------- */

export function GroupInvitationsScreen() {
  const router = useRouter()
  const q = useAsync<InvitationRow[]>(() => api.chatPlus.groups.invitations(), { deps: [] })
  const [busy, setBusy] = React.useState<string | null>(null)

  const act = async (inv: InvitationRow, accept: boolean) => {
    setBusy(inv.conversationId)
    try {
      if (accept) {
        await api.chatPlus.groups.acceptInvitation(inv.conversationId)
        toast.ok(`You joined ${inv.groupTitle}`)
        router.replace(`/chat/${inv.conversationId}`)
        return
      }
      await api.chatPlus.groups.declineInvitation(inv.conversationId)
      q.setData((prev: InvitationRow[] | null) => (prev || []).filter(x => x.conversationId !== inv.conversationId))
    } catch (e) {
      toast.error(chatError(e, 'Could not update that invitation'))
      q.reload()
    } finally { setBusy(null) }
  }

  return (
    <Screen background="sunken">
      <Header back title="Group invitations" />
      {q.loading && !q.data ? <SkeletonList count={4} /> : q.error && !q.data ? (
        <ChatErrorState error={q.error} title="Could not load invitations" onRetry={q.reload} />
      ) : !q.data?.length ? (
        <EmptyState title="No invitations" message="When someone invites you to a group, it appears here. Invitations expire after 3 days." />
      ) : (
        <ScreenScroll>
          <RowGroup inset={16}>
            {q.data.map(inv => (
              <ListRow
                key={inv.conversationId}
                title={inv.groupTitle}
                subtitle={`${inv.kind === 'REJOIN' ? 'Rejoin requested by' : 'Invited by'} @${inv.inviterUsername} · expires ${when(inv.expiresAt)}`}
                leading={<Avatar name={inv.groupTitle} seed={inv.conversationId} size={40} square />}
                accessory={{
                  kind: 'custom',
                  node: (
                    <View style={styles.pair}>
                      <Button label="Decline" size="sm" variant="secondary" disabled={busy === inv.conversationId} onPress={() => void act(inv, false)} />
                      <Button label="Join" size="sm" loading={busy === inv.conversationId} onPress={() => void act(inv, true)} />
                    </View>
                  ),
                }}
              />
            ))}
          </RowGroup>
          <GroupFooter>You choose who can add you to groups in Chats → Who can add me to groups.</GroupFooter>
        </ScreenScroll>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: space.xs2 },
  pad: { paddingHorizontal: space.lg, paddingVertical: space.md },
})

