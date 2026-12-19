import { createClient } from '@supabase/supabase-js'
import { getUpcomingSundayDateString, CHURCH_TIME_ZONE } from './churchTime'
import { CHECKLIST_ITEMS } from '../data/checklist'
import type { Session } from '../types'
import { getStoredSession } from './pcoAuth'
import { createSessionFetch } from './sessionFetch'

const supabaseUrl    = import.meta.env.VITE_SUPABASE_URL    as string
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

// Every REST request carries the signed-in user's session token, which the
// database checks before allowing writes (migration 072).
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: createSessionFetch(() => getStoredSession()?.token) },
})

// ── Config helpers ────────────────────────────────────────────────────────────

export async function loadChurchTimezone(): Promise<string> {
  const { data } = await supabase
    .from('app_config')
    .select('value')
    .eq('key', 'church_timezone')
    .maybeSingle()
  return data?.value || CHURCH_TIME_ZONE
}


// ── Raw DB row type for events join ──────────────────────────────────────────

interface EventRow {
  id: string
  name: string
  event_date: string
  event_time: string | null
  event_end_time: string | null
  workbook_id: string | null
  workbook_location_id: string | null
  include_in_analytics: boolean
  legacy_sunday_id: string | null
  legacy_special_event_id: string | null
  service_types: {
    slug: string
    name: string
    color: string
    sort_order: number
  }
}

interface ChecklistBlueprintRow {
  id: number
  task: string
  role: string
  section: string
  subsection: string | null
  note: string | null
  sort_order: number
  service_type_slug: string | null
}

function rowToSession(row: EventRow): Session {
  const slug = row.service_types.slug
  return {
    id:                    row.id,
    serviceTypeSlug:       slug,
    serviceTypeName:       row.service_types.name,
    serviceTypeColor:      row.service_types.color,
    name:                  row.name,
    date:                  row.event_date,
    eventTime:             row.event_time,
    eventEndTime:          row.event_end_time,
    workbookId:            row.workbook_id,
    workbookLocationId:    row.workbook_location_id,
    includeInAnalytics:    row.include_in_analytics,
    legacySundayId:        row.legacy_sunday_id,
    legacySpecialEventId:  row.legacy_special_event_id,
  }
}

// ── Session / event queries ───────────────────────────────────────────────────

/**
 * Load all events sorted chronologically, then by service type sort_order
 * within the same date (so 9am always comes before 11am).
 */
export async function loadAllSessions(): Promise<Session[]> {
  const { data, error } = await supabase
    .from('events')
    .select(`
      id, name, event_date, event_time, event_end_time, workbook_id, workbook_location_id, include_in_analytics, legacy_sunday_id, legacy_special_event_id,
      service_types ( slug, name, color, sort_order )
    `)
    .order('event_date', { ascending: true })
    .order('sort_order', { ascending: true, referencedTable: 'service_types' })

  if (error) throw error
  const slugOrder: Record<string, number> = { 'sunday-9am': 0, 'sunday-11am': 1, 'special': 2 }
  return (data as unknown as EventRow[])
    .map(rowToSession)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return (slugOrder[a.serviceTypeSlug] ?? 3) - (slugOrder[b.serviceTypeSlug] ?? 3)
    })
}

/**
 * Get a specific event by its events.id.
 */
export async function getEventById(id: string): Promise<Session | null> {
  const { data } = await supabase
    .from('events')
    .select(`
      id, name, event_date, event_time, event_end_time, workbook_id, workbook_location_id, include_in_analytics, legacy_sunday_id, legacy_special_event_id,
      service_types ( slug, name, color, sort_order )
    `)
    .eq('id', id)
    .maybeSingle()

  return data ? rowToSession(data as unknown as EventRow) : null
}

/**
 * Get the first event on a given date (for "back to today" style navigation).
 * Returns the earliest service type (e.g. 9am before 11am).
 */
export async function getFirstEventForDate(date: string): Promise<Session | null> {
  const { data } = await supabase
    .from('events')
    .select(`
      id, name, event_date, event_time, event_end_time, workbook_id, workbook_location_id, include_in_analytics, legacy_sunday_id, legacy_special_event_id,
      service_types ( slug, name, color, sort_order )
    `)
    .eq('event_date', date)
    .order('sort_order', { ascending: true, referencedTable: 'service_types' })
    .limit(1)
    .maybeSingle()

  return data ? rowToSession(data as unknown as EventRow) : null
}

/**
 * Get all events on a given date (e.g. to show the 9am/11am pills).
 */
