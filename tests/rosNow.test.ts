import { assertEquals } from 'jsr:@std/assert@1'
import { cueableIds, formatCountdown, getRosLiveState, type RosCueItem } from '../src/lib/rosNow.ts'

const items: RosCueItem[] = [
  { id: 'h', item_type: 'header', length: null },
  { id: 'a', item_type: 'item', length: 60 },
  { id: 'b', item_type: 'song', length: 270 },
  { id: 'c', item_type: 'item', length: null },
  { id: 'd', item_type: 'item', length: 120 },
]
const t0 = Date.parse('2026-12-20T09:03:00-06:00')
const cue = (item_id: string | null, startedAgoSec = 0) => ({ item_id, started_at: new Date(t0 - startedAgoSec * 1000).toISOString() })

Deno.test('nothing live until someone presses Start; first item is the one to start', () => {
  const s = getRosLiveState(items, null, t0)
  assertEquals(s.live, false)
  assertEquals(s.nextId, 'a')
  assertEquals(getRosLiveState(items, cue(null), t0).live, false)
})

Deno.test('headers are never cues', () => {
  assertEquals(cueableIds(items), ['a', 'b', 'c', 'd'])
})

Deno.test('live item: earlier items done, following item next, countdown from its length', () => {
  const s = getRosLiveState(items, cue('b', 120), t0)
  assertEquals(s.states, { a: 'done', b: 'now', c: 'next', d: 'upcoming' })
  assertEquals(s.remaining, 150)
  assertEquals(s.elapsed, 120)
  assertEquals(s.prevId, 'a')
  assertEquals(s.nextId, 'c')
})

Deno.test('running over goes negative instead of stopping at zero', () => {
  assertEquals(getRosLiveState(items, cue('a', 75), t0).remaining, -15)
})

Deno.test('an item with no length counts up only', () => {
  const s = getRosLiveState(items, cue('c', 30), t0)
  assertEquals(s.remaining, 0)
  assertEquals(s.elapsed, 30)
})

Deno.test('last item has no next; a cue for an item PCO removed shows nothing live', () => {
  assertEquals(getRosLiveState(items, cue('d'), t0).nextId, null)
  assertEquals(getRosLiveState(items, cue('gone'), t0).live, false)
})

Deno.test('formatCountdown', () => {
  assertEquals(formatCountdown(95), '1:35')
  assertEquals(formatCountdown(3725), '1:02:05')
  assertEquals(formatCountdown(0), '0:00')
  assertEquals(formatCountdown(-12), '+0:12')
})
