/* =========================================================
   postEdit — the edit screen's rules, as pure functions
   (post-actions BRIEF 5.1, DESIGN "Edit"; run: npm run test:postactions).

     which fields a post type may change   editableFields / EDIT_FIELDS
     the draft, and whether it changed     diffDraft / hasChanges / canSave
     the wire body and the version header  buildPatch / patchHeaders
     leaving with changes                  shouldAskDiscard
     what a failure means for the person   mapEditError

   The media file never changes. "Remove one photo" and the layout are the
   only media edits; the last photo can never be removed (the screen offers
   to delete the post instead).
   ========================================================= */

import { defaultLayoutKey, layoutFromKey, layoutKeysFor, type ComposeLayoutKey } from './composeLayout'

export type EditField = 'text' | 'location' | 'visibility' | 'commentsOff' | 'layout' | 'coverUrl'
export type EditKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'REEL' | 'VOICE' | 'REPOST'

/** What each kind of post may change (BRIEF 5.1; VOICE_POST and REPOST per decision Y7). */
export const EDIT_FIELDS: Record<EditKind, readonly EditField[]> = {
  TEXT: ['text', 'visibility', 'commentsOff'],
  IMAGE: ['text', 'location', 'visibility', 'commentsOff', 'layout'],
  VIDEO: ['text', 'location', 'visibility', 'commentsOff', 'coverUrl'],
  REEL: ['text', 'visibility', 'commentsOff', 'coverUrl'],
  VOICE: ['text', 'visibility', 'commentsOff'],
  REPOST: ['text', 'visibility', 'commentsOff'],
}

/** The name each field has on the wire. Kept in ONE table: the contract (DESIGN.md) is the only thing that moves it. */
export const WIRE: Record<EditField, string> = {
  text: 'textContent',
  location: 'locationName',
  visibility: 'visibility',
  commentsOff: 'commentsOff',
  layout: 'layout',
  coverUrl: 'coverUrl',
}

/** Wire name of the one-photo removal (its own call: one photo, never the last). */
export const REMOVE_MEDIA_WIRE = 'removeMediaId'

export function editKindOf(post: { type?: string | null; media?: readonly { type?: string | null }[] | null; videoUrl?: string | null } | null | undefined): EditKind {
  const type = String(post?.type || 'TEXT').toUpperCase()
  if (type === 'REEL') return 'REEL'
  if (type === 'VOICE_POST') return 'VOICE'
  if (type === 'REPOST') return 'REPOST'
  const media = post?.media || []
  if (!media.length && !post?.videoUrl) return 'TEXT'
  return media.some(m => String(m?.type || '').toUpperCase() === 'VIDEO') || (!media.length && !!post?.videoUrl) ? 'VIDEO' : 'IMAGE'
}

export function editableFields(kind: EditKind): readonly EditField[] {
  return EDIT_FIELDS[kind]
}

export type Visibility = 'PUBLIC' | 'FOLLOWERS_ONLY' | 'ONLY_ME'

/** The adapter maps FOLLOWERS_ONLY to FOLLOWERS on read; the wire wants the long spelling back. */
export const toWireVisibility = (v: string | null | undefined): Visibility =>
  v === 'FOLLOWERS' || v === 'FOLLOWERS_ONLY' ? 'FOLLOWERS_ONLY' : v === 'ONLY_ME' || v === 'PRIVATE' ? 'ONLY_ME' : 'PUBLIC'

export interface EditDraft {
  text: string
  location: string
  visibility: Visibility
  commentsOff: boolean
  /** The picker key (COLUMNS | ROWS | GRID | SLIDES) or null when there is nothing to choose. */
  layout: string | null
  /** The asset url chosen as the cover, or null for "unchanged". */
  coverUrl: string | null
}

/** The fields whose value differs from the original, limited to those this kind may edit. */
export function diffDraft(kind: EditKind, original: EditDraft, draft: EditDraft): EditField[] {
  const out: EditField[] = []
  for (const f of EDIT_FIELDS[kind]) {
    switch (f) {
      case 'text': if (draft.text !== original.text) out.push(f); break
      case 'location': if (draft.location.trim() !== original.location.trim()) out.push(f); break
      case 'visibility': if (draft.visibility !== original.visibility) out.push(f); break
      case 'commentsOff': if (draft.commentsOff !== original.commentsOff) out.push(f); break
      case 'layout': if (draft.layout !== original.layout) out.push(f); break
      case 'coverUrl': if (draft.coverUrl != null && draft.coverUrl !== original.coverUrl) out.push(f); break
    }
  }
  return out
}

