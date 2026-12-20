#!/usr/bin/env node
/**
 * sync-production-docs.js
 *
 * Fills each upcoming event's Docs tab (its Production Documents module) from
 * Google Drive:
 *   - Every event type can link to a Drive folder (service_types.docs_drive_folder_id,
 *     set in Settings > Docs). Sunday 9:00 and 11:00 share "01 Sunday Mornings";
 *     Celebrate Recovery, BFC Students and BFC College have their own.
 *   - An event can point at its own folder instead (events.docs_drive_folder_id,
 *     set on the event's Docs tab) — used for special events kept in "05 Events".
 *   - Shortcuts are followed, including shortcuts to whole folders.
 *   - Names follow "YYYY.MM.DD.N - Name" (.1 first service, .2 second) or
 *     "YYYY.MM.DD - Name" (every service that day); see scripts/lib/docs-matching.js.
 *   - A file replaced in Drive is copied again; a file removed from Drive is
 *     dropped from events after today.
 *   - Past events are frozen: once an event's date has passed, its copies are
 *     never changed again. That frozen copy is the event's history in the app.
 *
 * Files are copied into Supabase Storage (bucket production-docs) and recorded
 * in production_docs. Google files are exported as PDF so they open on phones
 * without a Google sign-in. Set designs, video, audio etc. stay in Drive.
 *
 * Usage:
 *   node scripts/sync-production-docs.js              # sync upcoming events
 *   node scripts/sync-production-docs.js --dry-run    # preview without writing
 *   node scripts/sync-production-docs.js --force      # re-copy even if unchanged
 *
 * Required environment variables:
 *   SUPABASE_URL                          (or VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_KEY                  (service role key — not the anon key)
 *   GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL
 *   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
 *
 * The service account needs Viewer access to every linked folder. "Anyone with
 * the link can view" counts; a shortcut to a private file needs that file shared.
 */

import { createClient }      from '@supabase/supabase-js'
import { google }            from 'googleapis'
import { createPrivateKey }  from 'crypto'
import { existsSync, readFileSync } from 'fs'
import { join, dirname }     from 'path'
import { fileURLToPath }     from 'url'
import {
  assignOverrideFiles,
  assignTypeFolderFiles,
  churchToday,
  driveIsNewer,
  folderDate,
  supportedReason,
  tabHintsForTime,
} from './lib/docs-matching.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Load .env.local — walk up from script dir until we find one ───────────────
try {
  let dir = __dirname
  for (let i = 0; i < 5; i++) {
    const envPath = join(dir, '.env.local')
    if (existsSync(envPath)) {
      const raw = readFileSync(envPath, 'utf8')
      // Parse carefully: values may span multiple lines if quoted, or contain
      // literal \n sequences. We read line-by-line and accumulate quoted values.
      let currentKey = null
      let currentVal = []
      let inMultiline = false

      for (const line of raw.split('\n')) {
        if (inMultiline) {
          // Inside a double-quoted value spanning multiple lines
          if (line.endsWith('"')) {
            currentVal.push(line.slice(0, -1))
            process.env[currentKey] = currentVal.join('\n')
            inMultiline = false; currentKey = null; currentVal = []
          } else {
            currentVal.push(line)
          }
        } else {
          const eqIdx = line.indexOf('=')
          if (eqIdx < 1) continue
          const key = line.slice(0, eqIdx).trim()
          let val = line.slice(eqIdx + 1).trim()
          if (val.startsWith('"') && !val.endsWith('"')) {
            // Multi-line quoted value
            inMultiline = true; currentKey = key; currentVal = [val.slice(1)]
          } else {
            // Strip surrounding quotes if present
            if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1)
            // Convert literal \n sequences to real newlines (common in private keys)
            val = val.replace(/\\n/g, '\n')
            process.env[key] = val
          }
        }
      }
      break
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
} catch {}

// ── Config ────────────────────────────────────────────────────────────────────

const SUPABASE_URL  = process.env.SUPABASE_URL  || process.env.VITE_SUPABASE_URL
const SUPABASE_KEY  = process.env.SUPABASE_SERVICE_KEY

const DRY_RUN = process.argv.includes('--dry-run')
const FORCE   = process.argv.includes('--force')

// ── Validation ────────────────────────────────────────────────────────────────

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_KEY are required.')
  process.exit(1)
}

