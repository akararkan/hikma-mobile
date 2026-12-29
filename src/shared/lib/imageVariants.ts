/* =========================================================
   Picking an image URL from a media item's `variants` map.

   The optimized-image pipeline (backend docs/media/IMAGE_OPTIMIZATION.md)
   adds keys named `opt{Variant}{Format}` — optMediumAvif, optMediumWebp,
   optMediumJpeg, optThumb2xWebp, optLargeAvif, optFullWebp, optShareJpeg…
   They are additive: legacy media (and old servers) only carry
   `thumb` / `feed` / `full`, so every pick here ends in that legacy key
   and finally in the item's own url. Nothing breaks when a key is absent.

   Format choice is by what THIS device decodes: AVIF is hardware/OS
   supported on iOS ≥ 16 and Android ≥ 12 (API 31); WebP everywhere we ship;
   JPEG is the universal floor.
   ========================================================= */
import { Platform, PixelRatio } from 'react-native'

type Variants = Record<string, string> | null | undefined
export type ImageUse = 'thumb' | 'feed' | 'large' | 'full' | 'share'

const iosMajor = () => parseInt(String(Platform.Version), 10) || 0
const androidApi = () => Number(Platform.Version) || 0

/** Memoised: the platform does not change under a running app. */
let avif: boolean | null = null
export function deviceDecodesAvif(): boolean {
  if (avif == null) avif = Platform.OS === 'ios' ? iosMajor() >= 16 : Platform.OS === 'android' ? androidApi() >= 31 : false
  return avif
}

/** `optMediumAvif` → preferred format order for this device. */
function formats(): ('Avif' | 'Webp' | 'Jpeg')[] {
  return deviceDecodesAvif() ? ['Avif', 'Webp', 'Jpeg'] : ['Webp', 'Jpeg']
}

const FIRST: Record<ImageUse, string[]> = {
  thumb: ['Thumb'],            // thumb@2x is tried first on dense screens, see below
  feed: ['Medium', 'Large'],
  large: ['Large', 'Medium'],
  full: ['Full', 'Large'],
  share: ['Share'],
}
const LEGACY: Record<ImageUse, string[]> = {
  thumb: ['thumb', 'feed'],
  feed: ['feed', 'full'],
  large: ['full', 'feed'],
  full: ['full', 'original', 'feed'],
  share: ['full', 'feed'],
}

/**
 * Best URL for `use` from `variants`, falling back through the legacy keys to
 * `fallback` (the item's own url). Never returns an empty string.
 */
export function pickImageUrl(variants: Variants, use: ImageUse, fallback: string): string {
  if (variants) {
    const fmts = use === 'share' ? (['Jpeg'] as const) : formats()
    const names = [...FIRST[use]]
    /* A 2x/3x screen wants the @2x thumb; a 1x one is served by plain Thumb. */
    if (use === 'thumb' && PixelRatio.get() >= 2) names.unshift('Thumb2x')
    for (const n of names) for (const f of fmts) {
      const u = variants[`opt${n}${f}`]
      if (u) return u
    }
    for (const k of LEGACY[use]) if (variants[k]) return variants[k]!
  }
  return fallback
}

/** Width/height (from the server, so the frame is the right shape BEFORE any byte arrives) → aspect ratio. */
export function ratioFromSize(width?: number | null, height?: number | null): number | null {
  return width && height && width > 0 && height > 0 ? width / height : null
}

/**
 * The optimized-pipeline URL for `use` ONLY — no legacy fallback. For surfaces whose `variants` map may belong to a
 * non-image asset (a story frame can be a video whose map has its own keys), where "fall back to the legacy `full`"
 * would be wrong. null when the server produced no `opt*` key for this item.
 */
export function pickOptimizedImageUrl(variants: Variants, use: ImageUse): string | null {
  if (!variants) return null
  const fmts = use === 'share' ? (['Jpeg'] as const) : formats()
  const names = [...FIRST[use]]
  if (use === 'thumb' && PixelRatio.get() >= 2) names.unshift('Thumb2x')
  for (const n of names) for (const f of fmts) {
    const u = variants[`opt${n}${f}`]
    if (u) return u
  }
  return null
}

/** expo-image `placeholder` for a media item: ThumbHash (optimized pipeline) first, the legacy BlurHash second, else none. */
export function placeholderOf(m?: { thumbhash?: string | null; blurhash?: string | null } | null): { thumbhash: string } | { blurhash: string } | undefined {
  if (m?.thumbhash) return { thumbhash: m.thumbhash }
  if (m?.blurhash) return { blurhash: m.blurhash }
  return undefined
}
