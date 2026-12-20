// Run of Service data types and view helpers (no network; unit tested).
// The edge function client is in runOfShow.ts.

export interface RosItem {
  pco_item_id:        string
  sequence:           number
  title:              string
  item_type:          string  // 'song' | 'header' | 'item' | 'media'
  length_seconds:     number | null
  description:        string | null
  service_position:   string | null
  key_name:           string | null
  bpm?:               number | null  // song arrangement BPM from PCO
  computed_starts_at: string | null
  pco_notes:          Record<string, string>
  removed_at:         string | null
  pco_change:         string | null  // e.g. "Moved", "Length 3:00 → 4:30"
  pco_changed_at:     string | null
  synced_at:          string
}

/**
 * The item's PCO change label if it changed after `since` (when this person
 * last opened the rundown). Nothing is flagged on someone's first visit.
 */
export function changeSince(item: Pick<RosItem, 'pco_change' | 'pco_changed_at'>, since: string | null): string | null {
  if (!since || !item.pco_change || !item.pco_changed_at) return null
  return Date.parse(item.pco_changed_at) > Date.parse(since) ? item.pco_change : null
}

export interface RosColumn {
  id:                 string
  name:               string
  pco_positions:      string[]
  /** Set when this column IS a PCO item-note category, edited both ways. */
  pco_note_category?: string | null
  can_edit:           boolean
}

export interface RosAdminColumn {
  id:            string
  name:          string
  sort_order:    number
  pco_positions: string[]
  pco_note_category?: string | null
  archived_at:   string | null
}

export interface RosCell {
  pco_item_id: string
  column_id:   string
  value:       string
  updated_at:  string
  updated_by:  string | null
}

export interface RosPrefs {
  column_order: string[]
  hidden:       string[]
  widths:       Record<string, number>  // column key (or TITLE_KEY) → pixels
}

/** The live item, set by hand (ros_event_live). */
export interface RosLive {
  item_id:    string | null
  started_at: string | null
  updated_by: string | null
  server_now: string
}

export interface RosLoadResult {
  linked:          boolean
  sync_error:      string | null
  reauth_required: boolean
  is_admin:        boolean
  /** May edit PCO note columns that no role column is linked to (admins). */
  can_edit_pco_notes?: boolean
  last_seen_at:    string | null
  my_positions:    string[]
  items:           RosItem[]
  columns:         RosColumn[]
  cells:           RosCell[]
  /** Missing until the function that keeps the live item is deployed. */
  live?:           RosLive
  /** May press Start / Next / Back / End (admins and anyone on the plan). */
  can_cue?:        boolean
  prefs:           RosPrefs
}

// ── View columns ─────────────────────────────────────────────────────────────
// Every column on the grid has a stable key: PCO fields are "pco:<field>",
// PCO item-note categories are "note:<category>", role columns use their id.
// Title is always first and can't be hidden.

export interface ViewColumn {
  key:      string
  label:    string
  kind:     'pco' | 'note' | 'role'
  column?:  RosColumn
  category?: string
}

export const PCO_VIEW_COLUMNS: ViewColumn[] = [
  { key: 'pco:start',  label: 'Start',  kind: 'pco' },
  { key: 'pco:length', label: 'Length', kind: 'pco' },
  { key: 'pco:key',    label: 'Key',    kind: 'pco' },
  { key: 'pco:bpm',    label: 'BPM',    kind: 'pco' },
]

// ── Column widths (personal, dragged like Google Sheets) ─────────────────────

export const TITLE_KEY = 'title'
export const MIN_COLUMN_WIDTH = 48
export const MAX_COLUMN_WIDTH = 1200

const DEFAULT_WIDTHS: Record<string, number> = {
  [TITLE_KEY]: 280, 'pco:start': 88, 'pco:length': 72, 'pco:key': 64, 'pco:bpm': 64,
}

export function defaultColumnWidth(key: string): number {
  return DEFAULT_WIDTHS[key] ?? 220
}

export function clampColumnWidth(width: number): number {
  return Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width)))
}

/** The person's width for a column, or its default. */
export function columnWidth(widths: Record<string, number> | undefined, key: string): number {
  const saved = widths?.[key]
  return typeof saved === 'number' && Number.isFinite(saved) ? clampColumnWidth(saved) : defaultColumnWidth(key)
}

/**
 * Move one column to where another one is, in the person's full order
 * (hidden columns included, so they keep their place when shown again).
 */
export function moveColumn(order: string[], from: string, to: string): string[] {
  const fromIndex = order.indexOf(from)
  const toIndex = order.indexOf(to)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return order
  const next = [...order]
  next.splice(fromIndex, 1)
  next.splice(toIndex, 0, from)
  return next
}

export function formatBpm(bpm: number | null | undefined): string {
  if (bpm == null || !Number.isFinite(bpm) || bpm <= 0) return ''
  return String(Math.round(bpm * 10) / 10)
}

/** All columns available this week, in the person's saved order (new ones at the end). */
export function orderedViewColumns(items: RosItem[], columns: RosColumn[], prefs: RosPrefs): ViewColumn[] {
  // A PCO note category linked to a role column shows only as that column.
  const linked = new Set(columns.map(column => column.pco_note_category?.trim().toLowerCase()).filter(Boolean))
  const categories = [...new Set(items.flatMap(item => Object.keys(item.pco_notes ?? {})))]
    .filter(category => !linked.has(category.trim().toLowerCase()))
    .sort()
  const all: ViewColumn[] = [
    ...PCO_VIEW_COLUMNS,
    ...columns.map(column => ({ key: column.id, label: column.name, kind: 'role' as const, column })),
    ...categories.map(category => ({ key: `note:${category}`, label: `PCO: ${category}`, kind: 'note' as const, category })),
  ]
  const rank = new Map(prefs.column_order.map((key, index) => [key, index]))
  return all
    .map((column, index) => ({ column, index }))
    .sort((a, b) => (rank.get(a.column.key) ?? 1000 + a.index) - (rank.get(b.column.key) ?? 1000 + b.index))
    .map(entry => entry.column)
}

/** An item's PCO note for a category, matched without regard to case. */
export function pcoNoteFor(item: Pick<RosItem, 'pco_notes'>, category: string): string {
  const wanted = category.trim().toLowerCase()
  for (const [key, value] of Object.entries(item.pco_notes ?? {})) if (key.trim().toLowerCase() === wanted) return value
  return ''
}

/** The item with its note for a category replaced (after saving it to PCO). */
export function withPcoNote<T extends Pick<RosItem, 'pco_notes'>>(item: T, category: string, value: string): T {
  const wanted = category.trim().toLowerCase()
  const notes = Object.fromEntries(Object.entries(item.pco_notes ?? {}).filter(([key]) => key.trim().toLowerCase() !== wanted))
  if (value.trim()) notes[category] = value.trim()
  return { ...item, pco_notes: notes }
}

export function formatLength(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
