/* =========================================================
   What a write answered (docs/moderation/DESIGN.md 3), pure.

   BLOCK  400 CONTENT_REJECTED, now with additive `messageKey` (mod.block / mod.blockName), `decisionId`,
          `appealable` and an English `message`. The app shows its own string for the key; with no key it shows the
          server's `message`; with neither, the generic block line. The text stays in the composer.
   HELD   a 2xx whose body says `held: true` (plus `decisionId`, `messageKey: "mod.hold"`). It is NOT a published item.
   Never a word, a reason or a score: the server sends none and the app invents none.
   ========================================================= */
import { isBlocked } from '@/features/moderation/services/moderationLabels.js'
import { isTextmodKey, mt, type TextmodKey, type TextmodLang } from '../strings'

export interface TextRefusal {
  kind: 'block'
  /** `mod.block` or `mod.blockName`. */
  key: 'mod.block' | 'mod.blockName'
  /** The sentence to show. */
  text: string
  appealable: boolean
  decisionId: string | null
  /** A name field: no appeal, "choose another". */
  isName: boolean
}

function bodyOf(err: any): Record<string, any> {
  const p = err && err.payload
  return p && typeof p === 'object' ? p : {}
}

/** A server refusal of text with its decision, or null when this error is not a text block. */
export function textRefusal(err: any, lang: TextmodLang = 'en'): TextRefusal | null {
  if (!err || !isBlocked(err)) return null
  const b = bodyOf(err)
  const keyRaw = typeof b.messageKey === 'string' ? b.messageKey : null
  const isName = keyRaw === 'mod.blockName'
  const key: TextRefusal['key'] = isName ? 'mod.blockName' : 'mod.block'
  const fromKey = keyRaw && isTextmodKey(keyRaw) ? mt(lang, keyRaw as TextmodKey) : null
  const serverText = typeof err.message === 'string' && err.message && err.message !== err.code ? err.message : null
  const text = fromKey ?? serverText ?? mt(lang, key)
  const decisionId = b.decisionId == null || b.decisionId === '' ? null : String(b.decisionId)
  /* A name can't be appealed from the composer ("just pick another"); anything else only when the server says so. */
  const appealable = !isName && b.appealable === true && decisionId !== null
  return { kind: 'block', key, text, appealable, decisionId, isName }
}

export interface HeldWrite {
  held: true
  decisionId: string | null
  /** `mod.hold` */
  text: string
}

/** True when a successful write answer is a held one. Works on the raw body and on an adapted row. */
export function heldWrite(res: unknown, lang: TextmodLang = 'en'): HeldWrite | null {
  if (!res || typeof res !== 'object') return null
  const r = res as Record<string, any>
  if (r.held !== true) return null
  const id = r.decisionId == null || r.decisionId === '' ? null : String(r.decisionId)
  return { held: true, decisionId: id, text: mt(lang, 'mod.hold') }
}

/** The one line for a block when the call site has only the error (used by `moderationText`). */
export function refusalText(err: any, lang: TextmodLang = 'en'): string | null {
  return textRefusal(err, lang)?.text ?? null
}
