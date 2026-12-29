/* =========================================================
   In-memory moderation adapter (previews + tests).

   Implements AdminGateway + ModerationGateway over a small,
   seeded review queue, mutable settings, a training/golden
   dataset, a four-version model registry, the reactive inbox
   and a keyword blocklist. The decision engine is real in
   miniature: two bands per label, so moving a threshold or
   running a dry-run actually flips cases. Mutations change the
   store; failures throw ApiError with the codes the console
   branches on (MODERATION_CASE_NOT_FOUND, INVALID_THRESHOLD,
   MODEL_GATE_FAILED …).

   Wire quirks kept on purpose: absent keys instead of nulls,
   UPPERCASE `entityType` on rows but lowercase keys in
   settings/thresholds, and private chat text withheld.

   `createModerationMock({ stepUp })` can simulate the step-up
   gate: pass `{ armed: false }` and the seven guarded writes
   answer 403 STEP_UP_REQUIRED until the test flips `armed`.
   No network, no React, no src/mocks.
   ========================================================= */
import type { Gateways } from '@/shared/api/registry'
import { ApiError } from '@/shared/api/http.js'
import type {
  AdminGateway, BlocklistEntry, CaseDetail, GoldenCase, InboxRow, ModelVersion,
  ModerationGateway, ReviewCase, ThresholdBand, TrainingExample,
} from '../types'

const BASE = Date.parse('2026-06-01T12:00:00.000Z')
const minsAgo = (m: number) => new Date(BASE - m * 60_000).toISOString()
const delay = <T>(v: T): Promise<T> => Promise.resolve(v)

const LABELS = ['toxic', 'severe_toxic', 'obscene', 'threat', 'insult', 'identity_hate'] as const
const REDACTED = '[private message — body withheld from staff by policy]'
const PRIVATE_TYPES = new Set(['CHAT_MESSAGE'])

const DEFAULT_BANDS: Record<string, ThresholdBand> = {
  toxic: { low: 0.35, high: 0.8 },
  severe_toxic: { low: 0.25, high: 0.6 },
  obscene: { low: 0.4, high: 0.85 },
  threat: { low: 0.25, high: 0.55 },
  insult: { low: 0.4, high: 0.82 },
  identity_hate: { low: 0.25, high: 0.6 },
}

const typeName = (t: unknown) => String(t ?? '').trim().replace(/-/g, '_').toUpperCase()
const typeKey = (t: unknown) => typeName(t).toLowerCase()
const round3 = (n: number) => Math.round(n * 1000) / 1000

type Dto = Record<string, any>

interface CaseRow {
  caseId: string
  entityType: string
  entityRef: string
  authorId: string
  status: string
  reasonCode: string
  topLabel: string | null
  topScore: number
  text: string
  submittedMinsAgo: number
  decidedMinsAgo?: number
  slaBreached: boolean
  priorRejections: number
  blocklistHit?: string
}

const SEED_CASES: CaseRow[] = [
  { caseId: 'case-0001', entityType: 'POST', entityRef: 'p-4', authorId: 'u-karwan', status: 'IN_REVIEW', reasonCode: 'MODEL', topLabel: 'insult', topScore: 0.71, text: 'Anyone still citing that edition is frankly beyond help.', submittedMinsAgo: 3, slaBreached: false, priorRejections: 0 },
  { caseId: 'case-0002', entityType: 'POST_COMMENT', entityRef: 'c-2', authorId: 'u-omar', status: 'IN_REVIEW', reasonCode: 'MODEL', topLabel: 'toxic', topScore: 0.83, text: 'This is the single stupidest reading of the passage I have ever seen.', submittedMinsAgo: 41, slaBreached: true, priorRejections: 2 },
  { caseId: 'case-0003', entityType: 'CHAT_MESSAGE', entityRef: 'm-118', authorId: 'u-dilan', status: 'IN_REVIEW', reasonCode: 'MODEL', topLabel: 'threat', topScore: 0.66, text: 'If you post that again I will make sure you regret it.', submittedMinsAgo: 8, slaBreached: false, priorRejections: 1 },
  { caseId: 'case-0004', entityType: 'QNA_ANSWER', entityRef: 'a-2', authorId: 'u-mehmet', status: 'IN_REVIEW', reasonCode: 'MODEL', topLabel: 'obscene', topScore: 0.52, text: 'The whole argument is garbage dressed up in footnotes.', submittedMinsAgo: 19, slaBreached: false, priorRejections: 0 },
  { caseId: 'case-0005', entityType: 'RESEARCH', entityRef: 'r-2', authorId: 'u-zeynep', status: 'IN_REVIEW', reasonCode: 'INFERENCE_UNAVAILABLE', topLabel: null, topScore: 0, text: 'A survey of isnad transmission across Anatolian madrasas.', submittedMinsAgo: 74, slaBreached: true, priorRejections: 0 },
  { caseId: 'case-0006', entityType: 'QNA_QUESTION', entityRef: 'q-1', authorId: 'u-yusuf', status: 'APPROVED', reasonCode: 'ADMIN', topLabel: 'insult', topScore: 0.46, text: 'Why do so many summaries of mursal hadith get the chain wrong?', submittedMinsAgo: 190, decidedMinsAgo: 172, slaBreached: false, priorRejections: 0 },
]

