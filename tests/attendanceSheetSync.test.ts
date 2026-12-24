import { assertEquals } from 'jsr:@std/assert@1'
import { attendanceValues, dropDuplicateRecords } from '../scripts/lib/attendance-records.js'

const real = {
  service_date: '2026-12-20', service_type: 'regular_11am', event_id: 'real',
  in_person_attendance: 575, service_run_time_secs: 3865, la_eq_15: '90.2',
}
const blank = {
  service_date: '2026-12-20', service_type: 'regular_11am', event_id: 'stray',
  in_person_attendance: null, service_run_time_secs: null, la_eq_15: null,
}
const nine = { ...blank, service_type: 'regular_9am', event_id: 'nine' }

Deno.test('a blank duplicate never replaces the real record, in either order', () => {
  assertEquals(dropDuplicateRecords([blank, nine, real]), { records: [nine, real], dropped: [blank] })
  assertEquals(dropDuplicateRecords([real, blank]), { records: [real], dropped: [blank] })
})

Deno.test('a blank record with no duplicate is kept', () => {
  assertEquals(dropDuplicateRecords([blank]), { records: [blank], dropped: [] })
})

Deno.test('the sync never fills the weather formula columns', () => {
  const columns = Object.keys(attendanceValues({ ...real, weather_temp_f: 58, weather_condition: 'Clear' }))
  assertEquals(columns.filter(c => c === 'M' || c === 'N'), [])
})
