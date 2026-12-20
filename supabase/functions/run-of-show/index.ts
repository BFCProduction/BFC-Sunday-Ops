// deno-lint-ignore-file no-import-prefix
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { hasAccessLevel, verifyAppSession, type AppSessionUser } from '../_shared/app-auth.ts'
import { getValidPcoToken, PcoReauthRequiredError, type PcoSessionTokens } from '../_shared/pco-token.ts'
import {
  canCue, cleanBpm, cleanCategory, effectiveNoteCategory, cleanKeys, cleanPositions, cleanWidths, noteChangedSince, noteIdsByCategory, computeStartTimes, detectChanges, editableColumnIds, matchReturningItems, notesByCategory,
  type PcoItemInput, type PlanTimeInput,
} from './logic.ts'

// ─────────────────────────────────────────────────────────────────────────────
// run-of-show edge function: the Rundown-style Run of Service.
//
// POST with x-session-token and { action, ... }:
//   load          { event_id, mark_seen? }  refresh the saved PCO copy, return everything
//   cells         { event_id }  cells + live item (the page polls this)
//   set_live      { event_id, pco_item_id | null }  make an item the live one
//                 (Start / Next / Back / End; admins and anyone on the plan)
//   save_cell     { event_id, pco_item_id, column_id, value, expected? }
//                 (a column linked to a PCO note category saves to PCO with the
//                 person's own PCO login; expected = the text they started from)
//   save_note     { event_id, pco_item_id, category, value, expected }
//                 a PCO note category with no matching role column (admins, or
//                 anyone who can edit a column linked to that category)
//   save_prefs    { column_order, hidden, widths? }  this person's own view
//   columns       {}                              all columns (admin setup)
//   save_column   { id?, name, pco_positions, sort_order?, pco_note_category? }   admin
//   archive_column{ id, archived }                             admin
//
// PCO owns the order: items are copied from the plan on each load and never
// edited here. A cell can be written by admins and by anyone scheduled on
// the plan in one of the column's PCO positions.
// ─────────────────────────────────────────────────────────────────────────────

const ALLOWED_ORIGINS = [
  'https://bfcproduction.github.io',
  'http://localhost:5173',
]

const PCO_API_BASE = 'https://api.planningcenteronline.com/services/v2'
const MAX_CELL_LENGTH = 2000

