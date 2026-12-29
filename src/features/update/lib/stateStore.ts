/* The person's Later / Skip / cooldown state (UpdateState, docs/update/BRIEF.md 5.3), on the device, plain storage. A damaged value is the clean start. */
import { UPDATE_START, type UpdateState } from '@nibras/update-core'
import { UPDATE_KEY_PREFIX } from './installId'
import type { KeyValue } from './keyValue'

export const STATE_KEY = `${UPDATE_KEY_PREFIX}state.v1`

const vStr = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 40 ? v : null)
const vNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : null)

export function parseState(raw: unknown): UpdateState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return UPDATE_START
  const o = raw as Record<string, unknown>
  const count = vNum(o.snoozeCount)
  return {
    snoozedVersion: vStr(o.snoozedVersion),
    snoozeUntil: vNum(o.snoozeUntil) ?? 0,
    snoozeCount: count !== null && Number.isInteger(count) && count < 1000 ? count : 0,
    skippedVersion: vStr(o.skippedVersion),
    lastSoftAt: vNum(o.lastSoftAt),
  }
}

export function createStateStore(kv: KeyValue) {
  return {
    load(): UpdateState {
      let text: string | null = null
      try { text = kv.get(STATE_KEY) } catch { text = null }
      if (!text) return UPDATE_START
      try { return parseState(JSON.parse(text)) } catch { return UPDATE_START }
    },
    save(state: UpdateState): void {
      try { kv.set(STATE_KEY, JSON.stringify(state)) } catch { /* the choice is kept in memory for this run */ }
    },
  }
}
