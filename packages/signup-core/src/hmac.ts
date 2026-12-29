// hmac.ts — node-only (uses node:crypto, which React Native does not have). Used by golden.ts and the tests; the app never imports it.
import { createHmac } from 'node:crypto';

/** HMAC-SHA256 of the E.164 number with a secret "pepper" kept outside the database. A plain hash is NOT enough: there are only about 10^10 phone numbers,
 *  so a plain hash can be reversed by trying them all. The pepper makes a stolen database useless for that. Keep a version number so the pepper can be replaced. */
export function hmacNumber(e164: string, pepper: string | Buffer): Buffer {
  return createHmac('sha256', pepper).update(e164, 'utf8').digest();
}
