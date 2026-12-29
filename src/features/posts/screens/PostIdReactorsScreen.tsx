/* =========================================================
   Reactors — who reacted to this post.

   Only people YOU may see: the server drops anyone you have blocked
   or muted, deactivated accounts, and anyone whose own activity-
   sharing setting does not include you — so this list never shows
   more than the "people you follow liked this" line did. People you
   know come first, strongest relationship first.
   ========================================================= */
import React from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { api, errorText } from '@/shared/api'
import { useAsync } from '@/shared/hooks/useAsync'
import { reactionOf } from '@/features/posts/components/reactions'
import { followLabel, followUiOf, setFollow, type FollowUi } from '@/features/profiles/components/followActions'
import {
  Avatar, Button, EmptyState, ErrorState, Header, ListRow, RowGroup, Screen, ScreenScroll, SkeletonList, toast,
} from '@/shared/ui'

const REL: Record<string, string> = { CLOSE_FRIEND: 'Close friend', MUTUAL: 'Follows each other', FOLLOWING: 'You follow', FOLLOWER: 'Follows you' }

export default function Reactors() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const res = useAsync<any>(() => api.feed.reactors(String(id), 60), { deps: [id] })
  /* Per-row follow state from the SERVER (shared setFollow): a private account
     answers with a request, so the row reads "Requested", never "Following". */
  const [ui, setUi] = React.useState<Record<string, FollowUi>>({})

  const follow = async (userId: string, current: FollowUi) => {
    const on = current === 'following' || current === 'requested'
    const show = (s: any) => setUi(m => ({ ...m, [userId]: followUiOf(s) }))
    try {
      show(await setFollow(userId, !on, { wasFollowing: current === 'following', onOptimistic: show }))
    } catch (e) {
      setUi(m => ({ ...m, [userId]: current }))
      toast.error(errorText(e))
    }
  }

  const items: any[] = res.data?.items || []
  return (
    <Screen background="sunken">
      <Header title="Reactions" back />
      {res.loading && !res.data ? <SkeletonList count={6} /> : null}
      {res.error && !res.data ? <ErrorState error={res.error} onRetry={res.reload} /> : null}
      {res.data && !items.length ? (
        <EmptyState icon="heart" title="No reactions you can see" message="People who reacted may be sharing their activity only with friends." />
      ) : null}
      {items.length ? (
        <ScreenScroll>
          <RowGroup>
            {items.map(r => {
              const def = reactionOf(r.reaction)
              const state: FollowUi = ui[r.userId] ?? (r.viewerFollows ? 'following' : 'follow')
              return (
                <ListRow
                  key={r.userId}
                  title={r.displayName || 'Member'}
                  subtitle={`${def.label}${REL[r.relationship] ? ` · ${REL[r.relationship]}` : ''}`}
                  leading={<Avatar uri={r.avatarUrl} name={r.displayName} seed={r.userId} size={40} />}
                  onPress={() => router.push(`/u/${r.userId}`)}
                  accessory={{
                    kind: 'custom',
                    node: (
                      <Button
                        label={followLabel(state)}
                        variant={state === 'following' || state === 'requested' ? 'secondary' : 'tinted'}
                        size="sm"
                        onPress={() => { void follow(r.userId, state) }}
                      />
                    ),
                  }}
                />
              )
            })}
          </RowGroup>
        </ScreenScroll>
      ) : null}
    </Screen>
  )
}
