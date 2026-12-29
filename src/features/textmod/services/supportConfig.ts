/* The care card's server switch, read from the app config the first time a check asks for the card. Memory only. */
import { api } from '@/shared/api'
import { createSupportFlag } from '../lib/supportFlag'

export const supportFlag = createSupportFlag({ fetchConfig: () => api.settings.app.config() })
