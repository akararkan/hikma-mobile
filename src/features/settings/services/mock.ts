/* =========================================================
   Settings — in-memory mock adapters (`settings`, `security`).

   Seeded, deterministic, and stateful: patching a section, setting a
   privacy field, muting someone, enabling 2FA … all mutate the
   closure-held world returned by `createMockGateways()`, so reads
   after writes agree. Step-up is simulated faithfully — guarded
   security actions answer 403 STEP_UP_REQUIRED until armed with the
   mock password (Passw0rd!) or TOTP code (123456).

   Errors are `ApiError`s with the backend's codes. No network, no
   src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import { SEED_USERS } from '@/features/profiles/services/mock'
import type { User } from '@/features/profiles/types'
import type {
  AppConfig, ConsentRecord, DndSettings, DiscoverySettings, ExportJob, LoginEvent, MutedKeyword,
  NotificationMatrix, Policy, PolicyAcceptance, PresenceSettings, PrivacyList, PrivacyMap,
  PushToken, QrCode, Report, SafetyScore, SessionRow, SettingsGateway, SettingsPage, SecurityGateway,
  SettingsSnapshot, Strike,
} from '../types'

const MOCK_PASSWORD = 'Passw0rd!'
const MOCK_TOTP = '123456'
const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)
const agoIso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const err = (status: number, code: string, message: string, extra?: Record<string, any>) =>
  new ApiError(status, code, message, { errorCode: code, message, ...extra })

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const tick = <T>(v: T): Promise<T> => Promise.resolve(v)

function paged<T>(rows: T[], q: { page?: number; size?: number } = {}): SettingsPage<T> {
  const size = q.size ?? 20
  const start = (q.page ?? 0) * size
  return { items: rows.slice(start, start + size), total: rows.length, hasMore: start + size < rows.length }
}

/* ---------- seed data ---------- */

const PRIVACY_FIELDS = [
  'BIO', 'BIRTHDAY', 'PROFILE_PICTURE', 'COVER_IMAGE', 'LOCATION', 'WEBSITE', 'OCCUPATION', 'EDUCATION',
  'EMAIL_ADDRESS', 'PHONE_NUMBER', 'POSTS', 'STORIES', 'PHOTOS', 'VIDEOS', 'RESEARCH',
  'FRIENDS_LIST', 'FOLLOWERS', 'FOLLOWING',
  'WHO_CAN_FOLLOW', 'WHO_CAN_MESSAGE', 'WHO_CAN_TAG', 'WHO_CAN_MENTION', 'WHO_CAN_FRIEND_REQUEST',
]
const PRIVATE_FIELDS = new Set(['EMAIL_ADDRESS', 'PHONE_NUMBER'])
const VISIBILITIES = new Set(['EVERYONE', 'FOLLOWERS', 'FRIENDS', 'CLOSE_FRIENDS', 'CUSTOM', 'ONLY_ME'])

const NOTIFICATION_TYPES = [
  'NEW_FOLLOWER', 'CONNECTION_REQUEST', 'CONNECTION_ACCEPTED', 'USER_MENTIONED',
  'POST_NEW', 'POST_REACTED', 'POST_COMMENTED', 'POST_COMMENT_REPLIED', 'POST_SHARED',
  'PUBLICATION_LIKED', 'PUBLICATION_COMMENTED', 'PUBLICATION_CITED', 'RESEARCH_CONTRIBUTOR_ADDED',
  'QUESTION_NEW', 'QUESTION_ANSWERED', 'ANSWER_REPLIED', 'ANSWER_ACCEPTED',
  'STORY_PUBLISHED', 'STORY_REACTED', 'STORY_REPLIED',
  'NEW_MESSAGE', 'MESSAGE_REQUEST', 'MESSAGE_MENTION', 'ADDED_TO_GROUP',
  'SYSTEM_MESSAGE', 'SYSTEM_ANNOUNCEMENT', 'TRENDING_DIGEST', 'ACCOUNT_WARNING',
]
const CHANNELS = ['PUSH', 'IN_APP', 'EMAIL', 'SMS', 'DESKTOP']
const LOCKED_TYPES = new Set(['ACCOUNT_WARNING'])

