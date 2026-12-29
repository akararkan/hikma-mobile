/* =========================================================
   Translated captions (Reels Viewer §5.1 P2 "Translate caption").

   The More sheet asks the server once per reel and language
   (POST /reels/{id}/translate, REELS_VIEWER.md v2 §F); the card
   shows the translation in place of the caption with a
   "Translated · Show original" line. A tiny external store, so
   the sheet and the card agree without threading props through
   the pager. Session memory only — a translation is never
   persisted on the device.
   ========================================================= */
import React from 'react'

export interface CaptionTranslation {
  text: string
  from: string | null
  /** false = the viewer tapped "Show original". */
  showing: boolean
}

let state: Record<string, CaptionTranslation> = {}
const subs = new Set<() => void>()
const emit = () => { for (const s of subs) s() }

export function setCaptionTranslation(postId: string, text: string, from: string | null): void {
  state = { ...state, [postId]: { text, from, showing: true } }
  emit()
}

export function toggleCaptionTranslation(postId: string): void {
  const cur = state[postId]
  if (!cur) return
  state = { ...state, [postId]: { ...cur, showing: !cur.showing } }
  emit()
}

export function captionTranslationOf(postId: string): CaptionTranslation | null {
  return state[postId] ?? null
}

export function useCaptionTranslation(postId: string): CaptionTranslation | null {
  return React.useSyncExternalStore(
    cb => { subs.add(cb); return () => { subs.delete(cb) } },
    () => state[postId] ?? null,
    () => state[postId] ?? null,
  )
}
