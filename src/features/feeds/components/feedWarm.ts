/* =========================================================
   feedWarm — one ranked page-1 read, started from the BOOT
   HOLD. The splash holds ~1.7s of idle radio; this fills it
   with the home feed's first page so the tabs mount onto a
   warm answer instead of starting the read on arrival.

   Contract with the home screen's fetcher:
   · consulted ONCE, by the FIRST `!cursor` read on the
     For you tab only — the Following tab must never be served
     a ranked page;
   · an EMPTY warm page is never handed over: a boot
     read that raced the session (or hit a cold server) must not
     become the screen's answer — the screen asks again;
   · hands the response over and forgets it — usePaged owns
     the cursor, the dedupe and every later page;
   · stale (>10s) answers are dropped, because a feed that
     opens on a page older than the pull-to-refresh window
     reads as broken refresh.
   ========================================================= */
import { api } from '@/shared/api'
import { mark } from '@/shared/perf/marks'

/** Must match the home screen's page size, or the warm page's shape lies to
 *  the pagination that continues from its cursor. */
const PAGE_SIZE = 20
const FRESH_MS = 10_000

let inflight: Promise<any | null> | null = null
let readyAt = 0

export function warmHomeFeed(): void {
  if (inflight) return
  readyAt = 0
  mark('feed_request_start')
  inflight = (api.feed.forYou({ limit: PAGE_SIZE }) as Promise<any>)
    .then(res => { readyAt = Date.now(); mark('feed_response'); return res })
    .catch(() => null)
}

/** The one consult. Returns the warm page or null; either way the cache is
 *  spent — a second call always goes to the wire. */
export async function takeWarmHomePage(): Promise<any | null> {
  const run = inflight
  if (!run) return null
  inflight = null
  const res = await run
  if (!res || !Array.isArray(res.items) || !res.items.length) return null
  if (!readyAt || Date.now() - readyAt > FRESH_MS) return null
  return res
}
