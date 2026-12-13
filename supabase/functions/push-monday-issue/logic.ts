export type IssueSeverity = 'Low' | 'Medium' | 'High' | 'Critical'
export type MondaySyncStatus = 'not_requested' | 'pending' | 'syncing' | 'synced' | 'failed'

export const CLAIMABLE_SYNC_STATUSES = ['not_requested', 'pending', 'failed'] as const

export function isMondaySyncComplete(status: MondaySyncStatus) {
  return status === 'synced'
}

export function shouldCreateMondayItem(itemId: string | null) {
  return !itemId
}

export function buildMondayColumnValues(
  issueIdColumnId: string,
  issueId: string,
  statusColumnId: string | undefined,
  severity: IssueSeverity,
) {
  const values: Record<string, unknown> = {
    [issueIdColumnId]: issueId,
  }
  if (statusColumnId) values[statusColumnId] = { label: severity }
  return JSON.stringify(values)
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function buildMondayItemName(title: string, severity: IssueSeverity) {
  const trimmed = title.trim().replace(/\s+/g, ' ')
  const snippet = trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed
  return snippet || severity
}

export function buildMondayUpdateBody(
  description: string,
  severity: IssueSeverity,
  issueId: string,
  photoUrls: string[] = [],
  reporterName: string | null = null,
) {
  const reporter = reporterName?.trim()
  const lines = [
    `Severity: ${severity}`,
    ...(reporter ? [`Logged by: ${reporter}`] : []),
    `Issue ID: ${issueId}`,
    '',
    description.trim(),
  ]
  if (photoUrls.length > 0) {
    lines.push('', photoUrls.length === 1 ? 'Photo:' : 'Photos:')
    photoUrls.forEach((url, index) => lines.push(`${index + 1}. ${url}`))
  }
  return lines.join('\n')
}

export interface DoneSyncRow {
  id: string
  monday_item_id: string
  resolved_at: string | null
  monday_done_at: string | null
}

export interface DoneSyncChange {
  id: string
  monday_done_at: string | null
  resolved_at?: string
}

/**
 * Decide which issues change after reading their Monday items.
 * doneItemIds: Monday item ids whose Status is Done.
 * seenItemIds: Monday item ids the API returned (deleted items are absent and left alone).
 */
export function planDoneSync(
  rows: DoneSyncRow[],
  doneItemIds: Set<string>,
  seenItemIds: Set<string>,
  nowIso: string,
): DoneSyncChange[] {
  const changes: DoneSyncChange[] = []
  for (const row of rows) {
    if (!seenItemIds.has(row.monday_item_id)) continue
    const isDone = doneItemIds.has(row.monday_item_id)
    if (isDone && !row.monday_done_at) {
      changes.push(row.resolved_at
        ? { id: row.id, monday_done_at: nowIso }
        : { id: row.id, monday_done_at: nowIso, resolved_at: nowIso })
    } else if (!isDone && row.monday_done_at) {
      changes.push({ id: row.id, monday_done_at: null })
    }
  }
  return changes
}
