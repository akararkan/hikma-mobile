// Media viewer + dots brief (docs/media/BRIEF.md, Appendix A) — copied as is; the brief's 16 tests guard it.
// Pure logic for: (1) when a post shows page dots, (2) which dots to draw, (3) which media may open.
// No React / React Native imports on purpose. Same file works in the app and on web.

/** Posts with at least this many media items (images + videos together) show dots by default. */
export const MIN_MEDIA_FOR_DOTS = 2;

/** Dots are drawn from the media COUNT in the post data, so they appear before any image has loaded. */
export function shouldShowDots(count: number, min: number = MIN_MEDIA_FOR_DOTS): boolean {
  return Number.isInteger(count) && Number.isInteger(min) && min >= 2 && count >= min;
}

export type DotSize = 'full' | 'medium' | 'small';
export interface Dot {
  readonly index: number;
  readonly active: boolean;
  readonly size: DotSize;
}

/**
 * Returns the dots to draw. Up to `maxVisible` dots are shown; with more media the window slides
 * with the active item and the dots at a cut edge shrink (small, then medium), so users see
 * there is more. The active dot is always full size. Indexes are LOGICAL (RTL mirroring is the
 * layout's job, not this function's).
 */
export function dotWindow(count: number, active: number, maxVisible: number = 5): readonly Dot[] {
  if (!Number.isInteger(count) || count < 1) return [];
  const max = Math.max(3, Math.floor(Number.isFinite(maxVisible) ? maxVisible : 5));
  const a = Number.isFinite(active) ? Math.min(Math.max(Math.trunc(active), 0), count - 1) : 0;
  const shown = Math.min(count, max);
  const start = count <= max ? 0 : Math.min(Math.max(a - Math.floor(max / 2), 0), count - max);
  const cutBefore = start > 0;
  const cutAfter = start + shown < count;
  const out: Dot[] = [];
  for (let i = 0; i < shown; i++) {
    const index = start + i;
    let size: DotSize = 'full';
    if (cutBefore && i === 0) size = 'small';
    else if (cutBefore && i === 1) size = 'medium';
    if (cutAfter && i === shown - 1) size = 'small';
    else if (cutAfter && i === shown - 2 && size === 'full') size = 'medium';
    if (index === a) size = 'full';
    out.push({ index, active: index === a, size });
  }
  return out;
}

/** Page index from a horizontal scroll offset. Clamped; safe for zero width and NaN. */
export function pageFromOffset(offset: number, pageWidth: number, count: number): number {
  if (!Number.isInteger(count) || count < 1) return 0;
  if (!Number.isFinite(offset) || !Number.isFinite(pageWidth) || pageWidth <= 0) return 0;
  return Math.min(Math.max(Math.round(offset / pageWidth), 0), count - 1);
}

export interface MediaItem {
  readonly kind: 'image' | 'video';
  readonly url?: string | null;
  /** Moderation / processing state from the server. Only 'approved' media may be opened. */
  readonly status?: string | null;
}

/** An item opens in the full-screen viewer only when it is approved and has an address. */
export function isViewerOpenable(item: MediaItem): boolean {
  return item.status === 'approved' && typeof item.url === 'string' && item.url.length > 0;
}

/** Items the viewer can page through, keeping the original index so the tapped item opens first. */
export function viewerStartIndex(items: readonly MediaItem[], tapped: number): number {
  const openable: number[] = [];
  items.forEach((m, i) => { if (isViewerOpenable(m)) openable.push(i); });
  const pos = openable.indexOf(tapped);
  return pos === -1 ? -1 : pos;
}
