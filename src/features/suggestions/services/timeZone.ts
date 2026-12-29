/* The phone's time zone, sent to the server when it changes, so quiet hours and the weekly digest follow the
   phone and not the server (BRIEF §6.3 "Time zone"). Remembered locally: one PATCH per change, not per launch. */
import { api } from '@/shared/api'
import { storage } from '@/shared/storage/storage.js'

const KEY = 'nibras:suggest-tz-sent'

export function deviceTimeZone(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null } catch { return null }
}

let inFlight = false

export async function sendTimeZoneIfChanged(serverTimeZone?: string | null): Promise<void> {
  const tz = deviceTimeZone()
  if (!tz || inFlight) return
  let sent: string | null = null
  try { sent = storage.getItem(KEY) } catch { /* no store: compare with the server only */ }
  if (tz === (serverTimeZone ?? sent)) return
  inFlight = true
  try {
    await api.suggestions.updateSettings({ timeZone: tz })
    try { storage.setItem(KEY, tz) } catch { /* sent again next time */ }
  } catch { /* the next launch tries again */ } finally { inFlight = false }
}
