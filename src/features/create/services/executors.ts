/* =========================================================
   Executors — what a job of each kind actually does.

   Two strategies for the post / story flow:

     SERVER   (publish-jobs API present) create the job with the
              server, upload each item with the existing upload
              flow, attach it, then follow the server's state
              until it publishes, is held, or is refused. The
              server creates the target through the normal
              services, so moderation holds apply unchanged.

     LEGACY   (older server) the same multipart / by-id calls the
              composer has always made, driven by the local
              queue so Share still returns at once.

   Volatile jobs (reel, story, avatar, cover, highlight and
   chat attachments created by screens that already own their
   own upload code) run a closure the screen hands over; they
   mirror state into the tracker and do not survive a kill.
   ========================================================= */
import { serverBody } from '../lib/serverBody.ts'
import { api } from '@/shared/api'
import { getInfoAsync } from '@/shared/device/file-system-legacy'
import { toUploadFile } from '@/shared/platform/files'
import { UPLOAD_KIND_VIDEO_HEADERS, optimizedPublishDeps, publishByImageIds } from '@/features/media'
import { emit, CONTENT_PUBLISHED } from '@/shared/platform/appEvents.js'
import { readRecipe, recipeFileUris, toFormData, isFilePart, type ResumeRecipe } from '../lib/recipe.ts'
import { publishJobsApi, available, type ServerJob } from './publishJobsApi'
import type { ExecContext, ExecOutcome, Executor } from '../lib/runner.ts'
import type { JobItem, PublishJob } from '../lib/jobTypes.ts'

/** Registered by the host component: the feed inserts a freshly created post at the top (UI lives in components/, not here). */
let createdHandler: ((post: unknown) => void) | null = null
export const setCreatedHandler = (fn: ((post: unknown) => void) | null) => { createdHandler = fn }
const putCreatedPost = (post: unknown) => { try { createdHandler?.(post) } catch { /* a feed hiccup must not fail a published post */ } }

const err = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code })

/* ---------- shared helpers ---------- */

/** Spread an overall byte fraction (0..1) over the items, in order, so per-item bars stay honest. */
function spreadProgress(ctx: ExecContext, fraction: number) {
  const items = ctx.current()?.items ?? ctx.job.items
  const total = items.reduce((n, i) => n + Math.max(0, i.bytesTotal), 0)
  let left = Math.max(0, Math.min(1, fraction)) * total
  for (const it of items) {
    const c = Math.min(Math.max(0, it.bytesTotal), left)
    left -= c
    const confirmed = Math.round(c)
    if (confirmed !== it.bytesConfirmed) ctx.item(it.id, { bytesConfirmed: confirmed, state: confirmed >= it.bytesTotal ? 'DONE' : 'UPLOADING' })
  }
}

/** Throttle progress callbacks: ≥1 % apart or 250 ms apart. */
function progressSink(ctx: ExecContext) {
  let last = -1
  let lastAt = 0
  return (f: number) => {
    const now = Date.now()
    if (f < 1 && f - last < 0.01 && now - lastAt < 250) return
    last = f; lastAt = now
    spreadProgress(ctx, f)
  }
}

async function assertFilesExist(items: JobItem[]) {
  for (const it of items) {
    if (!it.uri.startsWith('file:')) continue
    const info = await getInfoAsync(it.uri).catch(() => null)
    if (!info?.exists || !info.size) throw err(400, 'FILE_MISSING', 'An attached file is no longer available on this device.')
  }
}

const asAsset = (it: JobItem) => ({
  uri: it.uri, fileName: it.name, name: it.name, mimeType: it.mime, type: it.mediaKind === 'VIDEO' ? 'video' : 'image',
})

export interface PostPayload {
  postType: 'EMBEDDED' | 'TEXT'
  visibility: string
  text: string
  topicId?: number | null
  locationName?: string | null
  locationLat?: number | null
  locationLng?: number | null
  soundId?: string | null
  commentsOff?: boolean
  hideLikeCount?: boolean
  allowDownload?: boolean
  /** CF-MD's layout choice (mode, frameMode, per-item fit/focal), passed through to the server untouched. */
  layout?: { mode?: string; frameMode?: string } | null
  itemMeta?: Record<string, { width?: number; height?: number; durationMs?: number; fitMode?: string; focal?: { x: number; y: number }; altText?: string }>
}

const heldStatus = (created: any): ExecOutcome['state'] =>
  String(created?.status || created?.moderationStatus || '').toUpperCase().includes('PENDING') ? 'MODERATION_PENDING' : 'PUBLISHED'

/* ---------- LEGACY post ---------- */

