import { assertEquals } from 'jsr:@std/assert@1'
import { serviceRecordLabels, tracksRuntimes } from '../src/lib/serviceRecordLabels.ts'

const event = (slug: string | null, name: string | null = 'Name') => ({ event_date: '2026-12-27', name, slug })

Deno.test('a Sunday record takes its date and service from its event', () => {
  assertEquals(serviceRecordLabels(event('sunday-9am')), { service_date: '2026-12-27', service_type: 'regular_9am', service_label: null })
  assertEquals(serviceRecordLabels(event('sunday-11am')), { service_date: '2026-12-27', service_type: 'regular_11am', service_label: null })
})

Deno.test('only named specials carry a label', () => {
  assertEquals(serviceRecordLabels(event('special', 'Sing Joy')).service_label, 'Sing Joy')
  assertEquals(serviceRecordLabels(event('students')), { service_date: '2026-12-27', service_type: 'special', service_label: null })
})

Deno.test('runtimes are tracked for Sundays and named specials only', () => {
  assertEquals([event('sunday-9am'), event('special'), event('special', null), event('students'), event(null)].map(tracksRuntimes),
    [true, true, false, false, false])
})
