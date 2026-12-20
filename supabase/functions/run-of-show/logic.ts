// Pure helpers for the run-of-show edge function (no I/O, unit tested).

export interface PcoItemInput {
  id: string
  title: string | null
  item_type: string | null
  length: number | null
  sequence: number | null
  description: string | null
  service_position: string | null
  key_name: string | null
}

export interface PlanTimeInput {
  starts_at: string | null
  time_type: string | null
}

function normalizeKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function splitPosition(value: string) {
  const separator = value.indexOf(':')
  return separator >= 0
    ? { full: normalizeKey(value), position: normalizeKey(value.slice(separator + 1)), hasTeam: true }
    : { full: normalizeKey(value), position: normalizeKey(value), hasTeam: false }
}

/**
 * Does a PCO team position ("Audio: A1") match a column's configured position?
 * Full names must match exactly (ignoring case and punctuation). A configured
 * name without a team ("A1") also matches the position part of a scheduled
 * one, and the other way round. Two names that both carry a team must agree on
 * the team, so "Audio: Engineer" never unlocks a column set to "Video: Engineer".
 */
export function positionMatches(scheduled: string, configured: string) {
  const a = splitPosition(scheduled)
  const b = splitPosition(configured)
  if (!a.full || !b.full) return false
  if (a.full === b.full) return true
  if (a.hasTeam && b.hasTeam) return false
  const aKey = a.hasTeam ? a.position : a.full
  const bKey = b.hasTeam ? b.position : b.full
  return aKey === bKey
}

/** Column ids the person may type in: all for admins, else by scheduled position. */
/** Who can run the live timer: admins, and anyone scheduled on the event's plan. */
export function canCue(isAdmin: boolean, myPositions: string[]): boolean {
  return isAdmin || myPositions.length > 0
}

export function editableColumnIds(
  columns: Array<{ id: string; pco_positions: string[] }>,
  myPositions: string[],
  isAdmin: boolean,
): string[] {
  if (isAdmin) return columns.map(column => column.id)
  return columns
    .filter(column => column.pco_positions.some(configured =>
      myPositions.some(scheduled => positionMatches(scheduled, configured))))
    .map(column => column.id)
}

/**
 * PCO's Item.service_position is "pre", "during" or "post". Older code here
 * looked for "pre_service"/"post_service", which PCO never sends, so pre-service
 * items were timed from the service start. Accept both spellings.
 */
export function servicePhase(position: string | null): 'pre' | 'during' | 'post' {
  const value = (position ?? '').toLowerCase()
  if (value === 'pre' || value === 'pre_service') return 'pre'
  if (value === 'post' || value === 'post_service') return 'post'
  return 'during'
}

/**
 * Planned start time of each item. Pre-service items count back from the
 * service start; service and post-service items count forward from it.
 */
export function computeStartTimes(items: PcoItemInput[], planTimes: PlanTimeInput[]) {
  const anchor = planTimes.find(pt => pt.time_type === 'service')
    ?? planTimes.find(pt => pt.time_type === 'service_time')
    ?? planTimes[0]
  const startMs = anchor?.starts_at ? Date.parse(anchor.starts_at) : NaN
  const result = new Map<string, string>()
  if (Number.isNaN(startMs)) return result

  const lengthMs = (item: PcoItemInput) => (item.length ?? 0) * 1000
  const pre = items.filter(i => servicePhase(i.service_position) === 'pre')
  const main = items.filter(i => servicePhase(i.service_position) === 'during')
  const post = items.filter(i => servicePhase(i.service_position) === 'post')

  let cursor = startMs - pre.reduce((sum, item) => sum + lengthMs(item), 0)
  for (const item of pre) {
    result.set(item.id, new Date(cursor).toISOString())
    cursor += lengthMs(item)
  }
  cursor = startMs
  for (const item of [...main, ...post]) {
    result.set(item.id, new Date(cursor).toISOString())
    cursor += lengthMs(item)
  }
  return result
}

/** Collapse PCO item notes into { category: text }, joining repeats. */
export function notesByCategory(notes: Array<{ category_name: string | null; content: string | null }>) {
  const out: Record<string, string> = {}
  for (const note of notes) {
    const category = note.category_name?.trim()
    const content = note.content?.trim()
    if (!category || !content) continue
    out[category] = out[category] ? `${out[category]}\n${content}` : content
  }
  return out
}

/** Clean a column's position list from the admin form. */
export function cleanPositions(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') return null
    const trimmed = entry.trim().slice(0, 80)
    if (trimmed && !out.some(existing => existing.toLowerCase() === trimmed.toLowerCase())) out.push(trimmed)
  }
  return out.slice(0, 30)
}

/** Clean a list of column keys for personal prefs. */
export function cleanKeys(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length > 120) return null
    if (!out.includes(entry)) out.push(entry)
  }
  return out.slice(0, 100)
}

export const MIN_COLUMN_WIDTH = 48
export const MAX_COLUMN_WIDTH = 1200

/** Clean a { columnKey: pixels } map for personal prefs; null if it isn't one. */
export function cleanWidths(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: Record<string, number> = {}
  for (const [key, width] of Object.entries(value as Record<string, unknown>).slice(0, 100)) {
    if (key.length > 120 || typeof width !== 'number' || !Number.isFinite(width)) return null
    out[key] = Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width)))
  }
  return out
}

/** A PCO arrangement's BPM, or null when unset (PCO sends null or 0). */
export function cleanBpm(value: unknown): number | null {
  const bpm = typeof value === 'string' ? Number(value) : value
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0 || bpm > 400) return null
  return Math.round(bpm * 10) / 10
}

// ── Change detection between syncs ───────────────────────────────────────────

