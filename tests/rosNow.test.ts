import { assertEquals } from 'jsr:@std/assert@1'
import { formatCountdown, getRosLiveState, type RosTimedItem } from '../src/lib/rosNow.ts'

const at = (hhmm: string) => `2026-12-13T${hhmm}:00-06:00`
const items: RosTimedItem[] = [
  { id: 'h', item_type: 'header', length: null, computed_starts_at: null },
  { id: 'a', item_type: 'item', length: 60, computed_starts_at: at('09:00') },
  { id: 'b', item_type: 'song', length: 270, computed_starts_at: at('09:01') },
  { id: 'c', item_type: 'item', length: null, computed_starts_at: at('09:06') },
  { id: 'd', item_type: 'item', length: 120, computed_starts_at: at('09:10') },
]

Deno.test('no live state long before or after the show', () => {
  assertEquals(getRosLiveState(items, new Date(at('08:00'))).live, false)
  assertEquals(getRosLiveState(items, new Date(at('10:00'))).live, false)
})

Deno.test('before the first item: nothing live, first item is next', () => {
  const s = getRosLiveState(items, new Date(at('08:50')))
  assertEquals(s.live, true)
  assertEquals(s.nowId, null)
  assertEquals(s.states, { a: 'next', b: 'upcoming', c: 'upcoming', d: 'upcoming' })
})

Deno.test('mid-song: earlier items done, song live with countdown, following item next', () => {
  const s = getRosLiveState(items, new Date('2026-12-13T09:03:00-06:00'))
  assertEquals(s.states, { a: 'done', b: 'now', c: 'next', d: 'upcoming' })
  assertEquals(s.remaining, 150)
  assertEquals(s.length, 270)
})

Deno.test('an item with no length runs until the next one starts', () => {
  const s = getRosLiveState(items, new Date(at('09:08')))
  assertEquals(s.nowId, 'c')
  assertEquals(s.remaining, 120)
  assertEquals(s.states.d, 'next')
})

Deno.test('a gap between items: nothing live, the next item is promoted', () => {
  const gap: RosTimedItem[] = [
    { id: 'x', item_type: 'item', length: 60, computed_starts_at: at('09:00') },
    { id: 'y', item_type: 'item', length: 60, computed_starts_at: at('09:05') },
  ]
  const s = getRosLiveState(gap, new Date(at('09:03')))
  assertEquals(s.nowId, null)
  assertEquals(s.states, { x: 'done', y: 'next' })
})

Deno.test('formatCountdown', () => {
  assertEquals(formatCountdown(95), '1:35')
  assertEquals(formatCountdown(3725), '1:02:05')
  assertEquals(formatCountdown(-4), '0:00')
})