export const hasChanges = (kind: EditKind, original: EditDraft, draft: EditDraft) => diffDraft(kind, original, draft).length > 0

/** A post with nothing but its text cannot be saved empty (a media post may have an empty caption). */
export function textEmptied(kind: EditKind, draft: EditDraft): boolean {
  return kind === 'TEXT' && !draft.text.trim()
}

/** Save is off until something changed, while saving, while empty, and while a 429 cooldown runs. */
export function canSave(args: { kind: EditKind; original: EditDraft; draft: EditDraft; saving: boolean; cooldown?: number; online?: boolean }): boolean {
  const { kind, original, draft, saving, cooldown = 0 } = args
  return hasChanges(kind, original, draft) && !textEmptied(kind, draft) && !saving && cooldown === 0
}

/** Leaving (Cancel, back, swipe) with unsaved changes asks first; while saving it never asks. */
export function shouldAskDiscard(args: { kind: EditKind; original: EditDraft; draft: EditDraft; saving: boolean; saved?: boolean }): boolean {
  if (args.saving || args.saved) return false
  return hasChanges(args.kind, args.original, args.draft)
}

export interface LayoutShape { mode: string; arrangement: string | null }


/** The PATCH body: ONLY the changed, allowed fields, under their wire names. */
export function buildPatch(
  kind: EditKind, original: EditDraft, draft: EditDraft, layoutOf?: (key: string | null) => LayoutShape | null,
): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  for (const f of diffDraft(kind, original, draft)) {
    switch (f) {
      case 'text': body[WIRE.text] = draft.text; break
      case 'location': body[WIRE.location] = draft.location.trim() || null; break   // a name, or null to clear (the server reads an empty string as a name)
      case 'visibility': body[WIRE.visibility] = draft.visibility; break
      case 'commentsOff': body[WIRE.commentsOff] = draft.commentsOff; break
      case 'layout': { const l = layoutOf?.(draft.layout); if (l) body[WIRE.layout] = l; break }
      case 'coverUrl': body[WIRE.coverUrl] = draft.coverUrl; break
    }
  }
  return body
}

/** Every wire name a body may carry for this kind (what the server's allow-list will accept). */
export function allowedWireNames(kind: EditKind): string[] {
  return [...EDIT_FIELDS[kind].map(f => WIRE[f]), REMOVE_MEDIA_WIRE]
}

/** `If-Match: "<version>"`; no header when the row came from an old server and has no version. */
export function patchHeaders(version: number | string | null | undefined): Record<string, string> | undefined {
  if (version == null || version === '') return undefined
  return { 'If-Match': `"${version}"` }
}

/* ---------- failures ---------- */

export type EditFailure =
  | { kind: 'offline' }
  | { kind: 'conflict' }
  | { kind: 'notEditable' }
  | { kind: 'rate' }
  | { kind: 'coverInvalid' }
  | { kind: 'forbidden' }
  | { kind: 'moderation' }
  | { kind: 'validation' }
  | { kind: 'gone' }
  | { kind: 'generic' }

/** What a failed save means. Branch on status and code, never on message text. */
export function mapEditError(e: any, o: { online?: boolean } = {}): EditFailure {
  const status = Number(e?.status || 0)
  const code = String(e?.code || '')
  if (o.online === false || (!status && (code === 'NETWORK_ERROR' || code === 'CLIENT_TIMEOUT' || e?.name === 'TypeError' || e?.isNetwork))) return { kind: 'offline' }
  if (status === 409 || status === 412 || code === 'VERSION_CONFLICT' || code === 'OPTIMISTIC_LOCK_CONFLICT') return { kind: 'conflict' }
  if (status === 400 && code === 'COVER_INVALID') return { kind: 'coverInvalid' }
  if (status === 400 && code === 'FIELD_NOT_EDITABLE') return { kind: 'notEditable' }
  if (status === 403) return { kind: 'forbidden' }
  if (status === 429) return { kind: 'rate' }
  if (status === 404) return { kind: 'gone' }
  if (code === 'VALIDATION_FAILED') return { kind: 'validation' }
  if (status === 422 || code === 'CONTENT_REJECTED' || code === 'CONTENT_BLOCKED' || code === 'CONTENT_UNDER_REVIEW') return { kind: 'moderation' }
  return { kind: 'generic' }
}

