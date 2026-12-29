/* =========================================================
   The 30 MiB video rule, on the device.

   The server limit (nibras.video.limits.max-upload-bytes =
   31,457,280 bytes = 30 MiB) is authoritative; this file is the
   courtesy half: it refuses a doomed video BEFORE the upload
   starts, says why in the reader's language, and offers a way
   out (Trim) instead of a dead end.

   A file of exactly 31,457,280 bytes is accepted; one byte more
   is refused — the same boundary arithmetic as the backend's
   VideoLimits.

   NATIVE LIMIT, STATED PLAINLY: this app has no on-device video
   transcoder (adding one is a native dependency this change was
   told not to introduce). "Reduce size" therefore means TRIM:
   the system picker's own editor (iOS) cuts the clip, and we
   hand it a duration that should fit. A real "re-encode at a
   high-quality setting" needs a native module — see
   docs/media/VIDEO_COMPRESSION.md ("Client integration").
   ========================================================= */
import * as ImagePicker from '@/shared/device/image-picker'

export const VIDEO_MAX_BYTES = 31_457_280
const MB = 1024 * 1024

export type VideoLang = 'en' | 'ar' | 'ckb' | 'kmr'

/** The app's `prefs.language` → a language we have words for. */
export function videoLangOf(language?: string | null): VideoLang {
  const l = String(language || '').toUpperCase()
  if (l === 'AR') return 'ar'
  if (l === 'KU' || l === 'CKB') return 'ckb'      // the app's "KU" is Sorani
  if (l === 'KMR' || l === 'KU-KMR') return 'kmr'
  return 'en'
}

/** "30 MB" for whole mebibytes, otherwise one decimal — the same rule as the backend's humanMb(). */
export function formatMb(bytes: number): string {
  const mib = bytes / MB
  return Math.abs(mib - Math.round(mib)) < 1e-9 ? `${Math.round(mib)} MB` : `${mib.toFixed(1)} MB`
}

/* The spec's own drafts (§3.3) — DRAFTS: they need a native proofreader (Sorani: the project glossary and the Kurdish
   Academy standard). Any string without a reviewed translation falls back to English, never to a guess. */
const TOO_LARGE: Record<VideoLang, string> = {
  en: 'Video is too large. The maximum size is {max}.',
  ar: 'حجم الفيديو كبير جدًا. الحد الأقصى هو {max}.',
  ckb: 'قەبارەی ڤیدیۆکە زۆر گەورەیە. زۆرترین قەبارە {max}.',
  kmr: 'Mezinahiya vîdyoyê pir mezin e. Mezinahiya herî zêde {max} ye.',
}

const OTHER: Record<string, Partial<Record<VideoLang, string>> & { en: string }> = {
  SIZE_MISMATCH: { en: 'The uploaded video does not match its declared size. Please try again.', ar: 'حجم الفيديو المرفوع لا يطابق الحجم المُعلن. يرجى المحاولة مرة أخرى.' },
  UNSUPPORTED_FORMAT: { en: 'This video format is not supported.', ar: 'صيغة الفيديو هذه غير مدعومة.' },
  INVALID_VIDEO: { en: 'This file is not a valid video or is damaged.', ar: 'هذا الملف ليس فيديو صالحًا أو أنه تالف.' },
  DURATION_TOO_LONG: { en: 'This video is longer than the allowed duration.', ar: 'مدة هذا الفيديو أطول من المدة المسموحة.' },
  TARGET_UNREACHABLE: { en: 'This video cannot be made small enough without visibly reducing its quality. Try trimming it.', ar: 'لا يمكن تصغير هذا الفيديو بما يكفي دون خفض جودته بشكل ملحوظ. جرّب اقتطاعه.' },
}

export function videoTooLargeText(lang: VideoLang = 'en', maxBytes: number = VIDEO_MAX_BYTES): string {
  return TOO_LARGE[lang].replace('{max}', formatMb(maxBytes))
}

/** The picked video's size next to the limit: "This video is 45 MB. The maximum size is 30 MB." */
export function videoSizeLine(bytes: number, maxBytes: number = VIDEO_MAX_BYTES): string {
  return `This video is ${formatMb(bytes)}. The maximum size is ${formatMb(maxBytes)}.`
}

const VIDEO_CODES = new Set(['VIDEO_TOO_LARGE', 'SIZE_MISMATCH', 'UNSUPPORTED_FORMAT', 'INVALID_VIDEO', 'DURATION_TOO_LONG', 'TARGET_UNREACHABLE'])

/** An error from the upload path that carries the video contract (413 VIDEO_TOO_LARGE, …). */
export function isVideoUploadError(e: any): boolean { return VIDEO_CODES.has(String(e?.code || '')) }

export function isVideoTooLarge(e: any): boolean { return String(e?.code || '') === 'VIDEO_TOO_LARGE' }

/** The localised sentence for a video upload error; falls back to the server's own text for anything else. */
export function videoErrorText(e: any, lang: VideoLang = 'en'): string {
  const code = String(e?.code || '')
  if (code === 'VIDEO_TOO_LARGE') {
    const max = Number(e?.details?.maxBytes ?? e?.payload?.details?.maxBytes) || VIDEO_MAX_BYTES
    return videoTooLargeText(lang, max)
  }
  const t = OTHER[code]
  return t ? (t[lang] ?? t.en) : String(e?.message || 'This video could not be uploaded.')
}

/** About how many seconds of THIS clip fit under the limit (10 % headroom for container + audio), or null when unknown. */
export function secondsThatFit(bytes: number, durationMs?: number | null, maxBytes: number = VIDEO_MAX_BYTES): number | null {
  if (!bytes || !durationMs || durationMs <= 0) return null
  const s = Math.floor((durationMs / 1000) * (maxBytes / bytes) * 0.9)
  return s >= 1 ? s : 1
}

/** Re-opens the library on the video editor so the person can trim the clip; the result is checked by the caller. */
export async function pickTrimmedVideo(maxSeconds?: number | null): Promise<ImagePicker.ImagePickerAsset | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsEditing: true,                       // iOS: the system trim UI. Android: the picker ignores it for video.
    allowsMultipleSelection: false,
    ...(maxSeconds ? { videoMaxDuration: maxSeconds } : {}),
  })
  return res.canceled || !res.assets?.length ? null : res.assets[0]!
}
