/* =========================================================
   Guest driver: the ONE place the guest feature imports the http
   layer (architecture rule R7). Everything else reaches it through
   `api.guest` (the typed gateway registered in src/composition).

   Each call is a GET with `anon: true`: http.js sends no
   Authorization header and no cookies, adds the public prefix
   (/api/v1/public) and the X-Guest-Id header, and never refreshes
   a token or signs anybody out because of an answer.

   The client behind it (guestClient.ts) is pure and takes this
   transport, so the tests run it against a fake with no network.
   ========================================================= */
import { http } from '@/shared/api/http.js'
import { guestIdStore } from '../lib/deviceStores'
import { createGuestApi } from './guestClient'

/** The public API as a Transport. The id is read per call (it may be made on the first call). */
export const publicTransport = {
  get(path, query) {
    return http.get(path, query, { anon: true, guestId: guestIdStore.get() })
  },
}

export const guest = createGuestApi(publicTransport)