/** The key of the line to show for a failure (moderation, rate and validation keep their own, richer copy). */
export function failureKey(f: EditFailure): 'post.offline' | 'post.conflict' | 'post.editFailed' | 'post.coverInvalid' | 'post.cantEditTitle' | null {
  switch (f.kind) {
    case 'offline': return 'post.offline'
    case 'conflict': return 'post.conflict'
    case 'coverInvalid': return 'post.coverInvalid'
    case 'forbidden': return 'post.cantEditTitle'
    /* A locked field is shown generically: the person cannot act on a field name. */
    case 'notEditable': return 'post.editFailed'
    case 'generic': return 'post.editFailed'
    default: return null
  }
}

/* ---------- remove one photo ---------- */

/** One photo may go, never the last. */
export function canRemovePhoto(photoCount: number): boolean {
  return photoCount > 1
}

/* ---------- the "Edited" label ---------- */

/** "Edited <time>": a short local date and time of the last edit. Pure and locale-aware (the device's own). */
export function editedStamp(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d)
}

/* ---------- layout ---------- */

/** The picker key a stored layout stands for: CAROUSEL is Slides, GRID / MOSAIC with an arrangement is that
 *  arrangement, anything else (an older post, an automatic arrangement) is the default for its first picture.
 *  Null when there is nothing to choose (fewer than two pictures). */
export function layoutKeyOf(
  layout: { mode?: string | null; arrangement?: string | null } | null | undefined,
  count: number,
  first?: { width?: number | null; height?: number | null } | null,
): ComposeLayoutKey | null {
  const keys = layoutKeysFor(count)
  if (!keys.length) return null
  const mode = String(layout?.mode || '').toUpperCase()
  const arrangement = String(layout?.arrangement || '').toUpperCase()
  const stored: ComposeLayoutKey | null =
    mode === 'CAROUSEL' ? 'SLIDES'
      : (mode === 'GRID' || mode === 'MOSAIC') && (arrangement === 'COLUMNS' || arrangement === 'ROWS') ? arrangement
        : (mode === 'GRID' || mode === 'MOSAIC') ? 'GRID' : null
  return stored && keys.includes(stored) ? stored : defaultLayoutKey(first)
}

/** The PATCH `layout` block for a picker key (the same shape `PATCH /posts/{id}/layout` takes). */
export function layoutShapeOf(key: string | null, count: number): LayoutShape | null {
  if (!key) return null
  const { mode, arrangement } = layoutFromKey(key as ComposeLayoutKey, count)
  return { mode, arrangement: arrangement ?? 'AUTO' }
}

/* ---------- location ---------- */

/** A coordinate pair the server will accept: lat within -90..90, lng within -180..180, both finite numbers. Anything
 *  else is dropped (never clamped: a wrong place is worse than none). Clearing a place is sending `null`. */
export function safeGeo(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const a = typeof lat === 'string' && lat.trim() !== '' ? Number(lat) : lat
  const b = typeof lng === 'string' && lng.trim() !== '' ? Number(lng) : lng
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return null
  if (a < -90 || a > 90 || b < -180 || b > 180) return null
  return { lat: a, lng: b }
}

/* ---------- cover ---------- */

/** The cover URL of a finished image upload, EXACTLY as the server returned it (never built or edited here), and only
 *  when the upload is finished and not refused. Null otherwise: the screen then asks for another picture. */
export function coverUrlFrom(uploaded: any): string | null {
  const status = String(uploaded?.status || '').toUpperCase()
  if (status && !['READY', 'APPROVED', 'COMPLETE', 'COMPLETED', 'PARTIAL'].includes(status)) return null
  const renditions: any[] = Array.isArray(uploaded?.renditions) ? uploaded.renditions : []
  const main = renditions.find(r => r?.label === 'original') || renditions[0]
  const url = main?.url || uploaded?.url
  return typeof url === 'string' && url ? url : null
}
