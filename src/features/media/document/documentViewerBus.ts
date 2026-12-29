/* =========================================================
   openDocument() — the ONE way a screen opens a PDF or other document inside
   the app (owner, 2026-12-27: "every pdf … must be read in the application").
   A single <DocumentViewerHost/> in the app shell draws it, so research
   sources, Q&A files and sources, profile documents, chat files and post
   attachments all read the same way.

   · Only http(s) addresses open; anything else returns false.
   · Two fast taps open ONE reader: a request while one is open is ignored.
   ========================================================= */
import React from 'react'
import * as WebBrowser from '@/shared/device/web-browser'
import { isDocument, isWebUrl } from './documentKind'

export interface DocumentRequest {
  key: number
  url: string
  name: string
  mime: string | null
  size: number | null
}

export interface DocumentInput {
  url: string | null | undefined
  name?: string | null
  mime?: string | null
  size?: number | null
}

let current: DocumentRequest | null = null
let seq = 0
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }
function subscribe(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The file name a URL ends in, decoded, for a reader title when the caller has none. */
function nameFromUrl(url: string): string {
  const last = url.split(/[?#]/)[0].split('/').pop() || ''
  try { return decodeURIComponent(last) } catch { return last }
}

export function openDocument(doc: DocumentInput): boolean {
  const url = String(doc.url || '').trim()
  if (current || !isWebUrl(url)) return false
  current = {
    key: ++seq,
    url,
    name: String(doc.name || '').trim() || nameFromUrl(url) || 'Document',
    mime: doc.mime || null,
    size: doc.size ?? null,
  }
  emit()
  return true
}

export function closeDocument() {
  if (!current) return
  current = null
  emit()
}

export function useDocumentRequest(): DocumentRequest | null {
  return React.useSyncExternalStore(subscribe, () => current, () => current)
}

/**
 * Open what a tapped file, source or link points at, inside the app: a document in the reader, a web page in the
 * in-app browser. Returns false when there is nothing to open.
 */
export async function openResource(url: string | null | undefined, hint: Omit<DocumentInput, 'url'> = {}): Promise<boolean> {
  const u = String(url || '').trim()
  if (!isWebUrl(u)) return false
  if (isDocument({ url: u, name: hint.name, mime: hint.mime })) return openDocument({ ...hint, url: u })
  try { await WebBrowser.openBrowserAsync(u) } catch { return false }
  return true
}
