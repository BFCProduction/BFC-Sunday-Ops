// deno-lint-ignore-file no-import-prefix
// Admin-only writes to app_config. The browser has no write access to that
// table, so Settings saves through here. Only keys listed in EDITABLE_KEYS
// can be changed.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { verifyMinimumAccess } from '../_shared/app-auth.ts'

const ALLOWED_ORIGINS = [
  'https://bfcproduction.github.io',
  'http://localhost:5173',
]

export function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

const EDITABLE_KEYS: Record<string, (value: string) => boolean> = {
  church_timezone: isValidTimeZone,
}

function getCorsHeaders(request: Request) {
  const origin = request.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

function jsonResponse(corsHeaders: Record<string, string>, status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async request => {
  const corsHeaders = getCorsHeaders(request)
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse(corsHeaders, 405, { error: 'Method not allowed' })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_KEY')
    if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Supabase function secrets')
    const supabase = createClient(supabaseUrl, serviceRoleKey)

    const admin = await verifyMinimumAccess(supabase, request.headers.get('x-session-token'), 'admin')
    if (!admin) return jsonResponse(corsHeaders, 401, { error: 'Only admins can change app settings.' })

    const body = await request.json().catch(() => ({}))
    const key = typeof body?.key === 'string' ? body.key : ''
    const value = typeof body?.value === 'string' ? body.value.trim() : ''
    const validate = EDITABLE_KEYS[key]
    if (!validate) return jsonResponse(corsHeaders, 400, { error: 'That setting cannot be changed here.' })
    if (!value || !validate(value)) return jsonResponse(corsHeaders, 400, { error: `"${value}" is not a valid value.` })

    const { error } = await supabase
      .from('app_config')
      .upsert({ key, value, updated_at: new Date().toISOString() })
    if (error) throw error

    return jsonResponse(corsHeaders, 200, { key, value })
  } catch (error) {
    console.error('app-config-admin failed:', error)
    return jsonResponse(corsHeaders, 500, { error: 'The setting could not be saved.' })
  }
})
