/* =========================================================
   Settings — gateway contracts (`settings` + `security`).

   Typed from ../services/settings.js and ../services/security.js.
   Wire truths worth keeping in mind (see the JS headers):
   Jackson NON_NULL means an absent key === null, so most response
   fields are optional; cosmetic sections are patched with JSON
   Merge Patch (PUT would null missing keys).
   ========================================================= */
import type { User } from '@/features/profiles/types'

/** An enum-ish string: autocompletes the known values, accepts any string. */
export type Loose<T extends string> = T | (string & {})

export interface SettingsPage<T> {
  items: T[]
  total: number | null
  hasMore: boolean
}

export interface PageQuery {
  page?: number
  size?: number
  signal?: AbortSignal
  [key: string]: any
}

/* ---------- cosmetic core ---------- */

export interface AppearanceSettings {
  theme?: Loose<'SYSTEM' | 'LIGHT' | 'DARK'>
  fontSize?: Loose<'SMALL' | 'MEDIUM' | 'LARGE'>
  density?: Loose<'COMPACT' | 'COMFORTABLE'>
  interfaceScale?: number
  reducedMotion?: boolean
  accentColor?: string | null
  [key: string]: any
}

export interface AccessibilitySettings {
  largeText?: boolean
  highContrast?: boolean
  screenReader?: boolean
  closedCaptions?: boolean
  reducedMotion?: boolean
  voiceNavigation?: boolean
  hapticFeedback?: boolean
  [key: string]: any
}

export interface MessageSettings {
  wallpaper?: string
  chatTheme?: string
  fontSize?: Loose<'SMALL' | 'MEDIUM' | 'LARGE'>
  enterToSend?: boolean
  [key: string]: any
}

export interface MediaSettings {
  uploadQuality?: Loose<'DATA_SAVER' | 'STANDARD' | 'HIGH'>
  uploadOverCellular?: string
  autoDownloadPhotos?: Loose<'NEVER' | 'WIFI' | 'ALWAYS'>
  autoDownloadVideos?: Loose<'NEVER' | 'WIFI' | 'ALWAYS'>
  playbackQuality?: string
  [key: string]: any
}

export interface SettingsSections {
  appearance: AppearanceSettings
  accessibility: AccessibilitySettings
  messages: MessageSettings
  media: MediaSettings
}

export type SettingsSectionName = keyof SettingsSections

/** GET /settings — every cosmetic block plus the optimistic-concurrency version. */
export interface SettingsSnapshot extends Partial<SettingsSections> {
  settingsVersion?: number
  [key: string]: any
}

export type SectionValue<K extends string> = K extends SettingsSectionName ? SettingsSections[K] : Record<string, any>

/* ---------- privacy ---------- */

export type VisibilityLevel = Loose<'EVERYONE' | 'FOLLOWERS' | 'FRIENDS' | 'CLOSE_FRIENDS' | 'CUSTOM' | 'ONLY_ME'>

/** Resolved policy map — every FieldKey is present: `{ BIO: 'FRIENDS', … }`. */
export type PrivacyMap = Record<string, VisibilityLevel>

export interface PrivacyList {
  id: string
  name: string
  type?: Loose<'CLOSE_FRIENDS' | 'CUSTOM'>
  createdAt?: string
  [key: string]: any
}

export interface MutedKeyword {
  id: string
  keyword: string
  createdAt?: string
  [key: string]: any
}

export interface PresenceSettings {
  onlineStatusPolicy?: Loose<'EVERYONE' | 'FRIENDS' | 'NOBODY'> | null
  lastSeenPolicy?: Loose<'EVERYONE' | 'FRIENDS' | 'NOBODY'> | null
  [key: string]: any
}

export interface DiscoverySettings {
  byUsername?: boolean | null
  byPhone?: boolean | null
  byEmail?: boolean | null
  byQr?: boolean | null
  indexable?: boolean | null
  /** Guest mode (docs/guest/BRIEF.md 5.2): show my profile and posts to people who aren't signed in. */
  guestVisible?: boolean | null
  /** Guest mode: let search engines show them. The server reports false while `guestVisible` is false. */
  searchIndexable?: boolean | null
  [key: string]: any
}

export interface QrCode {
  opaqueToken: string
  uri?: string
  rotatedAt?: string
  [key: string]: any
}

export interface ConsentInput {
  scope: string
  granted: boolean
  appVersion?: string
}

export interface ConsentRecord {
  id?: string
  scope: string
  granted: boolean
  appVersion?: string
  occurredAt?: string
  [key: string]: any
}

export interface ConsentState {
  scope: string
  granted: boolean
  [key: string]: any
}

