/* =========================================================
   Your activity: view events from the client (brief §11.2).

   Only one kind comes from here: an image or text POST that the user
   OPENED and kept on screen for at least 2 seconds (decision 3).
   Reel watches are teed on the server from the Reels viewer's existing
   call, so nothing is sent twice.

   Buffered: sent as one batch at 10 events, after 15 s, when the app
   goes to the background, or on flush(). At most 50 per request. Each
   event carries its own id, so a retried batch is counted once. While
   history is paused nothing is buffered (the server refuses anyway).
   ========================================================= */
import { AppState } from 'react-native'
import { uuidV4 } from '@/shared/net/core/errorKind'
import { activityV2, type ViewEvent } from '../services/v2'
import { readCachedSummary } from '../hooks/useActivityList'

export const POST_VIEW_MIN_MS = 2000
const FLUSH_AT = 10
const FLUSH_AFTER_MS = 15_000
const MAX_BATCH = 50

let buffer: ViewEvent[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let sending = false
let listening = false

const randomBytes = (n: number): Uint8Array => {
  const out = new Uint8Array(n)
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto
  if (c?.getRandomValues) return c.getRandomValues(out)
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256)
  return out
}

function listen() {
  if (listening) return
  listening = true
  AppState.addEventListener('change', s => { if (s !== 'active') void flushViewEvents() })
}

/** Record that a post was open for `dwellMs`. Ignored under the threshold, for the user's own post, or while paused. */
export function recordPostView(postId: string, dwellMs: number, opts: { own?: boolean } = {}): void {
  if (!postId || opts.own || dwellMs < POST_VIEW_MIN_MS) return
  if (readCachedSummary()?.historyPaused) return
  listen()
  buffer.push({
    eventId: uuidV4(randomBytes),
    contentType: 'post',
    contentId: postId,
    watchMs: Math.round(dwellMs),
    durationMs: null,
    completed: false,
    at: new Date().toISOString(),
  })
  if (buffer.length >= FLUSH_AT) { void flushViewEvents(); return }
  if (!timer) timer = setTimeout(() => { timer = null; void flushViewEvents() }, FLUSH_AFTER_MS)
}

/** Send what is buffered. A failed batch is put back once; events older than a day would be clamped away anyway. */
export async function flushViewEvents(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  if (sending || !buffer.length) return
  sending = true
  const batch = buffer.slice(0, MAX_BATCH)
  buffer = buffer.slice(MAX_BATCH)
  try {
    await activityV2.events(batch)
  } catch {
    buffer = [...batch, ...buffer].slice(0, MAX_BATCH * 2)
  } finally {
    sending = false
  }
  if (buffer.length >= FLUSH_AT) void flushViewEvents()
}
