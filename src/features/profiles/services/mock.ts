/* =========================================================
   Profiles — in-memory mock adapters (`users`, `closeFriends`).

   Implements the contracts in ../types against a small seeded
   social graph. State lives inside the closure returned by
   `createMockGateways()`, so every call yields an isolated world
   (tests/previews never leak into each other). Async like the
   real thing; failures throw `ApiError` with the backend's codes.
   No network, no src/mocks, no React.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import type {
  CloseFriendsGateway, ContactBody, EmailPreferences, FollowSuggestion, LinkBody, SocialActionResponse,
  SocialStatusDto, UpdateProfileBody, User, UserPage, UserStats, UsersGateway,
} from '../types'

export const MOCK_ME_ID = 'u-amina'

/* ---------- seed ---------- */

export interface SeedPerson {
  id: string
  fname: string
  lname: string
  username: string
  role: 'SCHOLAR' | 'RESEARCHER' | 'USER'
  bio: string
  followerBase: number
  followingBase: number
  locked?: boolean
  counts: { posts: number; reels: number; research: number; questions: number }
}

const SEED: SeedPerson[] = [
  { id: 'u-amina', fname: 'Amina', lname: 'Tahir', username: 'amina.tahir', role: 'SCHOLAR', bio: 'Professor of Islamic legal theory.', followerBase: 1236, followingBase: 184, counts: { posts: 46, reels: 7, research: 11, questions: 23 } },
  { id: 'u-karwan', fname: 'Karwan', lname: 'Ali', username: 'karwan.ali', role: 'RESEARCHER', bio: 'Manuscript cataloguer, Duhok.', followerBase: 640, followingBase: 212, counts: { posts: 31, reels: 2, research: 6, questions: 9 } },
  { id: 'u-yusuf', fname: 'Yusuf', lname: 'al-Mubarak', username: 'yusuf.mubarak', role: 'SCHOLAR', bio: 'Hadith sciences and isnad criticism.', followerBase: 2210, followingBase: 97, counts: { posts: 88, reels: 12, research: 19, questions: 41 } },
  { id: 'u-zeynep', fname: 'Zeynep', lname: 'Kaya', username: 'zeynep.kaya', role: 'RESEARCHER', bio: 'Ottoman legal history.', followerBase: 410, followingBase: 133, counts: { posts: 24, reels: 0, research: 8, questions: 12 } },
  { id: 'u-hana', fname: 'Hana', lname: 'Saleh', username: 'hana.saleh', role: 'USER', bio: 'Student of usul.', followerBase: 58, followingBase: 240, counts: { posts: 9, reels: 1, research: 0, questions: 5 } },
  { id: 'u-dilan', fname: 'Dilan', lname: 'Baban', username: 'dilan.baban', role: 'USER', bio: 'Reading circle host.', followerBase: 77, followingBase: 150, counts: { posts: 14, reels: 3, research: 0, questions: 2 } },
  { id: 'u-omar', fname: 'Omar', lname: 'Hadi', username: 'omar.hadi', role: 'USER', bio: 'Calligraphy and codicology.', followerBase: 301, followingBase: 120, counts: { posts: 40, reels: 15, research: 1, questions: 0 } },
  { id: 'u-nadir', fname: 'Nadir', lname: 'Rashid', username: 'nadir.rashid', role: 'USER', bio: '', followerBase: 12, followingBase: 400, counts: { posts: 3, reels: 0, research: 0, questions: 0 } },
  { id: 'u-halil', fname: 'Halil', lname: 'Demir', username: 'halil.demir', role: 'USER', bio: 'Private account.', followerBase: 45, followingBase: 60, locked: true, counts: { posts: 5, reels: 0, research: 0, questions: 1 } },
]

const INITIAL_FOLLOWING = ['u-karwan', 'u-yusuf', 'u-zeynep']
const INITIAL_CLOSE_FRIENDS = ['u-hana', 'u-karwan', 'u-dilan']
const BASE_TIME = Date.UTC(2026, 0, 15)

