/* Auth — public API. Types, use cases, query keys and hooks only: screens and
   components are reached through the router, never imported from here (that
   would put an import cycle between the app shell and the feature). */
export * from './types'
export * from './services/useCases'
export * from './hooks/queries'

/* Pure helpers and constants that other features consume (re-exported so they
   never import this feature's HTTP driver directly). */
export { auth } from './services/auth.js'
