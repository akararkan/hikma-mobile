/* =========================================================
   Push port.

   Shared code and features depend on `PushDriver`; the expo-
   notifications implementation (FCM on Android, APNs on iOS)
   lives in ./pushNotify.ts and is bound in ./index.ts. A test
   or preview calls `setPushDriver(fake)`.
   ========================================================= */
import type { PushState } from './pushNotify'

export type { PushState }

export interface PushDriver {
  ensureChannels(): Promise<void>
  permissionState(): Promise<PushState>
  enable(): Promise<PushState>
  disable(): Promise<void>
  refreshRegistration(): Promise<void>
  invalidateRegistration(): void
  /** Route carried by a tapped notification's payload, or null. */
  hrefFromPayload(data: unknown): string | null
  notifyMessage(opts: { title: string; body: string; conversationId: string; messageId?: string }): void
  notifyGeneric(opts: { title: string; body?: string; href?: string | null; id?: string }): void
  /** Clear these inbox notifications from the system tray (read on another device). */
  dismissDelivered(ids?: readonly string[] | null): Promise<void>
}
