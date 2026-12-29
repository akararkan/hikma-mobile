/* =========================================================
   Activity sharing.

   Your feed can tell people who follow you "Sara liked this" or show a
   comment of yours under a post. This screen decides WHO gets to see
   that about you — and it applies on their very next refresh, because
   the server re-checks it every time it builds a feed.

   What it does not cover, because it is never shared with anyone:
   what you save, view, search for, hide, report or send privately.

   The audience is the actor's choice, never the viewer's: "Nobody"
   means your actions never create a "your friend liked this" line for
   anyone, though your comments stay visible in the thread like always.
   ========================================================= */
import React from 'react'
import { api, errorText } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import {
  Avatar, Button, Callout, ErrorState, GroupFooter, GroupLabel, Header, ListRow, RowGroup,
  Screen, ScreenScroll, SkeletonList, toast,
} from '@/shared/ui'

type Audience = 'EVERYONE' | 'FOLLOWERS' | 'MUTUALS' | 'NOBODY'
interface Sharing { shareActivityWith: Audience; shareLikes: boolean; shareComments: boolean; shareShares: boolean }

const AUDIENCES: { value: Audience; title: string; subtitle: string }[] = [
  { value: 'EVERYONE', title: 'Everyone', subtitle: 'Anyone who can see the post' },
  { value: 'FOLLOWERS', title: 'People who follow me', subtitle: 'The default' },
  { value: 'MUTUALS', title: 'Mutual friends only', subtitle: 'People you follow who follow you back' },
  { value: 'NOBODY', title: 'Nobody', subtitle: 'My activity never appears as "your friend…" for anyone' },
]

export default function ActivitySharingSettings() {
  const block = useAsync<Sharing>(() => api.feed.activitySharing(), { deps: [] })
  const muted = useAsync<any[]>(() => api.feed.mutedFriendActivity(), { deps: [] })
  const [saving, setSaving] = React.useState(false)

  const write = async (patch: Partial<Sharing>) => {
    const previous = block.data
    block.setData(prev => (prev ? { ...prev, ...patch } : prev))
    setSaving(true)
    try {
      /* The server answers with the merged settings: adopt them as the truth. */
      block.setData(await api.feed.setActivitySharing(patch))
    } catch (e) {
      block.setData(previous)
      toast.error(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  const unmute = async (id: string) => {
    muted.setData(prev => (prev || []).filter(a => String(a.userId) !== id))
    try { await api.feed.unmuteFriendActivity(id) }
    catch (e) { toast.error(errorText(e)); void muted.reload() }
  }

  const d = block.data
  return (
    <Screen background="sunken">
      <Header title="Activity sharing" back />
      {block.loading && !d ? <SkeletonList count={6} /> : null}
      {block.error && !d ? <ErrorState error={block.error} onRetry={block.reload} /> : null}
      {d ? (
        <ScreenScroll>
          <Callout tone="info">
            {'Likes, reactions, comments and shares can show up in your followers\' feeds as “Sara liked this”. Choose who sees that. Saves, views, searches and anything you hide or report are never shown to anyone.'}
          </Callout>

          <GroupLabel>Who can see my activity</GroupLabel>
          <RowGroup>
            {AUDIENCES.map(a => (
              <ListRow
                key={a.value}
                title={a.title}
                subtitle={a.subtitle}
                disabled={saving}
                accessory={{ kind: 'radio', checked: d.shareActivityWith === a.value }}
                onPress={() => { if (d.shareActivityWith !== a.value) void write({ shareActivityWith: a.value }) }}
              />
            ))}
          </RowGroup>

          <GroupLabel>What I share</GroupLabel>
          <RowGroup>
            <ListRow
              title="Likes and reactions"
              subtitle="Keep these private while comments stay visible"
              icon="heart"
              accessory={{ kind: 'switch', value: d.shareLikes, onValueChange: v => { void write({ shareLikes: v }) } }}
            />
            <ListRow
              title="Comments and replies"
              icon="comment"
              accessory={{ kind: 'switch', value: d.shareComments, onValueChange: v => { void write({ shareComments: v }) } }}
            />
            <ListRow
              title="Shares and reposts"
              icon="share"
              accessory={{ kind: 'switch', value: d.shareShares, onValueChange: v => { void write({ shareShares: v }) } }}
            />
          </RowGroup>
          <GroupFooter>
            {'Posts on sensitive topics never get a “your friend…” line, whatever you choose. Your comments themselves stay in the thread.'}
          </GroupFooter>

          <GroupLabel>Friend activity I muted</GroupLabel>
          {(muted.data || []).length ? (
            <RowGroup>
              {(muted.data || []).map(a => (
                <ListRow
                  key={a.userId}
                  title={a.displayName || 'Member'}
                  leading={<Avatar uri={a.avatarUrl} name={a.displayName} seed={a.userId} size={36} />}
                  accessory={{ kind: 'custom', node: <Button label="Unmute" variant="secondary" size="sm" onPress={() => { void unmute(String(a.userId)) }} /> }}
                />
              ))}
            </RowGroup>
          ) : (
            <GroupFooter>{'Nobody. Use “Mute friend activity” on a post\'s menu to stop one person\'s likes and comments from shaping your feed — their own posts stay if you follow them.'}</GroupFooter>
          )}
        </ScreenScroll>
      ) : null}
    </Screen>
  )
}
