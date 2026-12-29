/* =========================================================
   "Find people you know": the whole flow behind step 9 and
   Settings > Contacts, as one hook. The screens only draw `phase`.

   The order, which does not change:
     1. status from the server (a minor -> phase 'minor': the step
        is skipped without a word);
     2. the EXPLAINER (phase 'explain'): the person reads, sets the
        two switches, and presses Continue / Find people I know;
     3. only then: save consent, ask the OS (never again after a
        denial), read PHONE NUMBERS ONLY, upload in batches of 500
        to POST /me/contacts/match, show the server's cards.

   Platform rules (decision D5, lib/contactsFlow.ts planContacts):
     iPhone   system prompt; "limited" access is a normal success
              and offers "Choose more contacts"; denied -> phase
              'denied' (Open Settings, no second prompt).
     Android  the system contact picker first, NO permission; "all
              contacts" only when the person chooses it, and then
              the READ_CONTACTS prompt; a refusal falls back to the
              picker.

   Privacy: names are never requested (only the phoneNumbers field),
   never kept, never sent. Numbers live in local variables of one
   call. Nothing is logged. A phone number never reaches a screen.
   ========================================================= */
import React from 'react'
import { Linking, Platform } from 'react-native'
import type { Platform as CorePlatform } from '@nibras/signup-core'
import * as Contacts from '@/shared/device/contacts-legacy'
import { getLocales } from '@/shared/device/localization'
import { suggestedFrom, type SuggestedAccount } from '@/features/suggestions/lib/suggestion'
import { meApi } from '../api/meClient'
import type { Consent, ContactsStatus, Discoverable } from '../api/meApi'
import { describeOnboardingFailure, isMinorRefusal } from '../lib/onboardingErrors'
import { buildUpload, numbersOf, planContacts, uploadBatches, wantsEdges, type AndroidMode, type PermissionAnswer, type StopReason } from '../lib/contactsFlow'
import type { OnbKey } from '../lib/onboardingStrings'

export type ContactsPhase = 'loading' | 'offline' | 'minor' | 'explain' | 'reading' | 'working' | 'result' | 'denied' | 'unavailable'
export type ContactsMode = 'onboarding' | 'settings'

const platform: CorePlatform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web'
const deviceRegion = (): string => String(getLocales()[0]?.regionCode ?? 'IQ').toUpperCase()

const toAnswer = (r: { status?: unknown; accessPrivileges?: unknown } | null): PermissionAnswer | null => {
  if (!r) return null
  const status = r.status === 'granted' ? 'granted' : r.status === 'denied' ? 'denied' : 'undetermined'
  const ap = r.accessPrivileges === 'all' || r.accessPrivileges === 'limited' || r.accessPrivileges === 'none' ? r.accessPrivileges : undefined
  return { status, accessPrivileges: ap }
}
const readPermission = async (): Promise<PermissionAnswer | null> => { try { return toAnswer(await Contacts.getPermissionsAsync()) } catch { return null } }
const askPermission = async (): Promise<PermissionAnswer | null> => { try { return toAnswer(await Contacts.requestPermissionsAsync()) } catch { return null } }