export async function getEventsForDate(date: string): Promise<Session[]> {
  const { data } = await supabase
    .from('events')
    .select(`
      id, name, event_date, event_time, event_end_time, workbook_id, workbook_location_id, include_in_analytics, legacy_sunday_id, legacy_special_event_id,
      service_types ( slug, name, color, sort_order )
    `)
    .eq('event_date', date)
    .order('sort_order', { ascending: true, referencedTable: 'service_types' })

  return ((data ?? []) as unknown as EventRow[]).map(rowToSession)
}

/**
 * Get or create events for the operational date.
 * For a regular Sunday, this creates both 9am and 11am events (and the
 * underlying sundays record) if they don't already exist.
 * Returns the 9am event as the default focus.
 */
export async function getOrCreateTodayEvents(
  timezone = CHURCH_TIME_ZONE,
): Promise<{ sundayDate: string }> {
  const today = getUpcomingSundayDateString(new Date(), timezone)

  // Ensure the underlying sundays record exists (data tables still need it)
  let sundayId: string
  const { data: existingSunday } = await supabase
    .from('sundays')
    .select('id')
    .eq('date', today)
    .maybeSingle()

  if (existingSunday) {
    sundayId = existingSunday.id
  } else {
    const { data: newSunday, error } = await supabase
      .from('sundays')
      .insert({ date: today })
      .select('id')
      .single()
    if (error) throw error
    sundayId = newSunday.id
  }

  // Fetch service type IDs
  const { data: serviceTypes } = await supabase
    .from('service_types')
    .select('id, slug, name, color, sort_order')
    .in('slug', ['sunday-9am', 'sunday-11am'])
    .order('sort_order', { ascending: true })

  const st9am  = serviceTypes?.find(s => s.slug === 'sunday-9am')
  const st11am = serviceTypes?.find(s => s.slug === 'sunday-11am')

  if (!st9am || !st11am) throw new Error('Service types not found — run migration 017')

  const formatName = (label: string) => {
    const d = new Date(today + 'T12:00:00')
    const month = d.toLocaleDateString('en-US', { month: 'long' })
    const day   = d.getDate()
    const year  = d.getFullYear()
    return `${label} · ${month} ${day}, ${year}`
  }

  // Get-or-create 9am event
  const { data: existing9am } = await supabase
    .from('events').select('id').eq('service_type_id', st9am.id).eq('event_date', today).maybeSingle()

  let event9amId = existing9am?.id ?? null
  if (!existing9am) {
    const { data, error } = await supabase
      .from('events')
      .insert({ service_type_id: st9am.id, name: formatName('Sunday 9:00 AM'), event_date: today, event_time: '09:00:00', include_in_analytics: true, legacy_sunday_id: sundayId })
      .select('id').single()
    if (error) throw error
    event9amId = data.id
  }

  // Get-or-create 11am event
  const { data: existing11am } = await supabase
    .from('events').select('id').eq('service_type_id', st11am.id).eq('event_date', today).maybeSingle()

  let event11amId = existing11am?.id ?? null
  if (!existing11am) {
    const { data, error } = await supabase
      .from('events')
      .insert({ service_type_id: st11am.id, name: formatName('Sunday 11:00 AM'), event_date: today, event_time: '11:00:00', include_in_analytics: true, legacy_sunday_id: sundayId })
      .select('id').single()
    if (error) throw error
    event11amId = data.id
  }

  if (event9amId) await ensureEventChecklistSeeded(event9amId, 'sunday-9am')
  if (event11amId) await ensureEventChecklistSeeded(event11amId, 'sunday-11am')

  return { sundayDate: today }
}

// ── Sunday bridge helpers ────────────────────────────────────────────────────

async function getSundayByDate(date: string): Promise<{ id: string; date: string } | null> {
  const { data } = await supabase
    .from('sundays')
    .select('id, date')
    .eq('date', date)
    .maybeSingle()
  return data
}

async function ensureSundayId(date: string): Promise<string> {
  const existing = await getSundayByDate(date)
  if (existing) return existing.id

  const { data, error } = await supabase
    .from('sundays')
    .insert({ date })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

async function loadOrSeedChecklistBlueprintItems(serviceTypeSlug: string): Promise<ChecklistBlueprintRow[]> {
  const { data, error } = await supabase
    .from('checklist_items')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw error

  let rows = (data || []) as ChecklistBlueprintRow[]

  if (rows.length === 0) {
    const seedData = CHECKLIST_ITEMS.map((item, idx) => ({
      task: item.task,
      role: item.role,
      section: item.section,
      subsection: item.subsection || null,
      note: item.note || null,
      sort_order: idx,
      service_type_slug: null,
    }))

    const { data: seeded, error: seedError } = await supabase
      .from('checklist_items')
      .insert(seedData)
      .select('*')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true })
    if (seedError) throw seedError
    rows = (seeded || []) as ChecklistBlueprintRow[]
  }

  return rows.filter(item => item.service_type_slug === null || item.service_type_slug === serviceTypeSlug)
}