export interface ContactsSyncResult {
  stored: number
  /** submitted - stored: hashes refused as malformed or duplicate. */
  skipped: number
  matched: number
  [key: string]: any
}

/* ---------- notifications ---------- */

/** `{ NEW_FOLLOWER: { PUSH: true, EMAIL: false, … }, … }` — all NotificationType rows. */
export type NotificationMatrix = Record<string, Record<string, boolean>>

export interface DndSettings {
  enabled?: boolean
  timezone?: string | null
  startTime?: string | null
  endTime?: string | null
  /** bit 0 = Monday … bit 6 = Sunday; 0 = every day. */
  daysMask?: number | null
  muteUntil?: string | null
  [key: string]: any
}

export interface NotificationPrefs {
  matrix: NotificationMatrix | null
  dnd: DndSettings | null
}

export interface PushToken {
  id: string
  provider?: string
  platform?: string
  lastSeenAt?: string
  [key: string]: any
}

export interface PushTokenInput {
  provider: string
  token: string
  platform: string
  sid?: string | null
  [key: string]: any
}

/* ---------- storage, data, safety, app ---------- */

export interface StorageUsage {
  totalBytes: number
  byType?: Record<string, number>
  [key: string]: any
}

export interface ExportJob {
  jobId: string
  status: Loose<'PENDING' | 'RUNNING' | 'READY' | 'FAILED' | 'EXPIRED'>
  createdAt?: string
  expiresAt?: string
  sizeBytes?: number
  [key: string]: any
}

export interface DownloadedFile {
  blob: any
  filename?: string
  type?: string
  [key: string]: any
}

export interface ReportInput {
  targetType: string
  targetId?: string | null
  targetRef?: string | number | null
  reason: string
  details?: string | null
}

export interface Report {
  id: string
  targetType: string
  targetId?: string
  reason: string
  state?: string
  details?: string
  createdAt?: string
  [key: string]: any
}

export interface Strike {
  id: string
  reason: string
  issuedAt?: string
  expiresAt?: string
  [key: string]: any
}

export interface SafetyScore {
  score?: number
  level?: string
  items: { key: string; label: string; passed: boolean; recommendation?: string }[]
  [key: string]: any
}

export interface AppConfig {
  minSupportedVersion?: string
  forceUpdate?: boolean
  latestVersion?: string
  [key: string]: any
}

export interface Policy {
  key: string
  version: string
  effectiveDate?: string
  title: string
  body: string
  [key: string]: any
}

export interface PolicyAcceptance {
  policyKey: string
  version: string
  acceptedAt?: string
  [key: string]: any
}

export type PolicyKey = Loose<'privacy' | 'terms' | 'guidelines'> | null | undefined

/* ---------- the `settings` contract ---------- */

export interface SettingsGateway {
  all(): Promise<SettingsSnapshot>
  section<K extends string>(section: K): Promise<SectionValue<K>>
  /** JSON Merge Patch — the ONLY safe partial write. */
  patchSection<K extends string>(section: K, patch: Partial<SectionValue<K>> | Record<string, any>): Promise<SectionValue<K>>
  /** Full replace; the caller must send the complete block. */
  replaceSection<K extends string>(section: K, block: SectionValue<K> | Record<string, any>): Promise<SectionValue<K>>

  privacy: {
    map(): Promise<PrivacyMap>
    /** Responds with the FULL refreshed map — use it. */
    setField(field: string, visibility: VisibilityLevel): Promise<PrivacyMap>
    lists: {
      all(): Promise<PrivacyList[]>
      create(name: string): Promise<PrivacyList>
      remove(id: string): Promise<any>
      members(id: string): Promise<string[]>
      addMember(id: string, memberId: string): Promise<any>
      removeMember(id: string, memberId: string): Promise<any>
    }
    muted: {
      ids(): Promise<string[]>
      mute(userId: string): Promise<any>
      unmute(userId: string): Promise<any>
    }
    keywords: {
      all(): Promise<MutedKeyword[]>
      add(keyword: string): Promise<MutedKeyword>
      remove(id: string): Promise<any>
    }
  }
  /** Muted ids hydrated to user cards; missing/deleted users are dropped. */
  mutedUsers(): Promise<User[]>

  presence: {
    get(): Promise<PresenceSettings>
    /** null field = unchanged. */
    update(body: PresenceSettings): Promise<PresenceSettings>
  }

  discovery: {
    get(): Promise<DiscoverySettings>
    update(body: DiscoverySettings): Promise<DiscoverySettings>
    qr(): Promise<QrCode>
    rotateQr(): Promise<QrCode>
    resolveQr(opaque: string): Promise<User | null>
  }

  consent: {
    record(input: ConsentInput): Promise<any>
    history(query?: PageQuery): Promise<SettingsPage<ConsentRecord>>
    state(scope: string): Promise<ConsentState>
  }

