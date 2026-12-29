/* Web stand-in for expo-notifications (visual tests only): every call resolves
   to "nothing happened" so screens render as they would with notifications
   off. Not a feature port. */
const denied = { status: 'denied', granted: false, canAskAgain: false, expires: 'never' }
export const AndroidImportance = { DEFAULT: 3, HIGH: 4, LOW: 2, MAX: 5, MIN: 1, NONE: 0 }
export const AndroidNotificationVisibility = { PRIVATE: 0, PUBLIC: 1, SECRET: -1 }
export const getPermissionsAsync = async () => denied
export const requestPermissionsAsync = async () => denied
export const setNotificationChannelAsync = async () => null
export const deleteNotificationChannelAsync = async () => {}
export const setNotificationHandler = () => {}
export const scheduleNotificationAsync = async () => 'visual-test'
export const getLastNotificationResponse = () => null
export const getLastNotificationResponseAsync = async () => null
export const clearLastNotificationResponse = () => {}
export const clearLastNotificationResponseAsync = async () => {}
export const useLastNotificationResponse = () => null
export const getExpoPushTokenAsync = async () => ({ type: 'expo', data: '' })
export const getDevicePushTokenAsync = async () => ({ type: 'web', data: '' })
export const addNotificationReceivedListener = () => ({ remove() {} })
export const addNotificationResponseReceivedListener = () => ({ remove() {} })
export const setBadgeCountAsync = async () => true
export const dismissAllNotificationsAsync = async () => {}