export async function ensureEventChecklistSeeded(eventId: string, serviceTypeSlug: string): Promise<void> {
  if (!eventId || !serviceTypeSlug.startsWith('sunday')) return

  const { count, error: countError } = await supabase
    .from('event_checklist_items')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
  if (countError) throw countError
  if ((count ?? 0) > 0) return

  const blueprintItems = await loadOrSeedChecklistBlueprintItems(serviceTypeSlug)
  if (blueprintItems.length === 0) return

  const { error: insertError } = await supabase.from('event_checklist_items').insert(
    blueprintItems.map(item => ({
      event_id: eventId,
      source_checklist_item_id: item.id,
      label: item.task,
      role: item.role,
      section: item.section,
      subsection: item.subsection,
      item_notes: item.note,
      sort_order: item.sort_order,
    })),
  )
  if (insertError) throw insertError
}

/**
 * Create any type of event (9am, 11am, or standalone).
 *
 * • For standalone events: seeds event_checklist_items directly with events.id
 *   when a template is provided.
 * • For Sunday services (9am/11am): seeds an event-scoped snapshot from the
 *   service-type checklist blueprint.
 *
 * Returns the new events.id so the caller can navigate to the event.
 */
export async function createEvent(opts: {
  name:                string
  serviceTypeSlug:     string       // e.g. 'sunday-9am' | 'sunday-11am' | any PCO-derived slug
  event_date:          string       // YYYY-MM-DD
  event_time:          string | null
  notes?:              string | null
  templateId?:         string | null
  pco_plan_id?:        string | null
  includeInAnalytics?: boolean
  workbookId?:         string | null
}): Promise<string> {
  // Resolve service type
  const { data: st, error: stErr } = await supabase
    .from('service_types')
    .select('id')
    .eq('slug', opts.serviceTypeSlug)
    .single()
  if (stErr || !st) throw new Error(`Service type not found: ${opts.serviceTypeSlug}`)

  const isSpecial = opts.serviceTypeSlug !== 'sunday-9am' && opts.serviceTypeSlug !== 'sunday-11am'
  const isSundayService = opts.serviceTypeSlug === 'sunday-9am' || opts.serviceTypeSlug === 'sunday-11am'
  const includeInAnalytics = opts.includeInAnalytics ?? isSundayService

  let legacySundayId: string | null = null

  if (isSundayService) {
    legacySundayId = await ensureSundayId(opts.event_date)
  }

  // Create the unified events row
  const { data: ev, error: evErr } = await supabase
    .from('events')
    .insert({
      service_type_id:         st.id,
      name:                    opts.name,
      event_date:              opts.event_date,
      event_time:              opts.event_time,
      notes:                   opts.notes ?? null,
      pco_plan_id:             opts.pco_plan_id ?? null,
      include_in_analytics:    includeInAnalytics,
      workbook_id:             opts.workbookId ?? null,
      legacy_sunday_id:        legacySundayId,
      legacy_special_event_id: null,
    })
    .select('id')
    .single()
  if (evErr || !ev) throw evErr ?? new Error('Failed to create events row')

  // Seed checklist items from template (standalone events only)
  if (isSpecial && opts.templateId) {
    const { data: templateItems } = await supabase
      .from('event_template_items')
      .select('*')
      .eq('template_id', opts.templateId)
      .order('sort_order')

    if (templateItems && templateItems.length > 0) {
      const { error: templateInsertError } = await supabase.from('event_checklist_items').insert(
        templateItems.map((ti: {
          id: string
          source_checklist_item_id: number | null
          label: string
          role?: string | null
          section: string
          subsection: string | null
          item_notes: string | null
          sort_order: number | null
        }, idx: number) => ({
          event_id:                 ev.id,
          source_template_item_id:  ti.id,
          source_checklist_item_id: ti.source_checklist_item_id,
          label:                    ti.label,
          role:                     ti.role ?? null,
          section:                  ti.section,
          subsection:               ti.subsection,
          item_notes:               ti.item_notes,
          sort_order:               ti.sort_order ?? idx,
        }))
      )
      if (templateInsertError) throw templateInsertError
    }
  }

  if (isSundayService) {
    await ensureEventChecklistSeeded(ev.id, opts.serviceTypeSlug)
  }

  return ev.id
}