  /** /api/v1/contacts — rate-limited, consent-recorded. Prefer over users.contacts. */
  contactsSync: {
    sync(hashes: string[], appVersion?: string): Promise<ContactsSyncResult>
    clear(): Promise<any>
  }

  blocks: {
    list(query?: PageQuery): Promise<SettingsPage<User>>
    block(userId: string): Promise<any>
    unblock(userId: string): Promise<any>
  }

  notifications: {
    matrix(): Promise<NotificationMatrix>
    setPref(eventType: string, channel: string, enabled: boolean): Promise<any>
    dnd(): Promise<DndSettings>
    /** Patch semantics — always send `enabled` explicitly. */
    updateDnd(body: DndSettings): Promise<DndSettings>
    /** Cached matrix + DND for delivery decisions. Never rejects. */
    prefs(opts?: { force?: boolean }): Promise<NotificationPrefs>
    invalidatePrefs(): void
    pushTokens(): Promise<PushToken[]>
    registerPushToken(body: PushTokenInput): Promise<any>
    deletePushToken(id: string): Promise<any>
  }

  storage: {
    usage(): Promise<StorageUsage>
  }

  data: {
    requestExport(): Promise<ExportJob>
    exportStatus(jobId: string): Promise<ExportJob>
    downloadExport(jobId: string): Promise<DownloadedFile>
    /** 'search' | 'watch' */
    clearHistory(type: string): Promise<any>
    /** Soft-deletes NOW and revokes every session — treat success as a logout. */
    requestDeletion(): Promise<any>
    cancelDeletion(): Promise<any>
  }

  safety: {
    report(req: ReportInput): Promise<Report>
    myReports(query?: PageQuery): Promise<SettingsPage<Report>>
    appeal(id: string): Promise<any>
    strikes(): Promise<Strike[]>
    score(): Promise<SafetyScore>
  }

  app: {
    config(): Promise<AppConfig>
    policy(key: PolicyKey): Promise<Policy>
    acceptPolicy(key: PolicyKey): Promise<PolicyAcceptance>
    accepted(): Promise<PolicyAcceptance[]>
  }
}

/* ---------- the `security` contract ---------- */

export interface SessionRow {
  sid: string | null
  deviceName?: string | null
  platform?: string | null
  ip?: string | null
  lastSeenAt?: string | null
  createdAt?: string | null
  trusted?: boolean
  [key: string]: any
}

export interface TwoFactorStatus {
  enabled: boolean
  recoveryCodesRemaining: number
  [key: string]: any
}

export interface TwoFactorSetup {
  provisioningUri: string
  secret: string
  [key: string]: any
}

/** `{ codes }` on first enable, `[]`/empty on re-verify. */
export interface RecoveryCodes {
  codes: string[]
  [key: string]: any
}

export interface LoginEvent {
  ip?: string
  userAgent?: string
  method?: string
  outcome?: string
  ts?: string
  [key: string]: any
}

export interface StepUpCredential {
  password?: string
  code?: string
}

export interface OtpVerifyResult {
  verified: boolean
  phone?: string
  email?: string
  [key: string]: any
}

export interface SecurityGateway {
  sessions: {
    list(): Promise<SessionRow[]>
    revoke(sid: string): Promise<any>
    trust(sid: string, days?: number): Promise<any>
  }
  twofa: {
    setup(): Promise<TwoFactorSetup>
    verify(code: string): Promise<RecoveryCodes>
    disable(): Promise<any>
    status(): Promise<TwoFactorStatus>
    regenerateRecovery(): Promise<RecoveryCodes>
  }
  loginHistory(query?: PageQuery): Promise<SettingsPage<LoginEvent>>
  /** Arm the step-up window with a fresh password OR a TOTP code. */
  stepUp(cred?: StepUpCredential): Promise<any>
  /** Run a step-up-guarded action; on 403 STEP_UP_REQUIRED collect credentials, arm, retry once. */
  withStepUp<T>(
    action: () => Promise<T>,
    challenge: () => Promise<StepUpCredential | null | undefined> | StepUpCredential | null | undefined,
  ): Promise<T>
  phone: {
    request(phone: string): Promise<any>
    verify(phone: string, code: string): Promise<OtpVerifyResult>
  }
  email: {
    request(): Promise<any>
    verify(code: string): Promise<OtpVerifyResult>
  }
  otp: {
    request(phone: string, purpose?: string): Promise<any>
    verify(phone: string, code: string, purpose?: string): Promise<OtpVerifyResult>
  }
}

declare module '@/shared/api/registry' {
  interface Gateways {
    settings: SettingsGateway
    security: SecurityGateway
  }
}
