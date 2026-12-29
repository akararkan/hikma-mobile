/* =========================================================
   File names as the UI shows them — pure, unit-tested.

   The server already sanitizes names (FileNameSanitizer), but
   messages sent before that, forwarded copies and legacy refs
   can still carry direction-override characters, and a name like
   "invoice‮gnp.exe" displays as "invoice exe.png" — the
   classic extension disguise. So the client strips them too,
   defensively, and truncates in the MIDDLE so the extension is
   never what gets hidden.
   ========================================================= */

/** U+202A–202E, U+2066–2069, U+200E/F, U+061C — everything that can reorder or hide what follows. ZWNJ (U+200C)
 *  is deliberately kept: Persian and Kurdish spelling needs it. */
const BIDI_CONTROLS = /[‪-‮⁦-⁩‎‏؜​‍⁠﻿]/g
 
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g

export const stripBidi = (s: string) => String(s || '').replace(BIDI_CONTROLS, '').replace(CONTROL_CHARS, '')

export const FSI = '⁨'
export const PDI = '⁩'
/** Wrap inserted text so its own direction cannot leak into the sentence around it. */
export const isolate = (s: string) => `${FSI}${s}${PDI}`

const splitExt = (name: string): [string, string] => {
  const i = name.lastIndexOf('.')
  return i > 0 && i < name.length - 1 && name.length - i <= 9 ? [name.slice(0, i), name.slice(i)] : [name, '']
}

/** Safe, middle-ellipsized display name: the extension always survives. Counts code points, not UTF-16 units. */
export function displayFileName(raw: string | null | undefined, max = 34): string {
  const clean = stripBidi(String(raw || '')).trim() || 'file'
  const [stem, ext] = splitExt(clean)
  const chars = Array.from(stem)
  const room = Math.max(4, max - Array.from(ext).length)
  if (chars.length <= room) return stem + ext
  const head = Math.ceil((room - 1) * 0.6)
  const tail = room - 1 - head
  return chars.slice(0, head).join('') + '…' + chars.slice(chars.length - tail).join('') + ext
}

export function fileSizeLabel(bytes: number | null | undefined): string {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  const mb = n / (1024 * 1024)
  return `${mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`
}

export type FileGlyph = 'pdf' | 'doc' | 'sheet' | 'slides' | 'archive' | 'text' | 'audio' | 'video' | 'image' | 'file'

const GLYPHS: Record<string, FileGlyph> = {
  pdf: 'pdf', doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc',
  xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet',
  ppt: 'slides', pptx: 'slides', odp: 'slides',
  zip: 'archive', rar: 'archive', '7z': 'archive', gz: 'archive', tar: 'archive',
  txt: 'text', md: 'text', json: 'text',
  mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', opus: 'audio', flac: 'audio',
  mp4: 'video', mov: 'video', webm: 'video',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image',
}
export function fileGlyph(name: string | null | undefined, mime?: string | null): FileGlyph {
  const ext = String(name || '').toLowerCase().split('.').pop() || ''
  if (GLYPHS[ext]) return GLYPHS[ext]
  const m = String(mime || '')
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('video/')) return 'video'
  if (m.startsWith('image/')) return 'image'
  if (m === 'application/pdf') return 'pdf'
  return 'file'
}
