/* =========================================================
   Suggestions service — /api/v1/suggestions, /api/v1/me/suggestion-settings
   (docs/suggestions/BRIEF.md §7). New endpoints only; the older
   /posts/suggestions and /users/who-to-follow stay for the screens
   that still read them.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { assetUrl } from '@/shared/api/config.js'
import { suggestedFrom } from '../lib/suggestion'

function pageFrom(r) {
  const items = []
  for (const dto of Array.isArray(r?.items) ? r.items : []) {
    const s = suggestedFrom(dto)
    if (s) items.push({ ...s, avatarUrl: s.avatarUrl ? assetUrl(s.avatarUrl) : null })
  }
  return { items, nextCursor: r?.nextCursor ? String(r.nextCursor) : null }
}

function settingsFrom(r) {
  const hour = (v, d) => (Number.isInteger(v) && v >= 0 && v <= 23 ? v : d)
  return {
    suggestMe: r?.suggestMe !== false,
    followBack: r?.followBack !== false,
    friendJoined: r?.friendJoined !== false,
    weeklySuggestions: r?.weeklySuggestions !== false,
    popularPick: r?.popularPick === true,
    quietStartHour: hour(r?.quietStartHour, 22),
    quietEndHour: hour(r?.quietEndHour, 8),
    timeZone: r?.timeZone ? String(r.timeZone) : null,
  }
}

const q = (o = {}) => {
  const out = {}
  if (o.limit) out.limit = o.limit
  if (o.cursor) out.cursor = o.cursor
  if (o.refresh) out.refresh = true
  return out
}

export const suggestions = {
  async people(opts = {}) { return pageFrom(await http.get('/api/v1/suggestions/people', q(opts))) },
  async popular(opts = {}) { return pageFrom(await http.get('/api/v1/suggestions/popular', q(opts))) },
  async followBack(opts = {}) { return pageFrom(await http.get('/api/v1/suggestions/follow-back', q(opts))) },
  async dismiss(id, forever = false) { await http.post(`/api/v1/suggestions/${encodeURIComponent(id)}/dismiss`, { forever: !!forever }) },
  async undoDismiss(id) { await http.del(`/api/v1/suggestions/${encodeURIComponent(id)}/dismiss`) },
  async clearDismissals() { const r = await http.del('/api/v1/suggestions/dismissals'); return Number(r?.cleared) || 0 },
  async settings() { return settingsFrom(await http.get('/api/v1/me/suggestion-settings')) },
  async updateSettings(patch) { return settingsFrom(await http.patch('/api/v1/me/suggestion-settings', patch)) },
}
