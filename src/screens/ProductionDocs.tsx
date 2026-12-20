import { useState, useEffect, useRef } from 'react'
import {
  FileText, Music, LayoutList, Paperclip, Plus, Trash2,
  ExternalLink, RefreshCw, X, Upload, Link2,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  addModuleDocumentLink,
  deleteModuleDocument,
  fetchModuleContent,
  uploadModuleDocument,
} from '../lib/moduleContent'
import type { ModuleInstance, ProductionDoc } from '../types'

// ── Constants ─────────────────────────────────────────────────────────────────

const DOC_TYPES = [
  { id: 'stage_plot',  label: 'Stage Plot',  icon: Music       },
  { id: 'input_list',  label: 'Input List',  icon: LayoutList  },
  { id: 'run_sheet',   label: 'Run Sheets',  icon: FileText    },
  { id: 'other',       label: 'Other',       icon: Paperclip   },
] as const

type DocTypeId = typeof DOC_TYPES[number]['id']

// ── Helpers ───────────────────────────────────────────────────────────────────

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)')
    const update = () => setIsMobile(media.matches)

    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return isMobile
}

function useMobileViewerViewportLock() {
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)')
    if (!media.matches) return

    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    if (!viewport) return

    const previousContent = viewport.getAttribute('content')
    const preventAppZoom = (event: Event) => event.preventDefault()

    viewport.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    document.addEventListener('gesturestart', preventAppZoom, { passive: false })
    document.addEventListener('gesturechange', preventAppZoom, { passive: false })

    return () => {
      document.removeEventListener('gesturestart', preventAppZoom)
      document.removeEventListener('gesturechange', preventAppZoom)
      if (previousContent === null) {
        viewport.removeAttribute('content')
      } else {
        viewport.setAttribute('content', previousContent)
      }
    }
  }, [])
}

function getViewUrl(doc: ProductionDoc): string | null {
  if (doc.storage_path) {
    const { data } = supabase.storage.from('production-docs').getPublicUrl(doc.storage_path)
    // The sync overwrites the same path when a file changes in Drive; the
    // version stamp makes phones fetch the new copy instead of a cached one.
    const version = doc.synced_at ?? doc.uploaded_at
    return version ? `${data.publicUrl}?v=${encodeURIComponent(version)}` : data.publicUrl
  }
  if (doc.gdrive_file_id) {
    return `https://docs.google.com/spreadsheets/d/${doc.gdrive_file_id}/htmlview?rm=minimal`
  }
  return doc.gdrive_url ?? null
}

