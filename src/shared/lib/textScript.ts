/* =========================================================
   Script and direction of a text run — pure, import-free, so
   the rules are unit-tested (src/shared/lib/__tests__/textScript.test.mjs)
   and shared by the Text primitive and anything that picks a
   face for user text. UI-integrity audit: UI-M-002/003/008.
   ========================================================= */

/* First strong character decides the script of a run — the same contract as
   autoAlign / the web's dir="auto". */
const STRONG = /[\p{L}]/u
export const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/
const RTL_STRONG = /[֐-ࣿיִ-﷿ﹰ-﻿]/

/** True when the run's FIRST strong character is Arabic script. */
export function isArabicScript(s: string | null | undefined): boolean {
  if (!s) return false
  const m = STRONG.exec(s)
  return !!m && ARABIC.test(m[0])
}

/** True when the run contains Arabic script ANYWHERE (mixed runs included). */
export function containsArabicScript(s: string | null | undefined): boolean {
  return !!s && ARABIC.test(s)
}

/** The plain text of a run when it is knowable without rendering: a string, a
 *  number, or an array of those (`{count} {label}` compiles to an array).
 *  Anything with a nested element is unknowable → null. Children are typed as
 *  `unknown` so this file needs no React import. */
export function plainTextOf(children: unknown): string | null {
  if (typeof children === 'string') return children
  if (typeof children === 'number') return String(children)
  if (Array.isArray(children)) {
    let out = ''
    for (const c of children) {
      if (c === null || c === undefined || typeof c === 'boolean') continue
      if (typeof c === 'string' || typeof c === 'number') { out += String(c); continue }
      return null
    }
    return out
  }
  return null
}

/** Base direction of a run from its CONTENT (first strong character); neutral
 *  or unknowable content follows the interface direction. */
export function contentDirection(text: string | null, uiDir: 'ltr' | 'rtl'): 'ltr' | 'rtl' {
  if (text === null) return uiDir
  const m = STRONG.exec(text)
  if (!m) return uiDir
  return RTL_STRONG.test(m[0]) ? 'rtl' : 'ltr'
}
