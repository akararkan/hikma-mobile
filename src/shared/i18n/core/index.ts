/* The i18n core: registry, digits, bidirectional text, search folding, citation references, catalog lint.
   Pure TypeScript with erasable types only — it runs unchanged under Node (tests), Metro (the app) and, as a
   generated copy, in the web client. Keep it free of React, React Native, Intl and any other import. */
export * from './locales.ts'
export * from './digits.ts'
export * from './bidi.ts'
export * from './searchFold.ts'
export * from './citationRef.ts'
export * from './catalogLint.ts'
