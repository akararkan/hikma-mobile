/* =========================================================
   ONE accessible element per message (brief §24.1): sender, time, what the
   message IS (text or a description of the attachment), reactions, status.
   Example: "Hawre, 10:32, photo, 2 reactions, read". Pure: the caller passes
   already-localised pieces, this only orders and joins them.
   ========================================================= */
export interface A11yParts {
  sender: string
  time: string
  /** The text, or the localised attachment noun ("photo", "voice message, 0:14"). */
  content: string
  reactions?: string | null
  status?: string | null
  /** Forwarded / edited / pinned markers, already localised. */
  flags?: readonly string[]
}

export function messageA11yLabel(p: A11yParts, sep = ', '): string {
  return [p.sender, p.time, p.content, ...(p.flags ?? []), p.reactions, p.status].filter((x): x is string => !!x && x.trim() !== '').join(sep)
}

/** Voice messages announce their duration: 74 s → "1:14". */
export function spokenDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
