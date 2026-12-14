/**
 * Pure helpers for scripts/fetch-youtube.js: decide which Sunday service a
 * YouTube stream belongs to and add up its views. No network, no env, so the
 * Deno tests in tests/youtubeViews.test.ts can import it directly.
 *
 * RESI names the streams on the BFC channel like
 *   "December 6, 2026 | Traditional Service"   (9am)
 *   "December 6, 2026 | Contemporary Service"  (11am)
 * Specials keep the service in the description instead:
 *   title "December 13, 2026 | Sing Joy", description "Traditional Service".
 */

export const CHURCH_TZ = 'America/Chicago'

export const SLOTS = {
  9: { slot: '9', service: 'Traditional', serviceType: 'regular_9am', serviceSlug: 'sunday-9am' },
  11: { slot: '11', service: 'Contemporary', serviceType: 'regular_11am', serviceSlug: 'sunday-11am' },
}

/** yyyy-mm-dd of a Date in church time. */
export function churchDate(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CHURCH_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)
}

/** Minutes after midnight, church time. */
export function churchMinutes(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CHURCH_TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(date)
  const get = type => Number(parts.find(p => p.type === type)?.value ?? 0)
  return get('hour') * 60 + get('minute')
}

/** Most recent Sunday on or before `date`, church time, as yyyy-mm-dd. */
export function lastSunday(date = new Date()) {
  const iso = churchDate(date)
  const [y, m, d] = iso.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() - utc.getUTCDay())
  return utc.toISOString().slice(0, 10)
}

/**
 * Which service a stream is. Title first, then description, then start time
 * (8:45–10:15 → 9am, 10:15–12:30 → 11am). Returns { slot, how } or null.
 *
 * @param {{ title?: string, description?: string, startedAt?: Date | null }} video
 */
export function slotForVideo({ title = '', description = '', startedAt = null }) {
  for (const [field, text] of [['title', title], ['description', description]]) {
    const trad = /\btraditional\b/i.test(text)
    const cont = /\bcontemporary\b/i.test(text)
    if (trad !== cont) return { slot: trad ? SLOTS[9] : SLOTS[11], how: field }
  }
  if (startedAt) {
    const mins = churchMinutes(startedAt)
    if (mins >= 8 * 60 + 45 && mins < 10 * 60 + 15) return { slot: SLOTS[9], how: 'start time' }
    if (mins >= 10 * 60 + 15 && mins < 12 * 60 + 30) return { slot: SLOTS[11], how: 'start time' }
  }
  return null
}

/**
 * Groups the channel's streams into one total per Sunday service.
 *
 * `videos`: [{ id, title, description, startedAt: Date|null, views: number }]
 * `sundays`: Set of yyyy-mm-dd to keep.
 *
 * Returns { totals: Map<"yyyy-mm-dd|9", { date, slot, views, videos[] }>, skipped: [...] }.
 * A service that was restarted mid-stream has two videos; their views add up,
 * and the caller logs it so it can be checked.
 */
export function totalsBySundayService(videos, sundays) {
  const totals = new Map()
  const skipped = []
  for (const v of videos) {
    if (!v.startedAt) continue
    const date = churchDate(v.startedAt)
    if (!sundays.has(date)) continue
    const match = slotForVideo(v)
    if (!match) {
      skipped.push({ ...v, date, reason: 'not a 9am or 11am stream' })
      continue
    }
    const key = `${date}|${match.slot.slot}`
    const entry = totals.get(key) ?? { date, slot: match.slot, views: 0, videos: [] }
    entry.views += v.views
    entry.videos.push({ id: v.id, title: v.title, views: v.views, how: match.how })
    totals.set(key, entry)
  }
  return { totals, skipped }
}
