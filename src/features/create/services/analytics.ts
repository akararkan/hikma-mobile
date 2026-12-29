/* Create-flow analytics (spec §10) — names and small props only, never media content.
   Batched; a server without the endpoint turns the whole thing off for the session. */
import { publishJobsApi } from './publishJobsApi'
import { scrubProps } from '@/shared/net/core/index.ts'

type Props = Record<string, string | number | boolean | null>
const queue: { name: string; props?: Props; ts: string }[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let disabled = false

async function flush() {
  timer = null
  if (disabled || !queue.length) return
  const batch = queue.splice(0, 50)
  try { await publishJobsApi.analytics(batch) } catch (e: any) {
    if (e?.status === 404 || e?.status === 405 || e?.status === 501) disabled = true
    /* otherwise: analytics must never cost the user anything — drop the batch. */
  }
  if (queue.length && !disabled) timer = setTimeout(flush, 2000)
}

export function track(name: string, props?: Props) {
  if (disabled) return
  /* The floor under every event (docs/NET_SECURITY.md, check 2): a property whose value looks like a token,
     a signed URL, an email address or a phone number is DROPPED before it is queued, and strings are capped.
     The per-event allow-list (sanitizeEvent + a schema) lands with the analytics phase. */
  queue.push({ name, props: props ? scrubProps(props) : undefined, ts: new Date().toISOString() })
  if (queue.length >= 20) { void flush(); return }
  if (!timer) timer = setTimeout(flush, 5000)
}

export const analytics = {
  hubOpened: () => track('create_hub_opened'),
  flowStarted: (kind: string) => track('create_flow_started', { kind }),
  stepCompleted: (kind: string, step: string) => track('create_step_completed', { kind, step }),
  flowAbandoned: (kind: string, step: string) => track('create_flow_abandoned', { kind, step }),
  jobCreated: (kind: string, items: number) => track('publish_job_created', { kind, items }),
  jobState: (state: string, durationMs: number) => track('publish_job_state', { state, durationMs }),
  jobFailed: (code: string) => track('publish_job_failed', { code }),
  layoutOpened: (reason: string) => track('layout_options_opened', { reason }),
  layoutChosen: (option: string) => track('layout_option_chosen', { option }),
}
