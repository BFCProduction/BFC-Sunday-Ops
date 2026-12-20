import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, FolderOpen, Loader2, Lock, Plus, RefreshCw } from 'lucide-react'
import { Card } from '../components/ui/Card'
import { ModuleWorkspace } from '../components/modules/ModuleWorkspace'
import { ProductionDocumentsModule } from './ProductionDocs'
import { useAuth } from '../context/authState'
import { useSunday } from '../context/SundayContext'
import { getChurchDateString } from '../lib/churchTime'
import { loadLocations } from '../lib/productionConfig'
import { supabase } from '../lib/supabase'
import { createModule, driveFolderUrl, fetchEventModules, setEventDocsFolder } from '../lib/modules'
import type { Location, ModuleInstance, Session } from '../types'

interface FolderInfo {
  eventFolderId: string | null
  typeFolderId: string | null
  typeName: string | null
}

function formatDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * The Docs tab: an event's production documents (stage plot, input list, run
 * sheets…). Upcoming events follow their Drive folder; once the event's date
 * has passed its copy is frozen and kept as that week's record.
 */
export function EventDocs({ event }: { event: Session | null }) {
  const { sessionToken, isManager, isAdmin } = useAuth()
  const { timezone } = useSunday()
  const [docsModule, setDocsModule] = useState<ModuleInstance | null>(null)
  const [otherCount, setOtherCount] = useState(0)
  const [folder, setFolder] = useState<FolderInfo | null>(null)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingFolder, setEditingFolder] = useState<string | null>(null)
  const [showOthers, setShowOthers] = useState(false)
  const [locations, setLocations] = useState<Location[]>([])

  const eventId = event?.id ?? ''

  const load = useCallback(async () => {
    if (!eventId || !sessionToken) return
    const [modules, folderRow] = await Promise.all([
      fetchEventModules(sessionToken, eventId),
      supabase
        .from('events')
        .select('docs_drive_folder_id, service_types ( name, docs_drive_folder_id )')
        .eq('id', eventId)
        .maybeSingle(),
    ])
    const active = modules.event_modules.filter(m => m.status === 'active')
    setDocsModule(active.find(m => m.module_key === 'production_documents') ?? null)
    setOtherCount(active.filter(m => m.module_key !== 'production_documents').length)
    const row = folderRow.data as unknown as {
      docs_drive_folder_id: string | null
      service_types: { name: string; docs_drive_folder_id: string | null } | null
    } | null
    setFolder({
      eventFolderId: row?.docs_drive_folder_id ?? null,
      typeFolderId: row?.service_types?.docs_drive_folder_id ?? null,
      typeName: row?.service_types?.name ?? null,
    })
  }, [eventId, sessionToken])

  useEffect(() => {
    let active = true
    setError('')
    load()
      .catch(err => { if (active) setError(err instanceof Error ? err.message : 'Unable to load docs.') })
      .finally(() => { if (active) setLoadedFor(eventId) })
    return () => { active = false }
  }, [eventId, load])

  useEffect(() => {
    if (!showOthers || locations.length > 0) return
    loadLocations().then(setLocations).catch(() => undefined)
  }, [showOthers, locations.length])

  if (!event || !sessionToken) return null

  const frozen = event.date < getChurchDateString(new Date(), timezone)
  const folderId = folder?.eventFolderId ?? folder?.typeFolderId ?? null

  async function run(action: () => Promise<void>) {
    setBusy(true); setError('')
    try { await action(); await load() }
    catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.') }
    finally { setBusy(false) }
  }

  async function startDocs() {
    await run(async () => { await createModule(sessionToken!, { moduleKey: 'production_documents', eventId: event!.id }) })
  }

  async function saveFolder(value: string) {
    await run(async () => { await setEventDocsFolder(sessionToken!, event!.id, value); setEditingFolder(null) })
  }

  const loading = loadedFor !== eventId

  return (
    <div className="fade-in min-h-full bg-gray-50">
      <div className="mx-auto max-w-[1600px] space-y-3 p-3 md:p-6">
        {/* Where these files come from */}
        <Card className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {frozen ? (
              <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-700">
                <Lock className="h-4 w-4 flex-shrink-0 text-gray-400" />
                <span>Kept as they were for {formatDate(event.date)}. Later changes in Drive don&apos;t affect this event.</span>
              </p>
            ) : folderId ? (
              <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-700">
                <RefreshCw className="h-4 w-4 flex-shrink-0 text-gray-400" />
                <span>
                  Updates every hour from{' '}
                  <a href={driveFolderUrl(folderId)} target="_blank" rel="noreferrer" className="font-semibold underline">
                    {folder?.eventFolderId ? 'this event’s folder' : `the ${folder?.typeName ?? 'event type'} folder`}
                  </a>
                  <ExternalLink className="ml-1 inline h-3 w-3 align-baseline text-gray-400" />
                </span>
              </p>
            ) : (
              <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-500">
                <FolderOpen className="h-4 w-4 flex-shrink-0 text-gray-400" />
                <span>No Drive folder for this event{isManager ? ' yet. Link one to fill it automatically.' : '.'}</span>
              </p>
            )}
            {isManager && !frozen && editingFolder === null && (
              <button
                type="button"
                onClick={() => setEditingFolder(folder?.eventFolderId ? driveFolderUrl(folder.eventFolderId) : '')}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                {folder?.eventFolderId ? 'Change event folder' : 'Use a different folder'}
              </button>
            )}
          </div>
          {editingFolder !== null && (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-gray-500">
                For a special event, paste its Drive folder link (for example its folder in 05 Events). Every file in it goes to this event.
                {folder?.typeFolderId ? ` Clear it to go back to the ${folder.typeName ?? 'event type'} folder.` : ''}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={editingFolder}
                  onChange={e => setEditingFolder(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/…"
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm"
                />
                <div className="flex gap-2">
                  <button type="button" onClick={() => void saveFolder(editingFolder)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50">
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save
                  </button>
                  {folder?.eventFolderId && (
                    <button type="button" onClick={() => void saveFolder('')} disabled={busy} className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                      Clear
                    </button>
                  )}
                  <button type="button" onClick={() => setEditingFolder(null)} className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}
        </Card>

        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {loading ? (
          <Card className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading docs…</Card>
        ) : docsModule ? (
          <Card className="overflow-hidden">
            <ProductionDocumentsModule
              module={docsModule}
              sessionToken={sessionToken}
              editable
              canManage={isManager}
              title="Docs"
            />
          </Card>
        ) : (
          <Card className="px-4 py-10 text-center">
            <p className="text-sm text-gray-500">No docs for this event yet.</p>
            {!frozen && folderId && <p className="mt-1 text-xs text-gray-400">Files show up here within the hour after they land in the Drive folder.</p>}
            {isManager && (
              <button type="button" onClick={() => void startDocs()} disabled={busy} className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                <Plus className="h-4 w-4" /> Add a document by hand
              </button>
            )}
          </Card>
        )}

        {/* Crew, intercom, supplies and input-list modules now live in Workbooks; older events keep theirs here. */}
        {otherCount > 0 && (
          <Card className="overflow-hidden">
            <button type="button" onClick={() => setShowOthers(v => !v)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
              {showOthers ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
              <span className="flex-1 text-sm font-semibold text-gray-800">Other modules on this event</span>
              <span className="text-xs font-semibold text-gray-400">{otherCount}</span>
            </button>
            {showOthers && (
              <div className="border-t border-gray-100 bg-gray-50 p-2">
                <ModuleWorkspace
                  sessionToken={sessionToken}
                  isManager={isManager}
                  isAdmin={isAdmin}
                  locations={locations}
                  event={event}
                  excludeModuleKeys={['production_documents']}
                  allowAdd={false}
                />
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  )
}