function corsHeaders(request: Request) {
  const origin = request.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

function json(cors: Record<string, string>, status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function isAdmin(user: AppSessionUser) {
  return user.is_admin || hasAccessLevel(user, 'admin')
}

// ── PCO ──────────────────────────────────────────────────────────────────────

interface PcoResource<A> {
  id: string
  type: string
  attributes: A
  relationships?: Record<string, { data?: { id: string; type: string } | Array<{ id: string; type: string }> | null }>
}

type PcoItem = PcoResource<Omit<PcoItemInput, 'id'>>
type PcoNote = PcoResource<{ category_name: string | null; content: string | null }>
type PcoNoteCategory = PcoResource<{ name: string | null; deleted_at: string | null }>
type PcoTeamMember = PcoResource<{ status: string | null; team_position_name: string | null }>

async function pcoGetAll<T>(url: string, token: string) {
  const data: T[] = []
  const included: PcoResource<Record<string, unknown>>[] = []
  let next: string | null = url
  let guard = 0
  while (next && guard < 10) {
    const response: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}` } })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      const error = new Error(`PCO ${response.status}: ${detail.slice(0, 200)}`) as Error & { status?: number }
      error.status = response.status
      throw error
    }
    const body = await response.json() as { data?: T[]; included?: PcoResource<Record<string, unknown>>[]; links?: { next?: string | null } }
    data.push(...(body.data ?? []))
    included.push(...(body.included ?? []))
    next = body.links?.next ?? null
    guard++
  }
  return { data, included }
}

async function candidateServiceTypes(supabase: SupabaseClient, primary: string) {
  const ids = [primary]
  const { data } = await supabase.from('service_types').select('pco_service_type_id').not('pco_service_type_id', 'is', null)
  for (const row of data ?? []) {
    const id = row.pco_service_type_id as string | null
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/** Copy the plan's items and team into ros_items / ros_event_team. */
async function syncFromPco(supabase: SupabaseClient, sessionToken: string, eventId: string) {
  const { data: session } = await supabase
    .from('user_sessions')
    .select('pco_access_token, pco_refresh_token, pco_token_expires_at')
    .eq('token', sessionToken)
    .maybeSingle()
  if (!session) throw new PcoReauthRequiredError('Sign in again with Planning Center.')
  const pcoToken = await getValidPcoToken(supabase, sessionToken, session as PcoSessionTokens)

  const { data: event, error: eventError } = await supabase
    .from('events')
    .select('id, pco_plan_id, service_types ( pco_service_type_id )')
    .eq('id', eventId)
    .maybeSingle()
  if (eventError) throw new Error(eventError.message)
  if (!event) throw new Error('Event not found')

  const serviceTypeRel = (event as { service_types: unknown }).service_types
  const serviceType = (Array.isArray(serviceTypeRel) ? serviceTypeRel[0] : serviceTypeRel) as { pco_service_type_id: string | null } | null
  const planId = (event as { pco_plan_id: string | null }).pco_plan_id
  if (!planId || !serviceType?.pco_service_type_id) return { linked: false }

  let items: PcoItem[] | null = null
  let included: PcoResource<Record<string, unknown>>[] = []
  let planTimes: PlanTimeInput[] = []
  let team: PcoTeamMember[] | null = null
  let lastError: Error | null = null
  let foundServiceTypeId: string | null = null

  for (const serviceTypeId of await candidateServiceTypes(supabase, serviceType.pco_service_type_id)) {
    const base = `${PCO_API_BASE}/service_types/${serviceTypeId}/plans/${planId}`
    try {
      const [itemRes, timeRes, teamRes] = await Promise.all([
        pcoGetAll<PcoItem>(`${base}/items?per_page=100&order=sequence&include=item_notes,arrangement`, pcoToken),
        pcoGetAll<PcoResource<PlanTimeInput>>(`${base}/plan_times?per_page=25&order=starts_at`, pcoToken),
        pcoGetAll<PcoTeamMember>(`${base}/team_members?per_page=100&filter=not_archived,not_declined,not_deleted`, pcoToken)
          .catch(() => null),
      ])
      items = itemRes.data
      included = itemRes.included
      planTimes = timeRes.data.map(pt => pt.attributes)
      team = teamRes?.data ?? null
      foundServiceTypeId = serviceTypeId
      break
    } catch (error) {
      lastError = error as Error
      if ((error as { status?: number }).status === 404) continue
      throw error
    }
  }
  if (!items) throw lastError ?? new Error('PCO plan not found')

  // The service type's note categories, so same-named role columns link up.
  if (foundServiceTypeId) {
    try {
      const { data: categories } = await pcoGetAll<PcoNoteCategory>(
        `${PCO_API_BASE}/service_types/${foundServiceTypeId}/item_note_categories?per_page=100`, pcoToken)
      const live = categories.filter(c => !c.attributes.deleted_at && c.attributes.name?.trim())
      await supabase.from('ros_note_categories').delete().eq('pco_service_type_id', foundServiceTypeId)
      if (live.length > 0) {
        await supabase.from('ros_note_categories').insert(live.map(c => ({
          pco_service_type_id: foundServiceTypeId, pco_category_id: c.id, name: c.attributes.name!.trim(), synced_at: new Date().toISOString(),
        })))
      }
    } catch (error) {
      console.warn('run-of-show: note categories', (error as Error).message)
    }
  }

  const notesById = new Map<string, PcoNote>()
  const bpmByArrangement = new Map<string, number | null>()
  for (const resource of included) {
    if (resource.type === 'ItemNote') notesById.set(resource.id, resource as unknown as PcoNote)
    if (resource.type === 'Arrangement') bpmByArrangement.set(resource.id, cleanBpm(resource.attributes.bpm))
  }
  const bpmFor = (item: PcoItem) => {
    const ref = item.relationships?.arrangement?.data
    return ref && !Array.isArray(ref) ? bpmByArrangement.get(ref.id) ?? null : null
  }

  const inputs: PcoItemInput[] = items.map(item => ({ ...item.attributes, id: item.id }))
  const starts = computeStartTimes(inputs, planTimes)
  const now = new Date().toISOString()

  const { data: savedRows, error: savedError } = await supabase.from('ros_items')
    .select('pco_item_id, title, length_seconds, description, pco_notes, removed_at, pco_change, pco_changed_at, sequence')
    .eq('event_id', eventId).order('sequence')
  if (savedError) throw new Error(savedError.message)
  const saved = (savedRows ?? []) as Array<{
    pco_item_id: string; title: string; length_seconds: number | null; removed_at: string | null
    description: string | null; pco_notes: Record<string, string>
    pco_change: string | null; pco_changed_at: string | null
  }>
  const savedById = new Map(saved.map(row => [row.pco_item_id, row]))
  const notesFor = (item: PcoItem) => {
    const refs = item.relationships?.item_notes?.data
    return notesByCategory((Array.isArray(refs) ? refs : [])
      .map(ref => notesById.get(ref.id)?.attributes)
      .filter((note): note is PcoNote['attributes'] => Boolean(note)))
  }
  const noteIdsFor = (item: PcoItem) => {
    const refs = item.relationships?.item_notes?.data
    return noteIdsByCategory((Array.isArray(refs) ? refs : [])
      .map(ref => notesById.get(ref.id))
      .filter((note): note is PcoNote => Boolean(note))
      .map(note => ({ id: note.id, category_name: note.attributes.category_name })))
  }
  const fresh = items.map(item => ({
    pco_item_id:    item.id,
    title:          item.attributes.title?.trim() || 'Untitled',
    length_seconds: item.attributes.length ?? null,
    description:    item.attributes.description || null,
    pco_notes:      notesFor(item),
  }))
  const changes = detectChanges(saved, fresh)

  // An item deleted in PCO and added back as a new item: carry its notes over
  // by title (same plan only). Same-id returns keep their notes automatically.
  const addedIds = new Set([...changes].filter(([, label]) => label === 'Added').map(([id]) => id))
  const freshIds = new Set(fresh.map(item => item.pco_item_id))
  const returning = matchReturningItems(
    fresh.filter(item => addedIds.has(item.pco_item_id)),
    saved.filter(row => (row.removed_at || !freshIds.has(row.pco_item_id))),
  )
  for (const pair of returning) changes.set(pair.to, 'Added back · notes restored')

  const rows = items.map((item, index) => {
    return {
      event_id:           eventId,
      pco_item_id:        item.id,
      sequence:           item.attributes.sequence ?? index,
      title:              item.attributes.title?.trim() || 'Untitled',
      item_type:          item.attributes.item_type || 'item',
      length_seconds:     item.attributes.length ?? null,
      description:        item.attributes.description || null,
      service_position:   item.attributes.service_position || null,
      key_name:           item.attributes.key_name || null,
      bpm:                item.attributes.item_type === 'song' ? bpmFor(item) : null,
      computed_starts_at: starts.get(item.id) ?? null,
      pco_notes:          fresh[index].pco_notes,
      pco_note_ids:       noteIdsFor(item),
      pco_service_type_id: foundServiceTypeId,
      removed_at:         null,
      pco_change:         changes.get(item.id) ?? savedById.get(item.id)?.pco_change ?? null,
      pco_changed_at:     changes.has(item.id) ? now : savedById.get(item.id)?.pco_changed_at ?? null,
      synced_at:          now,
    }
  })

  if (rows.length > 0) {
    const { error } = await supabase.from('ros_items').upsert(rows, { onConflict: 'event_id,pco_item_id' })
    if (error) throw new Error(error.message)
  }

  for (const pair of returning) {
    const { error } = await supabase.from('ros_cells').update({ pco_item_id: pair.to })
      .eq('event_id', eventId).eq('pco_item_id', pair.from)
    if (error) console.warn('run-of-show: restoring notes failed', pair, error.message)
  }

  // Items no longer in the plan: keep them (and their cells), mark removed.
  const liveIds = rows.map(row => row.pco_item_id)
  let removeQuery = supabase.from('ros_items')
    .update({ removed_at: now, pco_change: 'Removed from PCO', pco_changed_at: now })
    .eq('event_id', eventId).is('removed_at', null)
  if (liveIds.length > 0) removeQuery = removeQuery.not('pco_item_id', 'in', `(${liveIds.map(id => `"${id}"`).join(',')})`)
  const { error: removeError } = await removeQuery
  if (removeError) throw new Error(removeError.message)

  // Team: replace the saved copy. If PCO wouldn't give us the team this
  // time, keep the last copy rather than locking everyone out.
  if (!team) return { linked: true }
  const teamRows = new Map<string, { event_id: string; pco_person_id: string; position_name: string; synced_at: string }>()
  for (const member of team) {
    const status = (member.attributes.status ?? '').toLowerCase()
    const personRef = member.relationships?.person?.data
    const personId = personRef && !Array.isArray(personRef) ? personRef.id : null
    const position = member.attributes.team_position_name?.trim()
    if (!personId || !position || status === 'd' || status === 'declined') continue
    teamRows.set(`${personId}|${position}`, { event_id: eventId, pco_person_id: personId, position_name: position, synced_at: now })
  }
  const { error: clearError } = await supabase.from('ros_event_team').delete().eq('event_id', eventId)
  if (clearError) throw new Error(clearError.message)
  if (teamRows.size > 0) {
    const { error } = await supabase.from('ros_event_team').insert([...teamRows.values()])
    if (error) throw new Error(error.message)
  }

  return { linked: true }
}

// ── Writing a PCO note (two-way note columns) ────────────────────────────────

interface SavedNoteItem {
  pco_item_id:         string
  pco_notes:           Record<string, string>
  pco_note_ids:        Record<string, string[]>
  pco_service_type_id: string | null
}

async function pcoSend(method: string, url: string, token: string, body?: unknown) {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    const error = new Error(`PCO ${response.status}: ${detail.slice(0, 200)}`) as Error & { status?: number }
    error.status = response.status
    throw error
  }
  return response.status === 204 ? null : await response.json().catch(() => null)
}

/**
 * Save one item's note for a category to Planning Center with the person's
 * own PCO login, after checking nobody changed it in PCO since they started.
 * Updates the saved copy so the next sync doesn't flag our own edit.
 */
async function savePcoNote(
  supabase: SupabaseClient, sessionToken: string, eventId: string,
  item: SavedNoteItem, category: string, value: string, expected: string | null,
): Promise<{ status: number; payload: unknown }> {
  const { data: session } = await supabase.from('user_sessions')
    .select('pco_access_token, pco_refresh_token, pco_token_expires_at').eq('token', sessionToken).maybeSingle()
  if (!session) return { status: 401, payload: { error: 'Sign in again with Planning Center.', code: 'reauth_required' } }

  const { data: event } = await supabase.from('events').select('pco_plan_id').eq('id', eventId).maybeSingle()
  const planId = (event as { pco_plan_id: string | null } | null)?.pco_plan_id
  if (!planId || !item.pco_service_type_id) {
    return { status: 409, payload: { error: 'Refresh the page first so Sunday Ops can find this item in Planning Center.' } }
  }

  try {
    const pcoToken = await getValidPcoToken(supabase, sessionToken, session as PcoSessionTokens)
    const itemUrl = `${PCO_API_BASE}/service_types/${item.pco_service_type_id}/plans/${planId}/items/${item.pco_item_id}`

    // What PCO has right now, not our saved copy (up to 2 minutes old).
    const { data: notes } = await pcoGetAll<PcoNote>(`${itemUrl}/item_notes?per_page=100`, pcoToken)
    const matching = notes.filter(note => (note.attributes.category_name ?? '').trim().toLowerCase() === category.trim().toLowerCase())
    const current = matching.map(note => note.attributes.content?.trim() ?? '').filter(Boolean).join('\n')
    const categoryName = matching[0]?.attributes.category_name?.trim() || category

    const keepCopy = async (text: string, ids: string[]) => {
      const pcoNotes = { ...(item.pco_notes ?? {}) }
      const noteIds = { ...(item.pco_note_ids ?? {}) }
      for (const key of Object.keys(pcoNotes)) if (key.toLowerCase() === category.toLowerCase()) delete pcoNotes[key]
      for (const key of Object.keys(noteIds)) if (key.toLowerCase() === category.toLowerCase()) delete noteIds[key]
      if (text) pcoNotes[categoryName] = text
      if (ids.length) noteIds[categoryName] = ids
      await supabase.from('ros_items').update({ pco_notes: pcoNotes, pco_note_ids: noteIds })
        .eq('event_id', eventId).eq('pco_item_id', item.pco_item_id)
    }

    if (expected !== null && noteChangedSince(expected, current)) {
      await keepCopy(current, matching.map(note => note.id))
      return { status: 409, payload: { error: "Someone changed this note in Planning Center while you were typing, so yours wasn't saved.", code: 'pco_conflict', current } }
    }
    if (matching.length > 1) {
      return { status: 409, payload: { error: `This item has more than one ${categoryName} note in Planning Center. Edit it there.`, code: 'pco_multiple', current } }
    }

    const text = value.replace(/\r\n/g, '\n').trim()
    let ids = matching.map(note => note.id)
    if (matching.length === 1 && !text) {
      await pcoSend('DELETE', `${itemUrl}/item_notes/${matching[0].id}`, pcoToken)
      ids = []
    } else if (matching.length === 1) {
      await pcoSend('PATCH', `${itemUrl}/item_notes/${matching[0].id}`, pcoToken,
        { data: { type: 'ItemNote', id: matching[0].id, attributes: { content: text } } })
    } else if (text) {
      const { data: categories } = await pcoGetAll<PcoNoteCategory>(
        `${PCO_API_BASE}/service_types/${item.pco_service_type_id}/item_note_categories?per_page=100`, pcoToken)
      const found = categories.find(c => !c.attributes.deleted_at && (c.attributes.name ?? '').trim().toLowerCase() === category.trim().toLowerCase())
      if (!found) {
        return { status: 409, payload: { error: `Planning Center has no "${category}" note category for this service type.` } }
      }
      const created = await pcoSend('POST', `${itemUrl}/item_notes`, pcoToken,
        { data: { type: 'ItemNote', attributes: { content: text, item_note_category_id: found.id } } }) as { data?: { id?: string } } | null
      ids = created?.data?.id ? [created.data.id] : []
    }

    await keepCopy(text, ids)
    return { status: 200, payload: { cell: null, note: { category: categoryName, value: text } } }
  } catch (error) {
    if (error instanceof PcoReauthRequiredError) {
      return { status: 401, payload: { error: 'Your Planning Center sign-in expired. Sign in again to save.', code: 'reauth_required' } }
    }
    const status = (error as { status?: number }).status
    if (status === 401 || status === 403) {
      return { status: 403, payload: { error: "Planning Center didn't let your account edit this plan, so it wasn't saved. Ask a PCO admin for edit access, or edit it in PCO.", code: 'pco_forbidden' } }
    }
    throw error
  }
}

/** PCO note category names for the event's service type (from the last sync). */
async function eventNoteCategories(supabase: SupabaseClient, eventId: string) {
  const { data: row } = await supabase.from('ros_items').select('pco_service_type_id')
    .eq('event_id', eventId).not('pco_service_type_id', 'is', null).limit(1).maybeSingle()
  const serviceTypeId = (row as { pco_service_type_id: string | null } | null)?.pco_service_type_id
  if (!serviceTypeId) return []
  const { data } = await supabase.from('ros_note_categories').select('name').eq('pco_service_type_id', serviceTypeId)
  return (data ?? []).map(r => r.name as string)
}

// ── Reads ────────────────────────────────────────────────────────────────────

async function activeColumns(supabase: SupabaseClient, includeArchived = false) {
  let query = supabase.from('ros_columns').select('id, name, sort_order, pco_positions, pco_note_category, archived_at')
    .order('sort_order').order('name')
  if (!includeArchived) query = query.is('archived_at', null)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data ?? []) as Array<{
    id: string; name: string; sort_order: number; pco_positions: string[]; pco_note_category: string | null; archived_at: string | null
  }>
}

async function myPositions(supabase: SupabaseClient, eventId: string, user: AppSessionUser) {
  if (!user.pco_id) return []
  const { data, error } = await supabase.from('ros_event_team').select('position_name')
    .eq('event_id', eventId).eq('pco_person_id', String(user.pco_id))
  if (error) throw new Error(error.message)
  return (data ?? []).map(row => row.position_name as string)
}

async function eventCells(supabase: SupabaseClient, eventId: string) {
  const { data, error } = await supabase.from('ros_cells')
    .select('pco_item_id, column_id, value, updated_at, users:updated_by ( name )')
    .eq('event_id', eventId)
  if (error) throw new Error(error.message)
  return (data ?? []).map(row => {
    const rel = (row as { users: unknown }).users
    const editor = (Array.isArray(rel) ? rel[0] : rel) as { name: string | null } | null
    return {
      pco_item_id: row.pco_item_id as string,
      column_id:   row.column_id as string,
      value:       row.value as string,
      updated_at:  row.updated_at as string,
      updated_by:  editor?.name ?? null,
    }
  })
}

// The live item, set by hand (Start / Next / Back / End). server_now lets
// every device line its countdown up with the same clock.
async function eventLive(supabase: SupabaseClient, eventId: string) {
  const { data, error } = await supabase.from('ros_event_live')
    .select('current_item_id, started_at, users:updated_by ( name )')
    .eq('event_id', eventId).maybeSingle()
  if (error) throw new Error(error.message)
  const rel = (data as { users?: unknown } | null)?.users
  const editor = (Array.isArray(rel) ? rel[0] : rel) as { name: string | null } | null | undefined
  return {
    item_id:    (data?.current_item_id as string | null | undefined) ?? null,
    started_at: (data?.started_at as string | null | undefined) ?? null,
    updated_by: editor?.name ?? null,
    server_now: new Date().toISOString(),
  }
}

// ── Handler ──────────────────────────────────────────────────────────────────

Deno.serve(async request => {
  const cors = corsHeaders(request)
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return json(cors, 405, { error: 'Method not allowed' })

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const sessionToken = request.headers.get('x-session-token')
  const user = await verifyAppSession(supabase, sessionToken)
  if (!user || !sessionToken) return json(cors, 401, { error: 'Sign in to use the Run of Service.' })

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return json(cors, 400, { error: 'Invalid JSON body' })
  }
  const action = typeof body.action === 'string' ? body.action : ''
  const admin = isAdmin(user)

  try {
    if (action === 'load' || action === 'cells') {
      const eventId = body.event_id
      if (!isUuid(eventId)) return json(cors, 400, { error: 'event_id is required' })

      if (action === 'cells') {
        const [cells, live] = await Promise.all([eventCells(supabase, eventId), eventLive(supabase, eventId)])
        return json(cors, 200, { cells, live })
      }

      let syncError: string | null = null
      let reauth = false
      let linked = true
      try {
        linked = (await syncFromPco(supabase, sessionToken, eventId)).linked
      } catch (error) {
        reauth = error instanceof PcoReauthRequiredError
        syncError = error instanceof Error ? error.message : 'Planning Center sync failed'
      }

      // When this person last opened the rundown, so the page can flag what
      // changed in PCO since then. Background re-checks pass mark_seen=false.
      const { data: view } = await supabase.from('ros_event_views').select('seen_at')
        .eq('user_id', user.id).eq('event_id', eventId).maybeSingle()
      if (body.mark_seen !== false) {
        await supabase.from('ros_event_views').upsert(
          { user_id: user.id, event_id: eventId, seen_at: new Date().toISOString() },
          { onConflict: 'user_id,event_id' },
        )
      }

      const [itemsRes, columns, positions, cells, prefsRes, noteCategories, live] = await Promise.all([
        supabase.from('ros_items')
          .select('pco_item_id, sequence, title, item_type, length_seconds, description, service_position, key_name, bpm, computed_starts_at, pco_notes, removed_at, pco_change, pco_changed_at, synced_at')
          .eq('event_id', eventId).order('sequence'),
        activeColumns(supabase),
        myPositions(supabase, eventId, user),
        eventCells(supabase, eventId),
        supabase.from('ros_user_prefs').select('column_order, hidden, widths').eq('user_id', user.id).maybeSingle(),
        eventNoteCategories(supabase, eventId),
        eventLive(supabase, eventId),
      ])
      if (itemsRes.error) throw new Error(itemsRes.error.message)

      const editable = new Set(editableColumnIds(columns, positions, admin))
      return json(cors, 200, {
        linked,
        sync_error: syncError,
        reauth_required: reauth,
        is_admin: admin,
        last_seen_at: (view?.seen_at as string | undefined) ?? null,
        my_positions: positions,
        items: itemsRes.data ?? [],
        columns: columns.map(column => ({
          id: column.id,
          name: column.name,
          pco_positions: column.pco_positions,
          pco_note_category: effectiveNoteCategory(column, noteCategories),
          can_edit: editable.has(column.id),
        })),
        // PCO note columns with no matching role column: admins edit them.
        can_edit_pco_notes: admin,
        cells,
        live,
        // Start / Next / Back / End: admins and anyone scheduled on this plan.
        can_cue: canCue(admin, positions),
        prefs: prefsRes.data ?? { column_order: [], hidden: [], widths: {} },
      })
    }

    if (action === 'set_live') {
      const eventId = body.event_id
      const itemId = body.pco_item_id
      if (!isUuid(eventId)) return json(cors, 400, { error: 'event_id is required' })
      if (itemId !== null && (typeof itemId !== 'string' || !itemId)) {
        return json(cors, 400, { error: 'pco_item_id must be an item id, or null to end' })
      }
      const positions = await myPositions(supabase, eventId, user)
      if (!canCue(admin, positions)) {
        return json(cors, 403, { error: 'Only people scheduled on this plan (or admins) can run the timer.' })
      }
      if (itemId !== null) {
        const { data: item } = await supabase.from('ros_items').select('pco_item_id, item_type, removed_at')
          .eq('event_id', eventId).eq('pco_item_id', itemId).maybeSingle()
        if (!item || item.removed_at || item.item_type === 'header') {
          return json(cors, 404, { error: 'That item is no longer in the plan.' })
        }
      }
      const now = new Date().toISOString()
      const { error } = await supabase.from('ros_event_live').upsert({
        event_id: eventId,
        current_item_id: itemId,
        started_at: itemId === null ? null : now,
        updated_by: user.id,
        updated_at: now,
      }, { onConflict: 'event_id' })
      if (error) throw new Error(error.message)
      return json(cors, 200, { live: await eventLive(supabase, eventId) })
    }

    if (action === 'save_cell') {
      const { event_id: eventId, pco_item_id: itemId, column_id: columnId } = body
      const value = typeof body.value === 'string' ? body.value.replace(/\r\n/g, '\n') : null
      if (!isUuid(eventId) || !isUuid(columnId) || typeof itemId !== 'string' || !itemId || value === null) {
        return json(cors, 400, { error: 'event_id, pco_item_id, column_id and value are required' })
      }
      if (value.length > MAX_CELL_LENGTH) return json(cors, 400, { error: `Keep a cell under ${MAX_CELL_LENGTH} characters.` })

      const columns = await activeColumns(supabase)
      const column = columns.find(c => c.id === columnId)
      if (!column) return json(cors, 404, { error: 'That column no longer exists.' })
      const positions = await myPositions(supabase, eventId, user)
      if (!editableColumnIds([column], positions, admin).length) {
        return json(cors, 403, { error: `Only people scheduled as ${column.name} (or admins) can edit this column.` })
      }

      const { data: item } = await supabase.from('ros_items').select('pco_item_id, removed_at, pco_notes, pco_note_ids, pco_service_type_id')
        .eq('event_id', eventId).eq('pco_item_id', itemId).maybeSingle()
      if (!item) return json(cors, 404, { error: 'That item is not in this run of service.' })

      const linkedCategory = effectiveNoteCategory(column, await eventNoteCategories(supabase, eventId))
      if (linkedCategory) {
        if (item.removed_at) return json(cors, 409, { error: 'This item was removed from Planning Center.' })
        const result = await savePcoNote(supabase, sessionToken, eventId, item as SavedNoteItem, linkedCategory, value,
          typeof body.expected === 'string' ? body.expected : null)
        return json(cors, result.status, result.payload)
      }

      if (value.trim() === '') {
        const { error } = await supabase.from('ros_cells').delete()
          .eq('event_id', eventId).eq('pco_item_id', itemId).eq('column_id', columnId)
        if (error) throw new Error(error.message)
        return json(cors, 200, { cell: null })
      }

      const updatedAt = new Date().toISOString()
      const { error } = await supabase.from('ros_cells').upsert({
        event_id: eventId, pco_item_id: itemId, column_id: columnId,
        value, updated_by: user.id, updated_at: updatedAt,
      }, { onConflict: 'event_id,pco_item_id,column_id' })
      if (error) throw new Error(error.message)
      return json(cors, 200, { cell: { pco_item_id: itemId, column_id: columnId, value, updated_at: updatedAt, updated_by: user.name } })
    }

    if (action === 'save_note') {
      const { event_id: eventId, pco_item_id: itemId } = body
      const category = typeof body.category === 'string' ? body.category.trim() : ''
      const value = typeof body.value === 'string' ? body.value.replace(/\r\n/g, '\n') : null
      if (!isUuid(eventId) || typeof itemId !== 'string' || !itemId || !category || value === null) {
        return json(cors, 400, { error: 'event_id, pco_item_id, category and value are required' })
      }
      if (value.length > MAX_CELL_LENGTH) return json(cors, 400, { error: `Keep a note under ${MAX_CELL_LENGTH} characters.` })
      if (!admin) {
        // Not an admin: only via a role column linked to this category that they can edit.
        const [columns, positions, categories] = await Promise.all([
          activeColumns(supabase), myPositions(supabase, eventId, user), eventNoteCategories(supabase, eventId),
        ])
        const editable = new Set(editableColumnIds(columns, positions, false))
        const allowed = columns.some(c => editable.has(c.id)
          && (effectiveNoteCategory(c, categories) ?? '').toLowerCase() === category.toLowerCase())
        if (!allowed) return json(cors, 403, { error: 'Only admins can edit this Planning Center note here.' })
      }
      const { data: item } = await supabase.from('ros_items').select('pco_item_id, removed_at, pco_notes, pco_note_ids, pco_service_type_id')
        .eq('event_id', eventId).eq('pco_item_id', itemId).maybeSingle()
      if (!item) return json(cors, 404, { error: 'That item is not in this run of service.' })
      if (item.removed_at) return json(cors, 409, { error: 'This item was removed from Planning Center.' })
      const result = await savePcoNote(supabase, sessionToken, eventId, item as SavedNoteItem, category, value,
        typeof body.expected === 'string' ? body.expected : null)
      return json(cors, result.status, result.payload)
    }

    if (action === 'save_prefs') {
      const columnOrder = cleanKeys(body.column_order)
      const hidden = cleanKeys(body.hidden)
      if (!columnOrder || !hidden) return json(cors, 400, { error: 'column_order and hidden must be lists' })
      // widths is optional so an older page that doesn't send it keeps the saved ones.
      const widths = body.widths === undefined ? undefined : cleanWidths(body.widths)
      if (widths === null) return json(cors, 400, { error: 'widths must be an object of column key to pixels' })
      const { data: savedPrefs, error } = await supabase.from('ros_user_prefs').upsert({
        user_id: user.id, column_order: columnOrder, hidden, updated_at: new Date().toISOString(),
        ...(widths ? { widths } : {}),
      }, { onConflict: 'user_id' }).select('column_order, hidden, widths').single()
      if (error) throw new Error(error.message)
      return json(cors, 200, { prefs: savedPrefs })
    }

    if (action === 'columns') {
      if (!admin) return json(cors, 403, { error: 'Admins only' })
      // Positions seen on recent plans, to pick from in the setup screen.
      const { data: team } = await supabase.from('ros_event_team').select('position_name')
        .order('synced_at', { ascending: false }).limit(1000)
      const known = [...new Set((team ?? []).map(row => row.position_name as string))].sort()
      // PCO note categories seen on recent plans, to link a column to.
      const { data: noted } = await supabase.from('ros_items').select('pco_notes')
        .order('synced_at', { ascending: false }).limit(500)
      const { data: synced } = await supabase.from('ros_note_categories').select('name')
      const categories = [...new Set([
        ...(synced ?? []).map(row => row.name as string),
        ...(noted ?? []).flatMap(row => Object.keys((row.pco_notes ?? {}) as Record<string, string>)),
      ])].sort()
      return json(cors, 200, { columns: await activeColumns(supabase, true), known_positions: known, known_note_categories: categories })
    }

    if (action === 'save_column') {
      if (!admin) return json(cors, 403, { error: 'Admins only' })
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const positions = cleanPositions(body.pco_positions)
      if (!name || name.length > 40) return json(cors, 400, { error: 'Give the column a name (40 characters max).' })
      if (!positions) return json(cors, 400, { error: 'pco_positions must be a list' })
      const sortOrder = typeof body.sort_order === 'number' && Number.isInteger(body.sort_order) ? body.sort_order : undefined
      const values: Record<string, unknown> = { name, pco_positions: positions, updated_at: new Date().toISOString() }
      if (sortOrder !== undefined) values.sort_order = sortOrder
      // Only when sent, so reordering doesn't unlink a column.
      const category = cleanCategory(body.pco_note_category)
      if (category !== undefined) values.pco_note_category = category
      if (category) {
        const taken = (await activeColumns(supabase)).find(c =>
          c.id !== body.id && (c.pco_note_category ?? '').toLowerCase() === category.toLowerCase())
        if (taken) return json(cors, 409, { error: `"${taken.name}" is already linked to the PCO ${category} notes.` })
      }

      if (body.id !== undefined && body.id !== null) {
        if (!isUuid(body.id)) return json(cors, 400, { error: 'Invalid column id' })
        const { data, error } = await supabase.from('ros_columns').update(values).eq('id', body.id)
          .select('id, name, sort_order, pco_positions, pco_note_category, archived_at').maybeSingle()
        if (error) throw new Error(error.message)
        if (!data) return json(cors, 404, { error: 'Column not found' })
        return json(cors, 200, { column: data })
      }

      if (sortOrder === undefined) {
        const existing = await activeColumns(supabase, true)
        values.sort_order = existing.reduce((max, column) => Math.max(max, column.sort_order), -1) + 1
      }
      const { data, error } = await supabase.from('ros_columns').insert(values)
        .select('id, name, sort_order, pco_positions, pco_note_category, archived_at').single()
      if (error) throw new Error(error.message)
      return json(cors, 200, { column: data })
    }

    if (action === 'archive_column') {
      if (!admin) return json(cors, 403, { error: 'Admins only' })
      if (!isUuid(body.id)) return json(cors, 400, { error: 'Invalid column id' })
      const archived = body.archived !== false
      const { data, error } = await supabase.from('ros_columns')
        .update({ archived_at: archived ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
        .eq('id', body.id).select('id, name, sort_order, pco_positions, pco_note_category, archived_at').maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) return json(cors, 404, { error: 'Column not found' })
      return json(cors, 200, { column: data })
    }

    return json(cors, 400, { error: `Unknown action "${action}"` })
  } catch (error) {
    console.error('run-of-show', action, error)
    return json(cors, 500, { error: error instanceof Error ? error.message : 'Run of Service request failed' })
  }
})
