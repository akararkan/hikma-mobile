/* =========================================================
   The sign-up's memory, for steps 1 to 6.

   One provider, mounted by the sign-up layout, so its lifetime is
   exactly the flow's. It holds:

     - the step snapshot (lib/flow.ts) the guard reads;
     - the typed-in phone number and the resend deadline (code screen);
     - the names and the chosen username (so Back shows them again);
     - the age group the server answered (for the minor notice).

   What it does NOT hold, on purpose: the code, the password, the
   birth date. They live in the screen that typed them, for the length
   of one call, and are dropped (a birth date is not even kept there
   once the server has answered). Nothing here is logged.

   The only thing written to disk is the session id, in the keychain
   (state/vault.ts), so a killed app can resume (lib/resume.ts).

   Every action answers `{ ok: true, … }` or `{ ok: false, failure }`.
   A failure that changes where the person may go (timed out, under 13)
   is already applied to the snapshot when the action returns, so a
   screen only has to SHOW the sentence; the step guard moves it.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/shared/session/AuthContext'
import { signupApi } from '../api/httpTransport'
import type { BirthdayResult, SessionView, UsernameCheck } from '../api/signupApi.ts'
import { isBlocked, isExpired, type Msg, type SignupFailure } from '../lib/errors.ts'
import { EMPTY, withDone, type Snapshot } from '../lib/flow.ts'
import { serverLocale } from '../lib/locale.ts'
import { decideResume } from '../lib/resume.ts'
import { vault } from './vault'

export type Act<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: SignupFailure }
const fine = <T,>(value: T): Act<T> => ({ ok: true, value })

export interface Names { readonly first: string; readonly last: string | null; readonly full: string }
export interface PhoneInfo { readonly e164: string; readonly region: string; readonly pretty: string }

export type Hydration = 'checking' | 'ready' | 'offline'

export interface SignupValue {
  hydration: Hydration
  snapshot: Snapshot
  phone: PhoneInfo | null
  /** Epoch ms from which a new code may be asked (null before the first send). */
  resendAt: number | null
  names: Names | null
  username: string | null
  ageGroup: 'minor' | 'adult' | null
  /** One line for the first screen after the flow was reset (timed out, started over). Cleared once shown. */
  notice: Msg | null
  /** Set when step 6 found the username gone (it re-opens step 5 with this line). */
  usernameNotice: Msg | null

  /** What was typed on step 1 (kept in memory so Back from the code screen shows it again). */
  phoneDraft: { raw: string; region: string | null } | null
  setPhoneDraft(d: { raw: string; region: string | null }): void
  retryResume(): void
  /** Step 6 found the username gone: step 5 opens again with a line. */
  reopenUsername(): void
  dismissNotice(): void
  dismissUsernameNotice(): void
  sendCode(p: PhoneInfo): Promise<Act<{ resendAfterMs: number }>>
  resend(): Promise<Act<{ resendAfterMs: number }>>
  verify(code: string): Promise<Act<'exists' | 'session'>>
  saveName(first: string, last: string | null): Promise<Act<Names>>
  saveBirthday(isoDate: string): Promise<Act<BirthdayResult>>
  checkUsernames(candidates: readonly string[]): Promise<Act<UsernameCheck>>
  saveUsername(username: string): Promise<Act<string>>
  complete(password: string): Promise<Act<{ nextStep: string }>>
  /** "Wrong number?" / "Use a different number": ends the session on the server and starts again. */
  changeNumber(opts?: { keepDraft?: boolean }): Promise<void>
  /** "Start over" after a resume that could not be checked. */
  startOver(): Promise<void>
  /** The session id so the username screen can seed its suggestions (not secret to the person, but never logged). */
  sessionId(): string | null
  /** Re-read the session after the server said "that step is not next". */
  resync(): Promise<void>
}

const Ctx = React.createContext<SignupValue | null>(null)

export function useSignup(): SignupValue {
  const v = React.useContext(Ctx)
  if (!v) throw new Error('useSignup must be used inside <SignupProvider>')
  return v
}

