/* =========================================================
   Step 7 and Settings "What I want to see": the picking rules.

   Pure. The app only helps the person stay inside the limits;
   the server decides (PUT /me/interests re-checks with the same
   signup-core rule). A topic is in `more`, in `less`, or in
   neither - never both.
   ========================================================= */
import { INTEREST_RULES, validateInterests } from '@nibras/signup-core'
import { isTopicId } from './onboardingStrings.ts'

export interface Picks { readonly more: readonly string[]; readonly less: readonly string[] }
export const NO_PICKS: Picks = { more: [], less: [] }

/** Tap a topic in the "see" grid: unselect it, or select it (up to 10; choosing it removes it from "less"). */
export function toggleMore(p: Picks, id: string): Picks {
  if (p.more.includes(id)) return { more: p.more.filter(x => x !== id), less: p.less }
  if (p.more.length >= INTEREST_RULES.max) return p
  return { more: [...p.more, id], less: p.less.filter(x => x !== id) }
}

/** Tap a topic in the "see less" grid. A topic already chosen to see cannot be here. */
export function toggleLess(p: Picks, id: string): Picks {
  if (p.more.includes(id)) return p
  if (p.less.includes(id)) return { more: p.more, less: p.less.filter(x => x !== id) }
  if (p.less.length >= INTEREST_RULES.maxLess) return p
  return { more: p.more, less: [...p.less, id] }
}

/** Topics to show: the server's list in its order, only those the app has a label for (a retired or unknown topic is skipped). */
export function visibleTopics<T extends { id: string; sortOrder?: number }>(topics: readonly T[]): T[] {
  return topics.filter(t => isTopicId(t.id)).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
}

/** How many more topics are needed before Continue (0 = enough). */
export const stillNeeded = (p: Picks): number => Math.max(0, INTEREST_RULES.min - p.more.length)

/** Continue on the step: 3 to 10 topics, a known catalog, no overlap. */
export function canContinue(p: Picks, catalog: ReadonlySet<string>): boolean {
  return validateInterests(p.more, p.less, catalog).ok
}

/** What the Save button does in Settings. 'clear' = both lists empty (the server clears the choice). */
export function saveKind(p: Picks, catalog: ReadonlySet<string>): 'save' | 'clear' | 'blocked' {
  if (p.more.length === 0 && p.less.length === 0) return 'clear'
  return canContinue(p, catalog) ? 'save' : 'blocked'
}

/** The picks to start from: what the server holds, minus topics that no longer exist (E24: ignored, never an error). */
export function sanitizePicks(p: Picks, catalog: ReadonlySet<string>): Picks {
  const more = p.more.filter(x => catalog.has(x)).slice(0, INTEREST_RULES.max)
  const less = p.less.filter(x => catalog.has(x) && !more.includes(x)).slice(0, INTEREST_RULES.maxLess)
  return { more, less }
}

export const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every(x => b.includes(x))
export const samePicks = (a: Picks, b: Picks): boolean => sameSet(a.more, b.more) && sameSet(a.less, b.less)
