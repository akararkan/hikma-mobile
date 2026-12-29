/* Which files the in-app document reader opens, and how each platform can show them (owner, 2026-12-27: "the
   research files and papers and every pdf source must be read in the application").
   Pure module: no React, testable with node --test. */

export type DocKind = 'pdf' | 'word' | 'sheet' | 'slides' | 'text' | 'other'
export type DocPlatform = 'ios' | 'android' | 'web' | string

export interface DocHint {
  url?: string | null
  name?: string | null
  mime?: string | null
}

const EXT: Record<string, DocKind> = {
  pdf: 'pdf',
  doc: 'word', docx: 'word', rtf: 'word', odt: 'word', pages: 'word',
  xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet', numbers: 'sheet',
  ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
  txt: 'text', md: 'text',
}

const MIME: [RegExp, DocKind][] = [
  [/^application\/pdf$/i, 'pdf'],
  [/msword|wordprocessingml|rtf|opendocument\.text|apple\.pages/i, 'word'],
  [/ms-excel|spreadsheetml|text\/csv|opendocument\.spreadsheet|apple\.numbers/i, 'sheet'],
  [/ms-powerpoint|presentationml|opendocument\.presentation|apple\.keynote/i, 'slides'],
  [/^text\/(plain|markdown)$/i, 'text'],
]

/** The extension of a file name or of a URL's path (query and fragment ignored), lower-case. */
export function extensionOf(s: string | null | undefined): string {
  const path = String(s || '').split(/[?#]/)[0]
  const last = path.split('/').pop() || ''
  const dot = last.lastIndexOf('.')
  return dot > 0 ? last.slice(dot + 1).toLowerCase() : ''
}

/** What kind of document this is: the MIME type first, then the file name, then the address. */
export function docKindOf(hint: DocHint): DocKind {
  const mime = String(hint.mime || '').split(';')[0].trim()
  if (mime) for (const [re, kind] of MIME) if (re.test(mime)) return kind
  return EXT[extensionOf(hint.name)] || EXT[extensionOf(hint.url)] || 'other'
}

/** A document the reader should open (rather than a web page, an image or a video). */
export function isDocument(hint: DocHint): boolean {
  return docKindOf(hint) !== 'other'
}

/** Only web addresses are ever loaded into the reader. */
export function isWebUrl(url: string | null | undefined): boolean {
  return /^https?:\/\/[^\s/]+/i.test(String(url || ''))
}

/**
 * Whether this platform draws the document itself, inside the app.
 *  · iOS: the system web view draws PDF, Office and text files.
 *  · web: the browser draws PDF and text in a frame.
 *  · Android: its web view draws none of them (it hands them to a download), so the reader shows the file card
 *    with "Open with…" until an in-app PDF renderer is added.
 */
export function rendersInline(kind: DocKind, platform: DocPlatform): boolean {
  if (kind === 'other') return false
  if (platform === 'ios') return true
  if (platform === 'web') return kind === 'pdf' || kind === 'text'
  return false
}

const LABEL: Record<DocKind, string> = {
  pdf: 'PDF', word: 'Document', sheet: 'Spreadsheet', slides: 'Slides', text: 'Text', other: 'File',
}

/** A short type label for the reader's header ("PDF · 2.4 MB"). */
export function docLabel(kind: DocKind): string {
  return LABEL[kind]
}
