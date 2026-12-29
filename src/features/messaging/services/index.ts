/* HTTP driver for this feature's gateways — the real implementation behind
   the contracts declared in ../types. Registered by src/composition. */
import type { Gateways } from '@/shared/api/registry'
import { chat } from './chat.js'
import { chatPlus } from './chatPlus'

/* The JS adapters (msgFrom, convoFrom, …) are null-tolerant (`if (!dto) return
   null`, `mid(undefined)` → null), so their inferred results read `X | null`
   and `id: string | null`. A 2xx response always carries a body and an id, so
   the contract promises the non-null view shape; these types state that
   assumption in ONE place instead of at hundreds of call sites. Everything
   else (parameters, field names, nesting) is still checked by `satisfies`. */
type Present<P> =
  P extends readonly (infer E)[] ? Present<E>[]
    : P extends object
      ? { [K in keyof P]: K extends 'id' ? NonNullable<Present<P[K]>> : Present<P[K]> }
      : P
type BodiesPresent<T> =
  T extends (...a: infer A) => infer R
    ? (...a: A) => R extends Promise<infer P> ? Promise<Present<NonNullable<P>>> : R
    : T extends object ? { [K in keyof T]: BodiesPresent<T[K]> } : T

export const httpGateways = {
  chat: chat as BodiesPresent<typeof chat>,
  chatPlus,
} satisfies Pick<Gateways, 'chat' | 'chatPlus'>
