/* =========================================================
   Live location — the SENDER side.

   What this owns: the set of shares I am running, one device
   position watch shared by all of them, the send-rate rules, and
   every way a share ends. What it does NOT do: background
   updates. `expo-task-manager` is not installed, so updates run
   only while the app is in the foreground; the banner says so,
   and the server marks the position STALE for viewers when it
   stops arriving (the honest state, not a frozen pin).

   Rules (spec §6.4):
     · send on ≈ 20 m of movement, every 30 s while moving, every
       3 min standing still, never faster than every 10 s
       (lib/liveLocation.shouldSendUpdate — unit-tested)
     · permission lost → tell the server (PERMISSION_LOST) and stop
     · the server decides when a share ends (expiry, block, group
       removal, sign-out): a 410 from an update drops it locally
   ========================================================= */
import React from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import { api, codeOf } from '@/shared/api'
import * as Location from '@/shared/device/location'
import { shouldSendUpdate, type Fix } from '../lib/liveLocation'
import type { LiveLocationView } from '../types/chatPlus'

type Share = LiveLocationView & { lastSent: Fix | null; nextAllowedAt: number }

let shares = new Map<string, Share>()
let snapshot: LiveLocationView[] = []
let watcher: { remove: () => void } | null = null
let watching = false
let appState: AppStateStatus = AppState.currentState
let tick: ReturnType<typeof setInterval> | null = null
const subs = new Set<() => void>()

const emit = () => {
  snapshot = [...shares.values()].map(({ lastSent: _l, nextAllowedAt: _n, ...view }) => view)
  subs.forEach(fn => fn())
}

export const liveShareStore = {
  subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn) } },
  getSnapshot: () => snapshot,
}

/** The live shares I am currently running (re-renders on change). */
export function useLiveShares(): LiveLocationView[] {
  return React.useSyncExternalStore(liveShareStore.subscribe, liveShareStore.getSnapshot, liveShareStore.getSnapshot)
}

const toShare = (v: LiveLocationView): Share => ({ ...v, lastSent: shares.get(v.sessionId)?.lastSent ?? null, nextAllowedAt: shares.get(v.sessionId)?.nextAllowedAt ?? 0 })

/** Adopt a share the server confirmed (just started, extended, or listed). */
export function adoptShare(view: LiveLocationView) {
  if (view.state !== 'ACTIVE') { dropShare(view.sessionId); return }
  shares.set(view.sessionId, toShare(view))
  emit()
  void syncWatch()
}

function dropShare(sessionId: string) {
  if (shares.delete(sessionId)) emit()
  void syncWatch()
}

/** Re-read the server's list (app start, foreground, settings screen) so a share started on another device or
 *  ended server-side is reflected here. */
export async function refreshShares(): Promise<LiveLocationView[]> {
  const list = await api.chatPlus.locations.active()
  const next = new Map<string, Share>()
  for (const v of list || []) if (v.state === 'ACTIVE') next.set(v.sessionId, toShare(v))
  shares = next
  emit()
  void syncWatch()
  return snapshot
}

export async function stopShare(sessionId: string) {
  dropShare(sessionId)                                           // optimistic: the banner must not linger
  try { await api.chatPlus.locations.stop(sessionId) } catch { /* already ended */ }
}

export async function stopAllShares() {
  shares = new Map(); emit(); void syncWatch()
  try { await api.chatPlus.locations.stopAll() } catch { /* nothing to stop */ }
}

export async function extendShare(sessionId: string, seconds: number) {
  const v = await api.chatPlus.locations.extend(sessionId, seconds)
  adoptShare(v)
  return v
}

/* ---------- the watch ---------- */

async function pushFix(fix: Fix & { mocked?: boolean }) {
  const now = Date.now()
  for (const share of [...shares.values()]) {
    if (new Date(share.endsAt).getTime() <= now) { dropShare(share.sessionId); continue }
    if (now < share.nextAllowedAt) continue
    const decision = shouldSendUpdate(share.lastSent, fix)
    if (!decision.send) continue
    share.lastSent = fix
    try {
      const res = await api.chatPlus.locations.update(share.sessionId, {
        latitude: fix.latitude, longitude: fix.longitude, accuracyMeters: fix.accuracyMeters ?? null, mocked: fix.mocked,
      })
      if (!res.accepted && res.reason === 'IMPOSSIBLE_JUMP') continue          // dropped by the server, not an error
      if (res.endsAt) share.endsAt = res.endsAt
    } catch (e: any) {
      const code = codeOf(e)
      if (code === 'LIVE_LOCATION_ENDED' || e?.status === 404 || e?.status === 410) { dropShare(share.sessionId); continue }
      if (code === 'LIVE_LOCATION_TOO_FAST') {
        share.nextAllowedAt = now + (Number(e?.details?.retryAfterSeconds) || 10) * 1000
        share.lastSent = null                                                  // let the next fix go through
      }
      /* Any other failure (offline, 5xx): skip this fix, the next one retries. */
    }
  }
  emit()
}

async function syncWatch() {
  const want = shares.size > 0 && appState === 'active'
  if (want && !watching) {
    watching = true
    try {
      const perm = await Location.getForegroundPermissionsAsync()
      if (!perm.granted) { await permissionLost(); watching = false; return }
      watcher = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 5 },
        loc => void pushFix({
          latitude: loc.coords.latitude, longitude: loc.coords.longitude,
          accuracyMeters: loc.coords.accuracy ?? null, at: loc.timestamp || Date.now(), mocked: (loc as any).mocked === true,
        }),
      )
    } catch {
      watching = false
    }
    if (!tick) tick = setInterval(sweepExpired, 15_000)
  } else if (!want && watching) {
    watching = false
    watcher?.remove(); watcher = null
  }
  if (!shares.size && tick) { clearInterval(tick); tick = null }
}

function sweepExpired() {
  const now = Date.now()
  let changed = false
  for (const s of [...shares.values()]) if (new Date(s.endsAt).getTime() <= now) { shares.delete(s.sessionId); changed = true }
  if (changed) { emit(); void syncWatch() }
}

/** The device took location access away while shares were running: say so, and end them. */
export async function permissionLost() {
  shares = new Map(); emit()
  try { await api.chatPlus.locations.permissionLost() } catch { /* server also ends them at the next update */ }
  watcher?.remove(); watcher = null; watching = false
}

/** Mount once (LiveShareHost): follows foreground/background and re-checks permission on every return. */
export function startLiveShareLifecycle(): () => void {
  const onState = (s: AppStateStatus) => {
    const was = appState
    appState = s
    if (s === 'active' && was !== 'active') {
      void (async () => {
        try {
          const perm = await Location.getForegroundPermissionsAsync()
          if (shares.size && !perm.granted) { await permissionLost(); return }
          await refreshShares()
        } catch { /* offline — the local list stays as it was */ }
      })()
    } else {
      void syncWatch()
    }
  }
  const sub = AppState.addEventListener('change', onState)
  void refreshShares().catch(() => {})
  return () => { sub.remove(); watcher?.remove(); watcher = null; watching = false; if (tick) { clearInterval(tick); tick = null } }
}

/** Sign-out: nothing may keep sharing for a signed-out account (the server also ends them as SIGNED_OUT). */
export function resetLiveShares() {
  shares = new Map(); emit()
  watcher?.remove(); watcher = null; watching = false
}
