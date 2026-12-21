import { ApiError } from './adminApi'
import type { RosAdminColumn, RosCell, RosLive, RosLoadResult, RosPrefs } from './rosView'

export * from './rosView'

// Client for the run-of-show edge function (Rundown-style Run of Service).
// PCO owns the order; crew notes go in role columns, one cell per item.

async function call<T>(sessionToken: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/run-of-show`, {
    method: 'POST',
    headers: {
      'Authorization':   `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      'Content-Type':    'application/json',
      'x-session-token': sessionToken,
    },
    body: JSON.stringify(body),
  })
  const payload = await response.json().catch(() => ({})) as { error?: unknown; code?: unknown }
  if (!response.ok) {
    throw new ApiError(
      typeof payload.error === 'string' ? payload.error : `Run of Service request failed (${response.status})`,
      { code: typeof payload.code === 'string' ? payload.code : null, status: response.status },
    )
  }
  return payload as T
}

export const loadRunOfShow = (token: string, eventId: string, markSeen = true) =>
  call<RosLoadResult>(token, { action: 'load', event_id: eventId, mark_seen: markSeen })

export const loadRosCells = (token: string, eventId: string) =>
  call<{ cells: RosCell[]; live?: RosLive }>(token, { action: 'cells', event_id: eventId })

/** Make an item the live one for everyone (null ends the service). */
export const setRosLive = (token: string, eventId: string, itemId: string | null) =>
  call<{ live: RosLive }>(token, { action: 'set_live', event_id: eventId, pco_item_id: itemId }).then(r => r.live)

export const saveRosCell = (token: string, eventId: string, itemId: string, columnId: string, value: string) =>
  call<{ cell: RosCell | null }>(token, { action: 'save_cell', event_id: eventId, pco_item_id: itemId, column_id: columnId, value })
    .then(r => r.cell)

/**
 * Save a cell in a column linked to a PCO note category: goes to Planning
 * Center with the person's own PCO login. `expected` is the text they started
 * from; if PCO changed since, it fails with code "pco_conflict".
 */
export const savePcoNoteCell = (token: string, eventId: string, itemId: string, columnId: string, value: string, expected: string) =>
  call<{ note: { category: string; value: string } }>(token, {
    action: 'save_cell', event_id: eventId, pco_item_id: itemId, column_id: columnId, value, expected,
  }).then(r => r.note)

/** Save a PCO note category that no role column is linked to (admins). */
export const savePcoNote = (token: string, eventId: string, itemId: string, category: string, value: string, expected: string) =>
  call<{ note: { category: string; value: string } }>(token, {
    action: 'save_note', event_id: eventId, pco_item_id: itemId, category, value, expected,
  }).then(r => r.note)

export const saveRosPrefs = (token: string, prefs: RosPrefs) =>
  call<{ prefs: RosPrefs }>(token, { action: 'save_prefs', ...prefs }).then(r => r.prefs)

export const listRosColumns = (token: string) =>
  call<{ columns: RosAdminColumn[]; known_positions: string[]; known_note_categories?: string[] }>(token, { action: 'columns' })

export const saveRosColumn = (token: string, column: { id?: string; name: string; pco_positions: string[]; sort_order?: number; pco_note_category?: string | null }) =>
  call<{ column: RosAdminColumn }>(token, { action: 'save_column', ...column }).then(r => r.column)

export const archiveRosColumn = (token: string, id: string, archived: boolean) =>
  call<{ column: RosAdminColumn }>(token, { action: 'archive_column', id, archived }).then(r => r.column)