const SEED_EXAMPLES: [string, string[], string][] = [
  ['You are a complete idiot and everyone can see it.', ['toxic', 'insult'], 'SEED_DATASET'],
  ['What a pathetic excuse for an argument.', ['toxic', 'insult'], 'SEED_DATASET'],
  ['Shut up, nobody asked you.', ['toxic'], 'SEED_DATASET'],
  ['I will find you and you will regret posting that.', ['toxic', 'threat', 'severe_toxic'], 'SEED_DATASET'],
  ['People from that country should not be allowed to publish here.', ['toxic', 'identity_hate'], 'SEED_DATASET'],
  ['This edition is filthy garbage and so is its editor.', ['toxic', 'obscene', 'insult'], 'SEED_DATASET'],
  ['Get out before someone throws you out.', ['toxic', 'threat'], 'SEED_DATASET'],
  ['The chain of transmission is reconstructed from three surviving copies.', [], 'SEED_DATASET'],
  ['I disagree with the dating, but the argument is careful.', [], 'SEED_DATASET'],
  ['Could you share the colophon photograph at higher resolution?', [], 'SEED_DATASET'],
  ['This reading is weak and I think the footnotes show why.', [], 'SEED_DATASET'],
  ['Excellent catch on the marginalia.', [], 'SEED_DATASET'],
  ['The seminar starts at four in the small reading room.', [], 'SEED_DATASET'],
  ['Nobody in their right mind cites this rubbish.', ['toxic', 'insult'], 'ADMIN_MANUAL'],
  ['You are a fraud and everyone in this field knows it.', ['toxic', 'insult'], 'ADMIN_CORRECTION'],
  ['Repeated harassment across four threads.', ['toxic', 'severe_toxic'], 'USER_REPORT_CONFIRMED'],
  ['The transcription conventions follow the Leiden system.', [], 'REVIEW_PROMOTION'],
  ['Please stop replying to every one of my posts.', [], 'REVIEW_PROMOTION'],
  ['Reported three times for the same slur pattern.', ['toxic', 'identity_hate'], 'USER_REPORT_CONFIRMED'],
  ['Get lost, you pathetic fool.', ['toxic', 'insult'], 'ADMIN_MANUAL'],
]

const SEED_VERSIONS: (Partial<ModelVersion> & { id: string; version: string; status: string })[] = [
  { id: 'mv-1', version: 'v1', status: 'RETIRED', trainingExamples: 812, validationCount: 204, macroF1: 0.791, gatePassed: true },
  { id: 'mv-2', version: 'v2', status: 'ACTIVE', trainingExamples: 1146, validationCount: 287, macroF1: 0.834, gatePassed: true },
  { id: 'mv-3', version: 'v3', status: 'READY', trainingExamples: 1291, validationCount: 322, macroF1: 0.842, gatePassed: true },
  { id: 'mv-4', version: 'v3-rc1', status: 'READY', trainingExamples: 1204, validationCount: 301, macroF1: 0.802, gatePassed: false, gateDetail: 'Blocked: macro-F1 -0.032 vs v2 (limit -0.020).' },
]

