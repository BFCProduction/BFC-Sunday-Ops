import { assertEquals } from 'jsr:@std/assert@1'
import {
  canCue, cleanBpm, cleanCategory, effectiveNoteCategory, cleanKeys, noteChangedSince, noteIdsByCategory, valueForCategory, cleanWidths, cleanPositions, matchReturningItems, computeStartTimes, detectChanges, editableColumnIds, notesByCategory, positionMatches,
} from './logic.ts'

Deno.test('positionMatches: exact, prefix-less, and team-safe', () => {
  assertEquals(positionMatches('Audio: A1', 'Audio: A1'), true)
  assertEquals(positionMatches('audio:  a1', 'Audio: A1'), true)
  assertEquals(positionMatches('Audio: A1', 'A1'), true)
  assertEquals(positionMatches('Stage Manager', 'Stage Manager'), true)
  assertEquals(positionMatches('Audio: Engineer', 'Video: Engineer'), false)
  assertEquals(positionMatches('Audio: A2', 'Audio: A1'), false)
  assertEquals(positionMatches('', 'A1'), false)
})

Deno.test('editableColumnIds: admins get all, crew get their positions', () => {
  const columns = [
    { id: 'a1', pco_positions: ['Audio: A1', 'Audio: A2'] },
    { id: 'lx', pco_positions: ['Lighting: Designer'] },
    { id: 'none', pco_positions: [] },
  ]
  assertEquals(editableColumnIds(columns, [], true), ['a1', 'lx', 'none'])
  assertEquals(editableColumnIds(columns, ['Audio: A2'], false), ['a1'])
  assertEquals(editableColumnIds(columns, ['Audio: A2', 'Lighting: Designer'], false), ['a1', 'lx'])
  assertEquals(editableColumnIds(columns, ['Video: Graphics'], false), [])
})

Deno.test('computeStartTimes: pre-service counts back, rest counts forward', () => {
  const item = (id: string, length: number, service_position: string | null) => ({
    id, title: id, item_type: 'item', length, sequence: 0, description: null, service_position, key_name: null,
  })
  const starts = computeStartTimes(
    [item('pre', 300, 'pre_service'), item('a', 60, 'during'), item('b', 120, null), item('post', 60, 'post_service')],
    [{ starts_at: '2026-12-20T15:00:00Z', time_type: 'rehearsal' }, { starts_at: '2026-12-20T16:00:00Z', time_type: 'service' }],
  )
  assertEquals(starts.get('pre'), '2026-12-20T15:55:00.000Z')
  assertEquals(starts.get('a'), '2026-12-20T16:00:00.000Z')
  assertEquals(starts.get('b'), '2026-12-20T16:01:00.000Z')
  assertEquals(starts.get('post'), '2026-12-20T16:03:00.000Z')
  assertEquals(computeStartTimes([item('a', 60, null)], []).size, 0)

  // What PCO actually sends: "pre" / "during" / "post".
  const pco = computeStartTimes(
    [item('prayer', 1800, 'pre'), item('online', 0, 'pre'), item('bumper', 60, 'during'), item('after', 60, 'post')],
    [{ starts_at: '2026-12-20T15:00:00Z', time_type: 'service' }],
  )
  assertEquals(pco.get('prayer'), '2026-12-20T14:30:00.000Z')
  assertEquals(pco.get('online'), '2026-12-20T15:00:00.000Z')
  assertEquals(pco.get('bumper'), '2026-12-20T15:00:00.000Z')
  assertEquals(pco.get('after'), '2026-12-20T15:01:00.000Z')
})

Deno.test('notesByCategory joins repeats and skips blanks', () => {
  assertEquals(notesByCategory([
    { category_name: 'Audio', content: 'Lav on pastor' },
    { category_name: 'Audio', content: ' Handheld backup ' },
    { category_name: 'Lighting', content: '' },
    { category_name: null, content: 'x' },
  ]), { Audio: 'Lav on pastor\nHandheld backup' })
})

Deno.test('cleanPositions / cleanKeys validate input', () => {
  assertEquals(cleanPositions([' Audio: A1 ', 'audio: a1', '', 'Stage Manager']), ['Audio: A1', 'Stage Manager'])
  assertEquals(cleanPositions('A1'), null)
  assertEquals(cleanPositions([1]), null)
  assertEquals(cleanKeys(['a', 'a', 'b']), ['a', 'b'])
  assertEquals(cleanKeys([{}]), null)
})

