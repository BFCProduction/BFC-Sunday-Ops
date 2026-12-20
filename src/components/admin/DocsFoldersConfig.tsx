import { useEffect, useState } from 'react'
import { ExternalLink, FolderOpen, Loader2, Save } from 'lucide-react'
import { Card } from '../ui/Card'
import {
  driveFolderUrl,
  fetchModuleConfiguration,
  setServiceTypeDocsFolder,
  type ModuleConfiguration,
} from '../../lib/modules'

type ServiceTypeRow = ModuleConfiguration['service_types'][number]

/**
 * Settings > Docs: which Google Drive folder each event type's Docs tab reads.
 * Stored by folder ID, so renaming a folder in Drive never breaks the link.
 */
export function DocsFoldersConfig({ sessionToken }: { sessionToken: string }) {
  const [types, setTypes] = useState<ServiceTypeRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    fetchModuleConfiguration(sessionToken)
      .then(config => { if (active) setTypes(config.service_types) })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : 'Unable to load event types.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [sessionToken])

  async function save(type: ServiceTypeRow) {
    setSavingId(type.id); setError(''); setNotice('')
    try {
      const result = await setServiceTypeDocsFolder(sessionToken, type.id, drafts[type.id] ?? '')
      setTypes(current => current.map(t => t.id === type.id ? { ...t, docs_drive_folder_id: result.service_type.docs_drive_folder_id } : t))
      setDrafts(current => { const next = { ...current }; delete next[type.id]; return next })
      setNotice(result.service_type.docs_drive_folder_id ? `${type.name} now reads its folder. The next hourly sync picks it up.` : `${type.name} no longer reads a folder.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the folder.')
    } finally {
      setSavingId(null)
    }
  }

  if (loading) {
    return <Card className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading event types…</Card>
  }

  const linked = types.filter(t => t.docs_drive_folder_id)
  const unlinked = types.filter(t => !t.docs_drive_folder_id)

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-gray-100 p-4">
        <p className="text-sm font-bold text-gray-950">Drive folder for each event type</p>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          Each hour the app copies files from these folders into upcoming events&apos; Docs tabs. Name files
          &quot;2026.12.20.1 - Stage Plot&quot; (.1 first service, .2 second) or &quot;2026.12.20 - Orders&quot; (every service that day).
          Past events keep the copy they had. A special event can use its own folder from its Docs tab.
          Folders must be shared &quot;anyone with the link can view&quot; (or with the app&apos;s Google account).
        </p>
      </div>
      {error && <p className="mx-4 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p className="mx-4 mt-4 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">{notice}</p>}
      <div className="divide-y divide-gray-100">
        {[...linked, ...unlinked].map(type => {
          const draft = drafts[type.id]
          const editing = draft !== undefined
          return (
            <div key={type.id} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center">
              <div className="min-w-0 md:w-56">
                <p className="truncate text-sm font-semibold text-gray-900">{type.name}</p>
                {type.docs_drive_folder_id && !editing && (
                  <a href={driveFolderUrl(type.docs_drive_folder_id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gray-500 underline hover:text-gray-800">
                    <FolderOpen className="h-3 w-3" /> Open folder <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {!type.docs_drive_folder_id && !editing && <p className="text-xs text-gray-400">No folder</p>}
              </div>
              {editing ? (
                <div className="flex flex-1 gap-2">
                  <input
                    value={draft}
                    onChange={e => setDrafts(current => ({ ...current, [type.id]: e.target.value }))}
                    placeholder="Paste a Google Drive folder link (blank = none)"
                    className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  />
                  <button type="button" onClick={() => void save(type)} disabled={savingId === type.id} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50">
                    {savingId === type.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
                  </button>
                  <button type="button" onClick={() => setDrafts(current => { const next = { ...current }; delete next[type.id]; return next })} className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-50">
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex flex-1 justify-end">
                  <button type="button" onClick={() => setDrafts(current => ({ ...current, [type.id]: type.docs_drive_folder_id ? driveFolderUrl(type.docs_drive_folder_id) : '' }))} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                    {type.docs_drive_folder_id ? 'Change' : 'Link a folder'}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}
