/* =========================================================
   layoutMessages — the pure grouping function of the message list
   (Notifications / Share / Chat UX brief §16.1).

   Input is sorted OLDEST FIRST; output has exactly one row per message.
   Two messages share a visual group when ALL of these hold: same sender,
   both user messages (not system events), same local calendar day, and a
   gap of at most `groupGapMs` (default 5 min). Time zones are handled by
   the injected `dayKey`, so the function itself is deterministic and runs
   under plain Node — web and mobile share it.

   It is the single source of truth for: grouped bubble corners
   (`position`), the day pill (`showDateSeparator`), the sender name and
   avatar of GROUP chats, and where the time sits (`showTime`).
   ========================================================= */

export type MessageKind = 'user' | 'system'

export type Msg = {
  id: string
  senderId: string
  createdAt: number // epoch milliseconds
  kind: MessageKind
}

export type Position = 'single' | 'first' | 'middle' | 'last'

export type Row = {
  message: Msg
  position: Position
  showDateSeparator: boolean
  showSenderName: boolean
  showAvatar: boolean
  showTime: boolean
}

export type LayoutOptions = {
  meId: string
  isGroup: boolean
  groupGapMs: number
  /** Returns the local calendar day of a timestamp, for example "2026-12-22". */
  dayKey: (epochMs: number) => string
}

/** §25 #18 — the recommended default. */
export const DEFAULT_GROUP_GAP_MS = 5 * 60 * 1000

function continues(prev: Msg | undefined, cur: Msg, o: LayoutOptions): boolean {
  return (
    prev !== undefined &&
    prev.kind === 'user' &&
    cur.kind === 'user' &&
    prev.senderId === cur.senderId &&
    o.dayKey(prev.createdAt) === o.dayKey(cur.createdAt) &&
    cur.createdAt - prev.createdAt <= o.groupGapMs
  )
}

/** Input must be sorted oldest first. Output has one row per message. */
export function layoutMessages(messages: readonly Msg[], o: LayoutOptions): Row[] {
  return messages.map((cur, i) => {
    const prev = messages[i - 1]
    const next = messages[i + 1]
    const joinsPrev = continues(prev, cur, o)
    const joinsNext = next !== undefined && continues(cur, next, o)

    let position: Position = 'single'
    if (joinsPrev && joinsNext) position = 'middle'
    else if (joinsPrev) position = 'last'
    else if (joinsNext) position = 'first'

    const received = cur.kind === 'user' && cur.senderId !== o.meId
    const isGroupStart = position === 'first' || position === 'single'
    const isGroupEnd = position === 'last' || position === 'single'

    return {
      message: cur,
      position,
      showDateSeparator: prev === undefined || o.dayKey(prev.createdAt) !== o.dayKey(cur.createdAt),
      showSenderName: o.isGroup && received && isGroupStart,
      showAvatar: o.isGroup && received && isGroupEnd,
      showTime: cur.kind === 'user' && isGroupEnd,
    }
  })
}

/** Local calendar day as `YYYY-MM-DD` — the default `dayKey` (a device time zone; tests inject their own). */
export function localDayKey(epochMs: number): string {
  const d = new Date(epochMs)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
