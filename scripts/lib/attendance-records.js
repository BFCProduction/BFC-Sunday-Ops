// Pure helpers for scripts/sync-attendance-sheet.js.

export const secsToDayFraction = secs => (secs == null ? null : secs / 86400)
export const isBlank = v => v === undefined || v === null || v === ''

const NUMBER_FIELDS = [
  'in_person_attendance', 'church_online_views', 'church_online_unique_viewers',
  'church_online_avg_watch_time_secs', 'youtube_unique_viewers', 'service_run_time_secs',
  'message_run_time_secs', 'stage_flip_time_secs', 'la_eq_15', 'lc_eq_15',
  'max_db_a_slow', 'max_db_c_slow',
]
export const filledCount = r => NUMBER_FIELDS.filter(f => !isBlank(r[f])).length

// One record per date and service: the one with the most numbers (first on a tie).
export function dropDuplicateRecords(records) {
  const best = new Map()
  for (const r of records) {
    const key = `${r.service_date}|${r.service_type}`
    const current = best.get(key)
    if (!current || filledCount(r) > filledCount(current)) best.set(key, r)
  }
  const kept = new Set(best.values())
  return { records: records.filter(r => kept.has(r)), dropped: records.filter(r => !kept.has(r)) }
}

// Attendance cells this script may fill when empty, keyed by column letter.
export function attendanceValues(r) {
  return {
    E: r.in_person_attendance,
    F: r.church_online_views,
    G: r.church_online_unique_viewers,
    // The sheet has always stored whole minutes, rounded down.
    H: r.church_online_avg_watch_time_secs == null ? null : Math.floor(r.church_online_avg_watch_time_secs / 60),
    // youtube_unique_viewers holds YouTube *views* (scripts/fetch-youtube.js).
    I: r.youtube_unique_viewers,
    Q: r.service_run_time_secs ? secsToDayFraction(r.service_run_time_secs) : null,
  }
}
