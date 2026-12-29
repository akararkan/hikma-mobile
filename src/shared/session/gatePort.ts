/* =========================================================
   The gate port: `requireAccount(action, target?)` and
   `setGateHandler(fn)`.

   Every control that needs an account asks here BEFORE it sends
   anything:

       if (!requireAccount('like', { kind: 'post', id })) return

   A member gets `true` and carries on. A guest gets `false` and the
   gate sheet opens (features/guest registers the handler, the same
   way StepUpHost registers setStepUpPrompt). The rules live in
   gatePortCore.ts and @nibras/guest-core.
   ========================================================= */
import { session } from '@/shared/api/config.js'
import { createGatePort } from '@/shared/session/gatePortCore'

export type { GateHandler, GateRequest } from '@/shared/session/gatePortCore'

const port = createGatePort({ isSignedIn: () => !!session.getToken() })

export const setGateHandler = port.setGateHandler
export const requireAccount = port.requireAccount
