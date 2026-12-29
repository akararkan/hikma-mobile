/* Single-flight token refresh (brief §4.4, gate check 4), for a SYNCHRONOUS token store.

   What it guarantees:
     · one refresh call is in flight at a time; every caller that needs one shares it;
     · a "stale 401" — a request that was signed with a token that has ALREADY been replaced — does not
       start another refresh, it is simply replayed with the current token;
     · REJECTED (the server says the refresh token is no longer valid) and UNREACHABLE (offline, timeout,
       5xx, a captive portal's HTML) are different outcomes: only the first one ends the session;
     · invalidate() on logout or account switch makes a refresh that is still on its way DISCARD its
       result, so a late response can not write a token for someone who just signed out;
     · a refresh that comes back to find a NEWER token pair in the store (password change, sign-in)
       steps aside: it neither overwrites the newer pair nor reports the old token's refusal.

   Rotation is mandatory on this server and a replayed refresh token is treated as theft (every session is
   revoked), which is why "exactly one in flight" is a security property here and not an optimisation. */

export interface TokenPairIn {
  accessToken: string
  /** Absent when the server rotated only the access token (cookie clients). */
  refreshToken?: string | null
}

/** What the transport tells the refresher. It must not throw; if it does, the refresher reads that as unreachable. */
export type RefreshOutcome =
  | { ok: true; tokens: TokenPairIn; data?: unknown }
  | { ok: false; reason: 'rejected' | 'unreachable'; code: string | null }

/** What a caller of refresh() gets. */
export type RefreshResult =
  | { ok: true; data: unknown; stale: boolean }
  | { ok: false; reason: 'rejected' | 'unreachable' | 'superseded'; code: string | null }

export interface RefresherDeps {
  /** The access token in the store right now; '' when signed out. */
  getAccessToken(): string
  callRefresh(): Promise<RefreshOutcome>
  /** Store the rotated pair. Called only for a refresh that was not invalidated meanwhile. */
  adopt(tokens: TokenPairIn): void
}

export interface Refresher {
  /**
   * @param usedAccessToken the token the failed request carried. Pass it from the 401 path so a stale 401 is
   *        recognised; leave it out for a proactive (timer) refresh.
   */
  refresh(usedAccessToken?: string | null): Promise<RefreshResult>
  /** Logout or account switch: whatever is in flight must not be adopted. */
  invalidate(): void
  isRefreshing(): boolean
}

export function createRefresher(d: RefresherDeps): Refresher {
  let inFlight: Promise<RefreshResult> | null = null
  let generation = 0

  const run = async (gen: number): Promise<RefreshResult> => {
    const startedWith = d.getAccessToken()
    let outcome: RefreshOutcome
    try {
      outcome = await d.callRefresh()
    } catch {
      outcome = { ok: false, reason: 'unreachable', code: null }
    }
    if (gen !== generation) return { ok: false, reason: 'superseded', code: null }
    /* A new pair was written while we were away — a password change hands one back and revokes the token we
       just sent, a sign-in does the same. Whatever the server said about the OLD token no longer matters:
       do not adopt over the newer pair, and above all do not sign the user out because the old one was refused. */
    const now = d.getAccessToken()
    if (now !== '' && now !== startedWith) return { ok: true, data: null, stale: true }
    if (outcome.ok) {
      d.adopt(outcome.tokens)
      return { ok: true, data: outcome.data ?? null, stale: false }
    }
    return { ok: false, reason: outcome.reason, code: outcome.code }
  }

  return {
    refresh(usedAccessToken) {
      if (inFlight) return inFlight
      if (usedAccessToken !== undefined && usedAccessToken !== null && usedAccessToken !== '') {
        const current = d.getAccessToken()
        /* Someone already rotated: the caller's 401 is about a token that no longer matters. */
        if (current !== '' && current !== usedAccessToken) return Promise.resolve({ ok: true, data: null, stale: true })
      }
      const mine: Promise<RefreshResult> = run(generation).finally(() => {
        if (inFlight === mine) inFlight = null
      })
      inFlight = mine
      return mine
    },
    invalidate() {
      generation += 1
      inFlight = null // a sign-in that follows must start its own refresh, not join the discarded one
    },
    isRefreshing: () => inFlight !== null,
  }
}

const asString = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/**
 * The refresh endpoint's answer → an outcome. Deliberately conservative about ending a session:
 * only a 401 or 403, or a body that carries one of the server's own AUTH_REFRESH_TOKEN_* codes, is REJECTED.
 * Everything else that is not a usable token pair — 5xx, 408, 429, a proxy's bare 404, a captive portal that
 * answers 200 with HTML — is UNREACHABLE, and the user stays signed in.
 */
export function classifyRefreshResponse(status: number, body: unknown): RefreshOutcome {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  if (status >= 200 && status < 300) {
    const accessToken = asString(b.accessToken)
    if (!accessToken) return { ok: false, reason: 'unreachable', code: null }
    return { ok: true, tokens: { accessToken, refreshToken: asString(b.refreshToken) }, data: body }
  }
  const code = asString(b.errorCode) ?? asString(b.error) ?? asString(b.code)
  if (status === 401 || status === 403) return { ok: false, reason: 'rejected', code }
  if (code !== null && /^AUTH_REFRESH_TOKEN_/.test(code)) return { ok: false, reason: 'rejected', code }
  return { ok: false, reason: 'unreachable', code }
}
