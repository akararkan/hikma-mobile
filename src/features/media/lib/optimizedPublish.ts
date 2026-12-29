/* =========================================================================
   Publishing posts / stories from NEW-PIPELINE image ids
   (backend docs/media/IMAGE_OPTIMIZATION.md "Posts and stories from new-pipeline ids").

   When GET /api/v1/media/capabilities says `images.uploadApi === 'OPTIMIZED'` for this user, photos go through the
   presigned API (upload-url → PUT → complete → poll until PARTIAL/READY — `media.upload` already does that), and the
   post / story is created BY ID (`mediaIds` / `mediaId`); the server resolves the display URL from the optimized set.

   Fallback is transparent: `IMAGE_PIPELINE_NOT_ACTIVE`, a 404/405/501/503, an upload that landed on the legacy path,
   or a photo still not displayable after the bounded wait → `{ fallback: true }` and the caller runs the multipart
   create exactly as before. Rejections, moderation refusals, 429 and network errors are thrown like the legacy path.

   Pure orchestration with injected dependencies — unit-tested by __tests__/optimizedPublish.test.mjs (node --test).
   ========================================================================= */

/** Image view statuses after which the post can be created (backend ImageModel.Status: PARTIAL = FAST lane done). */
export const IMAGE_DISPLAYABLE = new Set(['PARTIAL', 'READY'])
const IMAGE_FAILED = new Set(['REJECTED', 'FAILED'])
const FALLBACK_HTTP = new Set([404, 405, 501, 503])

export interface PickedImage {
  uri?: string
  type?: string | null
  mimeType?: string | null
  [k: string]: unknown
}

export interface PublishDeps {
  capabilities: () => Promise<any>
  upload: (file: any, opts: { type: 'IMAGE'; signal?: AbortSignal; onProgress?: (f: number) => void }) => Promise<any>
  imageStatus: (id: string) => Promise<any>
}

export interface PublishOpts {
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
  pollMs?: number
  maxWaitMs?: number
  now?: () => number
}

const codeOf = (e: any) => String(e?.code || '')

/** True when an error means "the by-id path isn't available here — use the legacy upload". */
export function shouldFallBack(e: any): boolean {
  if (!e) return false
  if (codeOf(e) === 'IMAGE_PIPELINE_NOT_ACTIVE') return true
  return FALLBACK_HTTP.has(Number(e.status))
}

/** True when the create was refused only because the photo isn't displayable yet. */
export function isNotReady(e: any): boolean { return codeOf(e) === 'MEDIA_NOT_READY' }

const mimeOf = (f: PickedImage) => String(f?.mimeType || f?.type || '').toLowerCase()

/** Every file is a still image the optimized pipeline accepts (GIFs stay on the legacy path: they may be animated). */
export function allOptimizable(files: PickedImage[], accepted?: string[] | null): boolean {
  const ok = new Set(accepted && accepted.length ? accepted : ['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
  ok.delete('image/gif')
  return Array.isArray(files) && files.length > 0 && files.every(f => !!f && ok.has(mimeOf(f)))
}

function abortError() { const e = new Error('Aborted'); e.name = 'AbortError'; return e }
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(abortError()); return }
  const t = setTimeout(resolve, ms)
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(abortError()) }, { once: true })
})

async function optimizedEnabled(deps: PublishDeps) {
  try {
    const caps = await deps.capabilities()
    return caps?.images?.uploadApi === 'OPTIMIZED' ? caps : null
  } catch { return null }
}

/** Upload each image through the optimized path; `null` when any one landed on the legacy path. */
export async function uploadImagesById(files: PickedImage[], deps: PublishDeps, { onProgress, signal }: PublishOpts = {}) {
  const fractions = files.map(() => 0)
  const report = () => onProgress?.(fractions.reduce((a, b) => a + b, 0) / fractions.length)
  const ids: string[] = []
  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) throw abortError()
    const res = await deps.upload(files[i], { type: 'IMAGE', signal, onProgress: f => { fractions[i] = f; report() } })
    if (!res?.optimized || !res.mediaId) return null
    fractions[i] = 1; report()
    ids.push(String(res.mediaId))
  }
  return ids
}

/** Poll each image until displayable (bounded). Throws on REJECTED/FAILED; returns false when the wait ran out. */
export async function waitDisplayable(ids: string[], deps: PublishDeps,
  { signal, pollMs = 1200, maxWaitMs = 30000, now = Date.now }: PublishOpts = {}): Promise<boolean> {
  const started = now()
  const pending = new Set(ids)
  while (pending.size) {
    for (const id of [...pending]) {
      const view = await deps.imageStatus(id).catch(() => null)
      if (view && IMAGE_FAILED.has(view.status)) {
        const err: any = new Error(view.errorMessage || `This photo could not be processed (${view.status}).`)
        err.status = view.status
        err.code = view.errorCode || 'MEDIA_NOT_READY'
        throw err
      }
      if (view && IMAGE_DISPLAYABLE.has(view.status)) pending.delete(id)
    }
    if (!pending.size) return true
    if (now() - started >= maxWaitMs) return false
    await sleep(pollMs, signal)
  }
  return true
}

/** Run `create`, retrying while the server answers MEDIA_NOT_READY (re-polling the images in between). */
export async function createWhenReady<T>(create: () => Promise<T>, ids: string[], deps: PublishDeps,
  { signal, pollMs = 1500, maxWaitMs = 60000, now = Date.now }: PublishOpts = {}): Promise<T> {
  const started = now()
  for (;;) {
    try { return await create() } catch (e) {
      if (!isNotReady(e) || now() - started >= maxWaitMs) throw e
      await waitDisplayable(ids, deps, { signal, pollMs, maxWaitMs: Math.max(0, maxWaitMs - (now() - started)), now })
      if (now() - started >= maxWaitMs) throw e
      await sleep(pollMs, signal)
    }
  }
}

export type PublishResult<T> = { created: T; fallback?: false } | { fallback: true; created?: undefined }

/**
 * The whole by-id publish. `build(ids)` creates the post (`mediaIds: ids`) or story (`mediaId: ids[0]`).
 */
export async function publishByImageIds<T>(files: PickedImage[], build: (ids: string[]) => Promise<T>,
  deps: PublishDeps, opts: PublishOpts = {}): Promise<PublishResult<T>> {
  const caps = await optimizedEnabled(deps)
  if (!caps || !allOptimizable(files, caps.images?.acceptedMime)) return { fallback: true }
  let ids: string[] | null
  try {
    ids = await uploadImagesById(files, deps, opts)
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e
    if (shouldFallBack(e)) return { fallback: true }
    throw e
  }
  if (!ids) return { fallback: true }
  await waitDisplayable(ids, deps, opts)
  try {
    return { created: await createWhenReady(() => build(ids as string[]), ids, deps, opts) }
  } catch (e: any) {
    /* A photo still not displayable after the bounded wait (slow worker) publishes through the legacy path instead. */
    if (shouldFallBack(e) || (isNotReady(e) && !IMAGE_FAILED.has(e?.status))) return { fallback: true }
    throw e
  }
}
