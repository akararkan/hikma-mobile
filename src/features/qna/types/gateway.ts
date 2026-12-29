/* =========================================================
   Q&A domain types + the QnaGateway contract.

   Features depend on this interface, never on the HTTP driver
   in ../services/qna.js. The shapes below are what the
   adapters (shared/api/adapters.js: questionFrom, answerFrom,
   sourceFrom, attachmentFrom) actually hand back. Methods that
   the HTTP module leaves UNMAPPED (edit, save, react …)
   answer with the raw wire DTO — typed `RawQna` on purpose; run
   it through `adapters.questionFrom` / `answerFrom` to use it.

   The contract is registered by augmenting the empty
   `Gateways` registry (module augmentation at the bottom).
   ========================================================= */

export interface QnaAuthor {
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

export type QuestionStatus = 'OPEN' | 'ANSWERED' | 'CLOSED' | 'ARCHIVED'

export interface QuestionView {
  /** Always 'QUESTION' (the JS adapter infers a plain string). */
  kind: string
  id: string
  author: string
  _author: QnaAuthor
  /** The server's own "2 hours ago" string — preferred over a client clock. */
  time: string
  formattedDate: string
  createdAt: string | null
  updatedAt: string | null
  status: QuestionStatus
  title: string
  body: string
  /** TOP-LEVEL ANSWER COUNT, not a list. `answerList` is always []. */
  answers: number
  views: number
  saves: number
  saved: boolean
  answersLocked: boolean
  maxAnswers: number | null
  /** null on an older DTO revision means "unknown", not false. */
  acceptsNewAnswers: boolean | null
  /** Populated by the saved-list endpoints only. */
  savedAt: string | null
  tags: string[]
  keywords: string
  answerList: unknown[]
}

export type MediaKind = 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'SPREADSHEET' | 'ARCHIVE' | 'OTHER'

export interface AttachmentView {
  id: string
  answerId: string | null
  url: string | null
  name: string
  mime: string
  mediaType: MediaKind
  size: number
  caption: string
  order: number
  duration: number | null
  thumbnailUrl: string | null
  createdAt: string | null
}

export type SourceKind = 'URL' | 'ISBN' | 'MEDIA_FILE' | 'MANUAL'

export interface SourceView {
  id: string
  answerId: string | null
  type: SourceKind
  title: string
  citationText: string
  /** Derived by the adapter: citationText → url → "ISBN x" → file name. */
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

export interface AnswerView {
  id: string
  questionId: string | null
  author: string
  _author: QnaAuthor
  time: string
  formattedDate: string
  createdAt: string | null
  updatedAt: string | null
  likes: number
  myReaction: 'LIKE' | null
  _liked: boolean
  body: string
  parentAnswerId: string | null
  replyToAnswerId: string | null
  replyToUserId: string | null
  replyCount: number
  edited: boolean
  editedAt: string | null
  deleted: boolean
  deletedAt: string | null
  mediaUrl: string | null
  mediaType: 'IMAGE' | 'VIDEO' | null
  mediaThumbnailUrl: string | null
  voiceUrl: string | null
  voiceDurationSeconds: number | null
  /** A COMMA-SEPARATED STRING on the wire, not an array. */
  links: string | null
  attachments: AttachmentView[]
  sources: SourceView[]
}

export interface ShareLinkInfo {
  shortUrl: string
  canonicalUrl: string
  token: string
  shareCount: number
}

/** An unmapped wire DTO (QuestionResponse / QuestionAnswerResponse). */
export type RawQna = any

export interface CursorPage<T> { items: T[]; nextCursor: string | null; hasMore: boolean }
export interface PageOpts { page?: number; size?: number; sort?: 'top' | 'newest' | 'oldest'; signal?: AbortSignal }

export interface CreateQuestionRequest {
  title: string
  body: string
  tags?: string[]
  keywords?: string
  answersLocked?: boolean
  maxAnswers?: number | null
  coverMediaId?: string
}

export interface EditQuestionRequest {
  title?: string
  body?: string
  tags?: string[]
  keywords?: string
  coverMediaId?: string
  removeCover?: boolean
  [k: string]: any
}

export interface SourceRequest {
  sourceType?: SourceKind
  title?: string
  citationText?: string
  url?: string
  isbn?: string
  displayOrder?: number
  [k: string]: any
}

export interface CreateAnswerRequest {
  body: string
  links?: string
  sources?: SourceRequest[]
  /** Length of the attached voice note — the server cannot know it. */
  voiceDurationSeconds?: number
  [k: string]: any
}

export interface AttachmentUploadOpts {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  [k: string]: any
}

export interface QnaGateway {
  /* ---- feeds / lifecycle ---- */
  feed(opts?: { cursor?: string | null; limit?: number; signal?: AbortSignal }): Promise<CursorPage<QuestionView>>
  list(opts?: PageOpts): Promise<QuestionView[]>
  following(opts?: PageOpts): Promise<QuestionView[]>
  mine(opts?: PageOpts): Promise<QuestionView[]>
  get(id: string): Promise<QuestionView>
  create(req: CreateQuestionRequest): Promise<QuestionView>
  edit(id: string, req: EditQuestionRequest): Promise<RawQna>
  remove(id: string): Promise<any>

