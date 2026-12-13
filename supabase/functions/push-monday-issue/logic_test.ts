import {
  buildMondayItemName,
  buildMondayColumnValues,
  buildMondayUpdateBody,
  CLAIMABLE_SYNC_STATUSES,
  isMondaySyncComplete,
  isUuid,
  planDoneSync,
  shouldCreateMondayItem,
} from './logic.ts'

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`)
  }
}

Deno.test('validates UUID issue ids', () => {
  assertEquals(isUuid('2bb98b78-b96a-4a06-8c8e-7ee76025ef31'), true)
  assertEquals(isUuid('not-an-issue-id'), false)
})

Deno.test('normalizes and truncates Monday item names', () => {
  assertEquals(buildMondayItemName('  Audio   console offline  ', 'High'), 'Audio console offline')
  assertEquals(buildMondayItemName(' '.repeat(4), 'Critical'), 'Critical')

  const longName = buildMondayItemName('x'.repeat(100), 'Low')
  assertEquals(longName.length, 80)
  assertEquals(longName.endsWith('...'), true)
})

Deno.test('builds the canonical issue update with numbered photos', () => {
  assertEquals(
    buildMondayUpdateBody(
      '  Replace the failed cable.  ',
      'Medium',
      '2bb98b78-b96a-4a06-8c8e-7ee76025ef31',
      ['https://example.com/one.jpg', 'https://example.com/two.jpg'],
    ),
    [
      'Severity: Medium',
      'Issue ID: 2bb98b78-b96a-4a06-8c8e-7ee76025ef31',
      '',
      'Replace the failed cable.',
      '',
      'Photos:',
      '1. https://example.com/one.jpg',
      '2. https://example.com/two.jpg',
    ].join('\n'),
  )
})

Deno.test('retries claim failed work and reuse a previously-created item', () => {
  assertEquals(CLAIMABLE_SYNC_STATUSES.includes('failed'), true)
  assertEquals(isMondaySyncComplete('failed'), false)
  assertEquals(isMondaySyncComplete('synced'), true)
  assertEquals(shouldCreateMondayItem(null), true)
  assertEquals(shouldCreateMondayItem('1234567890'), false)
})

Deno.test('stores the Sunday Ops issue id in Monday column values', () => {
  assertEquals(
    buildMondayColumnValues('text_issue_id', '2bb98b78-b96a-4a06-8c8e-7ee76025ef31', 'status', 'High'),
    JSON.stringify({
      text_issue_id: '2bb98b78-b96a-4a06-8c8e-7ee76025ef31',
      status: { label: 'High' },
    }),
  )
})

Deno.test('includes the reporter in the Monday update when known', () => {
  const body = buildMondayUpdateBody('Cam 4 drops', 'High', 'abc', [], 'Sam Lee')
  assertEquals(body.split('\n').slice(0, 3), ['Severity: High', 'Logged by: Sam Lee', 'Issue ID: abc'])
  assertEquals(buildMondayUpdateBody('x', 'Low', 'abc', [], '  ').includes('Logged by'), false)
})

Deno.test('plans Done sync without re-resolving reopened issues', () => {
  const now = '2026-12-13T15:00:00.000Z'
  const rows = [
    { id: 'open-done', monday_item_id: '1', resolved_at: null, monday_done_at: null },
    { id: 'resolved-done', monday_item_id: '2', resolved_at: '2026-12-01T00:00:00Z', monday_done_at: null },
    { id: 'reopened', monday_item_id: '3', resolved_at: null, monday_done_at: '2026-12-10T00:00:00Z' },
    { id: 'undone', monday_item_id: '4', resolved_at: '2026-12-10T00:00:00Z', monday_done_at: '2026-12-10T00:00:00Z' },
    { id: 'open', monday_item_id: '5', resolved_at: null, monday_done_at: null },
    { id: 'deleted', monday_item_id: '6', resolved_at: null, monday_done_at: '2026-12-10T00:00:00Z' },
  ]
  const changes = planDoneSync(rows, new Set(['1', '2', '3']), new Set(['1', '2', '3', '4', '5']), now)
  assertEquals(changes, [
    { id: 'open-done', monday_done_at: now, resolved_at: now },
    { id: 'resolved-done', monday_done_at: now },
    { id: 'undone', monday_done_at: null },
  ])
})
