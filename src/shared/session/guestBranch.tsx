/* =========================================================
   guestBranch: one route, two screens.

   A person without an account (guest mode on, no session) gets the
   public screen for a route; everyone else gets the screen the route
   always had. The signed-in screen is NOT mounted for a guest, so
   none of its authenticated reads (which would answer 401) ever run.
   ========================================================= */
import React from 'react'
import { useIsGuest } from '@/shared/session/guestMode'

export function guestBranch<P extends object>(Signed: React.ComponentType<P>, Guest: React.ComponentType<P>): React.ComponentType<P> {
  function Branch(props: P) {
    const guest = useIsGuest()
    return guest ? <Guest {...props} /> : <Signed {...props} />
  }
  Branch.displayName = `guestBranch(${Signed.displayName || Signed.name || 'Screen'})`
  return Branch
}
