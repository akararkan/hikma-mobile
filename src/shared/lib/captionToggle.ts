/* =========================================================
   Caption expand / collapse rules (pure — node-testable).

   The Instagram pattern: a caption is clamped to N lines with the platform's own
   ellipsis; the text ITSELF is the control (there is no separate "See more" label).
   It is only a control when the full text really needs more than N lines.
   ========================================================= */

/** Characters that fill ~2 lines before the first real measurement lands. */
const FALLBACK_CHARS_PER_LINE = 45

/**
 * Whether a caption clamped to `maxLines` hides anything.
 * @param measuredLines the true line count of the FULL text at the caption's width (from an invisible
 *   twin's `onTextLayout`), or null before it has been measured.
 */
export function captionOverflows(measuredLines: number | null | undefined, text: string | null | undefined, maxLines = 2): boolean {
  const s = String(text ?? '').trim()
  if (!s || maxLines <= 0) return false
  if (measuredLines != null) return measuredLines > maxLines
  const hardLines = s.split(/\r\n?|\n/).filter(l => l.trim() !== '').length
  return hardLines > maxLines || s.length > FALLBACK_CHARS_PER_LINE * maxLines
}

export interface CaptionState { expanded: boolean }

/** What a tap on the caption text does. A caption that fits is NOT a control: the tap falls through to the host
 *  (a card opens its post). A caption that overflows toggles; `collapseOnTap=false` makes expanding one-way. */
export type CaptionTap = 'expand' | 'collapse' | 'passthrough'

export function captionTap(overflows: boolean, expanded: boolean, collapseOnTap = true): CaptionTap {
  if (!overflows) return 'passthrough'
  if (!expanded) return 'expand'
  return collapseOnTap ? 'collapse' : 'passthrough'
}

/** Accessibility for the caption text: a button only while it is a control. */
export function captionA11y(overflows: boolean, expanded: boolean, labels: { expand: string; collapse: string }) {
  if (!overflows) return { role: undefined, hint: undefined, state: undefined } as const
  return { role: 'button', hint: expanded ? labels.collapse : labels.expand, state: { expanded } } as const
}
