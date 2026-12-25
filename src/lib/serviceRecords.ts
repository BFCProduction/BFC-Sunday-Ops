import { supabase } from './supabase'
import { serviceRecordLabels, tracksRuntimes, type LabelEvent } from './serviceRecordLabels'

type Fields = Partial<{
  in_person_attendance: number | null
  service_run_time_secs: number | null
  message_run_time_secs: number | null
  stage_flip_time_secs: number | null
  max_db_a_slow: number | null
  la_eq_15: number | null
  max_db_c_slow: number | null
  lc_eq_15: number | null
}>

async function loadLabelEvent(eventId: string): Promise<LabelEvent> {
  const { data, error } = await supabase
    .from('events')
    .select('event_date, name, service_types(slug)')
    .eq('id', eventId)
    .single()
  if (error) throw error
  const type = data.service_types as unknown as { slug: string } | { slug: string }[] | null
  const slug = (Array.isArray(type) ? type[0] : type)?.slug ?? null
  return { event_date: data.event_date, name: data.name, slug }
}

/**
 * Save some fields of an event's service_records row, creating it if needed.
 *
 * The row's date and service always come from the event itself, never from the
 * screen: a save can fire while someone is switching events, when the screen
 * already shows the next event's date and service.
 */
export async function saveServiceRecord(eventId: string, fields: Fields): Promise<void> {
  await writeServiceRecord(eventId, await loadLabelEvent(eventId), fields)
}

/** Same, for runtimes: skips event types whose runtimes aren't tracked. */
export async function saveServiceRecordRuntimes(eventId: string, fields: Fields): Promise<void> {
  const event = await loadLabelEvent(eventId)
  if (tracksRuntimes(event)) await writeServiceRecord(eventId, event, fields)
}

async function writeServiceRecord(eventId: string, event: LabelEvent, fields: Fields): Promise<void> {
  const row = { ...serviceRecordLabels(event), ...fields, event_id: eventId }

  const { data: byEvent, error: eventFindError } = await supabase
    .from('service_records')
    .select('id')
    .eq('event_id', eventId)
    .maybeSingle()
  if (eventFindError) throw eventFindError

  let existingId = byEvent?.id ?? null
  if (!existingId && (row.service_type !== 'special' || row.service_label)) {
    // Claim a row saved by date and service before it was linked to an event
    // (old imports), instead of inserting a duplicate.
    let q = supabase
      .from('service_records')
      .select('id')
      .eq('service_date', row.service_date)
      .eq('service_type', row.service_type)
      .is('event_id', null)
    if (row.service_label) q = q.eq('service_label', row.service_label)
    const { data: unlinked, error: findError } = await q.limit(1)
    if (findError) throw findError
    existingId = unlinked?.[0]?.id ?? null
  }

  const { error } = existingId
    ? await supabase.from('service_records').update(row).eq('id', existingId)
    : await supabase.from('service_records').insert(row)
  if (error) throw error
}
