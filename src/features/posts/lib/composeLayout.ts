/* =========================================================
   Composer media layout — the picker's model (2026-12-25).

   The "New post" screen shows the picked photos and videos the way
   the feed card will draw them (same resolveMediaLayout, same
   MediaLayoutView). With several, the author picks one of:

     COLUMNS  first item tall on the leading side, the rest stacked
              beside it (two: side by side)
     ROWS     first item wide on top, the rest in a row under it
              (two: one above the other)
     GRID     2 x 2 (four or more; five or more add +N)
     SLIDES   one at a time, swipe sideways (CAROUSEL)

   Default, like the big social apps: a tall first picture → COLUMNS,
   a wide or square one → ROWS. The choice is saved after the post is
   created (PATCH /posts/{id}/layout), as GRID / MOSAIC + arrangement
   or CAROUSEL — the server keeps it and every client draws it.
   ========================================================= */
import type { TileArrangement } from '@/shared/lib/mediaLayout'

export type ComposeLayoutKey = 'COLUMNS' | 'ROWS' | 'GRID' | 'SLIDES'

/** The picker's options for this many items (none for a lone one). */
export function layoutKeysFor(count: number): ComposeLayoutKey[] {
  if (count < 2) return []
  return count >= 4 ? ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'] : ['COLUMNS', 'ROWS', 'SLIDES']
}

/** Tall first picture → COLUMNS; wide, square or unknown → ROWS. */
export function defaultLayoutKey(first?: { width?: number | null; height?: number | null } | null): ComposeLayoutKey {
  const w = Number(first?.width) || 0
  const h = Number(first?.height) || 0
  return w > 0 && h > w * 1.05 ? 'COLUMNS' : 'ROWS'
}

/** The author's pick, kept while it still applies to the item count; else the default for the first item. */
export function activeLayoutKey(
  picked: ComposeLayoutKey | null | undefined,
  count: number,
  first?: { width?: number | null; height?: number | null } | null,
): ComposeLayoutKey | null {
  const keys = layoutKeysFor(count)
  if (!keys.length) return null
  return picked && keys.includes(picked) ? picked : defaultLayoutKey(first)
}

/** Picker key → the server's layout mode + tile arrangement. */
export function layoutFromKey(
  key: ComposeLayoutKey | null | undefined,
  count: number,
): { mode: 'SINGLE' | 'CAROUSEL' | 'GRID' | 'MOSAIC'; arrangement: TileArrangement | null } {
  if (count < 2 || !key) return { mode: count < 2 ? 'SINGLE' : 'CAROUSEL', arrangement: null }
  if (key === 'SLIDES') return { mode: 'CAROUSEL', arrangement: null }
  const mode = count > 4 ? 'MOSAIC' : 'GRID'
  return { mode, arrangement: key === 'COLUMNS' || key === 'ROWS' ? key : null }
}
