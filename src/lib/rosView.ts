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
  id:            string
  name:          string
  pco_positions: string[]
  can_edit:      boolean
}

export interface RosAdminColumn {
  id:            string
  name:          string
  sort_order:    number
  pco_positions: string[]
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
}

export interface RosLoadResult {
  linked:          boolean
  sync_error:      string | null
  reauth_required: boolean
  is_admin:        boolean
  last_seen_at:    string | null
  my_positions:    string[]
  items:           RosItem[]
  columns:         RosColumn[]
  cells:           RosCell[]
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
]

/** All columns available this week, in the person's saved order (new ones at the end). */
export function orderedViewColumns(items: RosItem[], columns: RosColumn[], prefs: RosPrefs): ViewColumn[] {
  const categories = [...new Set(items.flatMap(item => Object.keys(item.pco_notes ?? {})))].sort()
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

export function formatLength(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
