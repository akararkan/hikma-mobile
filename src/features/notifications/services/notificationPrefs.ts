/* HTTP client for the v2 notification settings (contract §3). Mock mode keeps an in-memory document so the screen works
   without a server; an older server (404) reads as the §5.1 defaults and writes are best effort. */
import { http, isNotFound } from '@/shared/api'
import { mockEnabled } from '@/shared/api/mockFlag.js'
import { defaultPrefs, withCategory, type PauseDuration, type PrefsDoc } from '../lib/preferences'

let mockDoc: PrefsDoc = defaultPrefs()
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }

export const notificationPrefs = {
  async get(): Promise<PrefsDoc> {
    if (mockEnabled()) return mockDoc
    try { return await http.get('/api/v1/notification-settings') as PrefsDoc } catch (e) {
      if (isNotFound(e)) return defaultPrefs(zone())
      throw e
    }
  },
  /** Partial update; returns the full document. */
  async put(body: Partial<{ categories: { category: string; push?: boolean; inbox?: boolean }[]; prefs: Partial<PrefsDoc['prefs']> }>): Promise<PrefsDoc> {
    if (mockEnabled()) {
      let next = mockDoc
      for (const c of body.categories ?? []) next = withCategory(next, c.category, { push: c.push, inbox: c.inbox })
      mockDoc = { ...next, prefs: { ...next.prefs, ...(body.prefs ?? {}) } }
      return mockDoc
    }
    return await http.put('/api/v1/notification-settings', body) as PrefsDoc
  },
  async pause(duration: PauseDuration): Promise<{ pausedUntil: string | null }> {
    if (mockEnabled()) {
      const hours = duration === '1H' ? 1 : duration === '8H' ? 8 : duration === 'TOMORROW' ? 12 : 0
      const pausedUntil = duration === 'OFF' ? null : duration === 'INDEFINITE' ? '9999-12-31T00:00:00Z' : new Date(Date.now() + hours * 3_600_000).toISOString()
      mockDoc = { ...mockDoc, prefs: { ...mockDoc.prefs, pausedUntil } }
      return { pausedUntil }
    }
    return await http.post('/api/v1/notification-settings/pause', { duration }) as { pausedUntil: string | null }
  },
}
