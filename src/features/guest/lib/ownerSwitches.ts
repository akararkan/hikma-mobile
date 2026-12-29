/* =========================================================
   The owner's two guest switches (docs/guest/BRIEF.md 5.2) as pure
   functions, so the rules can be tested without a screen.

   Wire (GET / PUT /api/v1/settings/discovery): `guestVisible` and
   `searchIndexable` next to the older flags. PUT is a partial update:
   only the key that changed is sent. The server reports
   `searchIndexable` as false while `guestVisible` is false. A private
   account is never shown to people who aren't signed in, so both
   switches show off and disabled for it.

   Nothing here logs and nothing is kept.
   ========================================================= */
export const GUEST_SWITCH_KEYS = ['guestVisible', 'searchIndexable'] as const
export type GuestSwitchKey = (typeof GUEST_SWITCH_KEYS)[number]
export interface GuestSwitchData { guestVisible?: boolean | null; searchIndexable?: boolean | null; [k: string]: unknown }

export interface OwnerSwitchView {
  readonly guestOn: boolean
  readonly searchOn: boolean
  readonly guestDisabled: boolean
  readonly searchDisabled: boolean
  /** The sentence under the rows: the private line, the "turn on the first switch" line, or nothing. */
  readonly note: 'private' | 'needsGuest' | ''
}

/** `privateAccount` is true / false, or undefined while unknown (read as not private). */
export function ownerSwitchView(data: GuestSwitchData | null | undefined, privateAccount: boolean | undefined): OwnerSwitchView {
  const priv = privateAccount === true
  const guestOn = !priv && data?.guestVisible !== false
  const searchOn = guestOn && data?.searchIndexable !== false
  return { guestOn, searchOn, guestDisabled: priv, searchDisabled: priv || !guestOn, note: priv ? 'private' : (!guestOn ? 'needsGuest' : '') }
}

/** The partial body of one switch: only the changed key. */
export function switchPatch(key: GuestSwitchKey, value: boolean): Partial<Record<GuestSwitchKey, boolean>> {
  if (!(GUEST_SWITCH_KEYS as readonly string[]).includes(key)) throw new Error(`unknown guest switch: ${key}`)
  return { [key]: !!value }
}

/** The state after a tap, before the server answers. The first switch off shows the second off too, as the server will. */
export function applyOptimistic<T extends GuestSwitchData>(data: T | null | undefined, patch: Partial<Record<GuestSwitchKey, boolean>>): T {
  const next = { ...(data ?? {}), ...patch } as T
  if (next.guestVisible === false) next.searchIndexable = false
  return next
}

/** True when a tap should do nothing (the row is disabled for this account). */
export const tapIgnored = (key: GuestSwitchKey, view: OwnerSwitchView): boolean => (key === 'guestVisible' ? view.guestDisabled : view.searchDisabled)
