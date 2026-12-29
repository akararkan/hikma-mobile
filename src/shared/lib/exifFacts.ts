/* =========================================================
   exifFacts — the few things the app needs from a photo's EXIF,
   and nothing else (docs/fixes/BRIEF.md §4.3).

   The picker's EXIF dictionary can hold the exact place a photo
   was taken. The app keeps only: the orientation number, whether
   location is present (a yes/no, never the coordinates), and
   which camera took it when the OS says so (iOS lens name). The
   full dictionary is dropped at once, so it can never reach a
   draft on disk, a log or a request.

   Pure: node --test runs it.
   ========================================================= */
import type { Facing } from './imageOrientation.ts'

export interface ExifFacts {
  /** 1..8; 1 when absent or damaged (§9 #4, #5). */
  readonly orientation: number
  /** Any GPS tag is present. */
  readonly location: boolean
  /** 'front' / 'back' when the OS names the lens; null when it does not (Android, web). */
  readonly facing: Facing | null
}

type Dict = Record<string, unknown>
const isDict = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v)

function orientationOf(e: Dict): number {
  const raw = e['Orientation'] ?? (isDict(e['{TIFF}']) ? (e['{TIFF}'] as Dict)['Orientation'] : undefined)
  const n = typeof raw === 'string' ? Number(raw) : raw
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 8 ? n : 1
}

function hasLocation(e: Dict): boolean {
  if (isDict(e['{GPS}']) && Object.keys(e['{GPS}'] as Dict).length) return true
  return Object.keys(e).some(k => /^GPS/i.test(k) && e[k] !== null && e[k] !== undefined && e[k] !== '')
}

function facingOf(e: Dict): Facing | null {
  const sub = isDict(e['{Exif}']) ? (e['{Exif}'] as Dict) : {}
  const lens = e['LensModel'] ?? sub['LensModel']
  if (typeof lens !== 'string' || !lens) return null
  if (/\bfront\b/i.test(lens)) return 'front'
  if (/\bback\b|\brear\b/i.test(lens)) return 'back'
  return null
}

export function exifFacts(exif: unknown): ExifFacts | null {
  if (!isDict(exif)) return null
  return { orientation: orientationOf(exif), location: hasLocation(exif), facing: facingOf(exif) }
}

/** Formats that can carry EXIF. PNG and GIF are left alone (PNG eXIf is rare; GIF is never re-encoded). */
export function mayCarryExif(mime: string, name: string): boolean {
  if (/^image\/(jpe?g|heic|heif|webp|tiff)$/i.test(mime)) return true
  if (mime) return false
  return /\.(jpe?g|heic|heif|webp|tiff?)$/i.test(name)
}

/**
 * Must this photo be re-encoded before upload, even when that is not a size saving?
 * Yes when it may carry location or a rotation tag: orientation is applied by the re-encode, THEN the metadata
 * is gone (§4.3 step 3). Only a photo whose facts are known to be clean may travel as-is.
 */
export function mustRewrite(mime: string, name: string, facts: ExifFacts | null | undefined): boolean {
  if (!mayCarryExif(mime, name)) return false
  if (!facts) return true
  return facts.location || facts.orientation !== 1
}
