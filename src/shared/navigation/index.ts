/* =========================================================
   Typed navigation.

   `routes.generated.ts` (from scripts/gen-routes.mjs) makes
   every `router.push`, `<Link href>` and `<Redirect href>`
   compile-time checked against the real route table, so a
   renamed or deleted screen fails `tsc` instead of failing at
   a tap. These helpers cover the cases a literal can't:
   building a typed href from a pattern, and handing a href
   around as a value.
   ========================================================= */
import type { AppHref, RoutePattern, RouteParamsMap } from './routes.generated'

export type { AppHref, AppRoute, RoutePattern, RouteParamsMap, StaticRoute, DynamicRoute } from './routes.generated'

/** Identity helper that validates a literal href at the call site:
 *  `const to = href('/post/123')` — useful for constants and props. */
export function href<T extends AppHref>(value: T): T {
  return value
}

/** Object-form href for a pattern, with its params checked:
 *  `hrefFor('/post/[id]', { id })`. */
export function hrefFor<P extends RoutePattern>(pathname: P, params: RouteParamsMap[P]): AppHref {
  return { pathname, params } as AppHref
}