const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '··'
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** Build the view user (the adapters' `userFrom` shape) from a seed row. Exported so
 *  other features' mocks can mint consistent people. */
export function makeUser(p: SeedPerson): User {
  const full = `${p.fname} ${p.lname}`
  return {
    id: p.id,
    full,
    handle: p.username,
    initials: initialsOf(full),
    avc: '#002147',
    profileImage: null,
    coverImage: null,
    role: p.role,
    verified: p.role !== 'USER',
    badges: [],
    emailVerified: p.id === MOCK_ME_ID ? false : true,
    email: p.id === MOCK_ME_ID ? 'a.tahir@example.test' : '',
    bio: p.bio,
    field: '',
    displayName: full,
    selfDescriber: '',
    academicTitle: '',
    institution: '',
    location: '',
    website: '',
    orcid: '',
    isForHire: false,
    profileLocked: !!p.locked,
    contentLanguage: 'en',
    profileViews: p.id === MOCK_ME_ID ? 312 : 0,
    joinedAt: 'Sep 2023',
    links: [],
    contacts: [],
    attachments: [],
    followers: p.followerBase,
    following: p.followingBase,
    isFollowing: false,
    posts: p.counts.posts,
    contributions: p.counts.research,
    raw: { id: p.id, username: p.username, role: p.role },
  }
}

export const SEED_USERS: readonly User[] = SEED.map(makeUser)

const err = (status: number, code: string, message: string, extra?: Record<string, any>) =>
  new ApiError(status, code, message, { errorCode: code, message, ...extra })

const tick = <T>(v: T): Promise<T> => Promise.resolve(v)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

function paginate<T>(rows: T[], page = 0, size = 20): UserPage<T> {
  const start = page * size
  return { items: rows.slice(start, start + size), total: rows.length, hasMore: start + size < rows.length }
}

/* ---------- adapters ---------- */

export function createMockGateways(): Partial<Gateways> {
  const seeds = new Map(SEED.map(p => [p.id, p]))
  const people = new Map<string, User>(SEED_USERS.map(u => [u.id, clone(u)]))
  const me = () => people.get(MOCK_ME_ID)!

  const following = new Set<string>(INITIAL_FOLLOWING)
  const blocked = new Set<string>(['u-nadir'])
  const restricted = new Set<string>(['u-halil'])
  let closeFriendIds = [...INITIAL_CLOSE_FRIENDS]
  const dismissed = new Set<string>()
  const emailPrefs: EmailPreferences = { digest: true, mentions: true, productNews: false }
  let nextId = 100

  const need = (id: unknown): User => {
    const u = id == null ? undefined : people.get(String(id))
    if (!u) throw err(404, 'USER_NOT_FOUND', 'That account could not be found.')
    return u
  }

  const followerCount = (id: string) => {
    const base = seeds.get(id)?.followerBase ?? 0
    const initially = INITIAL_FOLLOWING.includes(id)
    return base + (following.has(id) ? 1 : 0) - (initially ? 1 : 0)
  }
  const followingCount = () => (seeds.get(MOCK_ME_ID)?.followingBase ?? 0) + following.size - INITIAL_FOLLOWING.length

  const statusOf = (id: string): SocialStatusDto => ({
    isFollowing: following.has(id),
    isBlocking: blocked.has(id),
    isRestricting: restricted.has(id),
    isBlockedByThem: false,
    followerCount: followerCount(id),
    followingCount: id === MOCK_ME_ID ? followingCount() : seeds.get(id)?.followingBase ?? 0,
  })

  const action = (id: string): SocialActionResponse => ({ success: true, updatedStatus: statusOf(id) })

  const view = (id: string): User => {
    const u = need(id)
    return { ...clone(u), followers: id === MOCK_ME_ID ? seeds.get(id)!.followerBase : followerCount(id), following: id === MOCK_ME_ID ? followingCount() : u.following }
  }

  const applyProfile = (u: User, body: UpdateProfileBody) => {
    if (body.displayName !== undefined) { u.displayName = body.displayName; u.full = body.displayName || u.full; u.initials = initialsOf(u.full) }
    if (body.profileBio !== undefined) u.bio = body.profileBio ?? ''
    if (body.selfDescriber !== undefined) u.selfDescriber = body.selfDescriber ?? ''
    if (body.location !== undefined) u.location = body.location ?? ''
    if (body.academicTitle !== undefined) u.academicTitle = body.academicTitle ?? ''
    if (body.institutionName !== undefined) u.institution = body.institutionName ?? ''
    if (body.websiteUrl !== undefined) u.website = body.websiteUrl ?? ''
    if (body.isForHire !== undefined) u.isForHire = !!body.isForHire
    if (body.isProfileLocked !== undefined) u.profileLocked = !!body.isProfileLocked
    if (body.contentLanguage !== undefined) u.contentLanguage = body.contentLanguage ?? ''
    u.field = u.academicTitle || u.institution || u.selfDescriber
  }

  const suggestionRow = (u: User, mutual: number): FollowSuggestion => ({
    id: u.id, full: u.full, handle: u.handle, initials: u.initials, avc: u.avc, profileImage: u.profileImage,
    verified: u.verified, role: u.role, followers: followerCount(u.id), mutual,
    reason: mutual ? `${mutual} mutual follows` : 'Popular in your field', isFollowing: following.has(u.id),
  })
  const suggestionRows = (limit = 20) =>
    [...people.values()]
      .filter(u => u.id !== MOCK_ME_ID && !following.has(u.id) && !blocked.has(u.id) && !dismissed.has(u.id))
      .map((u, i) => suggestionRow(u, (i * 3) % 5))
      .slice(0, limit)

  const users: UsersGateway = {
    get: async id => tick(view(String(need(id).id))),
    getByUsername: async un => {
      const hit = [...people.values()].find(u => u.handle.toLowerCase() === String(un).toLowerCase())
      if (!hit) throw err(404, 'USER_NOT_FOUND', 'That account could not be found.')
      return view(hit.id)
    },
    getByEmail: async email => {
      const hit = [...people.values()].find(u => u.email && u.email.toLowerCase() === String(email).toLowerCase())
      if (!hit) throw err(404, 'USER_NOT_FOUND', 'That account could not be found.')
      return view(hit.id)
    },
    async search(q, { page = 0, size = 20 } = {}) {
      const needle = (q || '').trim().toLowerCase()
      const rows = [...people.values()]
        .filter(u => !blocked.has(u.id))
        .filter(u => !needle || u.full.toLowerCase().includes(needle) || u.handle.toLowerCase().includes(needle))
        .map(u => view(u.id))
      return tick(paginate(rows, page, size))
    },
    async searchList(q, opts) { return (await users.search(q, opts)).items },
    async updateIdentity(body) {
      const u = me()
      if (body.username && body.username !== u.handle) {
        const taken = [...people.values()].some(p => p.id !== u.id && p.handle.toLowerCase() === body.username!.toLowerCase())
        if (taken) throw err(409, 'USER_DUPLICATE', 'That username is already taken.', { details: { field: 'username' } })
        u.handle = body.username
      }
      if (body.fname !== undefined || body.lname !== undefined) {
        const [f0, ...l0] = u.full.split(' ')
        u.full = `${body.fname ?? f0} ${body.lname ?? l0.join(' ')}`.trim()
        u.initials = initialsOf(u.full)
      }
      if (body.email) { u.email = body.email; u.emailVerified = false }
      return view(u.id)
    },
    async deleteAccount() { return tick(null) },
    async stats(id) {
      const s = seeds.get(String(need(id).id))!
      const out: UserStats = {
        posts: s.counts.posts, reels: s.counts.reels, research: s.counts.research, questions: s.counts.questions,
        followers: s.id === MOCK_ME_ID ? s.followerBase : followerCount(s.id),
        following: s.id === MOCK_ME_ID ? followingCount() : s.followingBase,
      }
      return tick(out)
    },

    profile: async id => tick(view(String(need(id).id))),
    meProfile: async () => tick(view(MOCK_ME_ID)),
    async updateProfile(body) {
      if (body.displayName !== undefined && !String(body.displayName).trim()) {
        throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'displayName', message: 'Display name is required.' }] })
      }
      applyProfile(me(), body)
      return view(MOCK_ME_ID)
    },
    async uploadAvatar(file) { me().profileImage = file?.uri ?? 'mock://avatar'; return tick({ avatarUrl: me().profileImage }) },
    async removeAvatar() { me().profileImage = null; return tick(null) },
    async uploadCover(file) { me().coverImage = file?.uri ?? 'mock://cover'; return tick({ coverImageUrl: me().coverImage }) },
    async removeCover() { me().coverImage = null; return tick(null) },

    async addLink(body: LinkBody) {
      const link = { id: `lnk-${nextId++}`, platform: body.platform || 'OTHER', url: body.url || '', label: body.description || body.platform || 'Link', order: body.displayOrder ?? me().links.length }
      if (!link.url) throw err(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', { fieldErrors: [{ field: 'url', message: 'A URL is required.' }] })
      me().links.push(link)
      return tick(clone(link))
    },
    async editLink(linkId, body) {
      const l = me().links.find(x => String(x.id) === String(linkId))
      if (!l) throw err(404, 'LINK_NOT_FOUND', 'That link no longer exists.')
      if (body.url !== undefined) l.url = body.url
      if (body.platform !== undefined) l.platform = body.platform
      if (body.description !== undefined) l.label = body.description
      return tick(clone(l))
    },
    async removeLink(linkId) { me().links = me().links.filter(x => String(x.id) !== String(linkId)); return tick(null) },
    async addContact(body: ContactBody) {
      const c = { id: `ct-${nextId++}`, platform: body.platform || 'OTHER', label: body.platform || 'Contact', value: body.value || '', order: me().contacts.length }
      me().contacts.push(c)
      return tick(clone(c))
    },
    async editContact(contactId, body) {
      const c = me().contacts.find(x => String(x.id) === String(contactId))
      if (!c) throw err(404, 'CONTACT_NOT_FOUND', 'That contact no longer exists.')
      if (body.value !== undefined) c.value = body.value
      if (body.platform !== undefined) c.platform = body.platform
      return tick(clone(c))
    },
    async removeContact(contactId) { me().contacts = me().contacts.filter(x => String(x.id) !== String(contactId)); return tick(null) },

    async follow(id) {
      const target = need(id)
      if (target.id === MOCK_ME_ID) throw err(400, 'FOLLOW_SELF', 'You cannot follow yourself.')
      if (blocked.has(target.id)) throw err(403, 'FOLLOW_BLOCKED_RELATIONSHIP', 'You can’t follow this account while it is blocked.')
      if (target.profileLocked && !following.has(target.id)) throw err(403, 'FOLLOW_PROFILE_LOCKED', 'This profile is locked and is not accepting new followers.')
      following.add(target.id)
      return tick(action(target.id))
    },
    async unfollow(id) {
      const target = need(id)
      following.delete(target.id)
      return tick(action(target.id))
    },
    async block(id) {
      const target = need(id)
      if (target.id === MOCK_ME_ID) throw err(400, 'BLOCK_SELF', 'You cannot block yourself.')
      blocked.add(target.id)
      following.delete(target.id)
      closeFriendIds = closeFriendIds.filter(x => x !== target.id)
      return tick(action(target.id))
    },
    async unblock(id) { const t = need(id); blocked.delete(t.id); return tick(action(t.id)) },
    async restrict(id) { const t = need(id); restricted.add(t.id); return tick(action(t.id)) },
    async unrestrict(id) { const t = need(id); restricted.delete(t.id); return tick(action(t.id)) },
    async socialStatus(id) { return tick(statusOf(need(id).id)) },
    /* Private accounts (PRIVATE_ACCOUNTS.md): every mock account is PUBLIC and has no requests. */
    async accountPrivacy() { return tick({ accountPrivacy: 'PUBLIC' as const, autoApproveOnPublic: true, pendingRequests: 0 }) },
    async setAccountPrivacy(body) { return tick({ accountPrivacy: body.accountPrivacy, autoApproveOnPublic: body.autoApproveOnPublic ?? true, pendingRequests: 0, approvedOnSwitch: 0 }) },
    async cancelFollowRequest() { await tick(null) },
    async followStates(ids) { return tick({ states: Object.fromEntries((ids || []).map(i => [String(i), statusOf(String(i)).isFollowing ? 'FOLLOWING' : 'NONE'])) as any, private: [] }) },
    async followRequests({ page = 0 } = {}) { return tick({ items: [], total: 0, page, last: true }) },
    async sentFollowRequests({ page = 0 } = {}) { return tick({ items: [], total: 0, page, last: true }) },
    async followRequestsCount() { return tick(0) },
    async approveFollowRequest() { return tick({}) },
    async declineFollowRequest() { await tick(null) },
    async approveAllFollowRequests() { return tick({ approved: 0 }) },
    async removeFollowerDirect() { await tick(null) },
    async followers(id, { page = 0, size = 20 } = {}) {
      const target = need(id)
      const rows = target.id === MOCK_ME_ID
        ? ['u-hana', 'u-dilan', 'u-omar', 'u-karwan'].map(view)
        : (following.has(target.id) ? [view(MOCK_ME_ID)] : [])
      return tick(paginate(rows, page, size))
    },
    async following(id, { page = 0, size = 20 } = {}) {
      const target = need(id)
      const rows = (target.id === MOCK_ME_ID ? [...following] : ['u-yusuf']).map(view)
      return tick(paginate(rows, page, size))
    },
    async blocked() { return tick([...blocked].map(view)) },
    async restricted() { return tick([...restricted].map(view)) },

    async suggestions({ limit = 20 } = {}) { return tick(suggestionRows(limit)) },
    async dismissSuggestion(candidateId) { dismissed.add(String(candidateId)); return tick(null) },
    async whoToFollow({ limit = 20 } = {}) { return tick(suggestionRows(limit)) },

    contacts: {
      async sync(hashes) { const n = (hashes || []).length; return tick({ stored: n, matched: Math.min(n, 2) }) },
      async clear() { return tick(null) },
    },

    emailPrefs: async () => tick(clone(emailPrefs)),
    async updateEmailPrefs(body) { Object.assign(emailPrefs, body); return tick(clone(emailPrefs)) },
    async testEmail() { return tick({ sent: true }) },
    async unsubscribeAll() { for (const k of Object.keys(emailPrefs)) emailPrefs[k] = false; return tick(clone(emailPrefs)) },
  }

  const closeFriends: CloseFriendsGateway = {
    async list() { return tick(closeFriendIds.map(view)) },
    async add(userId) {
      const t = need(userId)
      if (!closeFriendIds.includes(t.id)) closeFriendIds.push(t.id)
      return tick(null)
    },
    async remove(userId) { closeFriendIds = closeFriendIds.filter(x => x !== String(userId)); return tick(null) },
  }

  return { users, closeFriends }
}
