/* =========================================================
   Settings — query keys + hooks.

   Reads are plain `useApiQuery` / `useApiInfinite` entries. The
   writes that users expect to feel instant (a section patch, a
   privacy audience, a notification cell, revoking a session) are
   OPTIMISTIC: snapshot in `onMutate`, roll back in `onError`,
   reconcile in `onSettled`.

   Network policy: settings writes leave `networkMode` at its
   default ('online'), so a toggle made while offline stays applied
   in the cache and is PAUSED until connectivity returns, then
   replays — exactly what a settings switch should do. Anything
   that is only meaningful live (export request, step-up) opts out
   with 'always' so it fails fast with the offline message.
   ========================================================= */
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/shared/api'
import { useApiInfinite, useApiMutation, useApiQuery } from '@/shared/query/hooks'
import type {
  LoginEvent, NotificationMatrix, PrivacyMap, SectionValue, SessionRow, SettingsSnapshot, StepUpCredential, VisibilityLevel,
} from '../types'
import { mergeSection, setPrefInMatrix } from '../services/useCases'

export const settingsKeys = {
  all: ['settings'] as const,
  snapshot: () => ['settings', 'snapshot'] as const,
  section: (name: string) => ['settings', 'section', name] as const,
  privacy: () => ['settings', 'privacy'] as const,
  lists: () => ['settings', 'privacy', 'lists'] as const,
  muted: () => ['settings', 'privacy', 'muted'] as const,
  keywords: () => ['settings', 'privacy', 'keywords'] as const,
  presence: () => ['settings', 'presence'] as const,
  discovery: () => ['settings', 'discovery'] as const,
  notifications: () => ['settings', 'notifications'] as const,
  dnd: () => ['settings', 'notifications', 'dnd'] as const,
  storage: () => ['settings', 'storage'] as const,
  policies: () => ['settings', 'policies'] as const,
  security: () => ['security'] as const,
  sessions: () => ['security', 'sessions'] as const,
  twoFactor: () => ['security', '2fa'] as const,
  loginHistory: () => ['security', 'login-history'] as const,
}

/* ---------- cosmetic core ---------- */

export function useSettingsSnapshot() {
  return useApiQuery<SettingsSnapshot>(settingsKeys.snapshot(), () => api.settings.all())
}

export function useSettingsSection<K extends string>(section: K) {
  return useApiQuery<SectionValue<K>>(settingsKeys.section(section), () => api.settings.section(section))
}

/** Optimistic JSON-Merge-Patch of one cosmetic section. `run(patch)` resolves with the server's block. */
export function usePatchSettingsSection<K extends string>(section: K) {
  const qc = useQueryClient()
  const key = settingsKeys.section(section)
  return useApiMutation<Record<string, any>, SectionValue<K>>(
    patch => api.settings.patchSection(section, patch),
    {
      onMutate: async patch => {
        await qc.cancelQueries({ queryKey: key })
        const previous = qc.getQueryData<SectionValue<K>>(key)
        qc.setQueryData<SectionValue<K>>(key, mergeSection(previous, patch))
        return { previous }
      },
      onError: (_e, _patch, ctx) => {
        const prev = (ctx as { previous?: SectionValue<K> } | undefined)?.previous
        qc.setQueryData<SectionValue<K>>(key, prev)
      },
      onSuccess: server => { qc.setQueryData<SectionValue<K>>(key, server) },
      onSettled: () => { void qc.invalidateQueries({ queryKey: settingsKeys.snapshot() }) },
    },
  )
}

/* ---------- privacy ---------- */

export function usePrivacyMap() {
  return useApiQuery<PrivacyMap>(settingsKeys.privacy(), () => api.settings.privacy.map())
}

export function useSetPrivacyField() {
  const qc = useQueryClient()
  const key = settingsKeys.privacy()
  return useApiMutation<{ field: string; visibility: VisibilityLevel }, PrivacyMap>(
    ({ field, visibility }) => api.settings.privacy.setField(field, visibility),
    {
      onMutate: async ({ field, visibility }) => {
        await qc.cancelQueries({ queryKey: key })
        const previous = qc.getQueryData<PrivacyMap>(key)
        qc.setQueryData<PrivacyMap>(key, { ...(previous || {}), [field]: visibility })
        return { previous }
      },
      onError: (_e, _v, ctx) => { qc.setQueryData(key, (ctx as { previous?: PrivacyMap } | undefined)?.previous) },
      onSuccess: map => { if (map) qc.setQueryData(key, map) },       // the response IS the refreshed map
    },
  )
}

export function useMutedUsers() {
  return useApiQuery(settingsKeys.muted(), () => api.settings.mutedUsers())
}

/* ---------- notifications ---------- */

export function useNotificationMatrix() {
  return useApiQuery<NotificationMatrix>(settingsKeys.notifications(), () => api.settings.notifications.matrix())
}

export function useSetNotificationPref() {
  const qc = useQueryClient()
  const key = settingsKeys.notifications()
  return useApiMutation<{ type: string; channel: string; enabled: boolean }, unknown>(
    ({ type, channel, enabled }) => api.settings.notifications.setPref(type, channel, enabled),
    {
      onMutate: async ({ type, channel, enabled }) => {
        await qc.cancelQueries({ queryKey: key })
        const previous = qc.getQueryData<NotificationMatrix>(key)
        qc.setQueryData(key, setPrefInMatrix(previous, type, channel, enabled))
        return { previous }
      },
      onError: (_e, _v, ctx) => { qc.setQueryData(key, (ctx as { previous?: NotificationMatrix } | undefined)?.previous) },
      onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
    },
  )
}

/* ---------- storage ---------- */

export function useStorageUsage() {
  return useApiQuery(settingsKeys.storage(), () => api.settings.storage.usage(), { staleTime: 5 * 60_000 })
}

/* ---------- security ---------- */

export function useSessions() {
  return useApiQuery<SessionRow[]>(settingsKeys.sessions(), () => api.security.sessions.list())
}

/** Revoke a device. The row disappears immediately and comes back if the server refuses. */
export function useRevokeSession() {
  const qc = useQueryClient()
  const key = settingsKeys.sessions()
  return useApiMutation<string, unknown>(sid => api.security.sessions.revoke(sid), {
    onMutate: async sid => {
      await qc.cancelQueries({ queryKey: key })
      const previous = qc.getQueryData<SessionRow[]>(key)
      qc.setQueryData<SessionRow[]>(key, (rows = []) => rows.filter(r => r.sid !== sid))
      return { previous }
    },
    onError: (_e, _sid, ctx) => { qc.setQueryData(key, (ctx as { previous?: SessionRow[] } | undefined)?.previous) },
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }) },
  })
}

export function useTwoFactorStatus() {
  return useApiQuery(settingsKeys.twoFactor(), () => api.security.twofa.status())
}

/** Login history, paged by Spring page index (the cursor is the page number as a string). */
export function useLoginHistory(size = 20) {
  return useApiInfinite<LoginEvent>(settingsKeys.loginHistory(), async (cursor, signal) => {
    const page = cursor ? Number(cursor) : 0
    const res = await api.security.loginHistory({ page, size, signal })
    return { items: res.items, nextCursor: res.hasMore ? String(page + 1) : null }
  })
}

/** Arm the step-up window. Fails fast offline — a paused re-auth is worse than an error. */
export function useStepUp() {
  const qc = useQueryClient()
  return useApiMutation<StepUpCredential, unknown>(cred => api.security.stepUp(cred), {
    networkMode: 'always',
    onSuccess: () => { void qc.invalidateQueries({ queryKey: settingsKeys.twoFactor() }) },
  })
}
