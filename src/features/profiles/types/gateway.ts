/* =========================================================
   Profiles — gateway contracts (users + closeFriends).

   Typed from the HTTP driver (../services/users.js) and the
   adapters in shared/api/adapters.js. The domain types carry a
   trailing index signature on purpose: the adapters attach more
   fields than the app currently names, and screens read them
   dynamically — tightening that is a later pass.
   ========================================================= */

/** Ids are strings, but call sites hold maybe-hydrated values — the driver guards nothing,
 *  so the contract does not pretend callers always have one. */
export type UserId = string | number | null | undefined

/** Page envelope the driver builds from Spring's `Page<T>`. */
export interface UserPage<T> {
  items: T[]
  total: number | null
  hasMore: boolean
}

export interface Badge {
  type: string
  label: string
  colorKey?: string
  icon?: string
  priority?: number
  [key: string]: any
}

export interface ProfileLink {
  id: string | number
  platform: string
  url: string
  label: string
  order: number
}

export interface ProfileContact {
  id: string | number
  platform: string
  label: string
  value: string
  order: number
}

export interface ProfileAttachment {
  id: string | number
  url: string
  name: string
  mime: string
  size: number
  description: string
  order: number
}

/** `userFrom` / `meFrom` output — the view user used everywhere a person renders. */
export interface User {
  id: string
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  coverImage: string | null
  role: string
  verified: boolean
  badges: Badge[]
  emailVerified: boolean
  email: string
  bio: string
  field: string
  displayName: string
  selfDescriber: string
  academicTitle: string
  institution: string
  location: string
  website: string
  orcid: string
  isForHire: boolean
  profileLocked: boolean
  contentLanguage: string
  profileViews: number
  joinedAt: string
  links: ProfileLink[]
  contacts: ProfileContact[]
  attachments: ProfileAttachment[]
  followers: number
  following: number
  /** Never drives a Follow button — read social-status instead. */
  isFollowing: boolean
  posts: number
  contributions: number
  /** The untouched wire row. */
  raw: any
  [key: string]: any
}

/** Live stat row (§9.14). Fields are null when the degraded fallback could not recover them. */
export interface UserStats {
  posts: number | null
  reels: number | null
  research: number | null
  questions: number | null
  followers: number | null
  following: number | null
}

/** `followSuggestionFrom` output — a who-to-follow / suggestions row. */
export interface FollowSuggestion {
  id: string
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  followers: number
  mutual: number
  reason: string
  isFollowing: boolean
  [key: string]: any
}

/** SocialStatusResponse (§11.11). */
export interface SocialStatusDto {
  isFollowing?: boolean
  isBlocking?: boolean
  isRestricting?: boolean
  isBlockedByThem?: boolean
  followerCount?: number | null
  followingCount?: number | null
  [key: string]: any
}

/** Normalised relationship state (what the Follow button and profile header render). */
export interface SocialStatus {
  isFollowing: boolean
  isBlocking: boolean
  isRestricting: boolean
  isBlockedByThem: boolean
  /** Null when the server omitted it — never render 0 for an unknown count. */
  followerCount: number | null
  followingCount: number | null
}

/** SocialActionResponse — carries the authoritative `updatedStatus`. */
export type FollowStateValue = 'NONE' | 'FOLLOWING' | 'REQUESTED' | 'FOLLOWS_YOU' | 'MUTUAL' | 'SELF'

export interface AccountPrivacySettings {
  accountPrivacy: 'PUBLIC' | 'PRIVATE'
  autoApproveOnPublic: boolean
  pendingRequests: number
}

export interface FollowRequestRow {
  userId: string
  username: string
  displayName: string
  avatarUrl: string | null
  verified: boolean
  requestedAt: string | null
  followState: FollowStateValue | null
}

export interface FollowRequestPage {
  items: FollowRequestRow[]
  total: number | null
  page: number
  last: boolean
}

export interface SocialActionResponse {
  success?: boolean
  message?: string
  updatedStatus?: SocialStatusDto
  [key: string]: any
}

export interface UserSearchOptions {
  page?: number
  size?: number
  signal?: AbortSignal
  [key: string]: any
}

export interface PageOptions {
  page?: number
  size?: number
  signal?: AbortSignal
  [key: string]: any
}

export interface UpdateIdentityBody {
  fname?: string
  lname?: string
  username?: string
  email?: string
  [key: string]: any
}

export interface UpdateProfileBody {
  displayName?: string
  profileBio?: string
  selfDescriber?: string
  location?: string
  academicTitle?: string
  institutionName?: string
  websiteUrl?: string
  isForHire?: boolean
  isProfileLocked?: boolean
  contentLanguage?: string
  [key: string]: any
}

