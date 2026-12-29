/* =========================================================
   API barrel — single import surface for the whole app.
     import { api } from '@/shared/api'
   ========================================================= */
export { API_BASE, assetUrl, session } from '@/shared/api/config.js'
export { http, ApiError, setStepUpPrompt } from '@/shared/api/http.js'
/* Error taxonomy (frontend-error-handling.md): branch on codes via these
   predicates, display via errorText, count down via cooldownSecondsFrom —
   never string-match `message` and never hardcode copy the backend sends. */
export {
  codeOf, detailsOf, isNotFound, isDuplicate, duplicateField, isConflict,
  isRateLimited, isStepUp, isTransient, isNetworkError, isClientBug,
  isUnhydratedParam, needsLargeAudienceConfirm, cooldownSecondsFrom,
  fieldErrorMap, traceRef, errorText, logApiError,
} from '@/shared/api/errors.js'
export { openStream } from '@/shared/realtime'
export { applyPostDelta, applyResearchDelta } from '@/shared/realtime/realtime.js'
/* Snowflake comparators + tmp-id helpers — ids are STRINGS (never Number
   them); screens doing unread dividers / gap sync order with these instead of
   numeric compares. Exported here so components never deep-import a module. */
export { mid, cmpId, gteId, gtId, maxId, newTmpId, isTmpId } from '@/shared/api/ids.js'
export * as adapters from '@/shared/api/adapters.js'

/* The gateway table. `api` is the registry the composition root fills
   (src/composition): features depend on the typed contracts declared in
   their own `types/`, never on the HTTP implementations. Dependency
   direction is features → shared, so this barrel imports no feature. */
export { gateways as api, registerGateways, withGateways } from '@/shared/api/registry'
export type { Gateways } from '@/shared/api/registry'
