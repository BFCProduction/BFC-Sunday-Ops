import { assertEquals } from 'jsr:@std/assert@1'
import { lastSunday, slotForVideo, totalsBySundayService } from '../scripts/lib/youtube-views.js'

const ct = (iso: string) => new Date(`${iso}-06:00`)

Deno.test('title names the service', () => {
  assertEquals(slotForVideo({ title: 'December 6, 2026 | Traditional Service' })?.slot.slot, '9')
  assertEquals(slotForVideo({ title: 'December 6, 2026 | Contemporary Service' })?.slot.slot, '11')
})

Deno.test('specials fall back to the description, then start time', () => {
  const sing = { title: 'December 13, 2026 | Sing Joy', description: 'Traditional Service' }
  assertEquals(slotForVideo(sing), { slot: slotForVideo({ title: 'Traditional' })!.slot, how: 'description' })
  assertEquals(slotForVideo({ title: 'Something', startedAt: ct('2026-12-13T10:58') })?.how, 'start time')
  assertEquals(slotForVideo({ title: 'Something', startedAt: ct('2026-12-13T10:58') })?.slot.slot, '11')
  assertEquals(slotForVideo({ title: 'April 5, 2026 | Easter Sunday 8:00 AM Service', startedAt: new Date('2026-04-05T07:55-05:00') }), null)
})

Deno.test('totals per Sunday service, restarted streams added, other days ignored', () => {
  const videos = [
    { id: 'a', title: 'December 13, 2026 | Sing Joy', description: 'Contemporary Service', startedAt: ct('2026-12-13T10:55'), views: 265 },
    { id: 'b', title: 'December 13, 2026 | Sing Joy', description: 'Traditional Service', startedAt: ct('2026-12-13T08:55'), views: 800 },
    { id: 'c', title: 'December 13, 2026 | Traditional Service', description: '', startedAt: ct('2026-12-13T09:20'), views: 31 },
    { id: 'd', title: 'December 6, 2026 | Traditional Service', description: '', startedAt: ct('2026-12-06T08:55'), views: 502 },
  ]
  const { totals } = totalsBySundayService(videos, new Set(['2026-12-13']))
  assertEquals(totals.get('2026-12-13|9')?.views, 831)
  assertEquals(totals.get('2026-12-13|11')?.views, 265)
  assertEquals(totals.has('2026-12-06|9'), false)
})

Deno.test('last Sunday from a Monday 8 AM run', () => {
  assertEquals(lastSunday(ct('2026-12-14T08:00')), '2026-12-13')
  assertEquals(lastSunday(ct('2026-12-13T23:30')), '2026-12-13')
  assertEquals(lastSunday(ct('2026-12-19T12:00')), '2026-12-13')
})
