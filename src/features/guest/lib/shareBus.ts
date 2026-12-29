/* "Open the guest share sheet for this": any screen asks, GuestGateHost draws the one sheet. */
import type { ShareSubject } from './publicLink'

type Listener = () => void
const listeners = new Set<Listener>()
let current: ShareSubject | null = null

export const shareSnapshot = (): ShareSubject | null => current
export function subscribeShare(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }
const emit = () => { for (const l of [...listeners]) { try { l() } catch { /* one bad listener must not stop the rest */ } } }

export function openGuestShare(subject: ShareSubject): void { current = subject; emit() }
export function closeGuestShare(): void { if (current) { current = null; emit() } }
