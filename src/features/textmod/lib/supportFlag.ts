/* =========================================================
   The care card's switch (docs/moderation/PHASE0_REPORT.md X7, BRIEF 4.7).

   The card ships OFF. The server's app config (`GET /api/v1/app/config`) may carry the additive field
   `supportCardEnabled: true` once the support page exists; a missing field, any other value, a failed ask or an old
   server all read as OFF. The optional `supportUrl` (https only) is where "See support options" goes.
   Memory only: the answer is never stored, and a failed ask is retried after a minute.
   ========================================================= */
export interface SupportCardConfig { enabled: boolean; url: string | null }
const OFF: SupportCardConfig = Object.freeze({ enabled: false, url: null })
export const SUPPORT_RETRY_MS = 60_000

/** Reads the config body field by field. Anything unexpected is OFF. */
export function readSupportConfig(cfg: unknown): SupportCardConfig {
  if (!cfg || typeof cfg !== 'object') return OFF
  const c = cfg as Record<string, unknown>
  if (c.supportCardEnabled !== true) return OFF
  const raw = typeof c.supportUrl === 'string' ? c.supportUrl.trim() : ''
  return { enabled: true, url: /^https:\/\/[^\s]+$/i.test(raw) ? raw : null }
}

export function createSupportFlag(deps: { fetchConfig: () => Promise<unknown>; now?: () => number }) {
  const now = deps.now ?? Date.now
  let value: SupportCardConfig | null = null
  let failedAt: number | null = null
  let inflight: Promise<SupportCardConfig> | null = null
  return {
    /** Never rejects. */
    get(): Promise<SupportCardConfig> {
      if (value) return Promise.resolve(value)
      if (failedAt !== null && now() - failedAt < SUPPORT_RETRY_MS) return Promise.resolve(OFF)
      if (inflight) return inflight
      inflight = (async () => {
        try {
          value = readSupportConfig(await deps.fetchConfig())
          failedAt = null
          return value
        } catch {
          failedAt = now()
          return OFF
        } finally {
          inflight = null
        }
      })()
      return inflight
    },
    reset() { value = null; failedAt = null },
  }
}
