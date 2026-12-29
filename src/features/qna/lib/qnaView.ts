/* =========================================================
   Q&A view logic that has no UI in it — so it can be tested
   under plain Node (no `@/` alias in this file, on purpose).

   · cover geometry: every Q&A card draws its cover in ONE shape
     (16:9) so a feed of questions has a steady rhythm; the detail
     hero shows the real shape within a sane range; the composer
     crops to the card shape so what you preview is what ships.
   · answer ordering: "Top" is likes first, then newest — there is
     no "accepted" tier any more (the author does not pick a winner).
   · who may edit: the owner only — a platform admin moderates
     (takes down with a reason), never edits (RBAC).
   ========================================================= */

/** The one shape a question card draws its cover in. */
export const COVER_RATIO = 16 / 9
/** The detail hero may show the cover's own shape inside this range. */
export const HERO_RATIO_MIN = 1
export const HERO_RATIO_MAX = 2

export interface CoverLike {
  width?: number | null
  height?: number | null
  aspectRatio?: number | null
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** The cover's own width / height, or null when the server did not say. */
export function coverNaturalRatio(c: CoverLike | null | undefined): number | null {
  if (!c) return null
  if (finite(c.aspectRatio)) return c.aspectRatio
  if (finite(c.width) && finite(c.height)) return c.width / c.height
  return null
}

/** The card's cover box for a given card width. Always 16:9. */
export function cardCoverBox(cardWidth: number): { width: number; height: number } {
  const width = Math.max(0, Math.round(cardWidth))
  return { width, height: Math.round(width / COVER_RATIO) }
}

/** The hero's ratio: the cover's own shape, clamped so a panorama or a
 *  tall poster never swallows the screen. Falls back to 16:9. */
export function heroRatio(c: CoverLike | null | undefined): number {
  const r = coverNaturalRatio(c)
  if (r == null) return COVER_RATIO
  return Math.min(HERO_RATIO_MAX, Math.max(HERO_RATIO_MIN, r))
}

export interface CropRect { originX: number; originY: number; width: number; height: number }

/** The largest centred crop of a w×h picture that has the given ratio.
 *  `focalX/Y` (0..1) nudge the window toward a point of interest. Whole pixels. */
export function coverCropRect(
  srcW: number, srcH: number, ratio: number = COVER_RATIO, focalX = 0.5, focalY = 0.5,
): CropRect {
  if (!finite(srcW) || !finite(srcH) || !finite(ratio)) return { originX: 0, originY: 0, width: 0, height: 0 }
  const srcRatio = srcW / srcH
  let width = srcW
  let height = srcH
  if (srcRatio > ratio) width = Math.round(srcH * ratio)      // too wide → trim the sides
  else if (srcRatio < ratio) height = Math.round(srcW / ratio) // too tall → trim top and bottom
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  const originX = Math.round(clamp(focalX * srcW - width / 2, 0, srcW - width))
  const originY = Math.round(clamp(focalY * srcH - height / 2, 0, srcH - height))
  return { originX, originY, width: Math.min(width, srcW), height: Math.min(height, srcH) }
}

/** True when the picture is already (almost) the card shape, so no crop is needed. */
export function isCardShaped(srcW: number, srcH: number, tolerance = 0.02): boolean {
  if (!finite(srcW) || !finite(srcH)) return false
  return Math.abs(srcW / srcH - COVER_RATIO) / COVER_RATIO <= tolerance
}

/* ---- answers ---- */

export type AnswerSort = 'top' | 'newest' | 'oldest'

export interface SortableAnswer { id: string; likes?: number; createdAt?: string | null }

const time = (a: SortableAnswer) => {
  const t = a.createdAt ? Date.parse(a.createdAt) : NaN
  return Number.isFinite(t) ? t : 0
}

/** A NEW array; the paginated source array is never re-sorted in place
 *  (that would desynchronise the page counter). Stable on ties. The server sorts across pages
 *  (`?sort=`, QNA_V2 §2) with the SAME rule — top = likes desc then OLDEST first — so on a current
 *  server this is a no-op re-assertion, and on an older one (oldest-first only) it still gives the
 *  reader the order the control promises on the loaded pages. */
export function sortAnswers<T extends SortableAnswer>(items: readonly T[], mode: AnswerSort): T[] {
  const indexed = items.map((a, i) => ({ a, i }))
  indexed.sort((x, y) => {
    if (mode === 'top') {
      const d = (y.a.likes ?? 0) - (x.a.likes ?? 0)
      if (d) return d
      const t = time(x.a) - time(y.a)
      if (t) return t
    } else if (mode === 'newest') {
      const t = time(y.a) - time(x.a)
      if (t) return t
    } else {
      const t = time(x.a) - time(y.a)
      if (t) return t
    }
    return x.i - y.i
  })
  return indexed.map(e => e.a)
}

/* ---- body preview ---- */

/* ---- who may edit ---- */

export interface Capable { author?: string | null; capabilities?: { canEdit?: boolean | null } | null }
export interface ViewerLike { id?: string | null }

/** Edit / change cover / lock / delete-as-owner: the owner only — even for ADMIN.
 *  The server's own verdict wins when it sent one. */
export function canModifyQuestion(viewer: ViewerLike | null | undefined, q: Capable | null | undefined): boolean {
  if (!viewer?.id || !q) return false
  if (typeof q.capabilities?.canEdit === 'boolean') return q.capabilities.canEdit
  return !!q.author && String(q.author) === String(viewer.id)
}

/** The state a cover is in for its OWNER (the server only ever sends a status to the owner):
 *  PENDING_REVIEW → "Under review", REJECTED → "not approved, upload another". */
export function coverNotice(status: string | null | undefined, isOwner: boolean): 'review' | 'rejected' | null {
  if (!isOwner) return null
  const s = String(status || '').toUpperCase()
  if (s === 'PENDING_REVIEW' || s === 'PENDING' || s === 'PROCESSING') return 'review'
  if (s === 'REJECTED') return 'rejected'
  return null
}

export interface CoverShape { url?: string | null; status?: string | null }

/** Should a card / hero reserve a cover frame at all? Yes when there is a picture to draw, or the owner's
 *  cover is waiting for review (a calm placeholder). A rejected cover draws nothing — it "disappears". */
export function coverDrawable(c: CoverShape | null | undefined): boolean {
  if (!c) return false
  if (c.url) return true
  return coverNotice(c.status, true) === 'review'
}

/* ---- card text helpers ---- */

/** Tags a card shows on its single row, and how many were left out ("+N"). */
export function visibleTags(tags: readonly string[] | null | undefined, max = 3): { shown: string[]; more: number } {
  const list = (tags || []).filter(t => typeof t === 'string' && t.trim() !== '')
  const shown = list.slice(0, Math.max(0, max))
  return { shown, more: list.length - shown.length }
}

/** "@handle" fenced in Unicode LTR isolates (U+2066 … U+2069), so a Latin handle keeps its
 *  order and its "@" on the left inside a right-to-left line (Sorani / Arabic) and never
 *  reorders the neighbouring words. Empty handle → empty string. */
export function isolatedHandle(handle: string | null | undefined): string {
  const h = String(handle || '').replace(/^@+/, '').trim()
  return h ? `⁦@${h}⁩` : ''
}
