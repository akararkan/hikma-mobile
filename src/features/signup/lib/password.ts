/* =========================================================
   Step 6 helpers: the hints under the password box.

   Pure. signup-core's validatePassword is the rule (length, repeated
   characters, containing the name, the username or the last digits of
   the phone number). The server also checks a list of common passwords,
   which the app does not have, so "strong" here means "long and not
   obviously about you", never "safe". No symbol or digit is demanded.
   ========================================================= */
import { PASSWORD, validatePassword, type PasswordContext } from '@nibras/signup-core'
import { passwordMsg, type Msg } from './errors.ts'

export type Strength = 'none' | 'short' | 'okay' | 'strong'
export interface PasswordHints {
  readonly lengthOk: boolean
  readonly identityOk: boolean
  readonly strength: Strength
  /** The refusal to show, or null when the rules accept it (the server may still refuse a common one). */
  readonly msg: Msg | null
  readonly valid: boolean
}

export function passwordHints(pw: string, ctx: PasswordContext): PasswordHints {
  if (pw.length === 0) return { lengthOk: false, identityOk: true, strength: 'none', msg: null, valid: false }
  const r = validatePassword(pw, ctx)
  const n = Array.from(pw.normalize('NFKC')).length
  const lengthOk = n >= PASSWORD.min && n <= PASSWORD.max
  const identityOk = r.ok || r.code !== 'contains_identity'
  const strength: Strength = n < PASSWORD.min ? 'short' : r.ok && n >= 12 ? 'strong' : 'okay'
  return { lengthOk, identityOk, strength, msg: r.ok ? null : passwordMsg(r.code), valid: r.ok }
}
