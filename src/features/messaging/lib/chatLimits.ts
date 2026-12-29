/* =========================================================
   Chat attachment limits — pure, no imports, unit-tested
   (chatLib.test.mjs).

   The server is the authority (413 / CHAT_* codes); this is the
   courtesy that stops a doomed 50 MB upload before it starts and
   says why in words. Defaults mirror nibras.chat.media.limits
   (backend docs/chat/CHAT_MEDIA_LOCATION.md §2).
   ========================================================= */

export const MB = 1024 * 1024

export const CHAT_LIMITS = {
  voiceMaxSeconds: 15 * 60,
  voiceMinMs: 1000,
  voiceCountdownSeconds: 30,
  maxAttachments: 10,
  maxPhotos: 10,
  photoBytes: 25 * MB,
  /** The platform-wide video rule: 30 MiB exactly. */
  videoBytes: 31_457_280,
  fileBytes: 50 * MB,
  audioBytes: 50 * MB,
  captionChars: 1024,
} as const

export type AttachKind = 'IMAGE' | 'VIDEO' | 'VOICE' | 'AUDIO_FILE' | 'FILE'

/** Refused at declare time whatever the bytes are (server: ChatFileTypePolicy). */
export const BLOCKED_EXTENSIONS = new Set([
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'js', 'jar', 'apk', 'dmg', 'sh', 'lnk',
  'pif', 'vbe', 'wsf', 'hta', 'cpl', 'reg', 'dll', 'appx', 'deb', 'rpm', 'iso',
])

export const extensionOf = (name?: string | null): string => {
  const n = String(name || '')
  const i = n.lastIndexOf('.')
  return i > 0 && i < n.length - 1 ? n.slice(i + 1).toLowerCase() : ''
}

/** The wire kind for a picked file. A voice note is only ever made by the recorder (`forceVoice`). */
export function kindOfFile(mime?: string | null, name?: string | null, forceVoice = false): AttachKind {
  if (forceVoice) return 'VOICE'
  const m = String(mime || '').toLowerCase()
  const ext = extensionOf(name)
  if (m.startsWith('image/') && m !== 'image/svg+xml') return 'IMAGE'
  if (m.startsWith('video/')) return 'VIDEO'
  if (m.startsWith('audio/')) return 'AUDIO_FILE'
  if (!m) {
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif'].includes(ext)) return 'IMAGE'
    if (['mp4', 'mov', 'm4v', 'webm'].includes(ext)) return 'VIDEO'
    if (['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac'].includes(ext)) return 'AUDIO_FILE'
  }
  return 'FILE'
}

export interface PickedLike {
  uri?: string
  name?: string | null
  fileName?: string | null
  mimeType?: string | null
  type?: string | null
  size?: number | null
  fileSize?: number | null
}

export type LimitCode =
  | 'EMPTY' | 'TOO_LARGE' | 'TOO_MANY' | 'TOO_MANY_PHOTOS' | 'BLOCKED_TYPE' | 'CAPTION_TOO_LONG' | 'VOICE_TOO_LONG' | 'VOICE_TOO_SHORT'

export interface LimitProblem {
  code: LimitCode
  /** Index into the selection the problem is about (absent for whole-selection problems). */
  index?: number
  name?: string
  maxBytes?: number
  receivedBytes?: number
  max?: number
}

const nameOf = (p: PickedLike) => String(p.name || p.fileName || '')
const mimeOf = (p: PickedLike) => String(p.mimeType || (typeof p.type === 'string' && p.type.includes('/') ? p.type : '') || '')
const sizeOf = (p: PickedLike) => Number(p.size ?? p.fileSize ?? 0) || 0

export function maxBytesFor(kind: AttachKind, limits = CHAT_LIMITS): number {
  switch (kind) {
    case 'IMAGE': return limits.photoBytes
    case 'VIDEO': return limits.videoBytes
    case 'AUDIO_FILE': return limits.audioBytes
    case 'VOICE': return limits.audioBytes
    default: return limits.fileBytes
  }
}

/**
 * Judge a selection before anything is uploaded. Items that pass come back in `accepted` (order kept); every
 * problem is reported so the UI can say "report.exe can't be sent" and still send the rest.
 * `alreadyPicked` counts what the user chose earlier in the same message.
 */
