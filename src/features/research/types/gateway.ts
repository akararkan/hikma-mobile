/* =========================================================
   Research domain types + the ResearchGateway contract.

   Shapes are transcribed from the adapters (researchFrom,
   researchDetailFrom, researchCommentFrom, sourceFrom). Two
   facts shape the contract:

   1. Every LIST method returns a bare adapter-mapped array —
      no envelope, no totals; a short page ends the list.
   2. The single-paper reads and every write answer with the RAW
      wire DTO (`RawResearch`) — callers map it through
      `adapters.researchDetailFrom`.
   ========================================================= */

export type ResearchStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED' | 'RETRACTED'
export type BodyFormat = 'PLAIN' | 'MARKDOWN' | 'HTML'
export type Visibility = 'PUBLIC' | 'FOLLOWERS_ONLY' | 'PRIVATE'
export type SourceType = 'URL' | 'ISBN' | 'MEDIA_FILE' | 'MANUAL'
export type ContributorRole =
  | 'CO_AUTHOR' | 'ADVISOR' | 'REVIEWER' | 'TRANSLATOR' | 'EDITOR' | 'CONTRIBUTOR'

export interface ResearchAuthor {
  id: string
  full: string
  handle: string
  initials: string
  avc: string
  profileImage: string | null
  verified: boolean
  role: string
  deleted?: boolean
}

export interface ResearchMetrics {
  views: number
  downloads: number
  reactions: number
  comments: number
  saves: number
  citations: number
  shares: number
}

/** researchFrom — what every list endpoint returns. */
export interface ResearchCard {
  kind: 'RESEARCH'
  id: string
  author: string
  _author: ResearchAuthor
  time: string
  createdAt: string | null
  status: ResearchStatus
  irc: string
  title: string
  abstract: string
  abstractHtml: string
  bodyFormat: BodyFormat
  overview: string
  keywords: string
  visibility: Visibility
  tags: string[]
  /** A web CSS background shorthand — never a URI. */
  cover: string
  hasVideo: boolean
  slug?: string | null
  shareUrl?: string | null
  metrics: ResearchMetrics
  liked: boolean
  saved: boolean
  contributors?: unknown[]
  sources?: unknown[]
  figures?: unknown[]
  citation: string
  /** Saved lists only. */
  savedAt?: string | null
  scheduledPublishAt?: string | null
}

export interface ResearchMediaFile {
  id: string
  type: 'DOCUMENT' | 'DATASET' | 'SPREADSHEET' | 'CODE' | 'ARCHIVE' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER'
  url: string | null
  name: string
  mimeType: string | null
  fileSize: number | null
  caption: string
  altText: string
  thumbnailUrl: string | null
  duration: number | null
  width: number | null
  height: number | null
  order: number
}

export interface ResearchSource {
  id: string
  answerId: string | null
  type: SourceType
  title: string
  citationText: string
  sub: string
  url: string | null
  isbn: string | null
  fileUrl: string | null
  fileName: string | null
  fileSize: number | null
  mimeType: string | null
  href: string | null
  order: number
  createdAt: string | null
}

/** researchDetailFrom — the mapped single-paper view (`get()` itself returns the RAW DTO). */
export interface ResearchDetail extends ResearchCard {
  description: string
  descriptionHtml: string
  abstractSource: string
  videoPromoUrl: string | null
  videoPromoThumb: string | null
  videoPromoDuration: number | null
  coverImageUrl: string | null
  commentsEnabled: boolean
  downloadsEnabled: boolean
  publishedAt?: string | null
  mediaFiles: ResearchMediaFile[]
  contributors: { user: string; _user: ResearchAuthor; role: string; note: string }[]
  sources: ResearchSource[]
  figures: { bg: string; label: string }[]
}

/** RAW ContributorResponse — there is no adapter for it. */
export interface ResearchContributor {
  id: string
  userId: string
  fullName: string
  username: string
  profileImage: string | null
  userRole: string
  role: ContributorRole
  displayOrder: number
  contributionNote: string | null
  addedAt: string | null
  [k: string]: any
}

export interface ContributorRequest {
  userId?: string
  username?: string
  role?: ContributorRole | string
  contributionNote?: string | null
  displayOrder?: number
  [k: string]: any
}

export interface ResearchShareLink {
  shortUrl: string
  canonicalUrl: string
  token: string
  shareCount: number
  [k: string]: any
}

/** An unmapped wire DTO (ResearchResponse / CommentResponse / …). */
export type RawResearch = any