export interface LinkBody {
  platform?: string
  description?: string
  url?: string
  isPublic?: boolean
  displayOrder?: number
  [key: string]: any
}

export interface ContactBody {
  platform?: string
  value?: string
  isPublic?: boolean
  [key: string]: any
}

/** Topic ids or topic rows — the driver reduces both to an ordered id list. */

export interface EmailPreferences {
  [key: string]: any
}

export interface ContactSyncResult {
  stored: number
  matched: number
}

export interface UsersGateway {
  /* identity */
  get(id: UserId): Promise<User | null>
  getByUsername(username: string): Promise<User | null>
  getByEmail(email: string): Promise<User | null>
  search(q: string, opts?: UserSearchOptions): Promise<UserPage<User>>
  /** The historical array-only shape, for callers that never paged. */
  searchList(q: string, opts?: UserSearchOptions): Promise<User[]>
  updateIdentity(body: UpdateIdentityBody): Promise<User | null>
  deleteAccount(): Promise<any>
  stats(id: UserId): Promise<UserStats>

  /* profile */
  profile(id: UserId): Promise<User | null>
  /** Owner view of my own profile (uncached, includes private links/contacts). */
  meProfile(): Promise<User | null>
  updateProfile(body: UpdateProfileBody): Promise<User | null>
  uploadAvatar(file: any): Promise<any>
  removeAvatar(): Promise<any>
  uploadCover(file: any): Promise<any>
  removeCover(): Promise<any>

  /* links + contacts */
  addLink(body: LinkBody): Promise<any>
  editLink(linkId: string | number, body: LinkBody): Promise<any>
  removeLink(linkId: string | number): Promise<any>
  addContact(body: ContactBody): Promise<any>
  editContact(contactId: string | number, body: ContactBody): Promise<any>
  removeContact(contactId: string | number): Promise<any>

  /* social graph */
  follow(id: UserId): Promise<SocialActionResponse>
  unfollow(id: UserId): Promise<SocialActionResponse>
  block(id: UserId): Promise<SocialActionResponse>
  unblock(id: UserId): Promise<SocialActionResponse>
  restrict(id: UserId): Promise<SocialActionResponse>
  unrestrict(id: UserId): Promise<SocialActionResponse>
  socialStatus(id: UserId): Promise<SocialStatusDto>

  /* private accounts + follow requests (backend docs/privacy/PRIVATE_ACCOUNTS.md) */
  accountPrivacy(): Promise<AccountPrivacySettings>
  setAccountPrivacy(body: { accountPrivacy: 'PUBLIC' | 'PRIVATE'; autoApproveOnPublic?: boolean }): Promise<AccountPrivacySettings & { approvedOnSwitch?: number }>
  cancelFollowRequest(id: UserId): Promise<void>
  followStates(ids: UserId[]): Promise<{ states: Record<string, FollowStateValue>; private: string[] }>
  followRequests(opts?: { page?: number; size?: number; signal?: AbortSignal }): Promise<FollowRequestPage>
  sentFollowRequests(opts?: { page?: number; size?: number; signal?: AbortSignal }): Promise<FollowRequestPage>
  followRequestsCount(): Promise<number>
  approveFollowRequest(requesterId: UserId): Promise<any>
  declineFollowRequest(requesterId: UserId): Promise<void>
  approveAllFollowRequests(): Promise<{ approved: number }>
  /** Silent: removes them from your followers. */
  removeFollowerDirect(userId: UserId): Promise<void>
  followers(id: UserId, opts?: PageOptions): Promise<UserPage<User>>
  following(id: UserId, opts?: PageOptions): Promise<UserPage<User>>
  blocked(opts?: PageOptions): Promise<User[]>
  restricted(opts?: PageOptions): Promise<User[]>

  /* suggestions */
  suggestions(opts?: { limit?: number }): Promise<FollowSuggestion[]>
  dismissSuggestion(candidateId: UserId): Promise<any>
  whoToFollow(opts?: { limit?: number }): Promise<FollowSuggestion[]>

  /** DEPRECATED contact-matching routes — prefer `settings.contactsSync`. */
  contacts: {
    sync(hashes: string[]): Promise<ContactSyncResult>
    clear(): Promise<any>
  }

  /* email preferences */
  emailPrefs(): Promise<EmailPreferences>
  updateEmailPrefs(body: EmailPreferences): Promise<EmailPreferences>
  testEmail(): Promise<any>
  unsubscribeAll(): Promise<any>
}

export interface CloseFriendsGateway {
  list(opts?: PageOptions): Promise<User[]>
  add(userId: UserId): Promise<any>
  remove(userId: UserId): Promise<any>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    users: UsersGateway
    closeFriends: CloseFriendsGateway
  }
}
