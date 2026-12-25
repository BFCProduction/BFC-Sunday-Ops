#!/usr/bin/env node
/**
 * BFC Sunday Ops — Attendance sheet sync
 *
 * Sunday Ops is where service data is entered; the "Stream Analytics Master"
 * Google Sheet is the record. This script copies recent 9am/11am Sundays from
 * `service_records` into the sheet:
 *
 *   1. "Sunday Ops" tab (app-owned): one row per service, key "yyyy-mm-dd|9"
 *      or "yyyy-mm-dd|11". Rows inside the sync window are written from the
 *      app; new keys are appended. Rows older than the window are never touched,
 *      so hand corrections to past Sundays stay put.
 *   2. "Attendance" tab (hand-kept): adds a row for any 9am/11am service in the
 *      window that has no row yet (date + service), and fills only EMPTY cells
 *      in In person, Church Online views/unique viewers, Avg watch time,
 *      YouTube views (from scripts/fetch-youtube.js) and Run time. It never
 *      overwrites a typed value and never writes the formula columns (K-P).
 *      Temp and Conditions (M, N) are one formula each, in row 8: a value typed
 *      anywhere below blanks the whole column.
 *   3. "Weather" tab: appends each past hour it does not have yet (temperature
 *      and weather code from Open-Meteo), which those two formulas look up by
 *      date and start time. Any service gets weather this way, midweek ones too.
 *      If Open-Meteo is down, the rest still syncs, the run exits 1 so GitHub
 *      emails it, and the next run fills the missing hours.
 *
 * If Sunday Ops holds two records for the same service, only the one with the
 * most numbers is synced, so a stray blank record can't wipe the real one.
 *
 * After syncing it checks the window's Attendance rows for missing In person,
 * Church Online unique viewers, YouTube views and Run time. With
 * --fail-on-gaps the run exits 1 when any are missing, so GitHub emails the
 * failure. Any error (auth, API, unexpected sheet layout) also exits 1.
 *
 * Usage:
 *   node scripts/sync-attendance-sheet.js                 # last 28 days
 *   node scripts/sync-attendance-sheet.js --days 60
 *   node scripts/sync-attendance-sheet.js --since 2026-12-13
 *   node scripts/sync-attendance-sheet.js --dry-run       # print plan, write nothing
 *   node scripts/sync-attendance-sheet.js --fail-on-gaps
 *
 * Required env:
 *   SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_KEY
 *   GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
 *   (the service account needs edit access to the sheet; RESI already uses it)
 */

import { createClient } from '@supabase/supabase-js'
import { appendFileSync, existsSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { attendanceValues, dropDuplicateRecords, filledCount, isBlank, secsToDayFraction } from './lib/attendance-records.js'
import { getSheetsToken } from './lib/google-sheets-auth.js'
import { fetchHourlyWeather, newWeatherRows, pastDaysNeeded } from './lib/sheet-weather.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

const SHEET_ID = process.env.ATTENDANCE_SHEET_ID || '14mhrHNRkL6GkBxS78xIyAHKEXNrZ_Uy4-KmivuJKxfw'
const ATTENDANCE_TAB = 'Attendance'
const SUNDAY_OPS_TAB = 'Sunday Ops'
const WEATHER_TAB = 'Weather'
const WEATHER_HEADER = ['Hour key', 'Temp (°F)', 'Weather code']
const FIRST_DATA_ROW = 9 // Attendance rows 1–8 are title, entry row and headers
const EXPECTED_HEADERS = {
  A: 'Date', B: 'Start time', C: 'Service', E: 'In person',
  F: 'Church Online views', G: 'Church Online unique viewers',
  H: 'Avg watch time (min)', I: 'YouTube views',
  Q: 'Run time',
}
const SUNDAY_OPS_HEADER = [
  'Key (date|service)', 'Plan title', 'Run time', 'Message run time', 'Flip time',
  'LAeq 15', 'LCeq 15', 'Max dB A slow', 'Max dB C slow', 'Sunday Ops event ID',
]

const SERVICES = {
  regular_9am: { slot: '9', service: 'Traditional', startFraction: 9 / 24 },
  regular_11am: { slot: '11', service: 'Contemporary', startFraction: 11 / 24 },
}

// ─── Args / env ───────────────────────────────────────────────────────────────

function loadLocalEnv() {
  const envPath = join(__dirname, '..', '.env.local')
  if (!existsSync(envPath)) return
  readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const [key, ...rest] = line.split('=')
    if (key?.trim() && rest.length && !process.env[key.trim()]) {
      process.env[key.trim()] = rest.join('=').trim().replace(/^["']|["']$/g, '')
    }
  })
}

function parseArgs(argv) {
  const opts = { days: 28, since: null, dryRun: false, failOnGaps: false }
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split('=')
    const value = () => inline ?? argv[++i]
    if (flag === '--days') opts.days = Number(value())
    else if (flag === '--since') opts.since = value()
    else if (flag === '--dry-run') opts.dryRun = true
    else if (flag === '--fail-on-gaps') opts.failOnGaps = true
    else throw new Error(`Unknown argument: ${argv[i]}`)
  }
  if (opts.since && !/^\d{4}-\d{2}-\d{2}$/.test(opts.since)) throw new Error('--since must be YYYY-MM-DD')
  if (!Number.isFinite(opts.days) || opts.days < 1) throw new Error('--days must be a positive number')
  return opts
}

