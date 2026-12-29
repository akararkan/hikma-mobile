/* =========================================================
   One post for a guest (docs/guest/BRIEF.md 4.1, AC12): the post
   in the normal card, the comments to read, and one row that
   says "Sign up to join the conversation". A reel opens in the
   reel viewer instead. A post that is not available is ONE plate.
   ========================================================= */
import React from 'react'
import { View } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { api } from '@/shared/api'
import { Header, Screen, Spinner } from '@/shared/ui'
import { PostCard } from '@/features/feeds/components/PostCard'
import type { PostView } from '@/features/feeds/components/types'
import { GuestComments } from '../components/GuestComments'
import { useGuestPostActions } from '../components/GuestPostList'
import { PagesNotice } from '../components/PagesState'
import { viewPostFrom } from '../lib/adapters'
import { useGuestText } from '../lib/useGuestText'
import type { GuestFailure, GuestPost } from '../types'

type Phase = { kind: 'loading' } | { kind: 'ready'; post: GuestPost } | { kind: 'fail'; failure: GuestFailure }

export function GuestPostView({ id }: { id: string | null }) {
  const { t } = useGuestText()
  const router = useRouter()
  const act = useGuestPostActions()
  const [phase, setPhase] = React.useState<Phase>({ kind: 'loading' })
  const [nonce, setNonce] = React.useState(0)

  React.useEffect(() => {
    if (!id) { setPhase({ kind: 'fail', failure: { kind: 'not_available' } }); return }
    let live = true
    setPhase({ kind: 'loading' })
    void api.guest.post(id).then(res => {
      if (!live) return
      if (!res.ok) { setPhase({ kind: 'fail', failure: res.failure }); return }
      if (res.value.kind === 'reel') { router.replace(`/reels/${res.value.id}` as Href); return }
      setPhase({ kind: 'ready', post: res.value })
    })
    return () => { live = false }
  }, [id, nonce, router])

  const post = phase.kind === 'ready' ? phase.post : null
  const row = React.useMemo(() => (post ? (viewPostFrom(post) as PostView) : null), [post])

  return (
    <Screen background="plain">
      <Header title={t('post.title')} back />
      {phase.kind === 'loading' ? <View style={{ paddingVertical: 48 }}><Spinner size="large" /></View> : null}
      {phase.kind === 'fail'
        ? <PagesNotice state={phase.failure.kind} retryAfterSec={phase.failure.kind === 'rate_limited' ? phase.failure.retryAfterSec : undefined} onRetry={() => setNonce(n => n + 1)} empty={{ title: t('unavailable.title') }} />
        : null}
      {post && row ? (
        <GuestComments
          postId={post.id}
          kind="post"
          header={
            <PostCard
              post={row}
              onLike={act.onLike} onSave={act.onSave} onShare={act.onShare}
              onPressAuthor={() => act.onPressAuthor(row.author, (row as any)._author?.handle)}
              onPressTag={act.onPressTag} onPressMention={act.onPressMention}
            />
          }
        />
      ) : null}
    </Screen>
  )
}
