/* Turn a finished post draft into an upload job (pure): the payload the executors read, the label, the items. */
import type { DraftData } from './drafts.ts'
import type { EnqueueInput } from './runner.ts'

export interface BuiltPostJob { input: Omit<EnqueueInput, 'idempotencyKey'> }

const VISIBILITY: Record<string, string> = { PUBLIC: 'PUBLIC', FOLLOWERS: 'FOLLOWERS_ONLY', FOLLOWERS_ONLY: 'FOLLOWERS_ONLY', ONLY_ME: 'ONLY_ME' }

export function buildPostJob(data: DraftData, draftId: string | null): BuiltPostJob {
  const live = data.items.filter(i => !i.missing)
  const itemMeta: Record<string, unknown> = {}
  for (const i of live) {
    itemMeta[i.id] = {
      width: i.width, height: i.height, durationMs: i.durationMs, fitMode: i.fitMode ?? 'FIT', focal: i.focal, altText: i.altText || undefined,
    }
  }
  return {
    input: {
      kind: 'POST',
      label: 'Post',
      thumbUri: live[0]?.uri ?? null,
      draftId,
      items: live.map(i => ({
        id: i.id, mediaKind: i.mediaKind, uri: i.uri, name: i.name, mime: i.mime, bytesTotal: Math.max(1, i.bytes ?? 0),
      })),
      payload: {
        postType: live.length ? 'EMBEDDED' : 'TEXT',
        visibility: VISIBILITY[data.audience] ?? 'PUBLIC',
        text: data.caption,
        locationName: data.locationName ?? null,
        commentsOff: data.settings.commentsOff,
        hideLikeCount: data.settings.hideLikeCount,
        allowDownload: data.settings.allowDownload,
        /* Only the two names the server stores; per-item fit / focal ride in `itemMeta`. */
        layout: data.layout && typeof (data.layout as { mode?: unknown }).mode === 'string'
          ? { mode: (data.layout as { mode: string }).mode, frameMode: (data.layout as { frameMode?: string }).frameMode ?? 'FIRST' }
          : null,
        itemMeta,
      },
    },
  }
}

export type SubmitBlock = 'EMPTY' | 'CAPTION_LONG' | 'MISSING' | null

/** Why Share is disabled — shown as text, never just a greyed button (spec §3.6). */
export function submitBlock(data: DraftData, captionLimit: number, tooLargeIds: ReadonlySet<string> = new Set()): SubmitBlock | 'TOO_LARGE' {
  if (data.items.some(i => i.missing)) return 'MISSING'
  if (data.items.some(i => tooLargeIds.has(i.id))) return 'TOO_LARGE'
  if (data.items.length === 0 && data.caption.trim() === '') return 'EMPTY'
  if (data.caption.length > captionLimit) return 'CAPTION_LONG'
  return null
}

/** Rebuild an editable draft from a failed/rejected job ("Fix"): the media and caption come back. */
export function draftDataFromJob(job: { items: { id: string; uri: string; mediaKind: string; bytesTotal: number; name?: string; mime?: string }[]; payload: Record<string, unknown> }): DraftData {
  const p = job.payload as Record<string, any>
  const meta = (p.itemMeta ?? {}) as Record<string, any>
  return {
    items: job.items.map(i => ({
      id: i.id, uri: i.uri, mediaKind: i.mediaKind === 'VIDEO' ? 'VIDEO' as const : 'IMAGE' as const,
      bytes: i.bytesTotal, name: i.name, mime: i.mime,
      width: meta[i.id]?.width, height: meta[i.id]?.height, durationMs: meta[i.id]?.durationMs,
      fitMode: meta[i.id]?.fitMode === 'FILL' ? 'FILL' as const : 'FIT' as const, focal: meta[i.id]?.focal, altText: meta[i.id]?.altText,
    })),
    caption: String(p.text ?? ''),
    audience: p.visibility === 'FOLLOWERS_ONLY' ? 'FOLLOWERS' : String(p.visibility ?? 'PUBLIC'),
    locationName: p.locationName ?? undefined,
    settings: { commentsOff: !!p.commentsOff, hideLikeCount: !!p.hideLikeCount, allowDownload: !!p.allowDownload },
    layout: p.layout ?? null,
  }
}