const POLICY_DOCS: Policy[] = [
  { key: 'privacy', version: '3.1', effectiveDate: '2026-03-01', title: 'Privacy Policy', body: 'We collect what a scholarly account needs and nothing beyond it. We do not sell personal data.' },
  { key: 'terms', version: '2.6', effectiveDate: '2026-01-15', title: 'Terms of Service', body: 'Publish under your own name, represent your credentials accurately, and cite what you use.' },
  { key: 'guidelines', version: '1.9', effectiveDate: '2026-02-10', title: 'Community Guidelines', body: 'Argue with the argument, not the person. Cite your sources. Respect every language here.' },
]

const seedUser = (id: string): User | null => SEED_USERS.find(u => u.id === id) ?? null

/* ---------- adapters ---------- */

export function createMockGateways(): Partial<Gateways> {
  /* ===== settings state ===== */
  const sections: Record<string, Record<string, any>> = {
    appearance: { theme: 'SYSTEM', fontSize: 'MEDIUM', density: 'COMFORTABLE', interfaceScale: 1, reducedMotion: false, accentColor: '#002147' },
    accessibility: { largeText: false, highContrast: false, screenReader: false, closedCaptions: true, reducedMotion: false, voiceNavigation: false, hapticFeedback: true },
    messages: { wallpaper: 'DEFAULT', chatTheme: 'DEFAULT', fontSize: 'MEDIUM', enterToSend: true },
    media: { uploadQuality: 'HIGH', uploadOverCellular: 'SAME_AS_WIFI', autoDownloadPhotos: 'WIFI', autoDownloadVideos: 'WIFI', playbackQuality: 'AUTO' },
  }
  let settingsVersion = 4
  const bump = () => { settingsVersion += 1 }
  const sectionOrThrow = (name: string) => {
    const s = sections[name]
    if (!s) throw err(404, 'SETTINGS_SECTION_NOT_FOUND', 'That settings section does not exist.')
    return s
  }

  const privacy: PrivacyMap = Object.fromEntries(
    PRIVACY_FIELDS.map(k => [k, PRIVATE_FIELDS.has(k) ? 'ONLY_ME' : k.startsWith('WHO_CAN') ? 'FOLLOWERS' : 'EVERYONE']),
  )
  const lists: PrivacyList[] = [
    { id: 'pl-1', name: 'Close friends', type: 'CLOSE_FRIENDS', createdAt: agoIso(260000) },
    { id: 'pl-2', name: 'Manuscript reading group', type: 'CUSTOM', createdAt: agoIso(91000) },
  ]
  const listMembers: Record<string, string[]> = { 'pl-1': ['u-hana', 'u-dilan'], 'pl-2': ['u-karwan', 'u-zeynep'] }
  const muted = new Set<string>(['u-omar'])
  const keywords: MutedKeyword[] = [
    { id: 'kw-1', keyword: 'spoilers', createdAt: agoIso(30000) },
    { id: 'kw-2', keyword: 'giveaway', createdAt: agoIso(14000) },
  ]
  const presence: PresenceSettings = { onlineStatusPolicy: 'FRIENDS', lastSeenPolicy: 'NOBODY' }
  const discovery: DiscoverySettings = { byUsername: true, byPhone: false, byEmail: false, byQr: true, indexable: true, guestVisible: true, searchIndexable: true }
  let qr: QrCode = { opaqueToken: 'qr-7f3a91c4e2', uri: 'nibras://u/qr-7f3a91c4e2', rotatedAt: agoIso(8600) }
  let qrOwner = 'u-amina'
  const consents: ConsentRecord[] = [
    { id: 'cn-1', scope: 'CONTACTS', granted: false, appVersion: '2.4.0', occurredAt: agoIso(900) },
    { id: 'cn-2', scope: 'LOCATION', granted: true, appVersion: '2.4.0', occurredAt: agoIso(4200) },
  ]
  const blockedIds = new Set<string>(['u-nadir'])
  const matrix: NotificationMatrix = Object.fromEntries(
    NOTIFICATION_TYPES.map(t => [t, Object.fromEntries(CHANNELS.map(c => [c, c === 'SMS' ? false : c === 'EMAIL' ? !t.startsWith('POST_') : true]))]),
  )
  const dnd: DndSettings = { enabled: false, timezone: 'Asia/Baghdad', startTime: '22:00', endTime: '07:00', daysMask: 0, muteUntil: null }
  const pushTokens: PushToken[] = [{ id: 'pt-1', provider: 'EXPO', platform: 'IOS', lastSeenAt: agoIso(320) }]
  const storageUsage = { totalBytes: 3164852736, byType: { IMAGE: 942133248, VIDEO: 1873526784, AUDIO: 268435456 } }
  const exports = new Map<string, { job: ExportJob; polls: number }>()
  let lastExportAt: number | null = null
  const reports: Report[] = [
    { id: 'rep-1', targetType: 'COMMENT', targetId: 'cmt-9', reason: 'HARASSMENT', state: 'ACTIONED', details: 'Repeated personal attacks.', createdAt: agoIso(8600) },
    { id: 'rep-2', targetType: 'POST', targetId: 'px-3', reason: 'SPAM', state: 'DISMISSED', details: 'Same advert posted nine times.', createdAt: agoIso(15000) },
  ]
  const strikes: Strike[] = [{ id: 'stk-1', reason: 'Shared a full copyrighted scan.', issuedAt: agoIso(62000), expiresAt: agoIso(-67000) }]
  const accepted: PolicyAcceptance[] = [
    { policyKey: 'terms', version: '2.6', acceptedAt: agoIso(61000) },
    { policyKey: 'guidelines', version: '1.9', acceptedAt: agoIso(61000) },
  ]
  let deletionRequested = false
  let nextId = 10

  /* ===== security state ===== */
  const sessions: SessionRow[] = [
    { sid: 'ses-1', deviceName: 'Nibras on this device', platform: 'IOS', ip: '37.236.14.22', lastSeenAt: agoIso(2), createdAt: agoIso(640), trusted: true },
    { sid: 'ses-2', deviceName: 'Chrome on macOS', platform: 'WEB', ip: '37.236.9.140', lastSeenAt: agoIso(320), createdAt: agoIso(40000), trusted: true },
    { sid: 'ses-3', deviceName: 'Firefox on a library workstation', platform: 'WEB', ip: '185.94.201.7', lastSeenAt: agoIso(4300), createdAt: agoIso(43000), trusted: false },
  ]
  const history: LoginEvent[] = [
    { ip: '37.236.14.22', userAgent: 'Nibras/2.4.0 (iPhone; iOS 19.2)', method: 'PASSWORD', outcome: 'SUCCESS', ts: agoIso(640) },
    { ip: '37.236.9.140', userAgent: 'Mozilla/5.0 (Macintosh) Chrome/141.0', method: 'PASSWORD', outcome: 'SUCCESS', ts: agoIso(1520) },
    { ip: '185.94.201.7', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/133.0', method: 'PASSWORD', outcome: 'FAILED', ts: agoIso(2880) },
  ]
  let twofaEnabled = false
  let twofaPending = false
  let recoveryCodes: string[] = []
  let stepUpUntil = 0
  let phone: string | null = null
  let phonePending: { phone: string; code: string } | null = null
  let emailVerified = false
  let emailPending = false
  const newCodes = () => Array.from({ length: 10 }, (_, i) => `rc-${String(nextId++).padStart(4, '0')}-${i}`)

  const requireStepUp = () => {
    if (Date.now() > stepUpUntil) throw err(403, 'STEP_UP_REQUIRED', 'Please confirm your identity to continue.')
  }

  const hydrate = (ids: Iterable<string>): User[] =>
    [...ids].map(seedUser).filter((u): u is User => !!u).map(u => clone(u))

  /* ===== settings gateway ===== */
  const settings: SettingsGateway = {
    all: async () => {
      const snap: SettingsSnapshot = { ...clone(sections), settingsVersion }
      return tick(snap)
    },
    section: async (name: string) => tick(clone(sectionOrThrow(name)) as any),
    async patchSection(name: string, patch: Record<string, any>) {
      const s = sectionOrThrow(name)
      for (const [k, v] of Object.entries(patch || {})) {
        if (v === null) delete s[k]               // JSON Merge Patch: null removes the key
        else s[k] = v
      }
      bump()
      return clone(s) as any
    },
    async replaceSection(name: string, block: Record<string, any>) {
      sectionOrThrow(name)
      sections[name] = { ...block }
      bump()
      return clone(sections[name]) as any
    },

    privacy: {
      map: async () => tick(clone(privacy)),
      async setField(field, visibility) {
        if (!(field in privacy)) throw err(400, 'PRIVACY_FIELD_INVALID', 'That privacy field does not exist.')
        if (!VISIBILITIES.has(String(visibility))) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'visibility', message: 'Unknown audience.' }] })
        privacy[field] = visibility
        return clone(privacy)
      },
      lists: {
        all: async () => tick(clone(lists)),
        async create(name) {
          const trimmed = String(name || '').trim()
          if (!trimmed) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'name', message: 'Name is required.' }] })
          const l: PrivacyList = { id: `pl-${nextId++}`, name: trimmed, type: 'CUSTOM', createdAt: agoIso(0) }
          lists.push(l)
          listMembers[l.id] = []
          return clone(l)
        },
        async remove(id) {
          const i = lists.findIndex(l => l.id === id)
          if (i < 0) throw err(404, 'LIST_NOT_FOUND', 'That list no longer exists.')
          lists.splice(i, 1)
          delete listMembers[id]
          return null
        },
        async members(id) {
          if (!listMembers[id]) throw err(404, 'LIST_NOT_FOUND', 'That list no longer exists.')
          return [...listMembers[id]]
        },
        async addMember(id, memberId) {
          if (!listMembers[id]) throw err(404, 'LIST_NOT_FOUND', 'That list no longer exists.')
          if (!listMembers[id].includes(memberId)) listMembers[id].push(memberId)
          return null
        },
        async removeMember(id, memberId) {
          if (!listMembers[id]) throw err(404, 'LIST_NOT_FOUND', 'That list no longer exists.')
          listMembers[id] = listMembers[id].filter(m => m !== memberId)
          return null
        },
      },
      muted: {
        ids: async () => tick([...muted]),
        async mute(userId) { muted.add(String(userId)); return null },
        async unmute(userId) { muted.delete(String(userId)); return null },
      },
      keywords: {
        all: async () => tick(clone(keywords)),
        async add(keyword) {
          const k = String(keyword || '').trim().toLowerCase()
          if (!k) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'keyword', message: 'Keyword is required.' }] })
          const existing = keywords.find(x => x.keyword === k)     // duplicate → existing row
          if (existing) return clone(existing)
          const row: MutedKeyword = { id: `kw-${nextId++}`, keyword: k, createdAt: agoIso(0) }
          keywords.push(row)
          return clone(row)
        },
        async remove(id) {
          const i = keywords.findIndex(x => x.id === id)
          if (i >= 0) keywords.splice(i, 1)
          return null
        },
      },
    },
    mutedUsers: async () => tick(hydrate(muted)),

    presence: {
      get: async () => tick(clone(presence)),
      async update(body) {
        for (const [k, v] of Object.entries(body || {})) if (v != null) (presence as any)[k] = v    // null = unchanged
        return clone(presence)
      },
    },

    discovery: {
      /* searchIndexable reads false while guestVisible is false (the server derives it; guest mode, BRIEF 5.2). */
      get: async () => tick(clone({ ...discovery, searchIndexable: discovery.guestVisible !== false && discovery.searchIndexable !== false })),
      async update(body) {
        for (const [k, v] of Object.entries(body || {})) if (v != null) (discovery as any)[k] = v
        if (body && body.searchIndexable != null) (discovery as any).indexable = body.searchIndexable
        return clone({ ...discovery, searchIndexable: discovery.guestVisible !== false && discovery.searchIndexable !== false })
      },
      qr: async () => tick(clone(qr)),
      async rotateQr() {
        qr = { opaqueToken: `qr-${(nextId++).toString(16).padStart(10, '0')}`, uri: '', rotatedAt: agoIso(0) }
        qr.uri = `nibras://u/${qr.opaqueToken}`
        return clone(qr)
      },
      async resolveQr(opaque) {
        if (opaque !== qr.opaqueToken) throw err(404, 'QR_NOT_FOUND', 'That code is no longer valid.')
        const u = seedUser(qrOwner)
        return u ? clone(u) : null
      },
    },

    consent: {
      async record({ scope, granted, appVersion }) {
        const row: ConsentRecord = { id: `cn-${nextId++}`, scope, granted, appVersion, occurredAt: agoIso(0) }
        consents.unshift(row)
        return clone(row)
      },
      history: async (q) => tick(paged(clone(consents), q)),
      state: async (scope) => tick({ scope, granted: consents.find(c => c.scope === scope)?.granted ?? false }),
    },

    contactsSync: {
      async sync(hashes, appVersion) {
        const sent = (hashes || []).filter(h => /^[0-9a-f]{64}$/i.test(h))
        const stored = new Set(sent).size
        consents.unshift({ id: `cn-${nextId++}`, scope: 'CONTACTS', granted: true, appVersion, occurredAt: agoIso(0) })
        return { stored, skipped: (hashes || []).length - stored, matched: Math.min(stored, 3) }
      },
      async clear() {
        consents.unshift({ id: `cn-${nextId++}`, scope: 'CONTACTS', granted: false, occurredAt: agoIso(0) })
        return null
      },
    },

    blocks: {
      list: async (q) => tick(paged(hydrate(blockedIds), q)),
      async block(userId) { blockedIds.add(String(userId)); return { success: true } },
      async unblock(userId) { blockedIds.delete(String(userId)); return { success: true } },
    },

    notifications: {
      matrix: async () => tick(clone(matrix)),
      async setPref(eventType, channel, enabled) {
        if (!matrix[eventType] || !(channel in matrix[eventType])) throw err(400, 'NOTIFICATION_PREF_INVALID', 'Unknown notification type or channel.')
        if (LOCKED_TYPES.has(eventType) && !enabled) throw err(400, 'NOTIFICATION_PREF_LOCKED', 'This notification is always delivered.')
        matrix[eventType][channel] = !!enabled
        return null
      },
      dnd: async () => tick(clone(dnd)),
      async updateDnd(body) {
        for (const [k, v] of Object.entries(body || {})) if (v !== undefined && v !== null) (dnd as any)[k] = v
        return clone(dnd)
      },
      prefs: async () => tick({ matrix: clone(matrix), dnd: clone(dnd) }),
      invalidatePrefs() {},
      pushTokens: async () => tick(clone(pushTokens)),
      async registerPushToken(body) {
        const existing = pushTokens.find(t => (t as any).token === body.token)
        if (existing) return clone(existing)
        const row: PushToken = { id: `pt-${nextId++}`, provider: body.provider, platform: body.platform, lastSeenAt: agoIso(0) }
        pushTokens.push(row)
        return clone(row)
      },
      async deletePushToken(id) {
        const i = pushTokens.findIndex(t => t.id === id)
        if (i >= 0) pushTokens.splice(i, 1)
        return null
      },
    },

    storage: { usage: async () => tick(clone(storageUsage)) },

    data: {
      async requestExport() {
        if (lastExportAt && NOW - lastExportAt < 30 * 86_400_000) {
          throw err(429, 'RATE_LIMITED', 'You can request one export every 30 days.', { details: { action: 'export', retryAfterSeconds: 86_400 } })
        }
        lastExportAt = NOW
        const job: ExportJob = { jobId: `exp-${nextId++}`, status: 'PENDING', createdAt: agoIso(0) }
        exports.set(job.jobId, { job, polls: 0 })
        return clone(job)
      },
      async exportStatus(jobId) {
        const e = exports.get(jobId)
        if (!e) throw err(404, 'EXPORT_NOT_FOUND', 'That export does not exist.')
        e.polls += 1
        if (e.polls >= 2) e.job = { ...e.job, status: 'READY', expiresAt: agoIso(-4320), sizeBytes: 18_420_113 }
        return clone(e.job)
      },
      async downloadExport(jobId) {
        const e = exports.get(jobId)
        if (!e || e.job.status !== 'READY') throw err(409, 'EXPORT_NOT_READY', 'Your export is not ready yet.')
        return { blob: new Uint8Array(0), filename: `${jobId}.zip`, type: 'application/zip' }
      },
      async clearHistory(type) {
        if (type !== 'search' && type !== 'watch') throw err(400, 'HISTORY_TYPE_INVALID', 'Unknown history type.')
        return null
      },
      async requestDeletion() { deletionRequested = true; return { status: 'PENDING', createdAt: agoIso(0) } },
      async cancelDeletion() {
        if (!deletionRequested) throw err(409, 'DELETION_NOT_REQUESTED', 'No deletion is pending.')
        deletionRequested = false
        return { status: 'CANCELLED' }
      },
    },

    safety: {
      async report({ targetType, targetId, targetRef, reason, details }) {
        const ref = targetRef != null ? String(targetRef) : targetId ?? undefined
        if (!ref) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'targetId', message: 'A target is required.' }] })
        const dup = reports.find(r => r.targetType === targetType && r.targetId === ref && r.reason === reason && r.state === 'OPEN')
        if (dup) return clone(dup)                                  // dedup: open report returned as-is
        const row: Report = { id: `rep-${nextId++}`, targetType, targetId: ref, reason, state: 'OPEN', details: details || undefined, createdAt: agoIso(0) }
        reports.unshift(row)
        return clone(row)
      },
      myReports: async (q) => tick(paged(clone(reports), q)),
      async appeal(id) {
        const r = reports.find(x => x.id === id)
        if (!r) throw err(404, 'REPORT_NOT_FOUND', 'That report no longer exists.')
        if (r.state !== 'ACTIONED' && r.state !== 'DISMISSED') throw err(409, 'APPEAL_NOT_ALLOWED', 'Only a resolved report can be appealed.')
        r.state = 'APPEALED'
        return clone(r)
      },
      strikes: async () => tick(clone(strikes)),
      async score() {
        const score: SafetyScore = {
          score: 40 + (twofaEnabled ? 30 : 0) + (emailVerified ? 20 : 0) + (phone ? 10 : 0),
          level: twofaEnabled && emailVerified ? 'STRONG' : 'FAIR',
          items: [
            { key: 'two_factor', label: 'Two-factor authentication enabled', passed: twofaEnabled, recommendation: twofaEnabled ? undefined : 'Enable two-factor authentication to protect your account.' },
            { key: 'email_verified', label: 'Email address verified', passed: emailVerified, recommendation: emailVerified ? undefined : 'Confirm your email address with the code we send you.' },
          ],
        }
        return score
      },
    },

    app: {
      config: async () => tick<AppConfig>({ minSupportedVersion: '2.2.0', forceUpdate: false, latestVersion: '2.4.1' }),
      async policy(key) {
        const doc = POLICY_DOCS.find(p => p.key === key)
        if (!doc) throw err(404, 'POLICY_NOT_FOUND', 'That policy does not exist.')
        return clone(doc)
      },
      async acceptPolicy(key) {
        const doc = POLICY_DOCS.find(p => p.key === key)
        if (!doc) throw err(404, 'POLICY_NOT_FOUND', 'That policy does not exist.')
        const row: PolicyAcceptance = { policyKey: doc.key, version: doc.version, acceptedAt: agoIso(0) }
        const i = accepted.findIndex(a => a.policyKey === doc.key)
        if (i >= 0) accepted[i] = row
        else accepted.push(row)
        return clone(row)
      },
      accepted: async () => tick(clone(accepted)),
    },
  }

  /* ===== security gateway ===== */
  const security: SecurityGateway = {
    sessions: {
      list: async () => tick(clone(sessions)),
      async revoke(sid) {
        const i = sessions.findIndex(s => s.sid === sid)
        if (i < 0) throw err(404, 'SESSION_NOT_FOUND', 'That session no longer exists.')
        sessions.splice(i, 1)
        return null
      },
      async trust(sid, days = 30) {
        const s = sessions.find(x => x.sid === sid)
        if (!s) throw err(404, 'SESSION_NOT_FOUND', 'That session no longer exists.')
        s.trusted = Math.min(90, Math.max(1, days)) > 0
        return null
      },
    },

    twofa: {
      async setup() {
        requireStepUp()
        if (twofaEnabled) throw err(409, 'TWO_FA_ALREADY_ON', 'Two-factor authentication is already enabled.')
        twofaPending = true
        return { provisioningUri: 'otpauth://totp/Nibras:amina.tahir?secret=JBSWY3DPEHPK3PXP&issuer=Nibras', secret: 'JBSWY3DPEHPK3PXP' }
      },
      async verify(code) {
        if (String(code).trim() !== MOCK_TOTP) throw err(400, 'TWO_FA_INVALID', 'That code is incorrect.')
        if (twofaEnabled) return { codes: [] }                           // re-verify
        if (!twofaPending) throw err(409, 'TWO_FA_NOT_PENDING', 'Start setup before verifying a code.')
        twofaEnabled = true
        twofaPending = false
        recoveryCodes = newCodes()
        return { codes: [...recoveryCodes] }
      },
      async disable() {
        requireStepUp()
        twofaEnabled = false
        twofaPending = false
        recoveryCodes = []
        return null
      },
      status: async () => tick({ enabled: twofaEnabled, recoveryCodesRemaining: recoveryCodes.length }),
      async regenerateRecovery() {
        requireStepUp()
        if (!twofaEnabled) throw err(409, 'TWO_FA_NOT_ENABLED', 'Two-factor authentication is not enabled.')
        recoveryCodes = newCodes()
        return { codes: [...recoveryCodes] }
      },
    },

    loginHistory: async (q) => tick(paged(clone(history), q)),

    async stepUp({ password, code } = {}) {
      if (password) {
        if (password !== MOCK_PASSWORD) throw err(400, 'STEP_UP_BAD_PASSWORD', 'That password is incorrect.')
      } else if (code) {
        if (String(code).trim() !== MOCK_TOTP) throw err(400, 'TWO_FA_INVALID', 'That code is incorrect.')
      } else {
        throw err(400, 'STEP_UP_REQUIRED', 'Enter your password or an authenticator code.')
      }
      stepUpUntil = Date.now() + 5 * 60_000
      return null
    },

    async withStepUp(action, challenge) {
      try { return await action() } catch (e: any) {
        if (e?.status !== 403 || e?.code !== 'STEP_UP_REQUIRED') throw e
        const cred = await challenge()
        if (!cred) { const c: any = new Error('Cancelled'); c.cancelled = true; throw c }
        await security.stepUp(cred)
        return action()
      }
    },

    phone: {
      async request(phoneNumber) {
        if (!/^\+?[0-9]{8,15}$/.test(String(phoneNumber).replace(/[\s-]/g, ''))) throw err(400, 'PHONE_INVALID', 'Enter a valid phone number.')
        phonePending = { phone: String(phoneNumber), code: '424242' }
        return { status: 'ACCEPTED' }
      },
      async verify(phoneNumber, code) {
        if (!phonePending || phonePending.phone !== phoneNumber || phonePending.code !== String(code).trim()) throw err(400, 'OTP_INVALID', 'That code is incorrect or has expired.')
        phone = phonePending.phone
        phonePending = null
        return { verified: true, phone }
      },
    },

    email: {
      async request() {
        if (emailVerified) throw err(409, 'EMAIL_ALREADY_VERIFIED', 'Your email address is already verified.')
        emailPending = true
        return { status: 'ACCEPTED' }
      },
      async verify(code) {
        if (emailVerified) throw err(409, 'EMAIL_ALREADY_VERIFIED', 'Your email address is already verified.')
        if (!emailPending || String(code).trim() !== '424242') throw err(400, 'OTP_INVALID', 'That code is incorrect or has expired.')
        emailVerified = true
        emailPending = false
        return { verified: true, email: 'a.tahir@example.test' }
      },
    },

    otp: {
      async request() { return { status: 'ACCEPTED' } },                // enumeration-safe: always accepted
      async verify(phoneNumber, code) {
        if (String(code).trim() !== '424242') throw err(400, 'OTP_INVALID', 'That code is incorrect or has expired.')
        return { verified: true, phone: phoneNumber }
      },
    },
  }

  return { settings, security }
}
