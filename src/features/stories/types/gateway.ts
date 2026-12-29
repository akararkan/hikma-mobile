/* =========================================================
   Stories — gateway contracts (`stories`, `highlights`,
   `closeCircle`).

   Typed from ../services/stories.js. Unlike posts, NONE of these
   reads go through an adapter: they return the raw wire rows, whose
   media urls are RELATIVE (components absolutise at render time).
   Ids are UUID strings — never coerce one to a Number. Rows keep an
   index signature because the backend adds fields faster than the
   app names them.
   ========================================================= */

/** Call sites hold ids that may not be known yet (guarded by `enabled`). */
export type MaybeId = string | null | undefined

export type StoryKind =
  | 'IMAGE' | 'VIDEO' | 'TEXT' | 'KNOWLEDGE_PILL'
  | 'LINKED_POST' | 'LINKED_REEL' | 'LINKED_QNA' | 'LINKED_RESEARCH'
  | (string & {})

export type StoryAudience = 'PUBLIC' | 'FOLLOWERS_ONLY' | 'CLOSE_FRIENDS' | 'ONLY_ME' | (string & {})

/** Row of `GET /stories/by-author/{id}` (and the create answers). */
export interface StoryEntry {
  storyId: string
  authorId: string
  createdAt: string
  storyType: StoryKind
  visibility?: StoryAudience
  mediaUrl?: string | null
  thumbnailUrl?: string | null
  textContent?: string | null
  expiresAt?: string | null
  /** Present only while a moderation hold is visible to the author. */
  moderationStatus?: string | null
  variants?: Record<string, string> | null
  [key: string]: any
}

/** Body of the JSON story create (TEXT frames and linked frames). */
export interface CreateStoryRequest {
  storyType: StoryKind
  visibility?: StoryAudience
  textContent?: string
  mediaUrl?: string | null
  thumbnailUrl?: string | null
  /** 1..24 hours; the server default is 24. */
  lifetimeHours?: number
  [key: string]: any
}

/** `GET /stories/{id}/views` — the author-only viewer log. */
export interface StoryViewerRow {
  storyId: string
  viewerId: string
  viewedAt: string
  [key: string]: any
}

/* ---- polls ---- */

export type PollChoice = 'A' | 'B'

export interface StoryPollEntity {
  storyId: string
  pollId: string
  question: string
  optionA: string
  optionB: string
  authorId?: string
  createdAt?: string
  [key: string]: any
}

export interface AttachPollRequest {
  question: string
  optionA: string
  optionB: string
}

/** `CastVoteResult` / `results()` (choice is null on results). */
export interface PollTally {
  choice: PollChoice | null
  voteA: number
  voteB: number
  [key: string]: any
}

export interface MyPollVote {
  pollId: string
  voterId: string
  choice: PollChoice | null
  votedAt?: string | null
  [key: string]: any
}

export interface PollVoterRow {
  pollId: string
  choice: PollChoice
  voterId: string
  votedAt: string
  [key: string]: any
}

/* ---- live streams ---- */

/** Tray stream payloads (`NEW_STORY`, `STORY_REMOVED`, `POLL_VOTE_CAST`, …). */
export interface StoryTrayEvent {
  eventType?: string
  type?: string
  authorId?: string
  storyId?: string
  pollId?: string
  voteA?: number
  voteB?: number
  voteTotal?: number
  [key: string]: any
}

export interface TrayStreamHandlers {
  /** A followed / close-friend posted → light the ring. */
  onNewStory?: (ev: StoryTrayEvent) => void
  /** Author deleted / all expired → grey the ring. */
  onStoryRemoved?: (ev: StoryTrayEvent) => void
  /** Author-only live poll tally. */
  onPollVote?: (ev: StoryTrayEvent) => void
  onConnected?: (ev?: StoryTrayEvent) => void
  onError?: (state?: any) => void
}

export interface StoryStreamHandlers {
  onViewed?: (ev: any) => void
  onEngaged?: (ev: any) => void
  /** Optional `pollVoteACount` / `pollVoteBCount` — apply, don't ±1. */
  onPollVoted?: (ev: any) => void
  /** Expired or deleted mid-view → skip past it. */
  onRemoved?: (ev: any) => void
  onConnected?: (ev?: any) => void
  onError?: (state?: any) => void
}

