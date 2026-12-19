// ─────────────────────────────────────────────────────────────────────────────
// sessionFetch.ts — send the Sunday Ops sign-in with every database request
//
// The browser talks to Supabase with the public anon key, so on its own the
// database can't tell a signed-in crew member from anyone else. Migration 072
// makes table writes check the `x-session-token` header against user_sessions.
// This wraps fetch so every PostgREST call (/rest/v1/...) carries the token.
//
// Only /rest/v1/ requests get the header: edge functions already receive the
// token explicitly, and their CORS allow-lists don't include this header.
// ─────────────────────────────────────────────────────────────────────────────

export const SESSION_HEADER = 'x-session-token'

export function isRestRequest(url: string): boolean {
  try {
    return new URL(url).pathname.includes('/rest/v1/')
  } catch {
    return url.includes('/rest/v1/')
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

export function createSessionFetch(
  getToken: () => string | null | undefined,
  baseFetch: typeof fetch = (...args) => fetch(...args),
): typeof fetch {
  return (input, init) => {
    const token = getToken()
    if (!token || !isRestRequest(requestUrl(input))) return baseFetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set(SESSION_HEADER, token)
    return baseFetch(input, { ...init, headers })
  }
}