function maybeJsonParse(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function unwrapQuotedEnvValue(raw) {
  let value = raw.trim()
  const parsed = maybeJsonParse(value)
  if (typeof parsed === 'string') return parsed
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1)
  }
  return value
}

function decodeBase64ServiceAccount(value) {
  const compact = value.replace(/\s/g, '')
  if (!compact || compact.includes('-----BEGIN')) return null
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) return null

  try {
    const decoded = Buffer.from(compact, 'base64').toString('utf8').trim()
    return decoded.includes('-----BEGIN') || decoded.startsWith('{') ? decoded : null
  } catch {
    return null
  }
}

function readServiceAccountCredentials() {
  const rawEmail = process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL?.trim()
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_SERVICE_ACCOUNT_CREDENTIALS

  let jsonCandidate = rawJson ? unwrapQuotedEnvValue(rawJson) : null
  if (!jsonCandidate && rawKey) {
    const unwrappedKey = unwrapQuotedEnvValue(rawKey)
    const decoded = decodeBase64ServiceAccount(unwrappedKey)
    const maybeJson = decoded ?? unwrappedKey
    if (maybeJson.trim().startsWith('{')) jsonCandidate = maybeJson
  }

  const parsedJson = jsonCandidate ? maybeJsonParse(jsonCandidate) : null
  const email = rawEmail || parsedJson?.client_email
  const keySource = parsedJson?.private_key || rawKey

  if (!keySource) return { email, key: null }

  let key = unwrapQuotedEnvValue(keySource)
  key = decodeBase64ServiceAccount(key) ?? key

  const parsedKeyJson = key.trim().startsWith('{') ? maybeJsonParse(key) : null
  if (parsedKeyJson?.private_key) {
    return {
      email: email || parsedKeyJson.client_email,
      key: parsedKeyJson.private_key.replace(/\\n/g, '\n').trim(),
    }
  }

  return {
    email,
    key: key.replace(/\\n/g, '\n').trim(),
  }
}

const { email: SA_EMAIL, key: SA_KEY } = readServiceAccountCredentials()

if (!SA_EMAIL || !SA_KEY) {
  console.error(
    'Error: GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY are required.\n' +
    'The service account must have Viewer access to the linked Docs folders in Google Drive.'
  )
  process.exit(1)
}

try {
  createPrivateKey(SA_KEY)
} catch (err) {
  console.error(
    'Error: GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY could not be parsed as a private key.\n' +
    'Store either the service-account JSON private_key value, the full service-account JSON in GOOGLE_SERVICE_ACCOUNT_JSON, ' +
    'or a base64-encoded version of one of those values.\n' +
    `OpenSSL said: ${err.message}`
  )
  process.exit(1)
}

// ── Clients ───────────────────────────────────────────────────────────────────

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

const auth = new google.auth.JWT(SA_EMAIL, null, SA_KEY, [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
])
// node-fetch (gaxios v6's client) mishandles gzip responses on GitHub runners ("Premature close"); use native fetch
auth.transporter.defaults = { ...auth.transporter.defaults, fetchImplementation: globalThis.fetch }
const drive  = google.drive({ version: 'v3', auth })
const sheets = google.sheets({ version: 'v4', auth })


// ── Drive ─────────────────────────────────────────────────────────────────────