/** Stops the stream. */
export type Unsubscribe = () => void

export interface StoriesGateway {
  byAuthor(authorId: MaybeId): Promise<StoryEntry[]>
  create(req: CreateStoryRequest): Promise<StoryEntry>
  /** `opts.onProgress` (0..1) / `opts.signal` route through the XHR uploader — used by the upload queue. */
  createMultipart(formData: FormData, opts?: { onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<StoryEntry>
  remove(storyId: string): Promise<void>
  /** 202, no body. */
  recordView(storyId: string): Promise<void>
  viewers(storyId: string, pageSize?: number): Promise<StoryViewerRow[]>
  /* Playback v2 — optional on the server (docs/stories/STORY_PLAYBACK.md); storyCompat falls back when absent. */
  tray(): Promise<any>
  playback(authorId: string): Promise<any>
  seen(storyIds: string[]): Promise<any>
  react(storyId: string, reaction: string): Promise<any>
  unreact(storyId: string): Promise<void>
  reply(storyId: string, body: { text: string; clientNonce?: string }): Promise<any>
  muteAuthor(authorId: string): Promise<void>
  unmuteAuthor(authorId: string): Promise<void>

  /** "Story has no poll" is an expected 404 (quiet). */
  getPoll(storyId: string): Promise<StoryPollEntity>
  attachPoll(storyId: string, req: AttachPollRequest): Promise<StoryPollEntity>
  vote(pollId: string, choice: PollChoice): Promise<PollTally>
  myVote(pollId: string): Promise<MyPollVote>
  results(pollId: string): Promise<PollTally>
  /** Author-only; first page only — `pageSize` IS the ceiling. */
  voters(pollId: string, choice: PollChoice, pageSize?: number): Promise<PollVoterRow[]>

  trayStream(handlers?: TrayStreamHandlers): Unsubscribe
  storyStream(storyId: string, handlers?: StoryStreamHandlers): Unsubscribe
}

/* ---------------------------------------------------------
   Highlights
   --------------------------------------------------------- */

export interface HighlightEntry {
  authorId: string
  highlightId: string
  displayOrder: number
  title: string
  coverUrl?: string | null
  createdAt: string
  [key: string]: any
}

/** A highlight snapshot — a story frame minus what only a live story has. */
export interface HighlightStoryEntry {
  highlightId: string
  storyId: string
  authorId: string
  createdAt: string
  storyType: StoryKind
  mediaUrl?: string | null
  thumbnailUrl?: string | null
  textContent?: string | null
  [key: string]: any
}

export interface CreateHighlightRequest {
  title: string
  coverUrl?: string
  displayOrder?: number
  [key: string]: any
}

export interface HighlightsGateway {
  byAuthor(authorId: MaybeId): Promise<HighlightEntry[]>
  create(req: CreateHighlightRequest): Promise<HighlightEntry>
  stories(highlightId: string): Promise<HighlightStoryEntry[]>
  /** Snapshot a story into a highlight (author of both). 404 = unknown / expired. */
  addStory(highlightId: string, storyId: string): Promise<HighlightStoryEntry>
  /** `createdAt` is the snapshot's clustering key. */
  removeStory(highlightId: string, storyId: string, createdAt?: string): Promise<void>
  /** Reorder to match the id sequence (foreign / missing ids skipped). */
  reorder(order: string[]): Promise<HighlightEntry[]>
}

/* ---------------------------------------------------------
   Close circle — the list the backend enforces for CLOSE_FRIENDS stories
   --------------------------------------------------------- */

export interface CloseCircleRow {
  ownerId: string
  friendId: string
  addedAt: string
  [key: string]: any
}

export interface CloseCircleGateway {
  list(): Promise<CloseCircleRow[]>
  add(friendId: string): Promise<void>
  remove(friendId: string): Promise<void>
  isMember(candidateId: MaybeId): Promise<boolean>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    stories: StoriesGateway
    highlights: HighlightsGateway
    closeCircle: CloseCircleGateway
  }
}