export function SignupProvider({ children }: { children: React.ReactNode }) {
  const { completeSignup } = useAuth()
  const { i18n } = useTranslation()
  const lang = i18n.language

  const sessionRef = React.useRef<string | null>(null)
  const [hydration, setHydration] = React.useState<Hydration>(() => (vault.sessionId() ? 'checking' : 'ready'))
  const [snapshot, setSnapshot] = React.useState<Snapshot>(EMPTY)
  const [phone, setPhone] = React.useState<PhoneInfo | null>(null)
  const [resendAt, setResendAt] = React.useState<number | null>(null)
  const [names, setNames] = React.useState<Names | null>(null)
  const [username, setUsername] = React.useState<string | null>(null)
  const [ageGroup, setAgeGroup] = React.useState<'minor' | 'adult' | null>(null)
  const [notice, setNotice] = React.useState<Msg | null>(null)
  const [usernameNotice, setUsernameNotice] = React.useState<Msg | null>(null)
  const [phoneDraft, setPhoneDraft] = React.useState<{ raw: string; region: string | null } | null>(null)
  const phoneRef = React.useRef<PhoneInfo | null>(null)
  const phoneDraftRef = React.useRef(phoneDraft)
  React.useEffect(() => { phoneRef.current = phone }, [phone])
  React.useEffect(() => { phoneDraftRef.current = phoneDraft }, [phoneDraft])

  /** Forget everything in memory (not the notice) and, when asked, the keychain too. */
  const reset = React.useCallback((next: Partial<Snapshot> = {}) => {
    sessionRef.current = null
    vault.forgetSession()
    setSnapshot({ ...EMPTY, ...next })
    setPhone(null); setResendAt(null); setNames(null); setUsername(null); setAgeGroup(null); setUsernameNotice(null); setPhoneDraft(null)
  }, [])

  /** Failures that move the person on their own: the session timed out, or the age gate said no. */
  const settle = React.useCallback((failure: SignupFailure): void => {
    if (isBlocked(failure)) { reset({ blocked: true }); return }
    if (isExpired(failure)) { reset(); setNotice({ key: 'signup.phone.expired' }) }
  }, [reset])

  const apply = React.useCallback((view: SessionView, done: Snapshot['done']) => {
    setSnapshot(s => ({ ...s, hasSession: true, codeSent: false, done }))
    setNames(view.first ? { first: view.first, last: view.last, full: view.last ? `${view.first} ${view.last}` : view.first } : null)
    setUsername(view.username)
  }, [])

  const hydrate = React.useCallback(async () => {
    const id = vault.sessionId()
    if (!id) return                                  // nothing was kept: the initial state is already 'ready'
    const outcome = decideResume(id, await signupApi.getSession(id))
    if (outcome.kind === 'resume') {
      sessionRef.current = id
      apply(outcome.session, outcome.done)
      setHydration('ready')
    } else if (outcome.kind === 'offline') {
      setHydration('offline')
    } else {
      if (outcome.kind === 'expired') { vault.forgetSession(); setNotice({ key: 'signup.phone.expired' }) }
      setHydration('ready')
    }
  }, [apply])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate() only sets state after its awaited network answer; the first render already starts as 'checking'
  React.useEffect(() => { void hydrate() }, [hydrate])

  const sendCode = React.useCallback(async (p: PhoneInfo) => {
    const r = await signupApi.sendCode({ phone: p.e164, region: p.region, device: vault.deviceId() })
    if (!r.ok) { settle(r.failure); return r }
    setPhone(p)
    setResendAt(Date.now() + r.value.resendAfterMs)
    setSnapshot(s => ({ ...s, codeSent: true }))
    setNotice(null)
    return r
  }, [settle])

  const resend = React.useCallback(async () => {
    const p = phoneRef.current
    if (!p) return { ok: false, failure: { kind: 'api', status: 409, code: 'SIGNUP_STEP_ORDER', details: null } } as Act<{ resendAfterMs: number }>
    const r = await signupApi.sendCode({ phone: p.e164, region: p.region, device: vault.deviceId() })
    if (!r.ok) {
      settle(r.failure)
      const wait = r.failure.kind === 'api' && typeof r.failure.details?.retryAfterMs === 'number' ? r.failure.details.retryAfterMs : null
      if (wait) setResendAt(Date.now() + wait)
      return r
    }
    setResendAt(Date.now() + r.value.resendAfterMs)
    return r
  }, [settle])

  const verify = React.useCallback(async (code: string): Promise<Act<'exists' | 'session'>> => {
    const p = phoneRef.current
    if (!p) return { ok: false, failure: { kind: 'api', status: 409, code: 'SIGNUP_STEP_ORDER', details: null } }
    const r = await signupApi.verifyCode({ phone: p.e164, region: p.region, code, device: vault.deviceId() })
    if (!r.ok) { settle(r.failure); return r }
    if (r.value.kind === 'exists') return fine('exists')
    sessionRef.current = r.value.sessionId
    vault.keepSession(r.value.sessionId)
    setSnapshot({ hasSession: true, codeSent: false, blocked: false, done: ['phone', 'otp'] })
    return fine('session')
  }, [settle])

  const saveName = React.useCallback(async (first: string, last: string | null): Promise<Act<Names>> => {
    const id = sessionRef.current
    if (!id) return { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }
    const r = await signupApi.saveName({ sessionId: id, first, last })
    if (!r.ok) { settle(r.failure); return r }
    const n: Names = { first, last, full: r.value.full }
    setNames(n)
    setSnapshot(s => ({ ...s, done: withDone(s.done, 'name') }))
    return fine(n)
  }, [settle])

  const saveBirthday = React.useCallback(async (isoDate: string): Promise<Act<BirthdayResult>> => {
    const id = sessionRef.current
    if (!id) return { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }
    const r = await signupApi.saveBirthday({ sessionId: id, birthDate: isoDate })
    if (!r.ok) { settle(r.failure); return r }
    if (r.value.kind === 'blocked') { reset({ blocked: true }); return r }
    setAgeGroup(r.value.ageGroup)
    setSnapshot(s => ({ ...s, done: withDone(s.done, 'birthday') }))
    return r
  }, [reset, settle])

  const checkUsernames = React.useCallback(async (candidates: readonly string[]): Promise<Act<UsernameCheck>> => {
    const id = sessionRef.current
    if (!id) return { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }
    const r = await signupApi.checkUsernames({ sessionId: id, candidates })
    if (!r.ok && isExpired(r.failure)) settle(r.failure)
    return r
  }, [settle])

  const saveUsername = React.useCallback(async (u: string): Promise<Act<string>> => {
    const id = sessionRef.current
    if (!id) return { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }
    const r = await signupApi.saveUsername({ sessionId: id, username: u })
    if (!r.ok) { settle(r.failure); return r }
    setUsername(r.value.username)
    setUsernameNotice(null)
    setSnapshot(s => ({ ...s, done: withDone(s.done, 'username') }))
    return fine(r.value.username)
  }, [settle])

  const complete = React.useCallback(async (password: string): Promise<Act<{ nextStep: string }>> => {
    const id = sessionRef.current
    if (!id) return { ok: false, failure: { kind: 'api', status: 410, code: 'SIGNUP_SESSION_EXPIRED', details: null } }
    const r = await signupApi.complete({ sessionId: id, password, locale: serverLocale(lang) })
    if (!r.ok) { settle(r.failure); return r }
    /* The account exists. Store the token pair exactly as register() does, then let go of everything sign-up knew. */
    completeSignup(r.value.auth)
    sessionRef.current = null
    vault.forgetSession()
    setPhone(null); setResendAt(null); setNames(null); setUsername(null); setAgeGroup(null)
    setSnapshot(s => ({ ...s, hasSession: false, done: withDone(s.done, 'secure') }))
    return fine({ nextStep: r.value.nextStep })
  }, [completeSignup, lang, settle])

  const dropServerSession = React.useCallback(async () => {
    const id = sessionRef.current ?? vault.sessionId()
    reset()
    if (id) await signupApi.deleteSession(id)       // best effort: a failure here changes nothing for the person
  }, [reset])

  /** "Wrong number?": the session (if any) is deleted on the server. `keepDraft` leaves what was typed so one digit can be fixed. */
  const changeNumber = React.useCallback(async (opts?: { keepDraft?: boolean }) => {
    const draft = phoneDraftRef.current
    await dropServerSession()
    if (opts?.keepDraft) setPhoneDraft(draft)
  }, [dropServerSession])
  const startOver = React.useCallback(async () => { await dropServerSession(); setHydration('ready') }, [dropServerSession])

  const resync = React.useCallback(async () => {
    const id = sessionRef.current
    if (!id) return
    const r = await signupApi.getSession(id)
    const outcome = decideResume(id, r)
    if (outcome.kind === 'resume') apply(outcome.session, outcome.done)
    else if (outcome.kind === 'expired') { reset(); setNotice({ key: 'signup.phone.expired' }) }
  }, [apply, reset])

  const value = React.useMemo<SignupValue>(() => ({
    hydration, snapshot, phone, resendAt, names, username, ageGroup, notice, usernameNotice,
    phoneDraft, setPhoneDraft,
    retryResume: () => { setHydration('checking'); void hydrate() },
    reopenUsername: () => {
      setUsernameNotice({ key: 'signup.username.taken' })
      setUsername(null)
      setSnapshot(s => ({ ...s, done: s.done.filter(x => x !== 'username') }))
    },
    dismissNotice: () => setNotice(null),
    dismissUsernameNotice: () => setUsernameNotice(null),
    sendCode, resend, verify, saveName, saveBirthday, checkUsernames, saveUsername, complete,
    changeNumber, startOver, resync, sessionId: () => sessionRef.current,
  }), [hydration, snapshot, phone, resendAt, names, username, ageGroup, notice, usernameNotice, phoneDraft, hydrate,
    sendCode, resend, verify, saveName, saveBirthday, checkUsernames, saveUsername, complete, changeNumber, startOver, resync])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
