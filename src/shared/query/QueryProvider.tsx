import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient, startQueryWatch } from './client'
import { persistQueries } from './persist'
import { makeBuster } from './persistEnvelope'
import { CLIENT_BUILD, CLIENT_VERSION } from '@/shared/lib/version'

/* Query roots whose last-known data is kept on disk (see ./persist.ts): the
   user's own settings. Feeds, chat, tags and anything else that goes stale
   fast or is large stay in memory only. (The topic / madhhab vocabularies that
   were persisted here were removed on 2026-12-26.) */
const PERSIST_ROOTS = ['settings'] as const
const BUSTER = makeBuster(CLIENT_VERSION, CLIENT_BUILD)

export function QueryProvider({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    const stopWatch = startQueryWatch()
    const stopPersist = persistQueries(queryClient, { persistRoots: PERSIST_ROOTS, buster: BUSTER })
    return () => { stopPersist(); stopWatch() }
  }, [])
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