Deno.test('detectChanges: moves, renames, lengths, adds; nothing on first sync', () => {
  const saved = (id: string, title = id, length: number | null = 60, removed_at: string | null = null) =>
    ({ pco_item_id: id, title, length_seconds: length, removed_at })
  const fresh = (id: string, title = id, length: number | null = 60) => ({ pco_item_id: id, title, length_seconds: length })

  assertEquals(detectChanges([], [fresh('a')]).size, 0)

  // Insert + delete only: no false "Moved".
  const insert = detectChanges([saved('a'), saved('b'), saved('c')], [fresh('a'), fresh('new'), fresh('c')])
  assertEquals([...insert.entries()], [['new', 'Added']])

  // Real move: c jumps to the top.
  const moved = detectChanges([saved('a'), saved('b'), saved('c')], [fresh('c'), fresh('a'), fresh('b')])
  assertEquals([...moved.entries()], [['c', 'Moved']])

  const edited = detectChanges([saved('a', 'Welcome', 120)], [fresh('a', 'Welcome + Announcements', 270)])
  assertEquals(edited.get('a'), 'Renamed from "Welcome" · Length 2:00 → 4:30')

  const back = detectChanges([saved('a', 'a', 60, '2026-12-19T00:00:00Z'), saved('b')], [fresh('a'), fresh('b')])
  assertEquals(back.get('a'), 'Back in plan')
})

Deno.test('detectChanges: description and PCO notes edits', () => {
  const base = { pco_item_id: 'a', title: 'a', length_seconds: 60, removed_at: null, description: 'x', pco_notes: { Audio: 'lav' } }
  assertEquals(detectChanges([base], [{ ...base, description: 'y' }]).get('a'), 'Description edited')
  assertEquals(detectChanges([base], [{ ...base, pco_notes: { Audio: 'handheld' } }]).get('a'), 'PCO notes edited')
  assertEquals(detectChanges([base], [{ ...base, pco_notes: { Audio: 'lav' } }]).size, 0)
})

Deno.test('matchReturningItems pairs by title, once each', () => {
  assertEquals(
    matchReturningItems(
      [{ pco_item_id: 'n1', title: 'Offering' }, { pco_item_id: 'n2', title: 'offering!' }, { pco_item_id: 'n3', title: 'New' }],
      [{ pco_item_id: 'o1', title: 'Offering' }, { pco_item_id: 'o2', title: 'Prayer' }],
    ),
    [{ from: 'o1', to: 'n1' }],
  )
})

Deno.test('cleanWidths: clamps pixels, rejects non-objects and bad values', () => {
  assertEquals(cleanWidths({ title: 300.4, 'pco:bpm': 10, a1: 5000 }), { title: 300, 'pco:bpm': 48, a1: 1200 })
  assertEquals(cleanWidths({}), {})
  assertEquals(cleanWidths([]), null)
  assertEquals(cleanWidths(null), null)
  assertEquals(cleanWidths({ title: '300' }), null)
})

Deno.test('cleanBpm: keeps real tempos, drops unset ones', () => {
  assertEquals(cleanBpm(72), 72)
  assertEquals(cleanBpm(128.25), 128.3)
  assertEquals(cleanBpm('96'), 96)
  assertEquals(cleanBpm(0), null)
  assertEquals(cleanBpm(null), null)
  assertEquals(cleanBpm(undefined), null)
})

Deno.test('PCO note columns: ids by category, case-insensitive lookup, conflicts', () => {
  assertEquals(noteIdsByCategory([
    { id: '1', category_name: 'Graphics' }, { id: '2', category_name: 'Lyrics' }, { id: '3', category_name: 'Graphics' },
    { id: '4', category_name: null },
  ]), { Graphics: ['1', '3'], Lyrics: ['2'] })
  assertEquals(valueForCategory({ Graphics: 'lower third' }, 'graphics'), 'lower third')
  assertEquals(valueForCategory({ Graphics: 'x' }, 'Lighting'), undefined)
  assertEquals(noteChangedSince('Lower third\r\nname', ' Lower third\nname '), false)
  assertEquals(noteChangedSince('', undefined), false)
  assertEquals(noteChangedSince('old', 'new'), true)
  assertEquals(cleanCategory('  Graphics '), 'Graphics')
  assertEquals(cleanCategory(''), null)
  assertEquals(cleanCategory(null), null)
  assertEquals(cleanCategory(undefined), undefined)
})

Deno.test('effectiveNoteCategory: explicit link wins, else same-name PCO category', () => {
  const cats = ['Graphics', 'Lyrics']
  assertEquals(effectiveNoteCategory({ name: 'Graphics', pco_note_category: null }, cats), 'Graphics')
  assertEquals(effectiveNoteCategory({ name: 'graphics ', pco_note_category: null }, cats), 'Graphics')
  assertEquals(effectiveNoteCategory({ name: 'A1', pco_note_category: null }, cats), null)
  assertEquals(effectiveNoteCategory({ name: 'Words', pco_note_category: 'Lyrics' }, cats), 'Lyrics')
  assertEquals(effectiveNoteCategory({ name: 'Graphics', pco_note_category: null }, []), null)
})

Deno.test('canCue: admins, or anyone scheduled on the plan', () => {
  assertEquals(canCue(true, []), true)
  assertEquals(canCue(false, ['Producer']), true)
  assertEquals(canCue(false, []), false)
})
