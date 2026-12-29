/* The app's `checkText`: the pure check (../lib/check) wired to the gateway. Fails open on anything, including a build
   or a test where the gateway is not registered. */
import { api } from '@/shared/api'
import { checkText as runCheck, type CheckInput, type CheckOutcome } from '../lib/check'

export function checkText(input: CheckInput): Promise<CheckOutcome> {
  return runCheck(input, (body, opts) => (api as any).textmod.check(body, opts))
}
