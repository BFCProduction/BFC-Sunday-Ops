// Marks Sunday Ops issues resolved when their Monday.com item is set to Done.
//
// Called every 15 minutes by pg_cron (x-cron-secret header) and by the Issue
// Log screen when it opens (x-session-token header). It only reads Monday;
// the decision logic lives in push-monday-issue/logic.ts (planDoneSync).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { verifyAppSession } from '../_shared/app-auth.ts'
import { planDoneSync, type DoneSyncRow } from '../push-monday-issue/logic.ts'

const ALLOWED_ORIGINS = [
  'https://bfcproduction.github.io',
  'http://localhost:5173',
]

const BATCH_SIZE = 100

function getCorsHeaders(request: Request) {
  const origin = request.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token, x-cron-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

function jsonResponse(corsHeaders: Record<string, string>, status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function isAuthorized(supabase: SupabaseClient, request: Request) {
  // pg_cron sends the Vault secret `monday_sync_cron_secret`; the database checks it.
  const providedSecret = request.headers.get('x-cron-secret')
  if (providedSecret) {
    const { data, error } = await supabase.rpc('check_monday_sync_cron_secret', { provided: providedSecret })
    if (error) console.error('Cron secret check failed:', error.message)
    return data === true
  }
  const user = await verifyAppSession(supabase, request.headers.get('x-session-token'))
  return Boolean(user)
}

interface MondayItem {
  id: string
  column_values: Array<{ id: string, text: string | null }>
}

async function fetchMondayItems(ids: string[], statusColumnId: string): Promise<MondayItem[]> {
  const token = Deno.env.get('MONDAY_API_TOKEN')
  if (!token) throw new Error('Missing MONDAY_API_TOKEN secret')

  const response = await fetch('https://api.monday.com/v2', {
    method: 'POST',
    headers: { 'Authorization': token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query DoneStatus($ids: [ID!], $columns: [String!]) {
        items(ids: $ids, limit: ${BATCH_SIZE}) { id column_values(ids: $columns) { id text } }
      }`,
      variables: { ids, columns: [statusColumnId] },
    }),
  })
  if (!response.ok) throw new Error(`Monday API request failed with status ${response.status}`)
  const payload = await response.json() as { data?: { items: MondayItem[] }, errors?: Array<{ message?: string }> }
  if (payload.errors?.length) {
    throw new Error(payload.errors.map(error => error.message).filter(Boolean).join('; ') || 'Monday API error')
  }
  return payload.data?.items ?? []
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

    if (!(await isAuthorized(supabase, request))) {
      return jsonResponse(corsHeaders, 401, { error: 'Unauthorized' })
    }

    const statusColumnId = Deno.env.get('MONDAY_DONE_STATUS_COLUMN_ID') || 'status'
    const doneLabel = (Deno.env.get('MONDAY_DONE_LABEL') || 'Done').trim().toLowerCase()

    // Open issues, plus ones already marked Done (to notice an item moving off Done).
    const { data, error } = await supabase
      .from('issues')
      .select('id, monday_item_id, resolved_at, monday_done_at')
      .not('monday_item_id', 'is', null)
      .or('resolved_at.is.null,monday_done_at.not.is.null')
    if (error) throw error
    const rows = (data ?? []) as DoneSyncRow[]

    const itemIds = [...new Set(rows.map(row => row.monday_item_id))]
    const doneIds = new Set<string>()
    const seenIds = new Set<string>()
    for (let i = 0; i < itemIds.length; i += BATCH_SIZE) {
      const items = await fetchMondayItems(itemIds.slice(i, i + BATCH_SIZE), statusColumnId)
      for (const item of items) {
        seenIds.add(String(item.id))
        const status = item.column_values.find(value => value.id === statusColumnId)?.text
        if (status?.trim().toLowerCase() === doneLabel) doneIds.add(String(item.id))
      }
    }

    const changes = planDoneSync(rows, doneIds, seenIds, new Date().toISOString())
    let resolved = 0
    for (const change of changes) {
      const { id, ...values } = change
      const { error: updateError } = await supabase.from('issues').update(values).eq('id', id)
      if (updateError) throw updateError
      if (values.resolved_at) resolved += 1
    }

    return jsonResponse(corsHeaders, 200, {
      checked: rows.length,
      resolved,
      changed: changes.length,
    })
  } catch (error) {
    console.error('Monday status sync failed:', error)
    return jsonResponse(corsHeaders, 502, { error: 'Monday.com status sync failed.' })
  }
})