// ─── Conversions ──────────────────────────────────────────────────────────────

const SHEETS_EPOCH_MS = Date.UTC(1899, 11, 30)
const MS_PER_DAY = 86400000

export function isoToSerial(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - SHEETS_EPOCH_MS) / MS_PER_DAY)
}

export function serialToIso(serial) {
  return new Date(SHEETS_EPOCH_MS + Math.round(serial) * MS_PER_DAY).toISOString().slice(0, 10)
}

// Event names Sunday Ops makes up when no PCO plan is linked are not plan titles.
export function planTitle(name) {
  if (!name) return ''
  if (/^Sunday \d{1,2}:\d{2} [AP]M · /.test(name)) return ''
  return name
}

function todayInChicago() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
}

function addDays(iso, n) {
  return serialToIso(isoToSerial(iso) + n)
}

// ─── Sheets API ───────────────────────────────────────────────────────────────

function sheetsApi(token) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`
  async function call(path, init = {}) {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`Sheets API ${res.status}: ${body?.error?.message ?? res.statusText}`)
    return body
  }
  return {
    get: range => call(`/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`)
      .then(b => b.values ?? []),
    batchUpdateValues: data => call('/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    }),
    batchUpdate: requests => call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) }),
    meta: () => call('?fields=sheets.properties(sheetId,title,gridProperties)'),
  }
}

const colLetter = n => {
  let s = ''
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
const colIndex = letter => letter.split('').reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0) - 1

// ─── Data ─────────────────────────────────────────────────────────────────────

async function loadServiceRecords(supabase, since, through) {
  const { data: records, error } = await supabase
    .from('service_records')
    .select('service_date, service_type, event_id, in_person_attendance, church_online_views, church_online_unique_viewers, church_online_avg_watch_time_secs, youtube_unique_viewers, service_run_time_secs, message_run_time_secs, stage_flip_time_secs, la_eq_15, lc_eq_15, max_db_a_slow, max_db_c_slow')
    .in('service_type', Object.keys(SERVICES))
    .gte('service_date', since)
    .lte('service_date', through)
    .order('service_date')
  if (error) throw new Error(`Supabase service_records: ${error.message}`)

  const eventIds = [...new Set(records.map(r => r.event_id).filter(Boolean))]
  const names = new Map()
  if (eventIds.length) {
    const { data: events, error: evErr } = await supabase.from('events').select('id, name').in('id', eventIds)
    if (evErr) throw new Error(`Supabase events: ${evErr.message}`)
    events.forEach(e => names.set(e.id, e.name))
  }
  return records.map(r => ({ ...r, plan_title: planTitle(names.get(r.event_id)) }))
}

export function sundayOpsRow(r) {
  const svc = SERVICES[r.service_type]
  const num = v => (v == null || v === '' ? '' : Number(v))
  const time = secs => (secs == null || secs === 0 ? '' : secsToDayFraction(secs))
  return [
    `${r.service_date}|${svc.slot}`,
    r.plan_title,
    time(r.service_run_time_secs),
    time(r.message_run_time_secs),
    time(r.stage_flip_time_secs),
    num(r.la_eq_15),
    num(r.lc_eq_15),
    num(r.max_db_a_slow),
    num(r.max_db_c_slow),
    r.event_id ?? '',
  ]
}

// ─── Weather tab ──────────────────────────────────────────────────────────────

async function syncWeather(api, tabProps, dryRun) {
  if (!tabProps) throw new Error(`Sheet is missing the "${WEATHER_TAB}" tab`)
  const saved = await api.get(`${WEATHER_TAB}!A:C`)
  if (WEATHER_HEADER.some((h, i) => saved[0]?.[i] !== h)) {
    throw new Error(`${WEATHER_TAB} tab header changed; not writing weather.`)
  }
  const savedKeys = saved.slice(1).map(row => row[0]).filter(k => typeof k === 'number')
  const nowSecs = Math.floor(Date.now() / 1000)
  const rows = newWeatherRows(await fetchHourlyWeather(pastDaysNeeded(savedKeys, nowSecs)), savedKeys, nowSecs)
  if (!rows.length) {
    console.log('  Weather: already up to date.')
    return
  }
  const first = saved.length + 1
  const last = saved.length + rows.length
  if (dryRun) {
    console.log(`  Weather: ${rows.length} new hours for rows ${first}-${last} not sent (dry run).`)
    return
  }
  const { rowCount } = tabProps.gridProperties
  if (last > rowCount) {
    await api.batchUpdate([{ appendDimension: { sheetId: tabProps.sheetId, dimension: 'ROWS', length: last - rowCount + 10000 } }])
  }
  await api.batchUpdateValues([{ range: `${WEATHER_TAB}!A${first}:C${last}`, values: rows }])
  console.log(`  Weather: added ${rows.length} hours (rows ${first}-${last}).`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  loadLocalEnv()
  const opts = parseArgs(process.argv.slice(2))
  const today = todayInChicago()
  const since = opts.since ?? addDays(today, -opts.days)
  console.log(`Sync window: ${since} → ${today}${opts.dryRun ? ' (dry run)' : ''}`)

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_KEY
  if (!supabaseUrl || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are required')
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

  const token = await getSheetsToken()
  const api = sheetsApi(token)

  const loaded = await loadServiceRecords(supabase, since, today)
  console.log(`Loaded ${loaded.length} 9am/11am service records from Sunday Ops.`)
  const { records, dropped } = dropDuplicateRecords(loaded)
  for (const r of dropped) {
    console.log(`::warning::Skipped a duplicate ${r.service_date} ${r.service_type} record (event ${r.event_id}, ${filledCount(r)} numbers filled in).`)
  }

  // ── Sanity-check sheet layout before writing anything ──
  const meta = await api.meta()
  const sheetProps = Object.fromEntries(meta.sheets.map(s => [s.properties.title, s.properties]))
  if (!sheetProps[ATTENDANCE_TAB] || !sheetProps[SUNDAY_OPS_TAB]) {
    throw new Error(`Sheet is missing the "${ATTENDANCE_TAB}" or "${SUNDAY_OPS_TAB}" tab`)
  }
  const [headerRow] = await api.get(`${ATTENDANCE_TAB}!A8:Q8`)
  for (const [col, expected] of Object.entries(EXPECTED_HEADERS)) {
    const actual = headerRow?.[colIndex(col)]
    if (actual !== expected) throw new Error(`Attendance ${col}8 is "${actual}", expected "${expected}". Layout changed; not writing.`)
  }
  const [opsHeader] = await api.get(`'${SUNDAY_OPS_TAB}'!A1:J1`)
  if (!String(opsHeader?.[0] ?? '').startsWith('Key') || opsHeader?.[9] !== SUNDAY_OPS_HEADER[9]) {
    throw new Error('Sunday Ops tab header changed; not writing.')
  }

  const valueUpdates = []

  // ── 1. Sunday Ops tab ──
  const opsKeys = (await api.get(`'${SUNDAY_OPS_TAB}'!A:A`)).map(r => r[0])
  let opsNextRow = opsKeys.length + 1
  for (const r of records) {
    const row = sundayOpsRow(r)
    const existing = opsKeys.indexOf(row[0])
    const rowNum = existing >= 0 ? existing + 1 : opsNextRow++
    valueUpdates.push({ range: `'${SUNDAY_OPS_TAB}'!A${rowNum}:J${rowNum}`, values: [row] })
    console.log(`  Sunday Ops ${existing >= 0 ? 'update' : 'add   '} row ${rowNum}: ${row[0]} ${row[1] ? `"${row[1]}"` : ''}`)
  }

  // ── 2. Attendance tab ──
  const attendance = await api.get(`${ATTENDANCE_TAB}!A${FIRST_DATA_ROW}:Q`)
  const lastDataIndex = attendance.reduce((last, row, i) => (isBlank(row[0]) ? last : i), -1)
  // Match on date + service. A "Combined" row stands in for either service, and
  // an early Easter Traditional (before 9 AM) is not the 9am service.
  const findRow = (serial, service) => {
    const sameDay = attendance
      .map((row, i) => ({ row, i }))
      .filter(({ row }) => row[0] === serial)
      .filter(({ row }) => !(service === 'Traditional' && typeof row[1] === 'number' && row[1] < 9 / 24))
    const exact = sameDay.find(({ row }) => row[2] === service)
    if (exact) return exact.i
    const combined = sameDay.find(({ row }) => row[2] === 'Combined')
    return combined ? combined.i : -1
  }

  const newRows = []
  for (const r of records) {
    const svc = SERVICES[r.service_type]
    const serial = isoToSerial(r.service_date)
    const values = attendanceValues(r)
    const idx = findRow(serial, svc.service)

    if (idx === -1) {
      newRows.push({ r, svc, serial, values })
      continue
    }
    const rowNum = FIRST_DATA_ROW + idx
    const filled = []
    for (const [col, v] of Object.entries(values)) {
      if (v == null || !isBlank(attendance[idx][colIndex(col)])) continue
      valueUpdates.push({ range: `${ATTENDANCE_TAB}!${col}${rowNum}`, values: [[v]] })
      attendance[idx][colIndex(col)] = v
      filled.push(col)
    }
    if (filled.length) console.log(`  Attendance row ${rowNum} (${r.service_date} ${svc.service}): filled ${filled.join(', ')}`)
  }

  newRows.sort((a, b) => a.serial - b.serial || a.svc.startFraction - b.svc.startFraction)
  const formatRequests = []
  const attendanceSheetId = sheetProps[ATTENDANCE_TAB].sheetId
  let nextRowIndex = lastDataIndex + 1
  for (const { r, svc, serial, values } of newRows) {
    const rowNum = FIRST_DATA_ROW + nextRowIndex
    const aToJ = [serial, svc.startFraction, svc.service, '', values.E ?? '', values.F ?? '', values.G ?? '', values.H ?? '', values.I ?? '', '']
    valueUpdates.push({ range: `${ATTENDANCE_TAB}!A${rowNum}:J${rowNum}`, values: [aToJ] })
    if (values.Q != null) valueUpdates.push({ range: `${ATTENDANCE_TAB}!Q${rowNum}`, values: [[values.Q]] })
    // Copy formats from the row above so dates and times display like the rest.
    formatRequests.push({
      copyPaste: {
        source: { sheetId: attendanceSheetId, startRowIndex: rowNum - 2, endRowIndex: rowNum - 1, startColumnIndex: 0, endColumnIndex: 25 },
        destination: { sheetId: attendanceSheetId, startRowIndex: rowNum - 1, endRowIndex: rowNum, startColumnIndex: 0, endColumnIndex: 25 },
        pasteType: 'PASTE_FORMAT',
      },
    })
    const row = []
    row[0] = serial; row[2] = svc.service
    Object.entries(values).forEach(([col, v]) => { row[colIndex(col)] = v ?? '' })
    attendance[nextRowIndex] = row
    console.log(`  Attendance add row ${rowNum}: ${r.service_date} ${svc.service}`)
    nextRowIndex++
  }

  if (opts.dryRun) {
    console.log(`Dry run: ${valueUpdates.length} range writes and ${formatRequests.length} new Attendance rows not sent.`)
  } else {
    if (formatRequests.length) await api.batchUpdate(formatRequests)
    if (valueUpdates.length) await api.batchUpdateValues(valueUpdates)
    console.log(`Wrote ${valueUpdates.length} ranges; added ${newRows.length} Attendance rows.`)
  }

  // ── 3. Weather tab ── last, so a weather outage can't hold up the numbers.
  try {
    await syncWeather(api, sheetProps[WEATHER_TAB], opts.dryRun)
  } catch (err) {
    console.log(`::error::Weather was not updated: ${err.message}. Attendance synced normally; the next run fills the missing hours.`)
    process.exitCode = 1
  }

  // ── 4. Gap check on the window's Attendance rows ──
  const gaps = []
  const checks = { E: 'In person', G: 'Church Online unique viewers', I: 'YouTube views', Q: 'Run time' }
  for (const r of records) {
    const svc = SERVICES[r.service_type]
    const idx = findRow(isoToSerial(r.service_date), svc.service)
    if (idx === -1) continue
    const missing = Object.entries(checks).filter(([col]) => isBlank(attendance[idx][colIndex(col)])).map(([, label]) => label)
    if (missing.length) gaps.push(`${r.service_date} ${svc.service}: missing ${missing.join(', ')}`)
  }
  const summary = gaps.length
    ? ['### Attendance sheet: missing data', ...gaps.map(g => `- ${g}`)].join('\n')
    : '### Attendance sheet: every Sunday in the window is complete'
  console.log(`\n${summary}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)

  if (opts.failOnGaps && gaps.length) {
    console.error(`\n${gaps.length} service(s) still missing data. Failing so GitHub sends a notification.`)
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(`Attendance sheet sync failed: ${err.message}`)
    process.exit(1)
  })
}