const FOLDER_MIME      = 'application/vnd.google-apps.folder'
const SHORTCUT_MIME    = 'application/vnd.google-apps.shortcut'
const SHEET_MIME       = 'application/vnd.google-apps.spreadsheet'
const WORKSPACE_PREFIX = 'application/vnd.google-apps.'
const FILE_FIELDS      = 'id, name, mimeType, size, modifiedTime, webViewLink'
/** How far below a linked folder the sync looks (dated subfolders, shortcut folders). */
const MAX_DEPTH        = 2

/** Drive answers 404 for files the service account can't see; say how to fix it. */
function describeDriveError(err) {
  const notFound = err?.code === 404 || err?.status === 404 || /file not found/i.test(err?.message ?? '')
  if (!notFound) return err?.message ?? String(err)
  return `${err.message} — the service account can't open this. ` +
    `Share it (Viewer) with ${SA_EMAIL}. A shortcut in the folder doesn't share the file it points to.`
}

/**
 * Every file under a folder, following subfolders and shortcuts (to files and
 * to folders) up to MAX_DEPTH. A file keeps the name it has in the folder (a
 * shortcut's own name) but carries its target's ID, type and modified time.
 * Undated files take the date of the nearest dated folder above them.
 * Throws if a folder can't be listed; a shortcut whose target can't be read is
 * returned with `error` set so the run fails without dropping that file's copy.
 */
async function listFolderFiles(folderId, depth = 0, inheritedDate = null, visited = new Set()) {
  if (visited.has(folderId)) return []
  visited.add(folderId)
  const files = []
  let pageToken = null
  do {
    const { data } = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: `nextPageToken, files(${FILE_FIELDS}, shortcutDetails(targetId, targetMimeType))`,
      pageSize: 100,
      ...(pageToken ? { pageToken } : {}),
    })
    for (const item of data.files ?? []) {
      const childDate = folderDate(item.name) ?? inheritedDate
      if (item.mimeType === FOLDER_MIME) {
        if (depth < MAX_DEPTH) files.push(...await listFolderFiles(item.id, depth + 1, childDate, visited))
        continue
      }
      if (item.mimeType === SHORTCUT_MIME) {
        const targetId = item.shortcutDetails?.targetId
        if (!targetId) continue
        if (item.shortcutDetails?.targetMimeType === FOLDER_MIME) {
          if (depth < MAX_DEPTH) files.push(...await listFolderFiles(targetId, depth + 1, childDate, visited))
          continue
        }
        try {
          const { data: target } = await drive.files.get({ fileId: targetId, fields: FILE_FIELDS })
          files.push({ ...target, name: item.name, inheritedDate, viaShortcut: true })
        } catch (err) {
          files.push({ id: targetId, name: item.name, mimeType: item.shortcutDetails?.targetMimeType, inheritedDate, error: describeDriveError(err) })
        }
        continue
      }
      files.push({ ...item, inheritedDate })
    }
    pageToken = data.nextPageToken ?? null
  } while (pageToken)
  return files
}

/** Download a Drive file; Google files are exported as PDF. */
async function downloadFile(fileId, mimeType) {
  if (mimeType.startsWith(WORKSPACE_PREFIX)) {
    const res = await drive.files.export({ fileId, mimeType: 'application/pdf' }, { responseType: 'arraybuffer' })
    return { buffer: Buffer.from(res.data), contentType: 'application/pdf', ext: 'pdf' }
  }
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' })
  const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin'
  return { buffer: Buffer.from(res.data), contentType: mimeType, ext }
}

/**
 * A sheet shared by several services (the IO): export one tab per service.
 * Tabs are matched by start time ("9am", "11:00", "1100"…), then by order.
 * Returns [{ event, tabTitle, buffer, contentType, ext }].
 */
