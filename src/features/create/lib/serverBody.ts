/* =========================================================
   Body of POST /api/v1/publish-jobs (backend docs/create/CREATE_FLOW.md, PublishJobDtos.CreateRequest).

   Pure on purpose: the shape is unit-tested (serverBody.test.mjs) because a wrong field type is not a "bad
   value" to the server but a failed JSON bind — 400 MALFORMED_JSON before any rule runs. `draftId` is a
   java.util.UUID there, so an id that is not one (a draft made before ids became UUIDs) is sent as null.
   ========================================================= */
import { isUuid } from '../../../shared/api/uuid.js'
import type { PublishJob } from './jobTypes.ts'
import type { PostPayload } from '../services/executors.ts'

export function serverBody(job: PublishJob) {
  const p = job.payload as unknown as PostPayload
  const meta = p.itemMeta ?? {}
  const items = job.items.map(it => {
    const m = meta[it.id] ?? {}
    return {
      mediaKind: it.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE', bytesTotal: it.bytesTotal,
      width: m.width ?? null, height: m.height ?? null, durationMs: m.durationMs ?? null,
      contentHash: it.contentHash ?? null, fitMode: m.fitMode ?? 'FIT', focal: m.focal ?? { x: 0.5, y: 0.5 }, altText: m.altText ?? null,
    }
  })
  const base: Record<string, unknown> = { kind: job.kind, items, layout: p.layout ?? null, draftId: isUuid(job.draftId) ? job.draftId : null, autoStart: true }
  if (job.kind === 'POST') {
    base.post = {
      postType: p.postType, visibility: p.visibility, text: p.text, topicId: p.topicId ?? null,
      locationName: p.locationName ?? null, locationLat: p.locationLat ?? null, locationLng: p.locationLng ?? null, soundId: p.soundId ?? null,
      allowDownload: !!p.allowDownload, commentsOff: !!p.commentsOff, hideLikeCount: !!p.hideLikeCount,
    }
  }
  return base
}