export interface FreshItem {
  pco_item_id:    string
  title:          string
  length_seconds: number | null
  description?:   string | null
  pco_notes?:     Record<string, string>
}

export interface SavedItem extends FreshItem {
  removed_at: string | null
}

function sameNotes(a: Record<string, string> | undefined, b: Record<string, string> | undefined) {
  const x = a ?? {}
  const y = b ?? {}
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  return [...keys].every(key => (x[key] ?? '') === (y[key] ?? ''))
}

function lengthLabel(seconds: number | null) {
  if (seconds == null || seconds <= 0) return '0:00'
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Ids that keep their relative order (longest common subsequence). */
function stableIds(before: string[], after: string[]) {
  const n = before.length
  const m = after.length
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = before[i] === after[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const keep = new Set<string>()
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (before[i] === after[j]) { keep.add(before[i]); i++; j++ }
    else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  return keep
}

/**
 * What changed for each item since the last saved copy, in plain words.
 * Items only get a label when something changed; the first sync of an event
 * labels nothing. Moves are found by relative order, so inserting or deleting
 * one item doesn't flag everything after it as moved.
 */
export function detectChanges(saved: SavedItem[], fresh: FreshItem[]): Map<string, string> {
  const changes = new Map<string, string>()
  const live = saved.filter(item => !item.removed_at)
  if (saved.length === 0) return changes

  const savedById = new Map(saved.map(item => [item.pco_item_id, item]))
  const freshIds = new Set(fresh.map(item => item.pco_item_id))
  const before = live.map(item => item.pco_item_id).filter(id => freshIds.has(id))
  const after = fresh.map(item => item.pco_item_id).filter(id => before.includes(id))
  const stable = stableIds(before, after)

  for (const item of fresh) {
    const old = savedById.get(item.pco_item_id)
    if (!old) { changes.set(item.pco_item_id, 'Added'); continue }
    if (old.removed_at) { changes.set(item.pco_item_id, 'Back in plan'); continue }
    const parts: string[] = []
    if (!stable.has(item.pco_item_id)) parts.push('Moved')
    if (old.title !== item.title) parts.push(`Renamed from "${old.title}"`)
    if ((old.length_seconds ?? 0) !== (item.length_seconds ?? 0)) {
      parts.push(`Length ${lengthLabel(old.length_seconds)} → ${lengthLabel(item.length_seconds)}`)
    }
    if (item.description !== undefined && (old.description ?? '') !== (item.description ?? '')) parts.push('Description edited')
    if (item.pco_notes !== undefined && !sameNotes(old.pco_notes, item.pco_notes)) parts.push('PCO notes edited')
    if (parts.length) changes.set(item.pco_item_id, parts.join(' · '))
  }
  return changes
}

/** Normalized title for matching an item that was deleted and added back. */
export function titleKey(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * Items PCO deleted and then added back as a new item (new id): pair each
 * newly added item with a removed item of the same title, so its notes can
 * move over. Each removed item is used once, earliest in the plan first.
 */
export function matchReturningItems(
  added: Array<{ pco_item_id: string; title: string }>,
  removed: Array<{ pco_item_id: string; title: string }>,
): Array<{ from: string; to: string }> {
  const pool = new Map<string, string[]>()
  for (const item of removed) {
    const key = titleKey(item.title)
    if (!key) continue
    pool.set(key, [...(pool.get(key) ?? []), item.pco_item_id])
  }
  const pairs: Array<{ from: string; to: string }> = []
  for (const item of added) {
    const candidates = pool.get(titleKey(item.title))
    const from = candidates?.shift()
    if (from) pairs.push({ from, to: item.pco_item_id })
  }
  return pairs
}

// ── Two-way PCO note columns ─────────────────────────────────────────────────

const noteKey = (value: string | null | undefined) => (value ?? '').trim().toLowerCase()

/** { category: [note ids] } for an item's PCO notes, in PCO's order. */
export function noteIdsByCategory(notes: Array<{ id: string; category_name: string | null }>) {
  const out: Record<string, string[]> = {}
  for (const note of notes) {
    const category = note.category_name?.trim()
    if (!category) continue
    out[category] = [...(out[category] ?? []), note.id]
  }
  return out
}

/** The value under a category, matched without regard to case. */
export function valueForCategory<T>(map: Record<string, T> | null | undefined, category: string): T | undefined {
  const wanted = noteKey(category)
  for (const [key, value] of Object.entries(map ?? {})) if (noteKey(key) === wanted) return value
  return undefined
}

/** Note text as compared for conflicts: line endings and outer space ignored. */
export function normalizeNote(value: string | null | undefined) {
  return (value ?? '').replace(/\r\n/g, '\n').trim()
}

/**
 * Has the note changed in PCO since the person started editing? `expected` is
 * what they saw; `current` is PCO's text right now.
 */
export function noteChangedSince(expected: string | null | undefined, current: string | null | undefined) {
  return normalizeNote(expected) !== normalizeNote(current)
}

/** Clean an admin-entered PCO note category name (null clears the link). */
export function cleanCategory(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().slice(0, 80)
  return trimmed || null
}

/**
 * The PCO note category a role column stands for: the one an admin set, or
 * else a PCO category with the same name as the column (so a "Graphics"
 * column is the PCO Graphics notes without setup). Null = Sunday Ops cells.
 */
export function effectiveNoteCategory(
  column: { name: string; pco_note_category: string | null },
  categories: string[],
): string | null {
  if (column.pco_note_category?.trim()) return column.pco_note_category.trim()
  const wanted = noteKey(column.name)
  return categories.find(category => noteKey(category) === wanted) ?? null
}