export const legacyPostExecutor: Executor = async ctx => {
  const job = ctx.job
  const p = job.payload as unknown as PostPayload
  ctx.phase('UPLOADING')
  await assertFilesExist(job.items)
  const sink = progressSink(ctx)
  const hasVideo = job.items.some(i => i.mediaKind === 'VIDEO')
  const assets = job.items.map(asAsset)

  const common = {
    postType: p.postType, visibility: p.visibility, textContent: p.text,
    locationName: p.locationName || undefined,
    locationLat: p.locationName && p.locationLat != null ? p.locationLat : undefined,
    locationLng: p.locationName && p.locationLng != null ? p.locationLng : undefined,
    soundId: p.soundId ? String(p.soundId) : undefined,
  }

  /* A text-only post has nothing to upload. */
  if (p.postType === 'TEXT' || assets.length === 0) {
    const created: any = await api.posts.create({ ...common, mediaUrls: [], mediaTypes: [] })
    putCreatedPost(created)
    return { state: heldStatus(created), targetId: String(created?.id ?? '') }
  }

  const byId = !hasVideo
    ? await publishByImageIds(assets as any[], ids => api.posts.create({ ...common, mediaIds: ids, mediaUrls: [], mediaTypes: [] }),
      optimizedPublishDeps, { onProgress: sink, signal: ctx.signal })
    : { fallback: true as const }

  let created: any
  if (!byId.fallback) created = byId.created
  else {
    const fd = new FormData()
    fd.append('postType', p.postType)
    fd.append('visibility', p.visibility)
    fd.append('textContent', p.text)
    if (p.locationName) {
      fd.append('locationName', p.locationName)
      if (p.locationLat != null && p.locationLng != null) { fd.append('locationLat', String(p.locationLat)); fd.append('locationLng', String(p.locationLng)) }
    }
    if (p.soundId) fd.append('soundId', String(p.soundId))
    for (const a of assets) fd.append('files[]', toUploadFile(a) as unknown as Blob)
    created = await api.posts.createMultipart(fd, {
      onProgress: sink, signal: ctx.signal, headers: hasVideo ? UPLOAD_KIND_VIDEO_HEADERS : undefined,
    })
  }
  putCreatedPost(created)
  return { state: heldStatus(created), targetId: String(created?.id ?? '') }
}

/* ---------- SERVER-managed post / story ---------- */

const POLL_MS = 2500
const TERMINAL = new Set(['PUBLISHED', 'MODERATION_PENDING', 'REJECTED', 'FAILED_FINAL', 'FAILED_RETRYABLE', 'CANCELLED'])

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
    const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(t); reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })) }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export const serverPostExecutor: Executor = async ctx => {
  const job = ctx.job
  const jobs = publishJobsApi
  ctx.phase('UPLOADING')
  await assertFilesExist(job.items)

  /* Create (or re-find) the server job — idempotent on our key, so a retry after a kill never doubles it. */
  let serverId = job.serverJobId ?? null
  if (!serverId) {
    const created = await jobs.create(serverBody(job), job.idempotencyKey, ctx.signal)
    serverId = created.id
    ctx.patch({ serverJobId: serverId })
  }

  const hasVideo = job.items.some(i => i.mediaKind === 'VIDEO')
  const total = job.items.reduce((n, i) => n + i.bytesTotal, 0)
  let doneBytes = 0
  for (const it of job.items) {
    const cur = ctx.current()?.items.find(i => i.id === it.id)
    if (cur?.mediaId) { doneBytes += it.bytesTotal; continue }        // uploaded on an earlier run
    const file = toUploadFile(asAsset(it)) as any
    const status: any = await api.media.upload(file, {
      type: it.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE', signal: ctx.signal,
      onProgress: (f: number) => {
        ctx.item(it.id, { bytesConfirmed: Math.round(it.bytesTotal * Math.min(1, f)), state: 'UPLOADING' })
        if (total > 0) jobs.phase(serverId!, { phase: 'UPLOADING', progressPct: Math.round(((doneBytes + it.bytesTotal * f) / total) * 100) }).catch(() => {})
      },
    })
    const mediaId = String(status?.mediaId ?? status?.id ?? '')
    if (!mediaId) throw err(502, 'UPLOAD_FAILED', 'The upload finished without a media id.')
    await jobs.attach(serverId!, it.position, { mediaId, bytesTotal: it.bytesTotal, contentHash: it.contentHash ?? undefined }, ctx.signal)
    ctx.item(it.id, { bytesConfirmed: it.bytesTotal, mediaId, state: 'DONE' })
    doneBytes += it.bytesTotal
  }
  void hasVideo

  /* From here the server owns the state. Follow it until it settles. */
  ctx.phase('PROCESSING')
  for (;;) {
    const s: ServerJob = await jobs.get(serverId!, ctx.signal)
    if (TERMINAL.has(s.state)) {
      if (s.state === 'PUBLISHED' || s.state === 'MODERATION_PENDING') return { state: s.state, targetId: s.targetId ?? null, serverJobId: serverId }
      if (s.state === 'REJECTED') throw Object.assign(err(400, s.reasonCode || 'MODERATION_NOT_APPROVED', 'Not approved'), {})
      if (s.state === 'FAILED_RETRYABLE') throw err(503, s.failCode || 'SERVER_BUSY', 'Processing failed')
      if (s.state === 'CANCELLED') throw Object.assign(new Error('Aborted'), { name: 'AbortError' })
      throw err(s.failCode === 'VIDEO_TOO_LARGE' ? 413 : 400, s.failCode || 'UPLOAD_FAILED', 'Failed')
    }
    await wait(POLL_MS, ctx.signal)
  }
}

