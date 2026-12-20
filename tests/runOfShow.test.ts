import { assertEquals } from 'jsr:@std/assert@1'
import { changeSince, pcoNoteFor, withPcoNote, columnWidth, formatBpm, moveColumn, orderedViewColumns, type RosColumn, type RosItem } from '../src/lib/rosView.ts'

const item = (id: string, notes: Record<string, string> = {}): RosItem => ({
  pco_item_id: id, sequence: 0, title: id, item_type: 'item', length_seconds: 60, description: null,
  service_position: null, key_name: null, computed_starts_at: null, pco_notes: notes, removed_at: null,
  pco_change: null, pco_changed_at: null, synced_at: '2026-12-19T00:00:00Z',
})
const col = (id: string): RosColumn => ({ id, name: id.toUpperCase(), pco_positions: [], can_edit: false })

Deno.test('orderedViewColumns: default order, then the person\'s saved order, new columns last', () => {
  const items = [item('a', { Lighting: 'x' }), item('b', { Audio: 'y' })]
  const columns = [col('a1'), col('lx')]
  assertEquals(
    orderedViewColumns(items, columns, { column_order: [], hidden: [], widths: {} }).map(c => c.key),
    ['pco:start', 'pco:length', 'pco:key', 'pco:bpm', 'a1', 'lx', 'note:Audio', 'note:Lighting'],
  )
  assertEquals(
    orderedViewColumns(items, columns, { column_order: ['lx', 'pco:length'], hidden: [], widths: {} }).map(c => c.key),
    ['lx', 'pco:length', 'pco:start', 'pco:key', 'pco:bpm', 'a1', 'note:Audio', 'note:Lighting'],
  )
})

Deno.test('changeSince flags only changes after the last visit', () => {
  const changed = { pco_change: 'Moved', pco_changed_at: '2026-12-19T10:00:00Z' }
  assertEquals(changeSince(changed, '2026-12-19T09:00:00Z'), 'Moved')
  assertEquals(changeSince(changed, '2026-12-19T11:00:00Z'), null)
  assertEquals(changeSince(changed, null), null)
})

Deno.test('moveColumn puts the dragged column where it was dropped', () => {
  const order = ['a', 'b', 'c', 'd']
  assertEquals(moveColumn(order, 'a', 'c'), ['b', 'c', 'a', 'd'])
  assertEquals(moveColumn(order, 'd', 'b'), ['a', 'd', 'b', 'c'])
  assertEquals(moveColumn(order, 'b', 'b'), order)
  assertEquals(moveColumn(order, 'x', 'b'), order)
})

Deno.test('columnWidth uses the saved width (clamped) or the default', () => {
  assertEquals(columnWidth({}, 'title'), 280)
  assertEquals(columnWidth({}, 'pco:bpm'), 64)
  assertEquals(columnWidth({}, 'some-role-id'), 220)
  assertEquals(columnWidth({ a1: 333 }, 'a1'), 333)
  assertEquals(columnWidth({ a1: 5 }, 'a1'), 48)
  assertEquals(columnWidth(undefined, 'a1'), 220)
})

Deno.test('formatBpm', () => {
  assertEquals(formatBpm(72), '72')
  assertEquals(formatBpm(128.25), '128.3')
  assertEquals(formatBpm(null), '')
  assertEquals(formatBpm(0), '')
})

Deno.test('a role column linked to a PCO note category replaces the read-only PCO column', () => {
  const items = [item('a', { Graphics: 'lower third' }), item('b', { Lyrics: 'v1' })]
  const columns = [{ ...col('gfx'), pco_note_category: 'graphics' }]
  assertEquals(
    orderedViewColumns(items, columns, { column_order: [], hidden: [], widths: {} }).map(c => c.key),
    ['pco:start', 'pco:length', 'pco:key', 'pco:bpm', 'gfx', 'note:Lyrics'],
  )
  assertEquals(pcoNoteFor(items[0], 'GRAPHICS'), 'lower third')
  assertEquals(pcoNoteFor(items[1], 'Graphics'), '')
  assertEquals(withPcoNote(items[0], 'Graphics', ' new ').pco_notes, { Graphics: 'new' })
  assertEquals(withPcoNote(items[0], 'graphics', '').pco_notes, {})
})
