/**
 * Pure helpers for scripts/sync-production-docs.js: which Drive file belongs
 * to which Sunday Ops event. No network or database access here, so the rules
 * are unit-tested in tests/docsMatching.test.ts.
 *
 * Naming convention (BFC Production, all ministries):
 *   "YYYY.MM.DD.N - Description"  → the Nth service that day (.1 first, .2 second)
 *   "YYYY.MM.DD - Description"    → every service of that event type that day
 *   "<Anything> - IO" (no date)   → standing input-list sheet, edited weekly; it
 *                                   belongs to the event type's next event date
 * Undated files inside a dated subfolder ("2026.11.29", "2026.04.03-05 - Holy
 * Week") take that folder's date.
 */

export const CHURCH_TIME_ZONE = 'America/Chicago'

const DATED = /^(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d+))?\s*-\s*(.+)$/
const FOLDER_DATE = /^(\d{4})\.(\d{2})\.(\d{2})\b/
const STANDING_IO = /^(.+?)\s*-\s*io$/i

/** Strip a short file extension ("Stage Plot.pdf" → "Stage Plot"). Google files have none. */
export function baseName(name) {
  return String(name ?? '').replace(/\.\w{2,4}$/, '').trim()
}

export function inferDocType(description) {
  const l = String(description ?? '').toLowerCase()
  if (l.includes('stage plot'))                                return 'stage_plot'
  if (l.includes('input list') || l.includes('input sheet'))   return 'input_list'
  if (l === 'io' || l.startsWith('io ') || l.endsWith(' io'))  return 'input_list'
  if (l.includes('run sheet') || l.includes('runsheet'))       return 'run_sheet'
  return 'other'
}

