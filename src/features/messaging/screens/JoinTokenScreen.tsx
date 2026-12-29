/* =========================================================
   Group invite short link.

   Web invite links are https://…/join/{token}; this route mirrors that
   path and forwards to the real redeem screen, chat/join/[token].
   ========================================================= */
import { Redirect, useLocalSearchParams } from 'expo-router'

export default function JoinLinkScreen() {
  const { token } = useLocalSearchParams<{ token: string }>()
  return <Redirect href={{ pathname: '/chat/join/[token]', params: { token: String(token || '') } }} />
}