export function useContactsFinder(mode: ContactsMode) {
  const [phase, setPhase] = React.useState<ContactsPhase>('loading')
  const [status, setStatus] = React.useState<ContactsStatus | null>(null)
  const [consent, setConsent] = React.useState<Consent>({ syncEnabled: false, notifyJoined: false, discoverableBy: 'nobody' })
  const [progress, setProgress] = React.useState({ done: 0, total: 0 })
  const [accounts, setAccounts] = React.useState<SuggestedAccount[]>([])
  const [checked, setChecked] = React.useState(0)
  const [stopped, setStopped] = React.useState<StopReason | null>(null)
  const [noNumbers, setNoNumbers] = React.useState(false)
  const [limited, setLimited] = React.useState(false)
  const [picker, setPicker] = React.useState(false)
  const [ran, setRan] = React.useState(false)
  const [error, setError] = React.useState<OnbKey | null>(null)
  const [saving, setSaving] = React.useState(false)

  const alive = React.useRef(true)
  const running = React.useRef(false)
  const cancelled = React.useRef(false)
  const offset = React.useRef(0)
  const androidMode = React.useRef<AndroidMode>('picker')
  const consentRef = React.useRef(consent)
  React.useEffect(() => { consentRef.current = consent }, [consent])
  React.useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const load = React.useCallback(async () => {
    setPhase('loading'); setError(null)
    const r = await meApi.contactsStatus()
    if (!alive.current) return
    if (!r.ok) {
      if (isMinorRefusal(r.failure)) { setPhase('minor'); return }
      setError(describeOnboardingFailure(r.failure)); setPhase('offline'); return
    }
    setStatus(r.value)
    setConsent({ syncEnabled: r.value.syncEnabled, notifyJoined: r.value.notifyJoined, discoverableBy: r.value.discoverableBy })
    setPhase(r.value.canSync ? 'explain' : 'minor')
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after its awaited network answer
  React.useEffect(() => { void load() }, [load])

  /** Save the switches. Answers true when the server took them (a minor is moved to phase 'minor'). */
  const persist = React.useCallback(async (next: Consent): Promise<boolean> => {
    const r = await meApi.saveConsent(next)
    if (!alive.current) return false
    if (r.ok) { setConsent(next); setStatus(s => (s ? { ...s, ...next } : s)); return true }
    if (isMinorRefusal(r.failure)) { setPhase('minor'); return false }
    setError(describeOnboardingFailure(r.failure))
    return false
  }, [])

  const setNotify = React.useCallback(async (v: boolean) => {
    const prev = consentRef.current
    const next: Consent = { ...prev, notifyJoined: v, syncEnabled: prev.syncEnabled || v }
    if (mode === 'onboarding') { setConsent(next); return }
    setSaving(true); setError(null)
    await persist(next)
    if (alive.current) setSaving(false)
  }, [mode, persist])

  const setDiscoverable = React.useCallback(async (v: Discoverable) => {
    const next: Consent = { ...consentRef.current, discoverableBy: v }
    if (mode === 'onboarding') { setConsent(next); return }
    setSaving(true); setError(null)
    await persist(next)
    if (alive.current) setSaving(false)
  }, [mode, persist])

  const finishRun = React.useCallback((reason: StopReason | null, found: SuggestedAccount[], count: number, replace: boolean) => {
    if (!alive.current) return
    setAccounts(prev => {
      const base = replace ? [] : prev
      const seen = new Set(base.map(a => a.id))
      return [...base, ...found.filter(a => !seen.has(a.id))]
    })
    setChecked(c => (replace ? count : c + count))
    setStopped(reason)
    setRan(true)
    setPhase(reason === 'minor' ? 'minor' : 'result')
  }, [])

  /** Upload what was read. `replace` starts a new list (a full read), otherwise people are added (the picker). */
  const upload = React.useCallback(async (contacts: ReturnType<typeof numbersOf>, replace: boolean) => {
    const prepared = buildUpload(contacts, deviceRegion())
    setNoNumbers(prepared.numbers.length === 0)
    if (prepared.numbers.length === 0) { finishRun(null, [], 0, replace); return }
    setProgress({ done: 0, total: prepared.numbers.length })
    setPhase('working')
    const start = replace ? 0 : offset.current
    const result = await uploadBatches(prepared.batches, meApi.match, {
      storeEdges: wantsEdges(consentRef.current),
      startOffset: start,
      isCancelled: () => cancelled.current,
      onProgress: (done, total) => { if (alive.current) setProgress({ done, total }) },
    })
    offset.current = start + prepared.numbers.length
    const found = result.matches.flatMap(m => { const a = suggestedFrom(m.card); return a ? [a] : [] })
    finishRun(result.stopped, found, result.checked, replace)
  }, [finishRun])

  const scanAll = React.useCallback(async () => {
    setPhase('reading'); setPicker(false)
    const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers] })   // phone numbers only: no names, emails, photos or notes are asked for
    await upload(numbersOf(data ?? []), true)
  }, [upload])

  const pickOne = React.useCallback(async () => {
    setPicker(true); setPhase('reading')
    let picked: Awaited<ReturnType<typeof Contacts.presentContactPickerAsync>> = null
    try { picked = await Contacts.presentContactPickerAsync() } catch { picked = null }
    if (!alive.current) return
    if (!picked) { setRan(true); setPhase('result'); return }
    await upload(numbersOf([picked]), false)
  }, [upload])

  /** Ask the OS (once), then read and upload in the way the platform allows. */
  const run = React.useCallback(async () => {
    let perm = await readPermission()
    let action = planContacts({ platform, permission: perm, explainerAccepted: true, androidMode: androidMode.current })
    if (action === 'request_permission') {
      perm = await askPermission()
      action = planContacts({ platform, permission: perm, explainerAccepted: true, androidMode: androidMode.current })
      if (action === 'request_permission' || action === 'show_explainer') action = 'manual_with_settings_hint'   // still not answered: treated as a no, never asked again
    }
    switch (action) {
      case 'sync': setLimited(false); await scanAll(); break
      case 'sync_and_offer_more': setLimited(true); await scanAll(); break
      case 'open_picker': await pickOne(); break
      case 'manual_with_settings_hint': setPhase('denied'); break
      default: setPhase('unavailable')
    }
  }, [pickOne, scanAll])

  /** The person agreed on the explainer: save the switches, then ask the OS and look. */
  const start = React.useCallback(async (opts?: { all?: boolean }) => {
    if (running.current) return
    running.current = true; cancelled.current = false; setError(null)
    try {
      androidMode.current = opts?.all ? 'read_contacts' : 'picker'
      const ok = await persist({ ...consentRef.current, syncEnabled: true })
      if (!ok) return                                  // a minor was moved to phase 'minor'; any other failure shows its sentence on the explainer
      offset.current = 0
      await run()
    } catch {
      if (alive.current) { setError('onb.err.generic'); setPhase('explain') }        // a native failure: the person can try again or skip; nothing about it is logged
    } finally { running.current = false }
  }, [persist, run])

  /** "Not now" on the explainer: nothing is read and sync stays as it was; only a changed "who can find me" choice is kept. */
  const declineAndSave = React.useCallback(async () => {
    const s = status
    if (!s || consentRef.current.discoverableBy === s.discoverableBy) return
    await meApi.saveConsent({ syncEnabled: s.syncEnabled, notifyJoined: s.syncEnabled ? s.notifyJoined : false, discoverableBy: consentRef.current.discoverableBy })
  }, [status])

  const cancel = React.useCallback(() => { cancelled.current = true }, [])

  /** iPhone "Choose more contacts" (system access picker, then look again) and Android "Choose another contact". */
  const chooseMore = React.useCallback(async () => {
    if (running.current) return
    running.current = true; cancelled.current = false
    try {
      if (platform === 'ios') { await Contacts.presentAccessPickerAsync(); await scanAll() } else await pickOne()
    } catch { if (alive.current) setPhase('result') } finally { running.current = false }
  }, [pickOne, scanAll])

  /** "Disconnect and delete". Answers how many numbers were removed, or null when it failed. */
  const disconnect = React.useCallback(async (): Promise<number | null> => {
    const r = await meApi.disconnect()
    if (!alive.current) return null
    if (!r.ok) { setError(describeOnboardingFailure(r.failure)); return null }
    setAccounts([]); setChecked(0); setStopped(null); setRan(false); setNoNumbers(false); offset.current = 0
    await load()
    return r.value.removed
  }, [load])

  const openSettings = React.useCallback(() => { void Linking.openSettings() }, [])

  return {
    phase, status, consent, progress, accounts, checked, stopped, noNumbers, limited, picker, ran, error, saving,
    platform, reload: load, setNotify, setDiscoverable, start, declineAndSave, cancel, chooseMore, disconnect, openSettings,
  }
}
