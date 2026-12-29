/* =========================================================
   Create flow store — the in-progress post / reel / story.

   One flow at a time (spec §3.4). Every change is autosaved as
   a draft (debounced), so an app kill, a crash or a phone call
   loses nothing: the hub offers "Resume draft" and the feed
   offers "Continue your draft". Share hands the finished flow
   to the upload queue and returns at once.
   ========================================================= */
import { draftsStore } from './draftsStore'
import { newUuid } from '@/shared/api/uuid.js'
import { publishQueue } from './publishQueue'
import { analytics } from './analytics'
import {
  emptyData, isEmptyDraft, cleanData,
  type Draft, type DraftData, type DraftItem, type DraftKind,
} from '../lib/drafts.ts'
import { STEPS, conflictingFlow, CAPTION_LIMIT, MAX_ITEMS, moveItem } from '../lib/steps.ts'
import { buildPostJob, submitBlock, draftDataFromJob, type SubmitBlock } from '../lib/postJob.ts'

export interface FlowState {
  accountId: string | null
  kind: DraftKind | null
  flowId: string | null
  draftId: string | null
  step: string
  data: DraftData
}

const idle = (): FlowState => ({ accountId: null, kind: null, flowId: null, draftId: null, step: '', data: emptyData() })
let state: FlowState = idle()
const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | null = null
let submitting = false

/* A flow id doubles as the DRAFT id, and the server types draft ids as UUID (PUT/DELETE /drafts/{id}, publish-jobs.draftId):
   anything else is a 400 TYPE_MISMATCH / MALFORMED_JSON. */
const uid = () => newUuid()
const emit = () => { for (const l of listeners) l() }
const set = (next: FlowState) => { state = next; emit(); scheduleSave() }

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { saveTimer = null; flow.save() }, 500)
}

export const flow = {
  get: (): FlowState => state,
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } },
  active: (): DraftKind | null => state.kind,

  /** Begin (or continue) a flow. Another kind already open is a conflict the caller resolves (save / discard). */
  start(kind: DraftKind, accountId: string): { ok: true } | { ok: false; conflict: DraftKind } {
    if (conflictingFlow(state.kind, kind)) return { ok: false, conflict: state.kind as DraftKind }
    if (state.kind === kind && state.accountId === accountId) return { ok: true }
    set({ accountId, kind, flowId: uid(), draftId: null, step: STEPS[kind][0], data: emptyData() })
    analytics.flowStarted(kind)
    return { ok: true }
  },

  /** Reopen a saved draft exactly where it was left. */
  async resume(accountId: string, draftId: string): Promise<boolean> {
    const d: Draft | null = await draftsStore.verify(accountId, draftId)
    if (!d) return false
    if (conflictingFlow(state.kind, d.kind)) return false
    state = { accountId, kind: d.kind, flowId: uid(), draftId: d.id, step: d.step, data: d.data }
    emit()
    return true
  },

  /** Reopen an upload that failed for good (Trim / remove the item / fix) as an editable draft. */
  reopenFromJob(accountId: string, job: Parameters<typeof draftDataFromJob>[0] & { kind: string }): boolean {
    if (job.kind !== 'POST' || conflictingFlow(state.kind, 'POST')) return false
    set({ accountId, kind: 'POST', flowId: uid(), draftId: null, step: 'edit', data: draftDataFromJob(job) })
    return true
  },

  update(patch: Partial<DraftData>) {
    if (!state.kind) return
    set({ ...state, data: cleanData({ ...state.data, ...patch }) })
  },
  setItems(items: DraftItem[]) { this.update({ items: items.slice(0, MAX_ITEMS) }) },
  addItems(items: DraftItem[]) { this.setItems([...state.data.items, ...items]) },
  removeItem(id: string) { this.setItems(state.data.items.filter(i => i.id !== id)) },
  moveItem(from: number, to: number) { this.setItems(moveItem(state.data.items, from, to)) },
  patchItem(id: string, patch: Partial<DraftItem>) { this.setItems(state.data.items.map(i => (i.id === id ? { ...i, ...patch } : i))) },
  setStep(step: string) { if (state.kind) set({ ...state, step }) },

  /** Nothing chosen and nothing typed → the flow closes without asking. */
  isEmpty: () => isEmptyDraft(state.data),

  save(): string | null {
    if (!state.kind || !state.accountId || isEmptyDraft(state.data)) return null
    const { accountId, kind } = state
    const id = state.draftId ?? state.flowId!
    if (state.draftId !== id) state = { ...state, draftId: id }
    draftsStore.save(accountId, { id, accountId, kind, step: state.step, data: state.data, updatedAt: Date.now(), v: 1 })
    return id
  },

  /** Keep what exists as a draft and close the flow. */
  saveAndClose(): void {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
    this.save()
    state = idle(); emit()
  },

  /** Throw the flow (and its autosaved draft) away. */
  discard(): void {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
    if (state.accountId && state.draftId) draftsStore.remove(state.accountId, state.draftId)
    if (state.kind) analytics.flowAbandoned(state.kind, state.step)
    state = idle(); emit()
  },

  /** Close the flow without touching its draft (used after Share, once the job holds everything). */
  reset(): void {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
    state = idle(); emit()
  },

  blockReason(tooLarge?: ReadonlySet<string>): SubmitBlock | 'TOO_LARGE' { return submitBlock(state.data, CAPTION_LIMIT, tooLarge) },

  /**
   * Share. Enqueues the upload job and closes the flow — returns well inside the 500 ms budget (spec §11.3 #4):
   * nothing here waits for the network. A second tap resolves to the same job (one idempotency key per flow).
   */
  submit(): { id: string; duplicate: boolean } | null {
    if (submitting || state.kind !== 'POST' || !state.accountId) return null
    if (flow.blockReason()) return null
    submitting = true
    try {
      const built = buildPostJob(state.data, state.draftId ?? state.flowId)
      const r = publishQueue.enqueue({ ...built.input, idempotencyKey: `post-${state.flowId}` })
      if (!r) return null
      analytics.stepCompleted('POST', 'details')
      /* The job now owns the files and the caption; the draft is spent. */
      if (state.accountId && state.draftId) draftsStore.remove(state.accountId, state.draftId)
      flow.reset()
      return r
    } finally { submitting = false }
  },
}
