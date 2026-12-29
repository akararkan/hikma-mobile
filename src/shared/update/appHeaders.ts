/* The app's own two update headers, from the installed version and the platform (see appHeadersCore.ts). */
import { Platform } from 'react-native'
import { CLIENT_VERSION } from '@/shared/lib/version.js'
import { appHeaders, type AppHeaders } from './appHeadersCore'

let memo: AppHeaders | null = null

/** `{ 'X-App-Version', 'X-App-Platform' }`, or `{}` on web and when the version is unknown. Computed once. */
export function currentAppHeaders(): AppHeaders {
  if (!memo) memo = appHeaders(CLIENT_VERSION, Platform.OS)
  return memo
}
