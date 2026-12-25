import { assertEquals } from 'jsr:@std/assert@1'
import { hourKey, newWeatherRows, pastDaysNeeded } from '../scripts/lib/sheet-weather.js'

const secs = (iso: string) => Date.parse(iso) / 1000
// Google Sheets serials: 2026-07-19 = 46222, 2026-12-23 = 46379.
const JULY_9AM = 46222 * 24 + 9
const DEC_7PM = 46379 * 24 + 19

Deno.test('hour keys follow the clock in Bethany, in summer and winter', () => {
  assertEquals(hourKey(secs('2026-07-19T14:00:00Z')), JULY_9AM)
  assertEquals(hourKey(secs('2026-12-24T01:00:00Z')), DEC_7PM)
  assertEquals(hourKey(secs('2026-12-23T06:00:00Z')), 46379 * 24) // midnight
})

Deno.test('adds only past hours that are missing and have values', () => {
  const start = secs('2026-12-24T01:00:00Z')
  const hourly = {
    time: [0, 1, 2, 3, 4].map(h => start + h * 3600),
    temperature_2m: [30, 29, null, 28, 27],
    weather_code: [0, 1, 1, 2, 3],
  }
  assertEquals(newWeatherRows(hourly, [DEC_7PM], start + 3 * 3600), [
    [DEC_7PM + 1, 29, 1],
    [DEC_7PM + 3, 28, 2],
  ])
})

Deno.test('the repeated 1 AM in November is saved once', () => {
  const hourly = {
    time: [secs('2026-11-01T06:00:00Z'), secs('2026-11-01T07:00:00Z')],
    temperature_2m: [50, 49],
    weather_code: [0, 0],
  }
  assertEquals(newWeatherRows(hourly, [], secs('2026-11-02T00:00:00Z')).length, 1)
})

Deno.test('looks back two weeks, or further after missed runs, up to 92 days', () => {
  const now = secs('2026-12-24T01:00:00Z')
  assertEquals(pastDaysNeeded([DEC_7PM - 48], now), 14)
  assertEquals(pastDaysNeeded([DEC_7PM - 30 * 24], now), 31)
  assertEquals(pastDaysNeeded([], now), 92)
})
