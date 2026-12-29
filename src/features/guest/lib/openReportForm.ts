/* Opens the public report form (web, decision D7) in the phone's system browser through the app's one link opener
   (shared/device/linking). Never calls the report endpoint. A failure is a plain toast, never a crash. */
import * as Linking from '@/shared/device/linking'
import { WEB_ORIGIN } from '@/shared/platform/env'
import { toast } from '@/shared/ui'
import { DEFAULT_LINK_HOSTS } from '@/features/share/lib/linkParse'
import { reportFormUrl } from './reportLink'

/** The web address links point at: the configured origin, else the app's default link host (same rule as the share sheet). */
const origin = (): string => WEB_ORIGIN || `https://${DEFAULT_LINK_HOSTS[0]}`

export async function openReportForm(target?: { readonly kind?: unknown; readonly id?: unknown } | null, failText = 'Could not open the report form.'): Promise<boolean> {
  const url = reportFormUrl(origin(), target)   // https-only by construction (reportLink.ts): the outgoing scheme check
  if (!url) { toast.error(failText); return false }
  try { await Linking.openURL(url); return true } catch { toast.error(failText); return false }
}
