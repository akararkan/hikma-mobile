// insets: ok — an empty placeholder while the router redirects; it draws nothing under the system bars
/* /create — the hub as a page, for the deep link (`<scheme>://create`). Opens the hub sheet over the previous screen. */
import React from 'react'
import { useRouter } from 'expo-router'
import { Screen } from '@/shared/ui'
import { hubStore } from '../services/hubStore'

export default function CreateIndexScreen() {
  const router = useRouter()
  React.useEffect(() => {
    if (router.canGoBack()) router.back(); else router.replace('/' as never)
    const id = setTimeout(() => hubStore.open(), 120)
    return () => clearTimeout(id)
  }, [router])
  return <Screen />
}
