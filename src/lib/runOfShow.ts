import { ApiError } from './adminApi'
import type { RosAdminColumn, RosCell, RosLoadResult, RosPrefs } from './rosView'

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
  call<{ cells: RosCell[] }>(token, { action: 'cells', event_id: eventId }).then(r => r.cells)

export const saveRosCell = (token: string, eventId: string, itemId: string, columnId: string, value: string) =>
  call<{ cell: RosCell | null }>(token, { action: 'save_cell', event_id: eventId, pco_item_id: itemId, column_id: columnId, value })
    .then(r => r.cell)

export const saveRosPrefs = (token: string, prefs: RosPrefs) =>
  call<{ prefs: RosPrefs }>(token, { action: 'save_prefs', ...prefs }).then(r => r.prefs)

export const listRosColumns = (token: string) =>
  call<{ columns: RosAdminColumn[]; known_positions: string[] }>(token, { action: 'columns' })

export const saveRosColumn = (token: string, column: { id?: string; name: string; pco_positions: string[]; sort_order?: number }) =>
  call<{ column: RosAdminColumn }>(token, { action: 'save_column', ...column }).then(r => r.column)

export const archiveRosColumn = (token: string, id: string, archived: boolean) =>
  call<{ column: RosAdminColumn }>(token, { action: 'archive_column', id, archived }).then(r => r.column)