  /* ---- answer controls (author) ---- */
  lockAnswers(id: string): Promise<RawQna>
  unlockAnswers(id: string): Promise<RawQna>
  /** Omit `maxAnswers` to clear the cap. */
  answerLimit(id: string, maxAnswers?: number | null): Promise<RawQna>

  /* ---- answers & reanswers ---- */
  answers(questionId: string, opts?: PageOpts): Promise<AnswerView[]>
  postAnswer(questionId: string, req: CreateAnswerRequest): Promise<AnswerView>
  postAnswerUpload(questionId: string, formData: FormData): Promise<AnswerView>
  reanswers(questionId: string, answerId: string, opts?: PageOpts): Promise<AnswerView[]>
  postReanswer(questionId: string, answerId: string, req: CreateAnswerRequest): Promise<AnswerView>
  postReanswerUpload(questionId: string, answerId: string, formData: FormData): Promise<AnswerView>
  editAnswer(questionId: string, answerId: string, body: string): Promise<RawQna>
  deleteAnswer(questionId: string, answerId: string): Promise<any>

  /* ---- reactions (single LIKE) on ANSWERS — no accept, and replies carry no reactions ---- */
  react(questionId: string, answerId: string): Promise<RawQna>
  unreact(questionId: string, answerId: string): Promise<RawQna>

  /* ---- attachments & sources ---- */
  listAttachments(questionId: string, answerId: string): Promise<AttachmentView[]>
  addAttachment(
    questionId: string, answerId: string, formData: FormData,
    query?: { caption?: string; displayOrder?: number; [k: string]: any },
    opts?: AttachmentUploadOpts,
  ): Promise<AttachmentView>
  editAttachment(questionId: string, answerId: string, attachmentId: string, req: { caption?: string; displayOrder?: number; [k: string]: any }): Promise<AttachmentView>
  deleteAttachment(questionId: string, answerId: string, attachmentId: string): Promise<any>
  listSources(questionId: string, answerId: string): Promise<SourceView[]>
  addSource(questionId: string, answerId: string, req: SourceRequest): Promise<SourceView>
  editSource(questionId: string, answerId: string, sourceId: string, req: SourceRequest): Promise<SourceView>
  uploadSourceFile(questionId: string, answerId: string, sourceId: string, formData: FormData): Promise<SourceView>
  deleteSource(questionId: string, answerId: string, sourceId: string): Promise<any>

  /* ---- save / bookmark ---- */
  save(questionId: string, collection?: string): Promise<RawQna>
  unsave(questionId: string): Promise<RawQna>
  mySaved(opts?: PageOpts): Promise<QuestionView[]>
  mySavedCollection(name: string, opts?: PageOpts): Promise<QuestionView[]>
  savedCollections(): Promise<string[]>
  renameCollection(oldName: string, newName: string): Promise<any>

  /* ---- share ---- */
  shareLink(questionId: string): Promise<ShareLinkInfo>
  recordShare(questionId: string): Promise<ShareLinkInfo>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    qna: QnaGateway
  }
}
