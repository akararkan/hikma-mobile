/* =========================================================
   Settings — use cases.

   Dependency-injected (gateway first), React-free. The optimistic
   ones take `{ onOptimistic, onRollback }` callbacks instead of
   touching any store, so the same function drives a TanStack cache
   write, a Zustand slice, or a test spy.

   Semantics lifted from the settings screens and settings.js:
     · cosmetic sections are JSON Merge Patch (null deletes a key);
       PUT would null every key the client forgot to send;
     · setting one privacy field answers with the FULL refreshed map;
     · ACCOUNT_WARNING (BYPASS_ALL) can never be switched off.
   ========================================================= */
import type {
  NotificationMatrix, PrivacyMap, SectionValue, SecurityGateway, SettingsGateway,
  SettingsSnapshot, StepUpCredential, TwoFactorSetup, VisibilityLevel,
} from '../types'

export interface OptimisticHooks<T> {
  /** Called synchronously with the predicted next value, before the request. */
  onOptimistic?: (next: T) => void
  /** Called with the previous value if the request fails. */
  onRollback?: (previous: T) => void
}

/** RFC 7386 merge for a flat cosmetic block: `null` removes a key, anything else overwrites. */
export function mergeSection<T extends Record<string, any>>(current: T | null | undefined, patch: Record<string, any>): T {
  const next: Record<string, any> = { ...(current || {}) }
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === null) delete next[k]
    else if (v !== undefined) next[k] = v
  }
  return next as T
}

/* ---------- load a snapshot ---------- */

export interface SettingsBundle {
  snapshot: SettingsSnapshot
  privacy: PrivacyMap | null
  /** Optimistic-concurrency token of the cosmetic blocks. */
  version: number | null
}

/** Cosmetic sections + resolved privacy map in parallel. Privacy is allowed to fail on its own
 *  (the appearance screen should still render); a failing core read rejects. */
export async function loadSettingsBundle(gw: SettingsGateway): Promise<SettingsBundle> {
  const [snapshot, privacy] = await Promise.all([
    gw.all(),
    gw.privacy.map().catch(() => null),
  ])
  return { snapshot, privacy, version: snapshot?.settingsVersion ?? null }
}

/* ---------- patch a cosmetic section ---------- */

/** Optimistically merge `patch` into `current`, send it as a Merge Patch, and adopt the server's
 *  block. Rolls back (and rethrows) on failure. Resolves with the committed section. */
export async function patchSettingsSection<K extends string>(
  gw: SettingsGateway,
  section: K,
  current: SectionValue<K> | null | undefined,
  patch: Partial<SectionValue<K>> | Record<string, any>,
  hooks: OptimisticHooks<SectionValue<K>> = {},
): Promise<SectionValue<K>> {
  const previous = (current || {}) as SectionValue<K>
  hooks.onOptimistic?.(mergeSection(previous, patch as Record<string, any>))
  try {
    return await gw.patchSection(section, patch)
  } catch (e) {
    hooks.onRollback?.(previous)
    throw e
  }
}

/* ---------- privacy ---------- */

/** Set one audience. The response is the whole refreshed map — adopt it instead of re-reading. */
export async function setPrivacyField(
  gw: SettingsGateway,
  current: PrivacyMap | null | undefined,
  field: string,
  visibility: VisibilityLevel,
  hooks: OptimisticHooks<PrivacyMap> = {},
): Promise<PrivacyMap> {
  const previous = current || {}
  if (previous[field] === visibility) return previous
  hooks.onOptimistic?.({ ...previous, [field]: visibility })
  try {
    return await gw.privacy.setField(field, visibility)
  } catch (e) {
    hooks.onRollback?.(previous)
    throw e
  }
}

/* ---------- notifications ---------- */

/** Types the server always delivers (BYPASS_ALL). */
export const LOCKED_NOTIFICATION_TYPES: ReadonlySet<string> = new Set(['ACCOUNT_WARNING'])

export function setPrefInMatrix(matrix: NotificationMatrix | null | undefined, type: string, channel: string, enabled: boolean): NotificationMatrix {
  const m = matrix || {}
  return { ...m, [type]: { ...(m[type] || {}), [channel]: enabled } }
}

/** Flip one cell of the type × channel matrix, optimistically. A locked type can be turned on but never off. */
export async function setNotificationPref(
  gw: SettingsGateway,
  current: NotificationMatrix | null | undefined,
  type: string,
  channel: string,
  enabled: boolean,
  hooks: OptimisticHooks<NotificationMatrix> = {},
): Promise<NotificationMatrix> {
  if (!enabled && LOCKED_NOTIFICATION_TYPES.has(type)) {
    throw Object.assign(new Error('This notification is always delivered.'), { code: 'NOTIFICATION_PREF_LOCKED' })
  }
  const previous = current || {}
  const next = setPrefInMatrix(previous, type, channel, enabled)
  hooks.onOptimistic?.(next)
  try {
    await gw.notifications.setPref(type, channel, enabled)
    return next
  } catch (e) {
    hooks.onRollback?.(previous)
    throw e
  }
}

/* ---------- two-factor enrolment ---------- */

export type StepUpChallenge = () => Promise<StepUpCredential | null | undefined> | StepUpCredential | null | undefined

/** Step 1: bind a new authenticator. Guarded by step-up, so a stolen session cannot enrol its own device.
 *  `challenge` collects a password/code if the server asks; resolving it with null cancels (rejects with `.cancelled`). */
export function beginTwoFactor(sec: SecurityGateway, challenge: StepUpChallenge): Promise<TwoFactorSetup> {
  return sec.withStepUp(() => sec.twofa.setup(), challenge)
}

export interface TwoFactorEnabled {
  /** Shown ONCE — the only time the user can save them. */
  recoveryCodes: string[]
  status: { enabled: boolean; recoveryCodesRemaining: number }
}

/** Step 2: prove the authenticator works. The first successful verify turns 2FA on and mints the recovery codes. */
export async function confirmTwoFactor(sec: SecurityGateway, code: string): Promise<TwoFactorEnabled> {
  const res = await sec.twofa.verify(String(code || '').trim())
  const status = await sec.twofa.status()
  return { recoveryCodes: res?.codes ?? [], status }
}