/** Server jobs when the endpoint exists, otherwise the legacy multipart path. */
export const postExecutor: Executor = async ctx => ((await available()) ? serverPostExecutor(ctx) : legacyPostExecutor(ctx))

/* ---------- VOLATILE jobs (a screen owns the upload code) ---------- */

export interface VolatileRunCtx {
  signal: AbortSignal
  /** 0..1 of the bytes confirmed so far. */
  onProgress(fraction: number): void
  /** Mark the phase the closure is in (COMPRESSING for an on-device re-encode, PROCESSING for server work). */
  phase(to: 'COMPRESSING' | 'UPLOADING' | 'PROCESSING'): void
}
export interface VolatileResult { targetId?: string | null; held?: boolean }
export type VolatileRun = (ctx: VolatileRunCtx) => Promise<VolatileResult | void>

const registry = new Map<string, VolatileRun>()
export const volatileRegistry = {
  set: (id: string, run: VolatileRun) => { registry.set(id, run) },
  delete: (id: string) => { registry.delete(id) },
  has: (id: string) => registry.has(id),
}

/* ---------- RESUMED jobs (reel / story publishes that survived an app kill) ----------

   The screen that started the publish also stored a RECIPE — the multipart parts, file parts as local uris — in the
   job's payload (lib/recipe.ts). The closure is gone after a kill; the recipe is enough to send the same request.
   If a file has vanished meanwhile (cleared cache, the user deleted it) the job FAILS with a clear message instead of
   uploading something else. */
export async function resumeFromRecipe(ctx: Parameters<Executor>[0], recipe: ResumeRecipe): Promise<ExecOutcome> {
  ctx.phase('UPLOADING')
  const missing: string[] = []
  for (const uri of recipeFileUris(recipe)) {
    if (!/^file:/i.test(uri)) continue
    const info = await getInfoAsync(uri).catch(() => null)
    if (!info?.exists || !info.size) missing.push(uri)
  }
  if (missing.length) throw err(400, 'FILE_MISSING', 'A file for this upload is no longer on this device, so it could not be finished. Start it again.')

  const sink = progressSink(ctx)
  const fd = toFormData(recipe, FormData as unknown as new () => { append(name: string, value: unknown): void }) as unknown as FormData
  let made: any
  if (recipe.endpoint === 'REEL') {
    made = await api.posts.createMultipart(fd, { onProgress: sink, signal: ctx.signal })
  } else {
    const mediaPart = recipe.parts.find(p => isFilePart(p) && p.name === 'media')
    const isImage = !!mediaPart && isFilePart(mediaPart) && /^image\//i.test(mediaPart.file.type)
    let viaId: { fallback: true } | { fallback?: false; created: any } = { fallback: true }
    if (recipe.tryImageById && isImage && mediaPart && isFilePart(mediaPart)) {
      const asset = { uri: mediaPart.file.uri, fileName: mediaPart.file.name, mimeType: mediaPart.file.type }
      const spec = recipe.tryImageById
      viaId = await publishByImageIds([asset as any], ids => api.stories.create({
        storyType: 'IMAGE', visibility: spec.visibility, textContent: spec.text || undefined, lifetimeHours: spec.lifetimeHours, mediaId: ids[0],
      }), optimizedPublishDeps, { onProgress: sink, signal: ctx.signal }) as typeof viaId
    }
    made = !viaId.fallback ? (viaId as { created: any }).created : await api.stories.createMultipart(fd, { onProgress: sink, signal: ctx.signal })
    const poll = recipe.after?.poll
    if (poll) { try { await api.stories.attachPoll(made.storyId, poll) } catch { /* the story is out; the poll is a bonus */ } }
  }
  const targetId = String(made?.storyId ?? made?.id ?? '')
  try { emit(CONTENT_PUBLISHED, { kind: recipe.endpoint, targetId }) } catch { /* listeners must not fail a published item */ }
  return { state: heldStatus(made), targetId }
}

export const volatileExecutor: Executor = async ctx => {
  const execId = String((ctx.job.payload as any).execId || '')
  const run = registry.get(execId)
  if (!run) {
    const recipe = readRecipe((ctx.job.payload as any).resume)
    if (recipe) return resumeFromRecipe(ctx, recipe)
    throw err(400, 'RESTART_LOST', 'This upload cannot continue after the app was closed.')
  }
  ctx.phase('UPLOADING')
  const sink = progressSink(ctx)
  const out = await run({
    signal: ctx.signal,
    onProgress: sink,
    phase: to => ctx.phase(to),
  })
  registry.delete(execId)
  return { state: out?.held ? 'MODERATION_PENDING' : 'PUBLISHED', targetId: out?.targetId ?? null }
}