export function checkSelection(
  items: PickedLike[],
  opts: { alreadyPicked?: number; caption?: string; limits?: typeof CHAT_LIMITS } = {},
): { accepted: PickedLike[]; problems: LimitProblem[] } {
  const limits = opts.limits ?? CHAT_LIMITS
  const problems: LimitProblem[] = []
  const accepted: PickedLike[] = []
  let count = opts.alreadyPicked ?? 0
  let photos = 0

  if ((opts.caption || '').length > limits.captionChars) {
    problems.push({ code: 'CAPTION_TOO_LONG', max: limits.captionChars })
  }

  items.forEach((it, index) => {
    const name = nameOf(it)
    const size = sizeOf(it)
    const kind = kindOfFile(mimeOf(it), name)
    if (BLOCKED_EXTENSIONS.has(extensionOf(name))) { problems.push({ code: 'BLOCKED_TYPE', index, name }); return }
    if (it.uri && size === 0 && (it.size === 0 || it.fileSize === 0)) { problems.push({ code: 'EMPTY', index, name }); return }
    const max = maxBytesFor(kind, limits)
    if (size > max) { problems.push({ code: 'TOO_LARGE', index, name, maxBytes: max, receivedBytes: size }); return }
    if (count >= limits.maxAttachments) { problems.push({ code: 'TOO_MANY', index, name, max: limits.maxAttachments }); return }
    if (kind === 'IMAGE') {
      if (photos >= limits.maxPhotos) { problems.push({ code: 'TOO_MANY_PHOTOS', index, name, max: limits.maxPhotos }); return }
      photos++
    }
    count++
    accepted.push(it)
  })
  return { accepted, problems }
}

export const megabytes = (bytes: number) => Math.round((bytes / MB) * 10) / 10

/** English copy (the app's own strings are English; the four-language sheet is in the backend docs). */
export function limitMessage(p: LimitProblem): string {
  const who = p.name ? `${p.name}: ` : ''
  switch (p.code) {
    case 'TOO_LARGE':
      return `${who}This file is too large. The maximum size is ${megabytes(p.maxBytes ?? 0)} MB.`
    case 'TOO_MANY': return `You can send up to ${p.max} attachments at once.`
    case 'TOO_MANY_PHOTOS': return `You can send up to ${p.max} photos at once.`
    case 'BLOCKED_TYPE': return `${who}This file type can't be sent.`
    case 'EMPTY': return `${who}This file is empty.`
    case 'CAPTION_TOO_LONG': return `The caption is too long (max ${p.max} characters).`
    case 'VOICE_TOO_LONG': return `The recording is longer than ${Math.round((p.max ?? 900) / 60)} minutes.`
    case 'VOICE_TOO_SHORT': return 'Hold the button longer to record.'
    default: return 'This can’t be sent.'
  }
}

/* ---------- voice length ---------- */

export type VoicePhase = 'recording' | 'countdown' | 'limit'

/** What the recorder UI should show at `elapsedMs`: nothing special, a last-30-seconds countdown, or stop now. */
export function voicePhase(elapsedMs: number, limits = CHAT_LIMITS): { phase: VoicePhase; secondsLeft: number } {
  const total = limits.voiceMaxSeconds * 1000
  const left = Math.max(0, total - elapsedMs)
  const secondsLeft = Math.ceil(left / 1000)
  if (left <= 0) return { phase: 'limit', secondsLeft: 0 }
  if (secondsLeft <= limits.voiceCountdownSeconds) return { phase: 'countdown', secondsLeft }
  return { phase: 'recording', secondsLeft }
}

/** A recording shorter than a second is a slip of the thumb, not a message. */
export const isTooShort = (durationMs: number, limits = CHAT_LIMITS) => durationMs < limits.voiceMinMs

/* ---------- slow mode ---------- */

/** Seconds until a non-exempt member may send again (0 = now). */
export function slowModeLeft(lastSentAt: number | null | undefined, slowModeSeconds: number, now = Date.now()): number {
  if (!slowModeSeconds || !lastSentAt) return 0
  return Math.max(0, Math.ceil((lastSentAt + slowModeSeconds * 1000 - now) / 1000))
}

/* ---------- edit / delete-for-everyone windows ---------- */

/** How long after sending the SENDER may still change a message. Mirrors the server's
 *  nibras.chat.groups.editWindowMinutes (15) and deleteForEveryoneHours (48) — GroupProperties, enforced by
 *  GroupRules.withinEditWindow / withinDeleteWindow for every conversation, direct or group. Past them the server
 *  answers 403 EDIT_WINDOW_EXPIRED / DELETE_WINDOW_EXPIRED, so the menu stops offering the action. A group admin
 *  removing SOMEONE ELSE's message is never time-bound. */
export const MESSAGE_WINDOWS = {
  editMs: 15 * 60_000,
  deleteForEveryoneMs: 48 * 60 * 60_000,
} as const

/** Is a message sent at `sentAt` still inside `windowMs`? The boundary itself is inside (the server's
 *  `!now.isAfter(createdAt + window)`). An unknown or unparseable time is left to the server: true. */
export function withinWindow(sentAt: string | number | Date | null | undefined, windowMs: number, now = Date.now()): boolean {
  if (!windowMs || windowMs <= 0 || sentAt == null || sentAt === '') return true
  const at = sentAt instanceof Date ? sentAt.getTime() : typeof sentAt === 'number' ? sentAt : Date.parse(sentAt)
  if (!Number.isFinite(at)) return true
  return now <= at + windowMs
}
