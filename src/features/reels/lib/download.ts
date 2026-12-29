/* Download job polling (REELS_VIEWER.md v2 §C) — import-free so `node --test` can drive it with a fake clock. */

export interface DownloadJobLike {
  status: string
  url: string | null
}

export const POLL_MS = 1500
export const MAX_WAIT_MS = 120_000

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Polls until READY and resolves the signed URL; throws `DOWNLOAD_FAILED` / `DOWNLOAD_TIMEOUT` (or the read's own error). */
export async function awaitDownloadUrl(
  reelId: string,
  read: (id: string) => Promise<DownloadJobLike>,
  first?: DownloadJobLike,
  now: () => number = Date.now,
  wait: (ms: number) => Promise<unknown> = sleep,
): Promise<string> {
  const started = now()
  let job = first ?? await read(reelId)
  while (true) {
    if (job?.status === 'READY' && job.url) return job.url
    if (job?.status === 'FAILED') throw Object.assign(new Error('download failed'), { code: 'DOWNLOAD_FAILED' })
    if (now() - started > MAX_WAIT_MS) throw Object.assign(new Error('download timed out'), { code: 'DOWNLOAD_TIMEOUT' })
    await wait(POLL_MS)
    job = await read(reelId)
  }
}
