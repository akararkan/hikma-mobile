/* =========================================================
   The last of the three copies.

   This one was the correct implementation — a wall clock, not
   a boolean keyed on `error` going falsy — so src/shared/hooks/
   useTransientRetry.ts is a verbatim lift of it, widened with
   the note about identity guards (a mistake an earlier
   copy made). Re-exported rather than deleted so the barrel at
   ./index.ts and every `from '@/features/search/components'` import
   site keep working unchanged.
   ========================================================= */
export { useTransientRetry } from '@/shared/hooks/useTransientRetry'
