/** Date and service a service_records row carries, taken from its own event. */
export interface ServiceRecordLabels {
  service_date: string
  service_type: 'regular_9am' | 'regular_11am' | 'special'
  service_label: string | null
}

export interface LabelEvent {
  event_date: string
  name: string | null
  slug: string | null
}

export function serviceRecordLabels({ event_date, name, slug }: LabelEvent): ServiceRecordLabels {
  if (slug === 'sunday-9am') return { service_date: event_date, service_type: 'regular_9am', service_label: null }
  if (slug === 'sunday-11am') return { service_date: event_date, service_type: 'regular_11am', service_label: null }
  return { service_date: event_date, service_type: 'special', service_label: slug === 'special' ? name : null }
}

/** Runtimes only feed service_records for Sunday services and named specials. */
export function tracksRuntimes({ name, slug }: LabelEvent): boolean {
  return slug === 'sunday-9am' || slug === 'sunday-11am' || (slug === 'special' && !!name)
}
