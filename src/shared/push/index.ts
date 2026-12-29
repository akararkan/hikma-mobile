/* Push driver binding: expo-notifications (APNs on iOS, FCM on Android). */
import * as impl from './pushNotify'
import type { PushDriver } from './port'

export type { PushDriver, PushState } from './port'

export const expoPushDriver: PushDriver = {
  ensureChannels: impl.ensureNotificationChannels,
  permissionState: impl.pushPermissionState,
  enable: impl.enablePush,
  disable: impl.disablePush,
  refreshRegistration: impl.refreshPushRegistration,
  invalidateRegistration: impl.invalidatePushRegistration,
  hrefFromPayload: impl.hrefFromPush,
  notifyMessage: impl.notifyMessage,
  notifyGeneric: impl.notifyGeneric,
  dismissDelivered: impl.dismissDelivered,
}

let driver: PushDriver = expoPushDriver

/** Swap the driver (tests, previews). */
export function setPushDriver(next: PushDriver) { driver = next }

/** The active driver. Call sites use `push.enable()` etc. */
export const push: PushDriver = {
  ensureChannels: () => driver.ensureChannels(),
  permissionState: () => driver.permissionState(),
  enable: () => driver.enable(),
  disable: () => driver.disable(),
  refreshRegistration: () => driver.refreshRegistration(),
  invalidateRegistration: () => driver.invalidateRegistration(),
  hrefFromPayload: data => driver.hrefFromPayload(data),
  notifyMessage: o => driver.notifyMessage(o),
  notifyGeneric: o => driver.notifyGeneric(o),
  dismissDelivered: ids => driver.dismissDelivered(ids),
}