function extractSheetId(url: string): string | null {
  const m = url.match(/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  return m?.[1] ?? null
}

function extractDriveFileId(url: string): string | null {
  const m = url.match(/\/d\/([a-zA-Z0-9_-]+)/) ?? url.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  return m?.[1] ?? null
}

// ── Add Document Modal ────────────────────────────────────────────────────────

interface AddDocModalProps {
  moduleId: string
  sessionToken: string
  defaultDocType: DocTypeId
  onAdded: (doc: ProductionDoc) => void
  onClose: () => void
}

function AddDocModal({ moduleId, sessionToken, defaultDocType, onAdded, onClose }: AddDocModalProps) {
  const [title,   setTitle]   = useState('')
  const [docType, setDocType] = useState<DocTypeId>(defaultDocType)
  const [mode,    setMode]    = useState<'upload' | 'link'>('upload')
  const [file,    setFile]    = useState<File | null>(null)
  const [linkUrl, setLinkUrl] = useState('')
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) { setError('Title is required'); return }
    setError(''); setSaving(true)

    try {
      if (mode === 'upload') {
        if (!file) { setError('Choose a file to upload'); setSaving(false); return }
        const document = await uploadModuleDocument(sessionToken, moduleId, {
          title: title.trim(),
          docType,
          file,
        })
        onAdded(document)

      } else {
        if (!linkUrl.trim()) { setError('Paste a Google Drive or Sheets URL'); setSaving(false); return }

        const sheetId = extractSheetId(linkUrl)
        const fileId  = sheetId ?? extractDriveFileId(linkUrl)

        const document = await addModuleDocumentLink(sessionToken, moduleId, {
          title: title.trim(),
          docType,
          driveFileId: fileId,
          driveUrl: linkUrl.trim(),
        })
        onAdded(document)
      }

      onClose()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">Add Document</h2>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Title</label>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Stage Plot, Band Input List…"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Type</label>
            <select
              value={docType}
              onChange={e => setDocType(e.target.value as DocTypeId)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {DOC_TYPES.map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => setMode('upload')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 transition-colors ${
                mode === 'upload' ? 'bg-accent text-accent-ink font-medium' : 'text-gray-500 hover:bg-gray-50'
              }`}
            >
              <Upload className="w-3.5 h-3.5" /> Upload PDF
            </button>
            <button
              type="button"
              onClick={() => setMode('link')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 transition-colors ${
                mode === 'link' ? 'bg-accent text-accent-ink font-medium' : 'text-gray-500 hover:bg-gray-50'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" /> Drive / Sheets URL
            </button>
          </div>

          {mode === 'upload' ? (
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={e => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full border-2 border-dashed border-gray-200 rounded-lg px-3 py-4 text-sm text-gray-500 hover:border-gray-300 hover:text-gray-900 transition-colors text-center"
              >
                {file ? file.name : 'Click to choose a PDF'}
              </button>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Google Drive or Sheets URL</label>
              <input
                value={linkUrl}
                onChange={e => setLinkUrl(e.target.value)}
                placeholder="https://docs.google.com/…"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <p className="text-xs text-gray-400 mt-1">
                For Sheets: the file must be shared so it's viewable in the app. PDFs will open in Drive.
              </p>
            </div>
          )}

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2 rounded-lg bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving…' : 'Add Document'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Document Viewer ───────────────────────────────────────────────────────────

interface DocumentViewerProps {
  doc: ProductionDoc
  moduleId: string
  sessionToken: string
  canManage: boolean
  onDelete: (id: string) => void
}

function DocumentViewer({ doc, moduleId, sessionToken, canManage, onDelete }: DocumentViewerProps) {
  const [deleting,   setDeleting]   = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const isMobile = useIsMobileViewport()

  const viewUrl = getViewUrl(doc)
  const isSheet = !doc.storage_path && !!doc.gdrive_file_id

  // On mobile, route storage PDFs through Google Docs Viewer (renders as HTML,
  // supports pinch-to-zoom). Desktop uses the native browser PDF viewer.
  const iframeSrc = (() => {
    if (!viewUrl) return null
    if (doc.storage_path && isMobile) {
      return `https://docs.google.com/viewer?url=${encodeURIComponent(viewUrl)}&embedded=true`
    }
    if (doc.storage_path) return `${viewUrl}#toolbar=1&zoom=page-fit`
    return viewUrl
  })()
  const storageOpenUrl = doc.storage_path && viewUrl
    ? (isMobile && iframeSrc ? iframeSrc : viewUrl)
    : null

  async function handleDelete() {
    setDeleting(true)
    try {
      await deleteModuleDocument(sessionToken, moduleId, doc.id)
      onDelete(doc.id)
    } catch {
      setDeleting(false)
    }
  }

  return (
    <div className="border-y border-gray-200 bg-white md:border md:rounded-xl md:overflow-hidden">
      {/* Compact document toolbar */}
      <div className="flex items-center gap-3 px-4 py-2.5 bg-gray-50">
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium text-gray-900 truncate">{doc.title}</span>
          {doc.source === 'drive_sync' && (
            <span className="flex-shrink-0 text-xs font-medium text-gray-900 bg-gray-100 px-1.5 py-0.5 rounded-full">
              synced
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {/* Open in Drive */}
          {doc.gdrive_url && (
            <a
              href={doc.gdrive_url}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in Google Drive"
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {/* Open storage PDF */}
          {storageOpenUrl && (
            <a
              href={storageOpenUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open PDF"
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {/* Delete */}
          {canManage && (
            confirmDel ? (
              <div className="flex items-center gap-1">
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="text-xs font-semibold text-red-600 hover:text-red-700 px-1.5 py-0.5 rounded transition-colors"
                >
                  {deleting ? '…' : 'Delete'}
                </button>
                <button
                  onClick={() => setConfirmDel(false)}
                  className="text-xs text-gray-400 hover:text-gray-600 px-1.5 py-0.5 rounded transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDel(true)}
                title="Remove document"
                className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Viewer */}
      {viewUrl && (
        <div
          className="border-t border-gray-200"
          style={{ overscrollBehavior: 'contain', touchAction: doc.storage_path && isMobile ? 'pan-x pan-y' : undefined }}
        >
          <iframe
            src={iframeSrc ?? undefined}
            className="w-full border-0 block"
            style={{
              height: isMobile ? 'calc(100dvh - 250px)' : 'calc(100dvh - 220px)',
              minHeight: isMobile ? '420px' : '560px',
              overscrollBehavior: 'contain',
            }}
            title={doc.title}
            sandbox={isSheet ? 'allow-scripts allow-same-origin allow-popups' : undefined}
          />
        </div>
      )}

      {!viewUrl && (
        <div className="px-4 py-6 text-center text-sm text-gray-400 border-t border-gray-100">
          No viewable URL —{' '}
          <a href={doc.gdrive_url ?? '#'} className="text-gray-900 underline" target="_blank" rel="noopener noreferrer">
            open in Drive
          </a>
        </div>
      )}
    </div>
  )
}

// ── Main Screen ───────────────────────────────────────────────────────────────

interface ProductionDocumentsModuleProps {
  module: ModuleInstance
  sessionToken: string
  editable: boolean
  canManage: boolean
  contextLabel?: string
  /** Heading override (the Docs tab calls it "Docs"). */
  title?: string
}

export function ProductionDocumentsModule({
  module,
  sessionToken,
  editable,
  canManage,
  contextLabel,
  title,
}: ProductionDocumentsModuleProps) {
  useMobileViewerViewportLock()

  const [docs,          setDocs]          = useState<ProductionDoc[]>([])
  const [loadedModuleId, setLoadedModuleId] = useState<string | null>(null)
  const [activeTab,     setActiveTab]     = useState<DocTypeId>('stage_plot')
  const [selectedDocs,  setSelectedDocs]  = useState<Partial<Record<DocTypeId, string>>>({})
  const [showAddModal,  setShowAddModal]  = useState(false)
  const [loadError,     setLoadError]     = useState('')

  useEffect(() => {
    let cancelled = false
    fetchModuleContent(sessionToken, module.id)
      .then(content => {
        if (cancelled) return
        setLoadError('')
        setDocs(content.documents)
        // Open on the first kind of document this event actually has (not every
        // ministry has a stage plot every week).
        const firstWithDocs = DOC_TYPES.find(t => content.documents.some(d => d.doc_type === t.id))
        if (firstWithDocs) setActiveTab(firstWithDocs.id)
        setLoadedModuleId(module.id)
      })
      .catch(err => {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : 'Unable to load Production Documents.')
        setLoadedModuleId(module.id)
      })

    return () => { cancelled = true }
  }, [module.id, sessionToken])

  function handleAdded(doc: ProductionDoc) {
    setDocs(prev => [...prev, doc])
    const docType = doc.doc_type as DocTypeId
    setActiveTab(docType)
    setSelectedDocs(prev => ({ ...prev, [docType]: doc.id }))
  }

  function handleDeleted(id: string) {
    setDocs(prev => prev.filter(d => d.id !== id))
  }

  const docsByType = Object.fromEntries(
    DOC_TYPES.map(t => [t.id, docs.filter(d => d.doc_type === t.id)])
  ) as Record<DocTypeId, ProductionDoc[]>

  const activeDocs = docsByType[activeTab] ?? []
  const activeDoc = activeDocs.find(doc => doc.id === selectedDocs[activeTab]) ?? activeDocs[0] ?? null

  const lastSynced = docs
    .filter(d => d.synced_at)
    .sort((a, b) => (b.synced_at! > a.synced_at! ? 1 : -1))[0]?.synced_at

  const loading = loadedModuleId !== module.id

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (loadError) {
    return <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</p>
  }

  return (
    <div className="fade-in">
      {/* Header + document-type tabs */}
      <div className="bg-white border-b border-gray-200 px-5 pt-4 pb-3">
        <div className="flex items-start justify-between gap-4 mb-2.5">
          <div>
            <h2 className="text-gray-900 font-bold text-lg">{title ?? (module.title?.trim() || 'Production Documents')}</h2>
            {contextLabel && <p className="text-sm text-gray-500">{contextLabel}</p>}
            {lastSynced && (
              <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-1">
                <RefreshCw className="w-3 h-3" />
                Last synced {new Date(lastSynced).toLocaleString('en-US', {
                  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
                })}
              </p>
            )}
          </div>
          {editable && (
            <button
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-accent text-accent-ink text-sm font-medium hover:bg-accent-hover transition-colors flex-shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Document
            </button>
          )}
        </div>

        {/* Horizontal doc-type tabs */}
        <div className="overflow-x-auto">
          <div className="flex bg-gray-100 rounded-lg p-0.5 gap-0.5 w-max">
            {DOC_TYPES.map(t => {
              const count = docsByType[t.id].length
              const isActive = activeTab === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 md:px-4 py-1.5 rounded-md text-xs font-semibold transition-all whitespace-nowrap ${
                    isActive ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t.label}
                  {count > 0 && (
                    <span className={`text-xs font-bold rounded-full px-1.5 py-0.5 leading-none ${
                      isActive ? 'bg-accent text-accent-ink' : 'bg-gray-200 text-gray-500'
                    }`}>
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Direct viewer for active tab */}
      <div className="py-4 md:p-5">
        {activeDocs.length === 0 ? (
          <div className="mx-4 md:mx-0 border border-dashed border-gray-200 rounded-xl px-4 py-10 text-center">
            <p className="text-sm text-gray-400">
              No {DOC_TYPES.find(t => t.id === activeTab)?.label.toLowerCase()} attached yet
            </p>
            <p className="text-xs text-gray-300 mt-1">
              Drive sync runs hourly · signed-in users can add files by hand above
            </p>
          </div>
        ) : (
          <>
            {activeDocs.length > 1 && activeDoc && (
              <div className="flex items-center gap-2 px-4 mb-3 md:px-0">
                <label htmlFor="production-doc-selector" className="text-xs font-semibold text-gray-500 flex-shrink-0">
                  Document
                </label>
                <select
                  id="production-doc-selector"
                  value={activeDoc.id}
                  onChange={event => setSelectedDocs(prev => ({
                    ...prev,
                    [activeTab]: event.target.value,
                  }))}
                  className="min-w-0 max-w-md flex-1 border border-gray-200 rounded-lg bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  {activeDocs.map(doc => (
                    <option key={doc.id} value={doc.id}>{doc.title}</option>
                  ))}
                </select>
              </div>
            )}

            {activeDoc && (
              <DocumentViewer
                key={activeDoc.id}
                doc={activeDoc}
                moduleId={module.id}
                sessionToken={sessionToken}
                canManage={canManage}
                onDelete={handleDeleted}
              />
            )}
          </>
        )}
      </div>

      {showAddModal && (
        <AddDocModal
          moduleId={module.id}
          sessionToken={sessionToken}
          defaultDocType={activeTab}
          onAdded={handleAdded}
          onClose={() => setShowAddModal(false)}
        />
      )}
    </div>
  )
}
