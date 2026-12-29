/* Tiny in-process bus: any screen reports a MOMENT ("I just sent my first message") and the one PushPromptHost decides
   whether to ask (permissionPrompt.ts). Screens never know about permissions, cooldowns or sheets. */
import type { Moment } from './permissionPrompt.ts'

type Listener = (m: Moment) => void
const listeners = new Set<Listener>()

export function requestPushPrompt(moment: Moment): void { for (const l of [...listeners]) l(moment) }
export function onPushPrompt(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l) } }
