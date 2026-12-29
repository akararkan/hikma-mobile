/* =========================================================
   The update runtime: the pure pieces (engine, policy client, store
   lookup, Play wrapper, install id, storage) wired to the real device.
   Nothing in here is unit-tested on purpose (it is all wiring); every
   rule it uses is tested in the pure modules beside it.

   Android and iOS only. On web `getUpdateRuntime()` is null and the
   host draws nothing (the web app has its own refresh flow).
   ========================================================= */
import { AppState, Platform } from 'react-native'
import type { Level, Platform as UpdatePlatform, StoreIds, StoreState } from '@nibras/update-core'
import { API_BASE } from '@/shared/api/config.js'
import { storage } from '@/shared/storage/storage.js'
import { CLIENT_BUILD, CLIENT_VERSION } from '@/shared/lib/version.js'
import * as Crypto from '@/shared/device/crypto'
import * as Device from '@/shared/device/device'
import * as Linking from '@/shared/device/linking'
import * as Localization from '@/shared/device/localization'
import Constants from '@/shared/device/constants'
import { busy } from '@/shared/update/busyPort'
import { flushDrafts } from '@/shared/update/draftPort'
import { getNativeAppUpdate } from '../../../../modules/app-update'
import { createAndroidUpdate, type AndroidUpdate, type NativeAppUpdate } from './androidUpdate'
import { createUpdateEngine, type UpdateEngine } from './engine'
import { createInstallIdStore } from './installId'
import { safeKeyValue, type KeyValue } from './keyValue'
import { createPolicyClient, policyUrl, type PolicyTransport } from './policyClient'
import { createPolicyStore } from './policyStore'
import { createStateStore } from './stateStore'
import { appleAppId } from './storeConfig'
import { androidStoreState, createIosLookup } from './storeState'
import { canBuildStoreLink, openStore, type Opener, type OpenStoreResult } from './storeLink'
import { performUpdate, type UpdateOutcome } from './updateActions'

export interface UpdateRuntime {
  readonly platform: 'ios' | 'android'
  readonly engine: UpdateEngine
  readonly android: AndroidUpdate
  readonly ids: StoreIds
  /** The Update button: Play's flow on Android, the store page on iOS. */
  startUpdate(level: Level): Promise<UpdateOutcome>
  /** Open the store page itself (Android "Update" when Play cannot, and the fallback). */
  openStorePage(): Promise<OpenStoreResult>
  readonly installedVersion: string
  readonly build: string
  /** Is there any way to update from here? (an Apple id, or Play) */
  canOpenStore(): boolean
}

const plain: KeyValue = safeKeyValue({
  get: k => storage.getItem(k),
  set: (k, v) => storage.setItem(k, v),
  remove: k => storage.removeItem(k),
})

/** Development builds never prompt (E9), unless a fake policy was asked for on purpose (docs/update/MOBILE.md). */
const DEV_POLICY_URL: string | null = typeof __DEV__ !== 'undefined' && __DEV__ ? (process.env.EXPO_PUBLIC_UPDATE_POLICY_URL || null) : null
const IS_DEV_BUILD = typeof __DEV__ !== 'undefined' && __DEV__ && !DEV_POLICY_URL

/** A body bigger than this is not read at all (Apple's lookup is tens of KB; a policy a few hundred bytes). */
const MAX_BODY_CHARS = 2_000_000

async function fetchText(url: string, timeoutMs: number, headers: Record<string, string>): Promise<{ status: number; etag: string | null; text: string }> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: 'GET', headers, credentials: 'omit', signal: ctl.signal })
    const text = res.status === 200 ? await res.text() : ''
    return { status: res.status, etag: res.headers.get('ETag'), text: text.length > MAX_BODY_CHARS ? '' : text }
  } finally {
    clearTimeout(timer)
  }
}

let runtime: UpdateRuntime | null | undefined

export function getUpdateRuntime(): UpdateRuntime | null {
  if (runtime !== undefined) return runtime
  const os = Platform.OS
  if (os !== 'ios' && os !== 'android') { runtime = null; return runtime }
  const platform: 'ios' | 'android' = os

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Expo config is loosely typed
  const cfg: any = Constants.expoConfig ?? {}
  const ids: StoreIds = { appleId: appleAppId(), androidPackage: String(cfg.android?.package ?? '') }
  const bundleId = String(cfg.ios?.bundleIdentifier ?? '')

  const native = platform === 'android' ? (getNativeAppUpdate() as NativeAppUpdate | null) : null
  const android = createAndroidUpdate(native)

  const store = createPolicyStore(plain)
  const transport: PolicyTransport = {
    async get(p, { etag, timeoutMs }) {
      const url = policyUrl({ apiBase: API_BASE, platform: p, override: DEV_POLICY_URL, isDev: typeof __DEV__ !== 'undefined' && __DEV__ })
      if (!url) throw new Error('no policy address')
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (etag) headers['If-None-Match'] = etag
      return fetchText(url, timeoutMs, headers)
    },
  }
  const client = createPolicyClient({ transport, store, now: Date.now })

  const lookup = createIosLookup({
    kv: plain, now: Date.now, bundleId,
    region: (() => { try { return Localization.getLocales()[0]?.regionCode ?? null } catch { return null } })(),
    get: async (url, timeoutMs) => {
      const r = await fetchText(url, timeoutMs, { Accept: 'application/json' })
      if (r.status !== 200) throw new Error('lookup failed')
      return r.text
    },
  })

  const opener: Opener = { open: async url => { await Linking.openURL(url) } }
  const installIds = createInstallIdStore(plain, () => Crypto.getRandomBytes(16))
  const canOpenStore = (): boolean => android.isNative() || canBuildStoreLink(platform, ids)

  const resolveStore = async (target: string): Promise<StoreState> => {
    if (platform === 'ios') return lookup.state(target)
    return androidStoreState((await android.info()).status)
  }

  const engine = createUpdateEngine({
    platform,
    isDevBuild: IS_DEV_BUILD,
    now: Date.now,
    launchedAt: Date.now(),
    installedVersion: () => CLIENT_VERSION,
    osVersion: () => { try { return Device.osVersion ?? null } catch { return null } },
    installId: () => installIds.get(),
    policies: store,
    fetchPolicy: (p: UpdatePlatform, trigger) => client.check(p, trigger),
    stateStore: createStateStore(plain),
    resolveStore,
    /* 'inactive' on iOS is a system dialog (a permission question, Control Center): the sheet waits for it (E15). */
    isBusy: () => busy.isBusy() || AppState.currentState === 'inactive',
    saveDrafts: () => { flushDrafts() },
    canOpenStore,
  })

  runtime = {
    platform, engine, android, ids,
    startUpdate: level => performUpdate(level, { platform, ids, opener, android }),
    openStorePage: () => openStore(platform, ids, opener),
    installedVersion: CLIENT_VERSION,
    build: CLIENT_BUILD,
    canOpenStore,
  }
  return runtime
}
