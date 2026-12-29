/* Realtime driver binding: SSE. */
import { openStream as openSse } from './realtime.js'
import type { RealtimeDriver } from './port'

export type { RealtimeDriver, RealtimeHandlers, RealtimeDomain } from './port'

export const sseRealtimeDriver: RealtimeDriver = { openStream: (d, id, h) => openSse(d, id as string, h) }

let driver: RealtimeDriver = sseRealtimeDriver

export function setRealtimeDriver(next: RealtimeDriver) { driver = next }

/** Open a stream on whichever driver is active. */
export const openStream: RealtimeDriver['openStream'] = (domain, id, handlers) => driver.openStream(domain, id, handlers)