/** Spring `Page<T>` envelope — only the comments route returns one. */
export interface RawPage<T = any> {
  content: T[]
  totalElements: number
  totalPages: number
  number: number
  size: number
  last: boolean
  [k: string]: any
}

export interface PageArgs { page?: number; size?: number }

export interface ResearchGateway {
  /* ---- read / feeds ---- */
  feed(opts?: PageArgs): Promise<ResearchCard[]>
  following(opts?: PageArgs): Promise<ResearchCard[]>
  byResearcher(researcherId: string, opts?: PageArgs): Promise<ResearchCard[]>
  /** `id` is wide: route params arrive as `string | undefined` behind an `enabled` guard. */
  get(id: string | undefined): Promise<RawResearch>
  bySlug(slug: string): Promise<RawResearch>
  byShareToken(token: string): Promise<RawResearch>

  /* ---- search / tags ---- */
  byTags(tags: string | string[], opts?: PageArgs): Promise<ResearchCard[]>
  trendingTags(limit?: number): Promise<string[]>

  /* ---- lifecycle (author) ---- */
  create(formData: FormData): Promise<RawResearch>
  update(id: string, req: Record<string, any>): Promise<RawResearch>
  publish(id: string): Promise<RawResearch>
  unpublish(id: string): Promise<RawResearch>
  archive(id: string): Promise<RawResearch>
  retract(id: string): Promise<RawResearch>
  /** RETRACTED → PUBLISHED, via the publish route (there is no /unretract). */
  unretract(id: string): Promise<RawResearch>
  remove(id: string): Promise<any>

  /* ---- media / cover / promo ---- */
  uploadVideoPromo(id: string, formData: FormData): Promise<RawResearch>
  removeVideoPromo(id: string): Promise<RawResearch>
  uploadCover(id: string, fileOrForm: any): Promise<RawResearch>
  removeCover(id: string): Promise<RawResearch>
  addMedia(id: string, formData: FormData, query?: Record<string, any>): Promise<RawResearch>
  editMedia(id: string, mediaId: string, req: Record<string, any>): Promise<RawResearch>
  deleteMedia(id: string, mediaId: string): Promise<any>

  /* ---- sources / contributors ---- */
  sources(id: string): Promise<ResearchSource[]>
  editSource(id: string, sourceId: string, req: Record<string, any>): Promise<RawResearch>
  uploadSourceFile(id: string, sourceId: string, formData: FormData): Promise<RawResearch>
  contributors(id: string): Promise<ResearchContributor[]>
  addContributor(id: string, req: ContributorRequest): Promise<RawResearch>
  replaceContributors(id: string, list: ContributorRequest[]): Promise<RawResearch>
  editContributor(id: string, contributorId: string, req: ContributorRequest): Promise<RawResearch>
  deleteContributor(id: string, contributorId: string): Promise<any>

  /* ---- dashboard ---- */
  myDrafts(opts?: PageArgs): Promise<ResearchCard[]>
  myAll(opts?: PageArgs): Promise<ResearchCard[]>

  /* ---- reactions ---- */
  react(id: string): Promise<RawResearch>
  unreact(id: string): Promise<RawResearch>
  /** reaction type -> count. */
  reactionBreakdown(id: string): Promise<Record<string, number>>

  /* ---- save / bookmark ---- */
  save(id: string, collection?: string): Promise<RawResearch>
  unsave(id: string): Promise<RawResearch>
  mySaved(opts?: PageArgs): Promise<ResearchCard[]>
  mySavedCollection(name: string, opts?: PageArgs): Promise<ResearchCard[]>
  savedCollections(): Promise<string[]>
  renameCollection(oldName: string, newName: string): Promise<any>

  /* ---- comments ---- */
  comments(id: string, opts?: PageArgs): Promise<RawPage>
  addComment(id: string, content: string, parentId?: string | null): Promise<RawResearch>
  addCommentUpload(id: string, formData: FormData): Promise<RawResearch>
  editComment(id: string, commentId: string, content: string): Promise<RawResearch>
  deleteComment(id: string, commentId: string): Promise<any>
  hideComment(id: string, commentId: string): Promise<RawResearch>
  unhideComment(id: string, commentId: string): Promise<RawResearch>
  reactComment(id: string, commentId: string): Promise<RawResearch>
  unreactComment(id: string, commentId: string): Promise<RawResearch>

  /* ---- views / downloads / share / cite ---- */
  recordView(id: string): Promise<any>
  download(id: string, mediaId?: string): Promise<any>
  shareLink(id: string): Promise<ResearchShareLink>
  recordShare(id: string): Promise<any>
  cite(id: string): Promise<any>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    research: ResearchGateway
  }
}
