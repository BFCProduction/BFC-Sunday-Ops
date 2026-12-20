import { assertEquals } from 'jsr:@std/assert@1'
import {
  assignOverrideFiles,
  assignTypeFolderFiles,
  churchToday,
  driveIsNewer,
  folderDate,
  parseDocName,
  supportedReason,
  tabHintsForTime,
} from '../scripts/lib/docs-matching.js'

const nine = { id: 'e9', event_date: '2026-12-20', event_time: '09:00:00' }
const eleven = { id: 'e11', event_date: '2026-12-20', event_time: '11:00:00' }
const next9 = { id: 'n9', event_date: '2026-12-27', event_time: '09:00:00' }
const past9 = { id: 'p9', event_date: '2026-12-13', event_time: '09:00:00' }
const ids = (r: { events: { id: string }[] }) => r.events.map(e => e.id)

Deno.test('names: service suffix, whole-event, standing IO, folder date', () => {
  assertEquals(parseDocName('2026.12.20.2 - Stage Plot.pdf')?.serviceNumber, 2)
  assertEquals(parseDocName('2026.12.20.1 - Run Sheets.pdf')?.docType, 'run_sheet')
  assertEquals(parseDocName('2026.12.16 - CR Stage Plot.pdf'), {
    date: '2026-12-16', serviceNumber: null, description: 'CR Stage Plot', docType: 'stage_plot', standing: false,
  })
  assertEquals(parseDocName('Sunday Mornings - IO')?.standing, true)
  assertEquals(parseDocName('Celebrate Recovery - IO')?.docType, 'input_list')
  assertEquals(parseDocName('Weekly Graphics - Master'), null)
  assertEquals(parseDocName('Sing Joy 2026 - Run Sheets.pdf', '2026-12-13')?.date, '2026-12-13')
  assertEquals(folderDate('2026.04.03-05 - Holy Week'), '2026-04-03')
  assertEquals(folderDate('Vectorworks'), null)
})

Deno.test('type folder: .1/.2 pick the service, no suffix goes to every service that day', () => {
  const files = [
    { id: 'a', name: '2026.12.20.1 - Stage Plot.pdf' },
    { id: 'b', name: '2026.12.20.2 - Stage Plot.pdf' },
    { id: 'c', name: '2026.12.20 - Orders.pdf' },
    { id: 'd', name: '2026.12.27.2 - Run Sheets.pdf' },
  ]
  const { assigned, skipped } = assignTypeFolderFiles(files, [eleven, nine, next9], '2026-12-19')
  assertEquals(assigned.map(ids), [['e9'], ['e11'], ['e9', 'e11']])
  assertEquals(skipped.map(s => s.reason), ['no service .2 on 2026-12-27'])
})

Deno.test('type folder: single-service ministries use plain dates', () => {
  const cr = { id: 'cr', event_date: '2026-12-22', event_time: '18:30:00' }
  const { assigned } = assignTypeFolderFiles([{ id: 'x', name: '2026.12.22 - CR Stage Plot.pdf' }], [cr], '2026-12-19')
  assertEquals(assigned.map(ids), [['cr']])
})

Deno.test('standing IO goes to the next event date only', () => {
  const { assigned } = assignTypeFolderFiles([{ id: 'io', name: 'Sunday Mornings - IO' }], [next9, nine, eleven], '2026-12-19')
  assertEquals(assigned.map(ids), [['e9', 'e11']])
})

Deno.test('past events are frozen; today is still live', () => {
  const files = [{ id: 'a', name: '2026.12.13.1 - Stage Plot.pdf' }, { id: 'b', name: '2026.12.20.1 - Stage Plot.pdf' }]
  const { assigned, skipped } = assignTypeFolderFiles(files, [past9, nine], '2026-12-20')
  assertEquals(assigned.map(ids), [['e9']])
  assertEquals(skipped[0].reason, 'no upcoming event on 2026-12-13')
})

Deno.test('event folder: every file counts; .N only splits when services share the folder', () => {
  const sj = { id: 'sj', event_date: '2026-12-13', event_time: '17:00:00' }
  const files = [
    { id: 'a', name: 'Sing Joy 2026 - Run Sheets.pdf' },
    { id: 'b', name: '2026.12.13 - SJ Stage Plot.pdf' },
    { id: 'c', name: 'SJ Stage Design - VW.png' },
  ]
  assertEquals(assignOverrideFiles(files, sj, [sj]).assigned.length, 3)

  const ce1 = { id: 'ce1', event_date: '2026-12-24', event_time: '15:00:00' }
  const ce2 = { id: 'ce2', event_date: '2026-12-24', event_time: '17:00:00' }
  const both = [{ id: 'x', name: '2026.12.24.1 - Run Sheets.pdf' }, { id: 'y', name: '2026.12.24.2 - Run Sheets.pdf' }, { id: 'z', name: 'Orders.pdf' }]
  assertEquals(assignOverrideFiles(both, ce2, [ce1, ce2]).assigned.map(a => a.file.id), ['y', 'z'])
})

Deno.test('file types and sizes', () => {
  assertEquals(supportedReason('application/pdf', '2000000'), null)
  assertEquals(supportedReason('application/vnd.google-apps.spreadsheet', undefined), null)
  assertEquals(supportedReason('application/octet-stream', '100') !== null, true)
  assertEquals(supportedReason('application/pdf', String(66 * 1024 * 1024)) !== null, true)
})

Deno.test('replaced files re-sync; church date; tab hints', () => {
  assertEquals(driveIsNewer('2026-12-15T00:00:00Z', '2026-12-16T00:00:00Z'), true)
  assertEquals(driveIsNewer('2026-12-16T00:00:00Z', '2026-12-15T00:00:00Z'), false)
  assertEquals(driveIsNewer(null, null), true)
  assertEquals(churchToday(new Date('2026-12-21T04:30:00Z')), '2026-12-20')
  assertEquals(tabHintsForTime('09:00:00'), ['9am', '9:00', '9 am', '900'])
  assertEquals(tabHintsForTime('18:30:00'), ['6pm', '6:30', '6 pm', '630'])
})
