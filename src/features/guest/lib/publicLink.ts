/* =========================================================
   The PUBLIC link of a reel, a post or a profile (docs/guest/BRIEF.md
   4.3: share_link and copy_link are OPEN actions). Pure.

     reel     {origin}/reels/{id}
     post     {origin}/p/{id}
     profile  {origin}/u/{username}

   The path goes through the guest core's route table, so a hostile id
   or username never becomes part of a link. No request is made: the
   link is built on the phone (nothing authenticated is called).
   ========================================================= */
import { parseRoute } from '@nibras/guest-core'

export type ShareSubject =
  | { readonly kind: 'reel'; readonly id: string }
  | { readonly kind: 'post'; readonly id: string }
  | { readonly kind: 'profile'; readonly username: string; readonly id: string }

const pathOf = (s: ShareSubject): string => {
  const enc = encodeURIComponent
  return s.kind === 'reel' ? `/reels/${enc(s.id)}` : s.kind === 'post' ? `/p/${enc(s.id)}` : `/u/${enc(s.username)}`
}

/** The link, or null when the subject is not a valid public thing or the origin is not an https address. */
export function publicLink(origin: unknown, subject: ShareSubject): string | null {
  if (typeof origin !== 'string' || !/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(origin.replace(/\/$/, ''))) return null
  const route = parseRoute(pathOf(subject))
  return route ? `${origin.replace(/\/$/, '')}${route.path.split('?')[0]}` : null
}
