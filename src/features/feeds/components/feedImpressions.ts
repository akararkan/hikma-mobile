/* =========================================================
   feedImpressions — telling the server what was actually SEEN.

   Ranking learns from qualified impressions, not from deliveries: a
   post that was served but scrolled past teaches nothing, a post that
   sat half-visible for a second does. FlashList's viewability pass
   (≥50% visible for ≥1000ms — the same numbers the server's own
   definition uses) is exactly that event, so each time a row passes it
   once, it is queued here and sent in batches.

   Events carry a client-generated id, so a retried batch can never be
   counted twice; the SERVER re-derives "qualified" from the numbers and
   never takes our word for it. Every failure is swallowed — a lost
   impression costs one data point, never the feed.
   ========================================================= */
import { AppState } from 'react-native'
import * as Crypto from '@/shared/device/crypto'
import { api } from '@/shared/api'

interface Pending { eventId: string; postId: string; position: number; visibleMs: number; visiblePct: number }

const FLUSH_MS = 4000
const MAX_BATCH = 40

let queue: Pending[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let ctx: { surface: string; session: string | null } = { surface: 'FOR_YOU', session: null }

async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (!queue.length) return
  const batch = queue.slice(0, MAX_BATCH)
  queue = queue.slice(MAX_BATCH)
  try {
    await api.feed.impressions({ requestId: ctx.session || undefined, surface: ctx.surface, events: batch })
  } catch {
    /* One retry would turn an outage into a storm; the data point is gone. */
  }
  if (queue.length) timer = setTimeout(() => { void flush() }, FLUSH_MS)
}

/** Set once per feed (surface + the session the server gave this scroll). */
export function setImpressionContext(surface: string, session: string | null) {
  ctx = { surface, session }
}

/** A row passed the viewability bar (≥50% for ≥1s). */
export function noteImpression(postId: string, position: number) {
  queue.push({
    eventId: Crypto.randomUUID(),
    postId,
    position: Math.max(0, position),
    visibleMs: 1000,
    visiblePct: 50,
  })
  if (queue.length >= MAX_BATCH) { void flush(); return }
  if (!timer) timer = setTimeout(() => { void flush() }, FLUSH_MS)
}

/** Leaving the app is the last chance to report what was seen. */
AppState.addEventListener('change', s => { if (s !== 'active') void flush() })

export const flushImpressions = flush