/** "2026.11.29" or "2026.04.03-05 - Holy Week" → "2026-11-29" / "2026-04-03"; otherwise null. */
export function folderDate(folderName) {
  const m = String(folderName ?? '').trim().match(FOLDER_DATE)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

/**
 * Read a Drive file name.
 * Returns { date, serviceNumber, description, docType, standing } or null when
 * the file can't be placed (no date and not a standing IO sheet).
 * @param {string} name
 * @param {string | null} [inheritedDate]
 */
export function parseDocName(name, inheritedDate = null) {
  const base = baseName(name)
  const dated = base.match(DATED)
  if (dated) {
    const [, y, m, d, n, description] = dated
    return {
      date: `${y}-${m}-${d}`,
      serviceNumber: n ? Number(n) : null,
      description: description.trim(),
      docType: inferDocType(description.trim()),
      standing: false,
    }
  }
  if (STANDING_IO.test(base)) {
    return { date: null, serviceNumber: null, description: 'IO', docType: 'input_list', standing: true }
  }
  if (inheritedDate) {
    return { date: inheritedDate, serviceNumber: null, description: base, docType: inferDocType(base), standing: false }
  }
  return null
}

/**
 * Today's date in church time (YYYY-MM-DD).
 * @param {Date} [now]
 */
export function churchToday(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: CHURCH_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(now).map(p => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Past events are frozen: only today's and later events take Drive changes. */
export function isFrozen(eventDate, today) {
  return eventDate < today
}

const GOOGLE_PREFIX = 'application/vnd.google-apps.'
const GOOGLE_EXPORTABLE = new Set([
  `${GOOGLE_PREFIX}spreadsheet`,
  `${GOOGLE_PREFIX}document`,
  `${GOOGLE_PREFIX}presentation`,
  `${GOOGLE_PREFIX}drawing`,
])
const VIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'])
/** Supabase Storage's default upload cap. */
export const MAX_DOC_BYTES = 50 * 1024 * 1024

/**
 * Only files a phone can show: PDFs, images, and Google files (exported to PDF).
 * Set designs, video, audio and backups in event folders are left in Drive.
 */
export function supportedReason(mimeType, size) {
  if (GOOGLE_EXPORTABLE.has(mimeType)) return null
  if (!VIEWABLE.has(mimeType)) return `not a document type the app shows (${mimeType})`
  if (size && Number(size) > MAX_DOC_BYTES) return `larger than ${MAX_DOC_BYTES / 1024 / 1024} MB`
  return null
}

function byTime(a, b) {
  return String(a.event_time ?? '').localeCompare(String(b.event_time ?? '')) || String(a.id).localeCompare(String(b.id))
}

/**
 * Files from an event-type folder → events.
 *   files:  [{ id, name, inheritedDate }]
 *   events: upcoming events of every type linked to this folder (no per-event override)
 *           [{ id, event_date, event_time }]
 * Returns [{ file, parsed, events: [...] }] for files that matched at least one
 * event, plus `skipped: [{ file, reason }]`.
 */
export function assignTypeFolderFiles(files, events, today) {
  const live = events.filter(e => !isFrozen(e.event_date, today))
  const byDate = new Map()
  for (const e of live) {
    if (!byDate.has(e.event_date)) byDate.set(e.event_date, [])
    byDate.get(e.event_date).push(e)
  }
  for (const list of byDate.values()) list.sort(byTime)
  const nextDate = [...byDate.keys()].sort()[0] ?? null

  const assigned = []
  const skipped = []
  for (const file of files) {
    const parsed = parseDocName(file.name, file.inheritedDate ?? null)
    if (!parsed) { skipped.push({ file, reason: 'name has no date (YYYY.MM.DD - Name)' }); continue }
    const date = parsed.standing ? nextDate : parsed.date
    const dayEvents = date ? byDate.get(date) ?? [] : []
    if (dayEvents.length === 0) {
      skipped.push({ file, reason: parsed.standing ? 'no upcoming event' : `no upcoming event on ${parsed.date}` })
      continue
    }
    let targets = dayEvents
    if (parsed.serviceNumber) {
      const nth = dayEvents[parsed.serviceNumber - 1]
      if (!nth) { skipped.push({ file, reason: `no service .${parsed.serviceNumber} on ${date}` }); continue }
      targets = [nth]
    }
    assigned.push({ file, parsed: { ...parsed, date }, events: targets })
  }
  return { assigned, skipped }
}

/**
 * Files from an event's own Docs folder → that event. Every file counts, dated
 * or not, except a ".N" file meant for another service: when several events on
 * the same day share the folder, ".N" picks the Nth of them by start time.
 *   siblings: all upcoming events (including `event`) that use this same folder on this date
 */
export function assignOverrideFiles(files, event, siblings) {
  const order = [...siblings].sort(byTime)
  const position = order.findIndex(e => e.id === event.id) + 1
  const assigned = []
  const skipped = []
  for (const file of files) {
    const base = baseName(file.name)
    const parsed = parseDocName(file.name, file.inheritedDate ?? null)
      ?? { date: null, serviceNumber: null, description: base, docType: inferDocType(base), standing: false }
    if (parsed.serviceNumber && order.length > 1 && parsed.serviceNumber !== position) {
      skipped.push({ file, reason: `for service .${parsed.serviceNumber}` })
      continue
    }
    assigned.push({ file, parsed, events: [event] })
  }
  return { assigned, skipped }
}

/** True when Drive has a newer version than the copy the app stored. */
export function driveIsNewer(syncedAt, modifiedTime) {
  if (!syncedAt) return true
  if (!modifiedTime) return false
  return new Date(modifiedTime).getTime() > new Date(syncedAt).getTime()
}

/** Tab-name hints for a service starting at "HH:MM:SS" (9:00 → ['9am', '9:00', '9 am', '900']). */
export function tabHintsForTime(eventTime) {
  const m = String(eventTime ?? '').match(/^(\d{1,2}):(\d{2})/)
  if (!m) return []
  const h24 = Number(m[1])
  const min = m[2]
  const h = ((h24 + 11) % 12) + 1
  const ampm = h24 < 12 ? 'am' : 'pm'
  return [`${h}${ampm}`, `${h}:${min}`, `${h} ${ampm}`, `${h}${min}`]
}
