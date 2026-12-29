/* =========================================================
   Typed OpenAPI client (openapi-fetch) over HTTPS.

   openapi-fetch supplies the types (paths → params, body,
   response). It does NOT get its own transport: every call is
   bridged into `request()` in http.js, so the typed client
   inherits — rather than re-implements — the single refresh
   flow, the 403 step-up replay, the big-int-safe JSON parser,
   deadlines and the mapped `ApiError` envelope.

       const { data } = await typed.GET('/api/v1/users/{id}', {
         params: { path: { id } },
       })

   Failures THROW an `ApiError` (same as `api.*`), so `data` is
   always the success body and `errorText(e)` / `codeOf(e)` keep
   working. Generate the types with `npm run api:types`.
   ========================================================= */
import createClient from 'openapi-fetch'
import { API_BASE } from '@/shared/api/config.js'
import { request, parseJson } from '@/shared/api/http.js'
import type { paths } from '@/shared/api/schema'

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

async function bridge(input: Request): Promise<Response> {
  const method = input.method.toUpperCase()
  if (!METHODS.has(method)) throw new Error(`typed client: unsupported method ${method}`)

  const url = new URL(input.url)
  const path = url.pathname + url.search
  const text = method === 'GET' || method === 'DELETE' ? '' : await input.text()
  const body = text ? parseJson(text) : undefined

  const data = await request(method, path, { body, signal: input.signal })
  return data == null
    ? new Response(null, { status: 204 })
    : new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
}

export const typed = createClient<paths>({ baseUrl: API_BASE || 'http://localhost', fetch: bridge })
