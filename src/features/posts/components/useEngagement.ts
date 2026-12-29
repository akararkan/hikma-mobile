/* =========================================================
   useEngagement — the shared like / save primitive.

   Both endpoints are TOGGLES that answer with the post-toggle
   state, so the contract is always the same four steps: flip
   locally, fire, RECONCILE from the response's boolean (never
   assume the flip landed the way we guessed), revert and
   surface `errorText` on failure.

   Toggles are LWT-guarded server-side, so a double tap can
   never double-bump the real counter — but the local optimistic
   count can drift, which is why the reconcile corrects the
   number and not just the flag.

   A 429 starts a cooldown on that ONE control and nothing
   auto-retries: the reaction bucket is 30/10s and a retry loop
   is how a rate limit becomes a ban.
   ========================================================= */
import React from 'react'
import { api, errorText, isRateLimited } from '@/shared/api'
import { requireAccount } from '@/shared/session/gatePort'
import { toast } from '@/shared/ui'
import { useCooldown } from '@/shared/hooks/useCooldown'

type Patch<T> = (id: string, fn: (item: T) => T) => void

export interface Likeable {
  id: string
  liked?: boolean
  likes?: number
  /** LIKE | LOVE | INSIGHT | SUPPORT while `liked`. */
  myReaction?: string | null
}

export interface Saveable {
  id: string
  saved?: boolean
  saves?: number
  savedCollectionName?: string | null
}

export interface Engagement<T> {
  toggleLike: (item: T & Likeable) => Promise<void>
  /** Set (or, when it is the one already chosen, take back) a typed reaction from the picker. */
  react: (item: T & Likeable, type: string) => Promise<void>
  toggleSave: (item: T & Saveable) => Promise<void>
  /** Seconds left on the reaction/social bucket, 0 when clear. */
  cooldown: number
}

export function useEngagement<T extends Likeable & Saveable>(patch: Patch<T>): Engagement<T> {
  const [cooldown, startCooldown] = useCooldown() as [number, (e: any) => boolean]
  const patchRef = React.useRef(patch)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: `patchRef` is refreshed during render so callbacks read the newest value without being re-created
  patchRef.current = patch

  /* THE GATE (docs/guest): a guest gets the sign-up sheet and nothing is changed or sent. Members pass straight through. */
  const toggleLike = React.useCallback(async (item: T & Likeable) => {
    if (cooldown > 0) return
    if (!requireAccount('like', { kind: 'post', id: String(item.id) })) return
    const id = String(item.id)
    const was = !!item.liked
    const wasType = item.myReaction ?? null
    patchRef.current(id, p => ({ ...p, liked: !was, myReaction: was ? null : 'LIKE', likes: Math.max(0, (p.likes || 0) + (was ? -1 : 1)) }))
    try {
      /* The like / unlike endpoints are IDEMPOTENT (set, not flip): a retried
         or duplicated request can never undo what the first one did. */
      const res: any = was ? await api.feed.unlike(id) : await api.feed.like(id)
      const liked = !!res?.reacted
      /* The server is the authority on the resulting state; correct the count
         only when it disagrees with what we drew. */
      patchRef.current(id, p => (p.liked === liked ? p : {
        ...p,
        liked,
        myReaction: liked ? 'LIKE' : null,
        likes: Math.max(0, (p.likes || 0) + (liked ? 1 : -1)),
      }))
    } catch (e) {
      patchRef.current(id, p => ({ ...p, liked: was, myReaction: wasType, likes: Math.max(0, (p.likes || 0) + (was ? 1 : -1)) }))
      if (isRateLimited(e)) startCooldown(e)
      toast.error(errorText(e))
    }
  }, [cooldown, startCooldown])

  const react = React.useCallback(async (item: T & Likeable, type: string) => {
    if (cooldown > 0) return
    if (!requireAccount('like', { kind: 'post', id: String(item.id) })) return
    const id = String(item.id)
    const was = !!item.liked
    const wasType = item.myReaction ?? null
    /* Picking the reaction you already have takes the like back. */
    if (was && wasType === type) { await toggleLike(item); return }
    patchRef.current(id, p => ({ ...p, liked: true, myReaction: type, likes: Math.max(0, (p.likes || 0) + (was ? 0 : 1)) }))
    try {
      await api.feed.react(id, type)
    } catch (e) {
      patchRef.current(id, p => ({ ...p, liked: was, myReaction: wasType, likes: Math.max(0, (p.likes || 0) + (was ? 0 : -1)) }))
      if (isRateLimited(e)) startCooldown(e)
      toast.error(errorText(e))
    }
  }, [cooldown, startCooldown, toggleLike])

  const toggleSave = React.useCallback(async (item: T & Saveable) => {
    if (cooldown > 0) return
    if (!requireAccount('save', { kind: 'post', id: String(item.id) })) return
    const id = String(item.id)
    const was = !!item.saved
    const previousCollection = item.savedCollectionName ?? null
    patchRef.current(id, p => ({ ...p, saved: !was, saves: Math.max(0, (p.saves || 0) + (was ? -1 : 1)) }))
    try {
      const res: any = await api.posts.toggleSave(id)
      const saved = !!res?.saved
      patchRef.current(id, p => (p.saved === saved ? p : {
        ...p,
        saved,
        saves: Math.max(0, (p.saves || 0) + (saved ? 1 : -1)),
      }))
      if (!saved) {
        toast.info('Removed from Saved', {
          label: 'Undo',
          onPress: () => { void restore(id, previousCollection, patchRef.current) },
        })
      }
    } catch (e) {
      patchRef.current(id, p => ({ ...p, saved: was, saves: Math.max(0, (p.saves || 0) + (was ? 1 : -1)) }))
      if (isRateLimited(e)) startCooldown(e)
      toast.error(errorText(e))
    }
  }, [cooldown, startCooldown])

  return { toggleLike, react, toggleSave, cooldown }
}

/** Undo of an unsave — back into the bucket it came out of. */
async function restore<T extends Saveable>(id: string, collection: string | null, patch: Patch<T>) {
  try {
    const res: any = await api.posts.toggleSave(id, collection || undefined)
    patch(id, p => ({ ...p, saved: !!res?.saved, savedCollectionName: collection }))
  } catch (e) {
    toast.error(errorText(e))
  }
}
