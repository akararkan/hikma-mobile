/* =========================================================
   Server clock offset (Reels Viewer §4.4).

   Relative dates ("3d") are computed against the SERVER's
   clock, not the phone's: a phone set an hour fast would
   otherwise print "in 1h" or round a fresh reel down to
   "Just now" forever. The http client hands every response's
   `Date` header to `noteServerDate`; the first one sets the
   offset and later ones refresh it at most every 10 minutes
   (a header has 1-second resolution and arrives after the
   round trip, so constant re-sampling would only add jitter).

   Import-free and pure — `node --test`.
   ========================================================= */

let offsetMs = 0
let sampledAt = 0
const RESAMPLE_MS = 10 * 60_000
/* A header further than a day from the device is not "clock drift", it is a
   proxy or a cached response — ignore it rather than corrupt every label. */
const MAX_SKEW_MS = 24 * 60 * 60_000

/** Feed it `response.headers.get('Date')`. Safe to call on every response. */
export function noteServerDate(header: string | null | undefined, deviceNow: number = Date.now()): void {
  if (!header) return
  if (sampledAt && deviceNow - sampledAt < RESAMPLE_MS) return
  const server = Date.parse(header)
  if (!Number.isFinite(server)) return
  const skew = server - deviceNow
  if (Math.abs(skew) > MAX_SKEW_MS) return
  offsetMs = skew
  sampledAt = deviceNow
}

/** Device time corrected by the last server sample. */
export function serverNow(deviceNow: number = Date.now()): number {
  return deviceNow + offsetMs
}

export function serverOffset(): number { return offsetMs }

/** Test hook. */
export function resetServerClock(): void { offsetMs = 0; sampledAt = 0 }
