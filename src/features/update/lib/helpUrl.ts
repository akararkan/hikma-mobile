/* =========================================================
   The Help page the force screen opens (docs/update/BRIEF.md 4.3):
   a page on OUR domain, from the app's own configuration and never
   from the policy or any server answer.

     EXPO_PUBLIC_HELP_URL   an https address, when the release sets one
     otherwise              {web origin}/help (the same origin the share links and the report form use)
   ========================================================= */
import { WEB_ORIGIN } from '@/shared/platform/env'
import { DEFAULT_LINK_HOSTS } from '@/features/share/lib/linkParse'
import { cleanHelpUrl } from './helpUrlCore'

export function helpUrl(): string | null {
  return cleanHelpUrl(process.env.EXPO_PUBLIC_HELP_URL, WEB_ORIGIN || `https://${DEFAULT_LINK_HOSTS[0]}`)
}
