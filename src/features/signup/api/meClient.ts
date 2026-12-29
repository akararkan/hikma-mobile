/* The one signed-in client the screens use (the app's own http layer as the Transport). */
import { httpTransport } from './httpTransport'
import { createMeApi } from './meApi.ts'

export const meApi = createMeApi(httpTransport)