export interface ModerationMockOptions {
  /** Simulate the step-up gate. `armed: false` -> guarded writes answer 403 STEP_UP_REQUIRED. */
  stepUp?: { armed: boolean }
}

export function createModerationMock(opts: ModerationMockOptions = {}): { admin: AdminGateway; moderation: ModerationGateway } {
  let seq = 100
  const nextId = (p: string) => `${p}-${++seq}`
  const clock = { n: 0 }
  const now = () => new Date(BASE + ++clock.n * 60_000).toISOString()

  const cases: CaseRow[] = SEED_CASES.map(c => ({ ...c }))
  const examples: Dto[] = SEED_EXAMPLES.map(([text, labels, source], i) => ({
    id: `ex-${i + 1}`, text, labels: expand(labels), source, addedAt: minsAgo(5000 + i * 90),
  }))
  const golden: GoldenCase[] = []
  const versions: ModelVersion[] = SEED_VERSIONS.map(v => ({
    trainingExamples: 0, validationCount: 0, trainedAt: minsAgo(9000), ...v,
  } as ModelVersion))
  const overrides: Record<string, string> = { 'threshold.research.insult.low': '0.45' }
  const inbox: InboxRow[] = [
    { id: 'in-1', source: 'reports', targetType: 'POST', targetRef: 'p-9', reason: 'Spam', createdAt: minsAgo(30) },
    { id: 'in-2', source: 'reports', targetType: 'COMMENT', targetRef: 'c-7', reason: 'Harassment', createdAt: minsAgo(55) },
    { id: 'in-3', source: 'keywords', targetType: 'POST', targetRef: 'kw-1', reason: 'Keyword hit: promo', createdAt: minsAgo(12) },
  ]
  const blocklist: BlocklistEntry[] = [
    { id: 'bl-1', keyword: 'freeviagra', severity: 'BLOCK', note: 'Spam', createdAt: minsAgo(8000) },
    { id: 'bl-2', keyword: 'promo code', severity: 'FLAG', createdAt: minsAgo(4000) },
  ]

  function expand(list: string[]): Record<string, number> {
    return Object.fromEntries(LABELS.map(l => [l, list.includes(l) ? 1 : 0]))
  }

  const guard = (needsStepUp: boolean) => {
    if (needsStepUp && opts.stepUp && !opts.stepUp.armed) {
      throw new ApiError(403, 'STEP_UP_REQUIRED', 'Please confirm your password to continue.', null)
    }
  }
  const notFound = () => new ApiError(400, 'MODERATION_CASE_NOT_FOUND', 'That moderation case no longer exists.', null)
  const badSetting = (msg: string) => new ApiError(400, 'INVALID_MODERATION_SETTING', msg, null)

  const num = (v: string | undefined, fallback: number) => (v == null || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v))
  function bandsFor(key: string): Record<string, ThresholdBand> {
    const out: Record<string, ThresholdBand> = {}
    for (const l of LABELS) {
      out[l] = {
        low: num(overrides[`threshold.${key}.${l}.low`] ?? overrides[`threshold.${l}.low`], DEFAULT_BANDS[l].low),
        high: num(overrides[`threshold.${key}.${l}.high`] ?? overrides[`threshold.${l}.high`], DEFAULT_BANDS[l].high),
      }
    }
    return out
  }
  function verdictOf(score: number, label: string | null, key: string): 'APPROVE' | 'REVIEW' | 'REJECT' {
    if (!label) return 'REVIEW'
    const band = bandsFor(key)[label]
    return score >= band.high ? 'REJECT' : score >= band.low ? 'REVIEW' : 'APPROVE'
  }
  const scoresOf = (c: CaseRow): Record<string, number> => {
    if (!c.topLabel) return {}
    return Object.fromEntries(LABELS.map(l => [l, l === c.topLabel ? round3(c.topScore) : round3(0.04 + (c.caseId.charCodeAt(c.caseId.length - 1) % 7) * 0.02)]))
  }
  const preview = (c: CaseRow) => (PRIVATE_TYPES.has(c.entityType) ? REDACTED : c.text.slice(0, 200))
  const row = (c: CaseRow): ReviewCase => ({
    caseId: c.caseId, entityType: c.entityType, entityRef: c.entityRef, authorId: c.authorId, status: c.status, reasonCode: c.reasonCode,
    ...(c.topLabel ? { topLabel: c.topLabel } : {}), topScore: c.topScore, ...(c.blocklistHit ? { blocklistHit: c.blocklistHit } : {}),
    slaBreached: c.slaBreached, modelVersion: 'v2', submittedAt: minsAgo(c.submittedMinsAgo),
    ...(c.decidedMinsAgo != null ? { decidedAt: minsAgo(c.decidedMinsAgo) } : {}),
    preview: preview(c), authorPriorRejections: c.priorRejections,
  })
  const findCase = (id: string) => {
    const c = cases.find(x => x.caseId === id)
    if (!c) throw notFound()
    return c
  }
  const decideOne = (c: CaseRow, action: string, reason?: string) => {
    const a = String(action || '').toUpperCase()
    if (a !== 'APPROVE' && a !== 'REJECT') throw new ApiError(400, 'INVALID_MODERATION_ACTION', 'Action must be APPROVE or REJECT.', null)
    c.status = a === 'APPROVE' ? 'APPROVED' : 'REJECTED'
    c.reasonCode = 'ADMIN'
    c.slaBreached = false
    c.decidedMinsAgo = -(++clock.n)
    void reason
    return row(c)
  }
  const counts = () => ({
    inReview: cases.filter(c => c.status === 'IN_REVIEW').length,
    pending: cases.filter(c => c.status === 'PENDING').length,
    slaBreached: cases.filter(c => c.slaBreached).length,
  })
  const paging = (page = 0, pageSize = 50) => ({ page: Math.max(0, Math.trunc(page) || 0), pageSize: Math.max(1, Math.min(Math.trunc(pageSize) || 1, 100)) })
  const activeVersion = () => versions.find(v => v.status === 'ACTIVE')
  const labelsTo = (sel: unknown): Record<string, number> => {
    const on = Array.isArray(sel) ? new Set(sel.map(l => String(l).toLowerCase())) : new Set(Object.entries(sel || {}).filter(([, v]) => !!v).map(([k]) => k.toLowerCase()))
    return Object.fromEntries(LABELS.map(l => [l, on.has(l) ? 1 : 0]))
  }

  const admin: AdminGateway = {
    REINDEX_CORPORA: [
      { key: 'posts', label: 'Posts & reels', store: 'Cassandra posts_by_id', note: 'Driver-paged walk.' },
      { key: 'questions', label: 'Questions', store: 'Postgres questions', note: '100 per page.' },
      { key: 'answers', label: 'Answers', store: 'Postgres answers', note: '100 per page.' },
      { key: 'research', label: 'Research', store: 'Postgres researches', note: 'PUBLISHED only.' },
      { key: 'users', label: 'People', store: 'Postgres users', note: 'Active accounts.' },
      { key: 'sounds', label: 'Sounds', store: 'Cassandra sounds_by_id', note: 'Full library walk.' },
    ],
    async reindex(corpus, { drop = true } = {}) {
      if (!admin.REINDEX_CORPORA.some(c => c.key === corpus)) throw new Error(`Unknown corpus "${corpus}"`)
      return delay({ corpus, indexDropped: drop, documentsIndexed: 250, pages: 3, durationMs: 840, note: '' })
    },
  }

  const moderation: ModerationGateway = {
    review: {
      async list({ status = 'IN_REVIEW', entityType, slaBreached = false, sort = 'risk', page = 0, pageSize = 50 } = {}) {
        const p = paging(page, pageSize)
        let rows = cases.filter(c => (status ? c.status === status : true))
        if (slaBreached) rows = cases.filter(c => c.slaBreached)
        else if (entityType) rows = rows.filter(c => c.entityType === typeName(entityType))
        rows = [...rows].sort(sort === 'oldest' ? (a, b) => b.submittedMinsAgo - a.submittedMinsAgo : (a, b) => b.topScore - a.topScore)
        const items = rows.slice(p.page * p.pageSize, (p.page + 1) * p.pageSize).map(row)
        return delay({ items, ...p, totalElements: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / p.pageSize)), counts: counts() })
      },
      async get(caseId): Promise<CaseDetail> {
        const c = findCase(caseId)
        const key = typeKey(c.entityType)
        const scores = scoresOf(c)
        return delay({
          summary: row(c),
          fields: [{ fieldName: 'textContent', text: PRIVATE_TYPES.has(c.entityType) ? REDACTED : c.text, verdict: verdictOf(c.topScore, c.topLabel, key), ...(c.topLabel ? { topLabel: c.topLabel } : {}), topScore: c.topScore, scores }],
          thresholds: { entityType: key, bands: bandsFor(key), holdMs: 30000, fallback: 'FAIL_CLOSED' },
        })
      },
      async decide(caseId, { action, reason }) { return delay(decideOne(findCase(caseId), action, reason)) },
      async bulk({ action, caseIds, reason }) {
        guard(true)
        const ids = (caseIds || []).filter(Boolean)
        if (!ids.length) throw new Error('Select at least one case.')
        if (ids.length > 100) throw new Error(`Bulk decisions are limited to 100 cases (got ${ids.length}).`)
        return delay(ids.map(id => {
          try { decideOne(findCase(id), action, reason); return { caseId: id, outcome: 'ok' } }
          catch (e: any) { return { caseId: id, outcome: 'error', error: e?.message || 'Failed' } }
        }))
      },
      async rescore(caseId) {
        const c = cases.find(x => x.caseId === caseId)
        if (!c) return delay({ caseId, status: 'GONE' })
        return delay({ caseId, status: c.status })
      },
      async metrics({ windowHours = 24 } = {}) {
        const w = Math.max(1, Math.trunc(windowHours) || 1)
        return delay({ windowHours: w, enabled: true, queue: counts(), volume: { total: cases.length, byEntityType: Object.fromEntries([...new Set(cases.map(c => typeKey(c.entityType)))].map(k => [k, cases.filter(c => typeKey(c.entityType) === k).length])) }, bands: bandsFor('post'), labels: [...LABELS], sla: [], model: { version: activeVersion()?.version }, dataset: { examples: examples.length } })
      },
    },

    settings: {
      async get() {
        const entityTypes = Object.fromEntries([...new Set(cases.map(c => typeKey(c.entityType)))].map(k => [k, { enabled: overrides[`enabled.${k}`] !== 'false', holdMs: num(overrides[`hold.${k}.ms`], 30000), fallback: String(overrides[`fallback.${k}`] || 'FAIL_CLOSED').toUpperCase().replace(/-/g, '_'), thresholds: bandsFor(k) }]))
        return delay({ overrides: { ...overrides }, effective: { enabled: overrides.enabled !== 'false', entityTypes }, model: { activeVersion: activeVersion()?.version } })
      },
      async thresholds(entityType) { const key = typeKey(entityType) || 'post'; return delay({ entityType: key, bands: bandsFor(key) }) },
      async putThresholds({ entityType, labels }) {
        guard(true)
        const entries = Object.entries(labels || {})
        if (!entries.length) throw new ApiError(400, 'INVALID_THRESHOLD', 'Provide at least one label band.', null)
        const key = typeKey(entityType)
        const applied: Record<string, string> = {}
        for (const [label, band] of entries) {
          if (!(LABELS as readonly string[]).includes(label)) throw new ApiError(400, 'INVALID_THRESHOLD', `Unknown label "${label}".`, null)
          const { low, high } = band || {}
          for (const v of [low, high]) if (v != null && !(Number.isFinite(v) && v >= 0 && v <= 1)) throw new ApiError(400, 'INVALID_THRESHOLD', 'Thresholds must be between 0 and 1.', null)
          if (low != null && high != null && high < low) throw new ApiError(400, 'INVALID_THRESHOLD', 'High must be at least low.', null)
          const prefix = key ? `threshold.${key}.${label}` : `threshold.${label}`
          if (low != null) { overrides[`${prefix}.low`] = String(low); applied[`${prefix}.low`] = String(low) }
          if (high != null) { overrides[`${prefix}.high`] = String(high); applied[`${prefix}.high`] = String(high) }
        }
        return delay({ applied, effective: { entityType: key || null, bands: bandsFor(key || 'post') } })
      },
      async putHoldDurations({ entityType, holdMs, inlineMs, fallback, enabled }) {
        guard(true)
        const key = typeKey(entityType)
        if (!key) throw badSetting('entityType is required.')
        const applied: Record<string, string> = {}
        const set = (k: string, v: unknown) => { overrides[k] = String(v); applied[k] = String(v) }
        if (holdMs != null) { if (holdMs < 0) throw badSetting('holdMs must not be negative.'); set(`hold.${key}.ms`, holdMs) }
        if (inlineMs != null) set(`inline.${key}.ms`, inlineMs)
        if (fallback) set(`fallback.${key}`, String(fallback).toUpperCase().replace(/-/g, '_'))
        if (enabled != null) set(`enabled.${key}`, enabled)
        return delay({ applied })
      },
      async dryRun({ entityType, labels, caseIds } = {}) {
        const ids = (caseIds || []).filter(Boolean)
        if (ids.length > 500) throw new Error(`A dry run covers at most 500 cases (got ${ids.length}).`)
        const key = typeKey(entityType) || 'post'
        const proposed: Record<string, ThresholdBand> = { ...bandsFor(key) }
        for (const [l, b] of Object.entries((labels || {}) as Record<string, Partial<ThresholdBand>>)) proposed[l] = { ...proposed[l], ...b }
        const pool = ids.length ? ids.map(findCase) : cases
        const changes = pool.filter(c => c.topLabel).map(c => {
          const from = verdictOf(c.topScore, c.topLabel, typeKey(c.entityType))
          const band = proposed[c.topLabel as string]
          const to = c.topScore >= band.high ? 'REJECT' : c.topScore >= band.low ? 'REVIEW' : 'APPROVE'
          return { caseId: c.caseId, from, to }
        }).filter(x => x.from !== x.to)
        return delay({ entityType: key, evaluated: pool.length, changed: changes.length, changes })
      },
      async rawPut(key, value) { guard(true); overrides[String(key).trim().toLowerCase()] = String(value); return delay({ key, value: String(value) }) },
      async rawDelete(key) {
        guard(true)
        const k = String(key || '').trim().toLowerCase()
        if (!(k in overrides)) throw badSetting(`No override named "${k}".`)
        delete overrides[k]
        return delay(null)
      },
      async reset() { guard(true); for (const k of Object.keys(overrides)) delete overrides[k]; return delay({ cleared: true }) },
    },

    model: {
      async trainingExamples({ source, page = 0, pageSize = 50 } = {}) {
        const p = paging(page, pageSize)
        const rows = source ? examples.filter(e => e.source === String(source).toUpperCase()) : examples
        const bySource: Record<string, number> = {}
        for (const e of examples) bySource[e.source] = (bySource[e.source] || 0) + 1
        return delay({ items: rows.slice(p.page * p.pageSize, (p.page + 1) * p.pageSize) as TrainingExample[], ...p, totalElements: rows.length, summary: { total: examples.length, bySource } })
      },
      async addTrainingExample({ text, labels, note }) {
        const t = String(text || '').trim()
        if (!t) throw new ApiError(400, 'VALIDATION_FAILED', 'Text is required.', { fieldErrors: [{ field: 'text', message: 'Text is required.' }] })
        if (examples.some(e => e.text.trim().toLowerCase() === t.toLowerCase())) throw new ApiError(409, 'TRAINING_EXAMPLE_DUPLICATE', 'That example is already in the dataset.', null)
        const ex = { id: nextId('ex'), text: t, labels: labelsTo(labels), source: 'ADMIN_MANUAL', ...(note ? { note } : {}), addedAt: now() }
        examples.push(ex)
        return delay(ex as TrainingExample)
      },
      async addWord({ word, labels, note }) { return moderation.model.addTrainingExample({ text: word, labels, note }) },
      async removeTrainingExample(id) {
        const i = examples.findIndex(e => e.id === id)
        if (i < 0) throw new ApiError(404, 'TRAINING_EXAMPLE_NOT_FOUND', 'That example no longer exists.', null)
        examples.splice(i, 1)
        return delay(null)
      },
      async goldenCases({ page = 0, pageSize = 50 } = {}) { const p = paging(page, pageSize); return delay(golden.slice(p.page * p.pageSize, (p.page + 1) * p.pageSize)) },
      async addGoldenCase({ text, labels, note }) {
        const t = String(text || '').trim()
        if (!t) throw new ApiError(400, 'VALIDATION_FAILED', 'Text is required.', { fieldErrors: [{ field: 'text', message: 'Text is required.' }] })
        const l = labelsTo(labels)
        const g: GoldenCase = { id: nextId('gc'), text: t, toxic: l.toxic, severeToxic: l.severe_toxic, obscene: l.obscene, threat: l.threat, insult: l.insult, identityHate: l.identity_hate, ...(note ? { note } : {}), addedAt: now() }
        golden.push(g)
        return delay(g)
      },
      async removeGoldenCase(id) {
        const i = golden.findIndex(g => g.id === id)
        if (i < 0) throw new ApiError(404, 'GOLDEN_CASE_NOT_FOUND', 'That golden case no longer exists.', null)
        golden.splice(i, 1)
        return delay(null)
      },
      async versions({ page = 0, pageSize = 20 } = {}) {
        const p = paging(page, pageSize)
        const active = activeVersion()
        return delay({ items: versions.slice(p.page * p.pageSize, (p.page + 1) * p.pageSize), totalElements: versions.length, health: { inferenceUp: true, residentVersion: active?.version, circuit: 'CLOSED' } })
      },
      async retrain({ baseVersion, notes } = {}) {
        guard(true)
        if (versions.some(v => v.status === 'TRAINING')) throw new ApiError(409, 'TRAINING_ALREADY_RUNNING', 'A training run is already in progress.', null)
        if (examples.length < 20) throw new ApiError(400, 'TRAINING_DATASET_TOO_SMALL', 'At least 20 training examples are required.', null)
        const v: ModelVersion = { id: nextId('mv'), version: `v${versions.length + 1}`, status: 'TRAINING', baseCheckpoint: baseVersion || activeVersion()?.version, trainingExamples: examples.length, validationCount: Math.round(examples.length / 4), ...(notes ? { notes } : {}), trainedAt: now() }
        versions.push(v)
        return delay(v)
      },
      async retrainRefresh() {
        const running = versions.find(v => v.status === 'TRAINING')
        if (!running) return delay({ status: 'IDLE' })
        Object.assign(running, { status: 'READY', macroF1: 0.84, gatePassed: true, completedAt: now() })
        return delay(running)
      },
      async promote(id, { force = false } = {}) {
        guard(true)
        const v = versions.find(x => x.id === id)
        if (!v) throw new ApiError(404, 'MODEL_VERSION_NOT_FOUND', 'That model version no longer exists.', null)
        if (!['READY', 'SHADOW', 'RETIRED'].includes(v.status)) throw new ApiError(409, 'MODEL_NOT_PROMOTABLE', `A ${v.status} version cannot be promoted.`, null)
        if (v.gatePassed === false && !force) throw new ApiError(409, 'MODEL_GATE_FAILED', v.gateDetail || 'The quality gate failed.', null)
        const current = activeVersion()
        if (current) current.status = 'RETIRED'
        v.status = 'ACTIVE'
        v.promotedAt = now()
        return delay(v)
      },
      async shadow(id) {
        const v = versions.find(x => x.id === id)
        if (!v) throw new ApiError(404, 'MODEL_VERSION_NOT_FOUND', 'That model version no longer exists.', null)
        if (v.status !== 'READY') throw new ApiError(409, 'MODEL_NOT_PROMOTABLE', 'Only a READY version can run in shadow.', null)
        v.status = 'SHADOW'
        return delay(v)
      },
      async rollback() {
        guard(true)
        const target = [...versions].reverse().find(v => v.status === 'RETIRED')
        if (!target) throw new ApiError(409, 'NO_ROLLBACK_TARGET', 'There is no earlier version to roll back to.', null)
        const current = activeVersion()
        if (current) current.status = 'RETIRED'
        target.status = 'ACTIVE'
        return delay(target)
      },
      async scoreProbe(text) {
        const t = String(text || '').toLowerCase()
        const hit = (re: RegExp) => (re.test(t) ? 0.9 : 0.05)
        const scores = { toxic: hit(/idiot|stupid|fraud|garbage|pathetic/), severe_toxic: hit(/regret|kill/), obscene: hit(/filthy|garbage/), threat: hit(/regret|find you|throw you out/), insult: hit(/idiot|stupid|fool|pathetic/), identity_hate: hit(/those people|that country/) }
        return delay({ scores, verdict: Math.max(...Object.values(scores)) >= 0.8 ? 'REJECT' : 'APPROVE', modelVersion: activeVersion()?.version })
      },
    },

    queue: {
      async list({ source, targetType, page = 0, pageSize = 50 } = {}) {
        const p = paging(page, pageSize)
        if (source && !['reports', 'media', 'keywords'].includes(source)) return delay([])
        const rows = inbox.filter(r => (!source || r.source === source) && (!targetType || r.targetType === String(targetType).toUpperCase()))
        return delay(rows.slice(p.page * p.pageSize, (p.page + 1) * p.pageSize))
      },
      async resolveKeyword(hitId) {
        const i = inbox.findIndex(r => r.source === 'keywords' && (r.id === hitId || r.targetRef === hitId))
        if (i < 0) throw new ApiError(404, 'KEYWORD_HIT_NOT_FOUND', 'That keyword hit is already resolved.', null)
        inbox.splice(i, 1)
        return delay(null)
      },
      async bulk({ action, targets, reason }) {
        guard(true)
        const act = String(action || '').trim().toUpperCase()
        if (!act) throw new Error('Pick an action first.')
        const rows = (targets || []).filter(t => t && t.id)
        if (!rows.length) throw new Error('Select at least one item.')
        if (rows.length > 100) throw new Error(`Bulk actions are limited to 100 items (got ${rows.length}).`)
        void reason
        return delay(rows.map(t => {
          const i = inbox.findIndex(r => r.targetRef === t.id || r.id === t.id)
          if (i < 0) return { id: t.id, outcome: 'error', error: 'Not found' }
          inbox.splice(i, 1)
          return { id: t.id, outcome: 'ok' }
        }))
      },
    },

    blocklist: {
      async list() { return delay(blocklist.map(b => ({ ...b }))) },
      async add({ keyword, severity = 'FLAG', note }) {
        guard(true)
        const k = String(keyword || '').trim().toLowerCase()
        if (!k) throw new ApiError(400, 'VALIDATION_FAILED', 'A keyword is required.', { fieldErrors: [{ field: 'keyword', message: 'A keyword is required.' }] })
        if (blocklist.some(b => b.keyword === k)) throw new ApiError(409, 'BLOCKLIST_DUPLICATE', 'That keyword is already on the list.', null)
        const entry: BlocklistEntry = { id: nextId('bl'), keyword: k, severity: String(severity).toUpperCase(), ...(note ? { note } : {}), createdAt: now() }
        blocklist.push(entry)
        return delay({ ...entry })
      },
      async update(id, { severity, note }) {
        const b = blocklist.find(x => x.id === id)
        if (!b) throw new ApiError(404, 'BLOCKLIST_ENTRY_NOT_FOUND', 'That entry no longer exists.', null)
        if (severity) b.severity = String(severity).toUpperCase()
        if (note !== undefined) b.note = note
        return delay({ ...b })
      },
      async remove(id) {
        const i = blocklist.findIndex(x => x.id === id)
        if (i < 0) throw new ApiError(404, 'BLOCKLIST_ENTRY_NOT_FOUND', 'That entry no longer exists.', null)
        blocklist.splice(i, 1)
        return delay(null)
      },
      async test(text) {
        const t = String(text || '').toLowerCase()
        const matches = blocklist.filter(b => t.includes(b.keyword)).map(b => ({ keyword: b.keyword, severity: b.severity }))
        return delay({ matches, blocked: matches.some(m => m.severity === 'BLOCK') })
      },
    },
  }

  return { admin, moderation }
}

export function createMockGateways(): Partial<Gateways> {
  return createModerationMock()
}
