import { assertEquals } from 'jsr:@std/assert@1'
import { createSessionFetch, isRestRequest, SESSION_HEADER } from '../src/lib/sessionFetch.ts'

const BASE = 'https://example.supabase.co'

function recorder() {
  const calls: Array<{ url: string; headers: Headers }> = []
  const fake: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    calls.push({ url, headers: new Headers(init?.headers) })
    return Promise.resolve(new Response('[]'))
  }
  return { calls, fake }
}

Deno.test('REST requests carry the session token and keep existing headers', async () => {
  const { calls, fake } = recorder()
  const f = createSessionFetch(() => 'tok123', fake)
  await f(`${BASE}/rest/v1/service_records?id=eq.1`, { method: 'PATCH', headers: { apikey: 'anon', Prefer: 'return=minimal' } })
  assertEquals(calls[0].headers.get(SESSION_HEADER), 'tok123')
  assertEquals(calls[0].headers.get('apikey'), 'anon')
  assertEquals(calls[0].headers.get('prefer'), 'return=minimal')
})

Deno.test('Headers objects are preserved', async () => {
  const { calls, fake } = recorder()
  const f = createSessionFetch(() => 'tok', fake)
  await f(new URL(`${BASE}/rest/v1/rpc/reorder_input_list_rows`), { headers: new Headers({ apikey: 'anon' }) })
  assertEquals(calls[0].headers.get('apikey'), 'anon')
  assertEquals(calls[0].headers.get(SESSION_HEADER), 'tok')
})

Deno.test('no token: request passes through untouched', async () => {
  const { calls, fake } = recorder()
  const f = createSessionFetch(() => null, fake)
  await f(`${BASE}/rest/v1/events`, { headers: { apikey: 'anon' } })
  assertEquals(calls[0].headers.get(SESSION_HEADER), null)
})

Deno.test('storage and edge function requests are not given the header', async () => {
  const { calls, fake } = recorder()
  const f = createSessionFetch(() => 'tok', fake)
  await f(`${BASE}/storage/v1/object/issue-photos/a.jpg`, { method: 'POST' })
  await f(`${BASE}/functions/v1/module-content`, { method: 'POST' })
  assertEquals(calls.map(c => c.headers.get(SESSION_HEADER)), [null, null])
})

Deno.test('isRestRequest', () => {
  assertEquals(isRestRequest(`${BASE}/rest/v1/x`), true)
  assertEquals(isRestRequest(`${BASE}/realtime/v1/websocket`), false)
})
