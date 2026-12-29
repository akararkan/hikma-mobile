/* The app's own http layer as the signup Transport: base URL, language header, request id, deadline, JSON. */
import { http } from '@/shared/api/http.js'
import { createSignupApi, type Method, type Transport } from './signupApi.ts'

/** DEV ONLY. The backend (with app.signup.dev-echo-code on, dev profiles only) answers POST /signup/phone with an
 *  `X-Dev-Code` header so a phone can be tested without an SMS provider. It is kept here, in memory, for the code
 *  screen to offer; it is read only when __DEV__ is true, never logged, and never exists in a release build. */
let devCode: string | null = null
export function takeDevCode(): string | null {
  if (!__DEV__) return null
  const c = devCode
  devCode = null
  return c
}

export const httpTransport: Transport = {
  call(method: Method, path: string, body?: unknown) {
    switch (method) {
      case 'GET': return http.get(path)
      case 'POST':
        return __DEV__ && path.endsWith('/signup/phone')
          ? http.post(path, body, { onHeaders: (h: Headers) => { devCode = h.get('X-Dev-Code') || null } })
          : http.post(path, body)
      case 'PUT': return http.put(path, body)
      case 'DELETE': return http.del(path)
    }
  },
}

/** The one client the screens use. */
export const signupApi = createSignupApi(httpTransport)