async function exportSheetTabsPerEvent(spreadsheetId, events) {
  const { data } = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(sheetId,title)' })
  const tabs = (data.sheets ?? []).map(s => ({ gid: s.properties.sheetId, title: s.properties.title }))
  console.log(`    Tabs: ${tabs.map(t => `"${t.title}"`).join(', ')}`)
  const used = new Set()
  const mappings = events.map((event, index) => {
    const hints = tabHintsForTime(event.event_time)
    const tab = tabs.find(t => !used.has(t.gid) && hints.some(h => t.title.toLowerCase().includes(h)))
      ?? tabs.filter(t => !used.has(t.gid))[0] ?? tabs[index] ?? null
    if (tab) used.add(tab.gid)
    return tab ? { event, tab } : null
  }).filter(Boolean)
  if (mappings.length !== events.length) throw new Error('Not enough tabs for every service')

  const { token } = await auth.getAccessToken()
  const results = []
  for (const { event, tab } of mappings) {
    const url = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=pdf&gid=${tab.gid}&single=true`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !type.includes('pdf')) {
      const body = await res.text().catch(() => '')
      throw new Error(`Tab export ${res.status} (${type}) for "${tab.title}": ${body.slice(0, 200)}`)
    }
    results.push({ event, tabTitle: tab.title, buffer: Buffer.from(await res.arrayBuffer()), contentType: 'application/pdf', ext: 'pdf' })
  }
  return results
}

// ── Supabase ──────────────────────────────────────────────────────────────────

async function findOrCreateProductionDocumentsModule(eventId) {
  const { data: existing, error: lookupError } = await supabase
    .from('module_instances')
    .select('id')
    .eq('event_id', eventId)
    .eq('module_key', 'production_documents')
    .order('status', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (lookupError) throw new Error(`Module lookup failed: ${lookupError.message}`)
  if (existing) return existing.id

  const { data: event } = await supabase.from('events').select('workbook_location_id').eq('id', eventId).maybeSingle()
  const { data: created, error: createError } = await supabase
    .from('module_instances')
    .insert({ module_key: 'production_documents', event_id: eventId, location_id: event?.workbook_location_id ?? null })
    .select('id')
    .single()
  if (createError || !created) throw new Error(`Module creation failed: ${createError?.message ?? 'No module returned'}`)
  return created.id
}

const moduleIds = new Map()
async function moduleFor(eventId) {
  if (!moduleIds.has(eventId)) moduleIds.set(eventId, await findOrCreateProductionDocumentsModule(eventId))
  return moduleIds.get(eventId)
}

/** Existing Drive copies for an event's Docs, keyed by Drive file ID. */
async function syncedDocs(eventId) {
  const { data: module } = await supabase
    .from('module_instances')
    .select('id')
    .eq('event_id', eventId)
    .eq('module_key', 'production_documents')
    .order('status', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (!module) return new Map()
  const { data, error } = await supabase
    .from('production_docs')
    .select('id, gdrive_file_id, storage_path, synced_at, title')
    .eq('module_instance_id', module.id)
    .eq('source', 'drive_sync')
  if (error) throw new Error(`Docs lookup failed: ${error.message}`)
  return new Map((data ?? []).filter(d => d.gdrive_file_id).map(d => [d.gdrive_file_id, d]))
}

async function saveCopy(event, file, { buffer, contentType, ext }, docType, title) {
  const storagePath = `${event.id}/${file.id}.${ext}`
  const { error: uploadError } = await supabase.storage
    .from('production-docs')
    .upload(storagePath, buffer, { contentType, upsert: true, cacheControl: '60' })
  if (uploadError) throw new Error(`Storage upload failed: ${uploadError.message}`)

  const moduleInstanceId = await moduleFor(event.id)
  const { data: existing } = await supabase
    .from('production_docs')
    .select('id')
    .eq('module_instance_id', moduleInstanceId)
    .eq('gdrive_file_id', file.id)
    .maybeSingle()
  const payload = {
    module_instance_id: moduleInstanceId,
    event_id:       event.id,
    gdrive_file_id: file.id,
    gdrive_url:     file.webViewLink ?? null,
    storage_path:   storagePath,
    doc_type:       docType,
    title,
    source:         'drive_sync',
    synced_at:      new Date().toISOString(),
  }
  const { error } = existing
    ? await supabase.from('production_docs').update(payload).eq('id', existing.id)
    : await supabase.from('production_docs').insert(payload)
  if (error) throw new Error(`DB save failed: ${error.message}`)
}

async function removeCopy(row) {
  if (row.storage_path) await supabase.storage.from('production-docs').remove([row.storage_path])
  const { error } = await supabase.from('production_docs').delete().eq('id', row.id)
  if (error) throw new Error(`DB delete failed: ${error.message}`)
}

// ── Main ──────────────────────────────────────────────────────────────────────

const LOOKAHEAD_DAYS = 60

function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function label(event, typesById) {
  return `${event.event_date} ${typesById.get(event.service_type_id)?.name ?? 'event'}${event.name ? ` (${event.name})` : ''}`
}

async function main() {
  const today = churchToday()
  console.log(`\n📂  BFC Production Docs Sync${DRY_RUN ? ' (DRY RUN)' : ''} — today ${today}, events before today are frozen\n`)

  const [{ data: types, error: typesError }, { data: events, error: eventsError }] = await Promise.all([
    supabase.from('service_types').select('id, name, slug, docs_drive_folder_id'),
    supabase
      .from('events')
      .select('id, name, event_date, event_time, service_type_id, docs_drive_folder_id')
      .gte('event_date', today)
      .lte('event_date', addDays(today, LOOKAHEAD_DAYS))
      .order('event_date')
      .order('event_time'),
  ])
  if (typesError || eventsError) throw new Error(`Database read failed: ${(typesError || eventsError).message}`)
  const typesById = new Map((types ?? []).map(t => [t.id, t]))

  // Sources: one per linked event-type folder, one per event folder.
  const typeFolders = new Map()   // folderId → { label, events }
  const eventFolders = new Map()  // folderId → events using it
  for (const event of events ?? []) {
    if (event.docs_drive_folder_id) {
      if (!eventFolders.has(event.docs_drive_folder_id)) eventFolders.set(event.docs_drive_folder_id, [])
      eventFolders.get(event.docs_drive_folder_id).push(event)
      continue
    }
    const folderId = typesById.get(event.service_type_id)?.docs_drive_folder_id
    if (!folderId) continue
    if (!typeFolders.has(folderId)) typeFolders.set(folderId, { names: new Set(), events: [] })
    typeFolders.get(folderId).names.add(typesById.get(event.service_type_id).name)
    typeFolders.get(folderId).events.push(event)
  }

  const assignments = []           // { file, parsed, events }
  const seen = new Map()           // eventId → Set(fileId) found in Drive this run
  const unreadable = new Set()     // eventIds whose folder couldn't be listed
  let failed = 0

  const note = (assigned) => {
    for (const a of assigned) for (const e of a.events) {
      if (!seen.has(e.id)) seen.set(e.id, new Set())
      seen.get(e.id).add(a.file.id)
    }
    assignments.push(...assigned)
  }

  for (const [folderId, group] of typeFolders) {
    console.log(`Folder ${[...group.names].join(' + ')} (${folderId})`)
    let files
    try {
      files = await listFolderFiles(folderId)
    } catch (err) {
      console.error(`  ✗ Can't list folder: ${describeDriveError(err)}`)
      failed++
      for (const e of group.events) unreadable.add(e.id)
      continue
    }
    const { assigned, skipped } = assignTypeFolderFiles(files, group.events, today)
    console.log(`  ${files.length} file(s): ${assigned.length} for upcoming events, ${skipped.length} not`)
    for (const s of skipped) console.log(`    · ${s.file.name} — ${s.reason}`)
    note(assigned)
  }

  for (const [folderId, folderEvents] of eventFolders) {
    console.log(`Event folder ${folderId} → ${folderEvents.map(e => label(e, typesById)).join(', ')}`)
    let files
    try {
      files = await listFolderFiles(folderId)
    } catch (err) {
      console.error(`  ✗ Can't list folder: ${describeDriveError(err)}`)
      failed++
      for (const e of folderEvents) unreadable.add(e.id)
      continue
    }
    console.log(`  ${files.length} file(s)`)
    for (const event of folderEvents) {
      const siblings = folderEvents.filter(e => e.event_date === event.event_date)
      const { assigned, skipped } = assignOverrideFiles(files, event, siblings)
      for (const s of skipped) console.log(`    · ${s.file.name} — ${s.reason}`)
      note(assigned)
    }
  }

  let copied = 0, unchanged = 0, ignored = 0, removed = 0
  const existingByEvent = new Map()
  async function existingFor(eventId) {
    if (!existingByEvent.has(eventId)) existingByEvent.set(eventId, await syncedDocs(eventId))
    return existingByEvent.get(eventId)
  }

  console.log('')
  for (const { file, parsed, events: targets } of assignments) {
    try {
      if (file.error) { console.error(`✗ ${file.name}: ${file.error}`); failed++; continue }
      const reason = supportedReason(file.mimeType, file.size)
      if (reason) { console.log(`· ${file.name} — left in Drive: ${reason}`); ignored++; continue }

      const due = []
      for (const event of targets) {
        const row = (await existingFor(event.id)).get(file.id)
        if (FORCE || driveIsNewer(row?.synced_at, file.modifiedTime)) due.push(event)
        else unchanged++
      }
      if (due.length === 0) continue
      const where = due.map(e => label(e, typesById)).join(', ')
      if (DRY_RUN) { console.log(`✓ Would copy ${file.name} → ${where}`); copied += due.length; continue }

      if (file.mimeType === SHEET_MIME && targets.length > 1) {
        let tabs = null
        try {
          tabs = await exportSheetTabsPerEvent(file.id, targets)
        } catch (err) {
          console.log(`  ⚠ ${file.name}: per-service tabs failed (${err.message}); using the whole sheet`)
        }
        if (tabs) {
          for (const t of tabs.filter(t => due.includes(t.event))) {
            await saveCopy(t.event, file, t, parsed.docType, `${parsed.description} (${t.tabTitle})`)
            console.log(`✓ ${file.name} [${t.tabTitle}] → ${label(t.event, typesById)}`)
            copied++
          }
          continue
        }
      }

      const downloaded = await downloadFile(file.id, file.mimeType)
      for (const event of due) {
        await saveCopy(event, file, downloaded, parsed.docType, parsed.description)
        copied++
      }
      console.log(`✓ ${file.name} → ${where} (${(downloaded.buffer.length / 1024).toFixed(0)} KB)`)
    } catch (err) {
      console.error(`✗ ${file.name}: ${describeDriveError(err)}`)
      failed++
    }
  }

  // Files taken out of Drive leave events after today. Today's event only
  // gains or updates files (crews clear the folder on Sunday afternoon), and
  // past events are never touched.
  const sourced = new Set([...typeFolders.values()].flatMap(g => g.events).concat([...eventFolders.values()].flat()).map(e => e.id))
  for (const event of events ?? []) {
    if (!sourced.has(event.id) || unreadable.has(event.id) || event.event_date <= today) continue
    try {
      const keep = seen.get(event.id) ?? new Set()
      for (const [fileId, row] of await existingFor(event.id)) {
        if (keep.has(fileId)) continue
        if (DRY_RUN) console.log(`✓ Would remove ${row.title} from ${label(event, typesById)} (no longer in Drive)`)
        else { await removeCopy(row); console.log(`✓ Removed ${row.title} from ${label(event, typesById)} (no longer in Drive)`) }
        removed++
      }
    } catch (err) {
      console.error(`✗ Cleanup for ${label(event, typesById)}: ${err.message}`)
      failed++
    }
  }

  console.log(`\n━━━ Done: ${copied} copied · ${unchanged} unchanged · ${removed} removed · ${ignored} left in Drive · ${failed} failed ━━━\n`)
  if (failed > 0) process.exit(1)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
