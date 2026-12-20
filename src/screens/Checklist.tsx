import { useEffect, useState, useCallback, useRef, useMemo, Fragment } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, GripVertical, Pencil, Trash2, Plus, Settings2, X, LayoutTemplate, BookmarkPlus, RefreshCw, Eye, EyeOff } from 'lucide-react'
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor,
  useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ensureEventChecklistSeeded, supabase } from '../lib/supabase'
import { CHECKLIST_ROLE_OPTIONS, ROLE_COLORS, ROLES } from '../data/checklist'
import { useAdmin } from '../context/adminState'
import { useAuth } from '../context/authState'
import { useSunday } from '../context/SundayContext'
import { TemplateManager } from '../components/admin/TemplateManager'
import { usePullToRefresh, PULL_THRESHOLD } from '../lib/usePullToRefresh'
import type { EventChecklistItem, EventChecklistCompletion, EventTemplateItem, Role } from '../types'

interface CompletionMap {
  [itemId: string]: { initials: string; time: string; completedAt: string }
}

// Per-device checklist preferences, so a crew member's role filter and
// "hide done" choice survive leaving the screen or reloading the app.
const ROLE_PREF_KEY = 'sundayops.checklist.role'
const HIDE_DONE_PREF_KEY = 'sundayops.checklist.hideDone'

function readPref(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* storage unavailable: keep in memory only */ }
}

interface UndoState {
  uid: string
  label: string
  initials: string
  completedAt: string
}

interface Row {
  uid: string
  text: string
  note: string | null
  section: string
  subsection: string | null
  role?: string
  sort_order: number
}

const ADD_NEW = '__add_new__'

/** Safety-net poll while the tab is visible, on top of Realtime and refresh-on-focus. */
const POLL_INTERVAL_MS = 60_000
/** Focus/visibility/online events closer together than this share one refresh. */
const FOCUS_REFRESH_MIN_GAP_MS = 5_000

function formatClock(date: Date) {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
}

interface EventItemFormProps {
  eventId: string
  item?: EventChecklistItem
  defaultSection?: string
  sectionOptions: string[]
  subsectionsBySection: Record<string, string[]>
  onClose: () => void
  onSaved: () => void
}

function roleForItem(item?: EventChecklistItem): Role {
  const value = item?.role
  return value && ROLES.includes(value as Role) ? value as Role : 'All'
}

function EventItemFormModal({
  eventId, item, defaultSection, sectionOptions, subsectionsBySection, onClose, onSaved,
}: EventItemFormProps) {
  const [label, setLabel] = useState(item?.label ?? '')
  const [role, setRole] = useState<Role>(roleForItem(item))
  const [section, setSection] = useState(item?.section ?? defaultSection ?? sectionOptions[0] ?? '')
  const [subsection, setSubsection] = useState(item?.subsection ?? '')
  const [notes, setNotes] = useState(item?.item_notes ?? '')
  const [addingSection, setAddingSection] = useState(sectionOptions.length === 0)
  const [newSectionText, setNewSectionText] = useState('')
  const [addingSubsection, setAddingSubsection] = useState(false)
  const [newSubsectionText, setNewSubsectionText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const effectiveSection = addingSection ? newSectionText : section
  const effectiveSubsection = addingSubsection ? newSubsectionText : subsection
  const subsectionOptions = subsectionsBySection[effectiveSection] || []

  const handleSave = async () => {
    if (!label.trim()) { setError('Label is required'); return }
    if (!effectiveSection.trim()) { setError('Section is required'); return }
    setSaving(true)
    setError('')
    const payload = {
      label: label.trim(),
      role: role === 'All' ? null : role,
      section: effectiveSection.trim(),
      subsection: effectiveSubsection.trim() || null,
      item_notes: notes.trim() || null,
    }
    if (item) {
      const { error: updateError } = await supabase.from('event_checklist_items').update(payload).eq('id', item.id)
      if (updateError) { setError(updateError.message); setSaving(false); return }
    } else {
      const { error: insertError } = await supabase.from('event_checklist_items').insert({
        ...payload,
        event_id: eventId,
        sort_order: 9999,
      })
      if (insertError) { setError(insertError.message); setSaving(false); return }
    }
    setSaving(false)
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-4">
          <h3 className="text-gray-900 font-bold">{item ? 'Edit Item' : 'Add Item'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Label *</label>
            <textarea
              rows={2} autoFocus
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent resize-none"
              value={label} onChange={e => setLabel(e.target.value)} placeholder="Task description"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Role</label>
            <select
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
              value={role}
              onChange={e => setRole(e.target.value as Role)}
            >
              {ROLES.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Section *</label>
            {addingSection ? (
              <div className="space-y-1.5">
                <input autoFocus
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
                  value={newSectionText} onChange={e => setNewSectionText(e.target.value)} placeholder="New section name"
                />
                {sectionOptions.length > 0 && (
                  <button onClick={() => { setAddingSection(false); setSection(sectionOptions[0]) }}
                    className="text-xs text-gray-900 hover:underline">Choose existing</button>
                )}
              </div>
            ) : (
              <select
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
                value={section}
                onChange={e => {
                  if (e.target.value === ADD_NEW) { setAddingSection(true); setSection(''); setSubsection('') }
                  else { setSection(e.target.value); setSubsection('') }
                }}>
                {sectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                <option disabled>----------</option>
                <option value={ADD_NEW}>New section...</option>
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Subsection <span className="text-gray-400 normal-case font-normal">(optional)</span>
            </label>
            {addingSubsection ? (
              <div className="space-y-1.5">
                <input autoFocus
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
                  value={newSubsectionText} onChange={e => setNewSubsectionText(e.target.value)} placeholder="New subsection name"
                />
                <button onClick={() => { setAddingSubsection(false); setSubsection('') }}
                  className="text-xs text-gray-900 hover:underline">Choose existing</button>
              </div>
            ) : (
              <select
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
                value={subsection}
                onChange={e => {
                  if (e.target.value === ADD_NEW) { setAddingSubsection(true); setSubsection('') }
                  else { setSubsection(e.target.value); setAddingSubsection(false) }
                }}>
                <option value="">(None)</option>
                {subsectionOptions.map(s => <option key={s} value={s}>{s}</option>)}
                <option disabled>----------</option>
                <option value={ADD_NEW}>New subsection...</option>
              </select>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Notes <span className="text-gray-400 normal-case font-normal">(optional)</span>
            </label>
            <textarea rows={2}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent resize-none"
              value={notes} onChange={e => setNotes(e.target.value)} placeholder="Additional context shown below the item"
            />
          </div>

          {error && <p className="text-red-500 text-xs">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button onClick={onClose}
              className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">Cancel</button>
            <button onClick={handleSave} disabled={saving}
              className="flex-1 py-2.5 bg-accent text-accent-ink rounded-xl text-sm font-semibold hover:bg-accent-hover transition-colors disabled:opacity-60">
              {saving ? 'Saving...' : (item ? 'Save Changes' : 'Add Item')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

interface SortableRowProps {
  uid: string
  text: string
  note: string | null
  role?: string
  editMode: boolean
  isLast: boolean
  chk?: { initials: string; time: string }
  expandedNote: boolean
  onToggleNote: () => void
  onToggleCheck: () => void
  onEdit: () => void
  onDelete: () => void
}

function SortableRow({
  uid, text, note, role, editMode, isLast, chk, expandedNote,
  onToggleNote, onToggleCheck, onEdit, onDelete,
}: SortableRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: uid })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    position: isDragging ? ('relative' as const) : undefined,
    zIndex: isDragging ? 1 : undefined,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      // Outside edit mode the whole row is the tap target (min 44px tall),
      // so crew can check items one-handed on a phone.
      onClick={editMode ? undefined : onToggleCheck}
      role={editMode ? undefined : 'checkbox'}
      aria-checked={editMode ? undefined : Boolean(chk)}
      tabIndex={editMode ? undefined : 0}
      onKeyDown={editMode ? undefined : event => {
        if (event.target !== event.currentTarget) return
        if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); onToggleCheck() }
      }}
      className={`flex items-start gap-3 px-4 py-3 min-h-[44px] ${isLast ? '' : 'border-b border-gray-50'} ${chk && !editMode ? 'opacity-50' : ''} ${editMode ? '' : 'cursor-pointer select-none active:bg-gray-100'} hover:bg-gray-50/50 transition-colors bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent`}
    >
      {editMode && (
        <button
          {...attributes}
          {...listeners}
          className="flex-shrink-0 mt-0.5 p-0.5 text-gray-300 hover:text-gray-400 cursor-grab active:cursor-grabbing touch-none focus:outline-none"
          tabIndex={-1}
          aria-label="Drag to reorder"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      )}

      {!editMode && (
        <span
          aria-hidden="true"
          className={`flex-shrink-0 w-6 h-6 rounded-md border-2 flex items-center justify-center transition-all ${
            chk ? 'bg-emerald-500 border-emerald-500' : 'border-gray-300'
          }`}
        >
          {chk && <CheckCircle2 className="w-4 h-4 text-white" strokeWidth={3} />}
        </span>
      )}

      <div className="flex-1 min-w-0">
        {note ? (
          <div className="flex items-start gap-1 w-full">
            <span className={`text-sm leading-snug pt-0.5 ${chk && !editMode ? 'line-through text-gray-400' : 'text-gray-800'}`}>
              {text}
            </span>
            {/* Separate target so opening a note never checks the item. */}
            <button
              type="button"
              onClick={event => { event.stopPropagation(); onToggleNote() }}
              aria-label={expandedNote ? 'Hide note' : 'Show note'}
              aria-expanded={expandedNote}
              className="-my-2 -mr-1 p-2 flex-shrink-0 rounded-lg text-gray-300 hover:text-gray-500 hover:bg-gray-100"
            >
              <ChevronRight className={`w-4 h-4 transition-transform duration-200 ${expandedNote ? 'rotate-90' : ''}`} />
            </button>
          </div>
        ) : (
          <p className={`text-sm leading-snug pt-0.5 ${chk && !editMode ? 'line-through text-gray-400' : 'text-gray-800'}`}>
            {text}
          </p>
        )}
        {note && (
          <div className={`grid transition-all duration-200 ease-in-out ${expandedNote ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
            <div className="overflow-hidden">
              <p className="text-gray-400 text-xs mt-1 leading-snug pb-0.5">{note}</p>
            </div>
          </div>
        )}
        {chk && !editMode && (
          <p className="text-emerald-600 text-xs mt-0.5 font-medium">{chk.initials} · {chk.time}</p>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {role && (
          <span
            className="text-xs px-1.5 py-0.5 rounded-full font-semibold"
            style={{ background: (ROLE_COLORS[role] || '#6b7280') + '20', color: ROLE_COLORS[role] || '#6b7280' }}
          >
            {role}
          </span>
        )}
        {editMode && (
          <>
            <button onClick={onEdit} className="p-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors">
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button onClick={onDelete} className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function Checklist() {
  const { isAdmin } = useAdmin()
  const { user } = useAuth()
  const { activeEventId, serviceTypeSlug, serviceTypeName, serviceTypeColor } = useSunday()

  const [editMode, setEditMode] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [showSaveAsTemplate, setShowSaveAsTemplate] = useState(false)
  const [saveTemplateName, setSaveTemplateName] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [saveTemplateError, setSaveTemplateError] = useState('')

  const [eventItems, setEventItems] = useState<EventChecklistItem[]>([])
  const [eventCompletions, setEventCompletions] = useState<CompletionMap>({})
  const [role, setRole] = useState<Role>(() => {
    const saved = readPref(ROLE_PREF_KEY)
    return saved && (ROLES as readonly string[]).includes(saved) ? saved as Role : 'All'
  })
  const [hideDone, setHideDone] = useState(() => readPref(HIDE_DONE_PREF_KEY) === '1')
  const [undo, setUndo] = useState<UndoState | null>(null)
  const undoTimerRef = useRef<number | null>(null)
  useEffect(() => { writePref(ROLE_PREF_KEY, role) }, [role])
  useEffect(() => { writePref(HIDE_DONE_PREF_KEY, hideDone ? '1' : '0') }, [hideDone])
  useEffect(() => () => { if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current) }, [])
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({})
  const [editEventItem, setEditEventItem] = useState<EventChecklistItem | null>(null)
  const [addSection, setAddSection] = useState<string | null>(null)
  const [showEventItemForm, setShowEventItemForm] = useState(false)
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<EventChecklistItem | null>(null)

  const contentRef = useRef<HTMLDivElement>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor),
  )

  const activeEventIdRef = useRef(activeEventId)
  useEffect(() => { activeEventIdRef.current = activeEventId }, [activeEventId])

  // Each refresh takes a sequence number; only the newest response is applied,
  // so a slow poll can't overwrite a newer result (or a different event's list).
  const itemsSeqRef = useRef(0)
  const completionsSeqRef = useRef(0)

  const refreshEventItems = useCallback(async () => {
    const curEventId = activeEventIdRef.current
    if (!curEventId) return
    const seq = ++itemsSeqRef.current
    const { data, error } = await supabase
      .from('event_checklist_items')
      .select('*')
      .eq('event_id', curEventId)
      .order('sort_order')
    if (error) throw error
    if (seq !== itemsSeqRef.current || curEventId !== activeEventIdRef.current) return
    const newItems = (data || []) as EventChecklistItem[]
    setEventItems(newItems)
    setExpanded(prev => {
      const updated = { ...prev }
      Array.from(new Set(newItems.map(i => i.section))).forEach(sec => {
        if (!(sec in updated)) updated[sec] = true
      })
      return updated
    })
  }, [setEventItems, setExpanded])

  const refreshEventCompletions = useCallback(async () => {
    const curEventId = activeEventIdRef.current
    if (!curEventId) return
    const seq = ++completionsSeqRef.current
    const { data, error } = await supabase
      .from('event_checklist_completions')
      .select('*')
      .eq('event_id', curEventId)
    if (error) throw error
    if (seq !== completionsSeqRef.current || curEventId !== activeEventIdRef.current) return
    const map: CompletionMap = {}
    for (const c of (data || []) as EventChecklistCompletion[]) {
      map[c.item_id] = { initials: c.initials, time: formatClock(new Date(c.completed_at)), completedAt: c.completed_at }
    }
    setEventCompletions(map)
  }, [setEventCompletions])

  const [refreshing, setRefreshing] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)
  const [syncError, setSyncError] = useState('')
  const lastRefreshStartRef = useRef(0)

  /** Re-read items and completions from the server. Never throws. */
  const refreshAll = useCallback(async (opts: { showSpinner?: boolean } = {}) => {
    if (!activeEventIdRef.current) return
    lastRefreshStartRef.current = Date.now()
    if (opts.showSpinner) setRefreshing(true)
    try {
      await Promise.all([refreshEventItems(), refreshEventCompletions()])
      setLastSyncedAt(new Date())
      setSyncError('')
    } catch {
      setSyncError('Could not reach the server. Showing the last loaded checklist.')
    } finally {
      if (opts.showSpinner) setRefreshing(false)
    }
  }, [refreshEventItems, refreshEventCompletions])

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setEventCompletions({})
      if (!activeEventId) { setLoading(false); return }

      try {
        await ensureEventChecklistSeeded(activeEventId, serviceTypeSlug)
        if (cancelled) return
        await Promise.all([refreshEventItems(), refreshEventCompletions()])
        if (!cancelled) setLastSyncedAt(new Date())
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [activeEventId, serviceTypeSlug, refreshEventItems, refreshEventCompletions])

  // Live updates. Supabase Realtime cannot filter DELETE events by column, so
  // deletes are subscribed unfiltered; each event just triggers a re-read of
  // this event's rows, which is cheap and always correct.
  useEffect(() => {
    if (!activeEventId) return
    const filter = `event_id=eq.${activeEventId}`
    const onCompletions = () => { void refreshEventCompletions().catch(() => {}) }
    const onItems = () => { void refreshEventItems().catch(() => {}) }
    let hasSubscribed = false
    const channel = supabase
      .channel(`event-checklist-realtime-${activeEventId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'event_checklist_completions', filter }, onCompletions)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'event_checklist_completions', filter }, onCompletions)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'event_checklist_completions' }, onCompletions)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'event_checklist_items', filter }, onItems)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'event_checklist_items', filter }, onItems)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'event_checklist_items' }, onItems)
      .subscribe(status => {
        // After a reconnect (phone sleep, network drop) catch up on anything missed.
        if (status === 'SUBSCRIBED') {
          if (hasSubscribed) void refreshAll()
          hasSubscribed = true
        }
      })
    return () => { void supabase.removeChannel(channel) }
  }, [activeEventId, refreshEventCompletions, refreshEventItems, refreshAll])

  // Refresh when the app comes back to the foreground or the network returns,
  // and poll while visible as a fallback if Realtime is unavailable.
  useEffect(() => {
    if (!activeEventId) return
    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRefreshStartRef.current < FOCUS_REFRESH_MIN_GAP_MS) return
      void refreshAll()
    }
    document.addEventListener('visibilitychange', refreshIfStale)
    window.addEventListener('focus', refreshIfStale)
    window.addEventListener('online', refreshIfStale)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAll()
    }, POLL_INTERVAL_MS)
    return () => {
      document.removeEventListener('visibilitychange', refreshIfStale)
      window.removeEventListener('focus', refreshIfStale)
      window.removeEventListener('online', refreshIfStale)
      window.clearInterval(timer)
    }
  }, [activeEventId, refreshAll])

  const applyTemplate = async (templateId: string) => {
    const { data, error: fetchError } = await supabase
      .from('event_template_items')
      .select('*')
      .eq('template_id', templateId)
      .order('sort_order')

    if (fetchError) throw new Error(fetchError.message)
    if (!data || data.length === 0) throw new Error('Template has no items to apply.')
    const items = data as EventTemplateItem[]

    const rows = items.map(item => ({
      event_id: activeEventId,
      label: item.label,
      role: item.role ?? null,
      section: item.section,
      subsection: item.subsection,
      item_notes: item.item_notes,
      sort_order: item.sort_order,
      source_template_item_id: item.id,
      source_checklist_item_id: item.source_checklist_item_id,
    }))
    const { error: insertError } = await supabase.from('event_checklist_items').insert(rows)
    if (insertError) throw new Error(insertError.message)
    await refreshEventItems()
    setShowTemplates(false)
  }

  const removeTemplate = async (templateId: string) => {
    const { data: templateItems } = await supabase
      .from('event_template_items')
      .select('id')
      .eq('template_id', templateId)
    if (!templateItems?.length) return
    const ids = templateItems.map((i: { id: string }) => i.id)

    const { error } = await supabase
      .from('event_checklist_items')
      .delete()
      .eq('event_id', activeEventId)
      .in('source_template_item_id', ids)
    if (error) throw new Error(error.message)
    await refreshEventItems()
  }

  const clearAllItems = async () => {
    const { error } = await supabase
      .from('event_checklist_items')
      .delete()
      .eq('event_id', activeEventId)
    if (error) throw new Error(error.message)
    await refreshEventItems()
    setShowTemplates(false)
  }

  const saveAsTemplate = async () => {
    if (!saveTemplateName.trim()) { setSaveTemplateError('Template name is required'); return }
    setSavingTemplate(true)
    setSaveTemplateError('')

    const { data: tmpl, error: tmplErr } = await supabase
      .from('event_templates')
      .insert({ name: saveTemplateName.trim(), notes: null })
      .select('id')
      .single()

    if (tmplErr || !tmpl) {
      setSaveTemplateError(tmplErr?.message ?? 'Failed to create template')
      setSavingTemplate(false)
      return
    }

    const items = eventItems.map(item => ({
      template_id: tmpl.id,
      label: item.label,
      role: item.role ?? null,
      section: item.section,
      subsection: item.subsection ?? null,
      item_notes: item.item_notes ?? null,
      sort_order: item.sort_order,
      source_checklist_item_id: item.source_checklist_item_id ?? null,
    }))

    if (items.length > 0) {
      const { error: itemsErr } = await supabase.from('event_template_items').insert(items)
      if (itemsErr) {
        await supabase.from('event_templates').delete().eq('id', tmpl.id)
        setSaveTemplateError(itemsErr.message)
        setSavingTemplate(false)
        return
      }
    }

    setSavingTemplate(false)
    setShowSaveAsTemplate(false)
    setSaveTemplateName('')
  }

  const toggleItem = async (uid: string) => {
    const eventId = activeEventIdRef.current
    if (!eventId) return
    const previous = eventCompletions[uid]
    const wasChecked = Boolean(previous)

    // Optimistic update, then reconcile with the server below.
    if (wasChecked) {
      setEventCompletions(prev => { const next = { ...prev }; delete next[uid]; return next })
    } else {
      const checkedBy = user?.name ?? 'Unknown'
      const now = new Date()
      setEventCompletions(prev => ({ ...prev, [uid]: { initials: checkedBy, time: formatClock(now), completedAt: now.toISOString() } }))
    }

    let error: { message: string } | null
    if (wasChecked) {
      ({ error } = await supabase.from('event_checklist_completions')
        .delete().eq('event_id', eventId).eq('item_id', uid))
    } else {
      // ignoreDuplicates = ON CONFLICT DO NOTHING: if someone else already
      // checked this item, their check (name + time) stands and ours is a no-op.
      ({ error } = await supabase.from('event_checklist_completions')
        .upsert(
          { event_id: eventId, item_id: uid, initials: user?.name ?? 'Unknown', completed_at: new Date().toISOString() },
          { onConflict: 'event_id,item_id', ignoreDuplicates: true },
        ))
    }
    if (error) setSyncError('That change did not save. Check your connection and try again.')

    // An uncheck is easy to do by accident with a whole-row tap target, so
    // offer a short undo that restores the original name and time.
    if (wasChecked && !error && previous) {
      const label = eventItems.find(item => item.id === uid)?.label ?? 'Item'
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current)
      setUndo({ uid, label, initials: previous.initials, completedAt: previous.completedAt })
      undoTimerRef.current = window.setTimeout(() => setUndo(null), 6000)
    }

    // Show the server's truth (e.g. who actually checked it first).
    try {
      await refreshEventCompletions()
      if (!error) setSyncError('')
    } catch {
      setSyncError('Could not reach the server. Showing the last loaded checklist.')
    }
  }

  const undoUncheck = async () => {
    const eventId = activeEventIdRef.current
    const pending = undo
    if (!eventId || !pending) return
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current)
    setUndo(null)
    setEventCompletions(prev => ({
      ...prev,
      [pending.uid]: { initials: pending.initials, time: formatClock(new Date(pending.completedAt)), completedAt: pending.completedAt },
    }))
    const { error } = await supabase.from('event_checklist_completions')
      .upsert(
        { event_id: eventId, item_id: pending.uid, initials: pending.initials, completed_at: pending.completedAt },
        { onConflict: 'event_id,item_id', ignoreDuplicates: true },
      )
    if (error) setSyncError('That change did not save. Check your connection and try again.')
    try { await refreshEventCompletions() } catch { /* polling will catch up */ }
  }

  const deleteEventItem = async (item: EventChecklistItem) => {
    await supabase.from('event_checklist_items').delete().eq('id', item.id)
    setEventItems(prev => prev.filter(i => i.id !== item.id))
    setConfirmDeleteEvent(null)
  }

  const handleDragEnd = async (event: DragEndEvent, section: string) => {
    const { active, over } = event
    if (!over || active.id === over.id) return

    const allSections = Array.from(new Set(eventItems.map(i => i.section)))
    const newItems: EventChecklistItem[] = []
    for (const sec of allSections) {
      const secItems = eventItems.filter(i => i.section === sec)
      if (sec === section) {
        const oldIdx = secItems.findIndex(i => i.id === active.id)
        const newIdx = secItems.findIndex(i => i.id === over.id)
        newItems.push(...arrayMove(secItems, oldIdx, newIdx))
      } else {
        newItems.push(...secItems)
      }
    }
    const withOrder = newItems.map((item, idx) => ({ ...item, sort_order: idx }))
    setEventItems(withOrder)
    const changed = withOrder.filter((item, idx) =>
      eventItems[idx]?.id !== item.id || eventItems.find(i => i.id === item.id)?.sort_order !== item.sort_order
    )
    if (changed.length > 0) {
      await supabase.from('event_checklist_items').upsert(
        changed.map(i => ({ id: i.id, sort_order: i.sort_order })),
        { onConflict: 'id' },
      )
    }
  }

  const visibleEventItems = editMode || role === 'All'
    ? eventItems
    : eventItems.filter(item => !item.role || item.role === role)

  const displayRows: Row[] = useMemo(() => visibleEventItems.map(item => ({
    uid: item.id,
    text: item.label,
    note: item.item_notes ?? null,
    section: item.section,
    subsection: item.subsection ?? null,
    role: item.role ?? undefined,
    sort_order: item.sort_order,
  })), [visibleEventItems])

  const allSections = useMemo(
    () => Array.from(new Set(displayRows.map(r => r.section))),
    [displayRows],
  )

  const subsectionsBySection: Record<string, string[]> = useMemo(() => {
    const map: Record<string, string[]> = {}
    displayRows.forEach(r => {
      if (r.subsection) {
        if (!map[r.section]) map[r.section] = []
        if (!map[r.section].includes(r.subsection)) map[r.section].push(r.subsection)
      }
    })
    return map
  }, [displayRows])

  const sectionedRows = useMemo(() => {
    return allSections.map(section => {
      const rows = displayRows.filter(r => r.section === section)
      const subsectionOrder: string[] = []
      rows.forEach(r => {
        const key = r.subsection || ''
        if (!subsectionOrder.includes(key)) subsectionOrder.push(key)
      })
      const sorted = [...rows].sort(
        (a, b) => subsectionOrder.indexOf(a.subsection || '') - subsectionOrder.indexOf(b.subsection || ''),
      )
      return { section, rows: sorted }
    })
  }, [allSections, displayRows])

  const displaySections = editMode
    ? sectionedRows
    : sectionedRows.filter(section => section.rows.length > 0)

  const visRows = sectionedRows.filter(section => section.rows.length > 0).flatMap(section => section.rows)
  const visDone = visRows.filter(row => eventCompletions[row.uid]).length
  const pct = visRows.length ? Math.round(visDone / visRows.length * 100) : 0
  const hasRoleScopedItems = eventItems.some(item => item.role)
  // Department readiness (moved here from Event Overview): every item, not just
  // the selected role, so anyone can see how each department is doing.
  const allDone = eventItems.filter(item => eventCompletions[item.id]).length
  const allPct = eventItems.length ? Math.round(allDone / eventItems.length * 100) : 0
  const roleStats = CHECKLIST_ROLE_OPTIONS.map(r => {
    const roleItems = eventItems.filter(item => item.role === r)
    const roleDone = roleItems.filter(item => eventCompletions[item.id]).length
    return { r, done: roleDone, total: roleItems.length, pct: roleItems.length ? Math.round(roleDone / roleItems.length * 100) : 0 }
  }).filter(stat => stat.total > 0)

  const getChk = (uid: string) => eventCompletions[uid]
  const getEventItemById = (uid: string) => eventItems.find(item => item.id === uid)

  const anyModalOpen = showTemplates || showSaveAsTemplate || showEventItemForm || Boolean(confirmDeleteEvent)
  const pull = usePullToRefresh(
    contentRef,
    () => refreshAll({ showSpinner: true }),
    !loading && !editMode && !anyModalOpen,
  )
  const pullIndicatorHeight = refreshing ? 44 : pull

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="fade-in" ref={contentRef}>
      <div
        className="flex items-end justify-center overflow-hidden bg-gray-50"
        style={{ height: pullIndicatorHeight, transition: pull > 0 ? 'none' : 'height 150ms ease-out' }}
        aria-hidden={pullIndicatorHeight === 0}
      >
        {pullIndicatorHeight > 0 && (
          <div className="flex items-center gap-1.5 pb-3 text-xs font-medium text-gray-500">
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
              style={refreshing ? undefined : { transform: `rotate(${Math.round(pull / PULL_THRESHOLD * 270)}deg)` }}
            />
            {refreshing ? 'Refreshing…' : pull >= PULL_THRESHOLD ? 'Release to refresh' : 'Pull to refresh'}
          </div>
        )}
      </div>
      {/* Compact on phones: one line of title + count + actions, one
          scrolling row of role chips, then the progress bar. */}
      <div className="sticky top-0 z-30 bg-white border-b border-gray-200 px-4 pt-2.5 pb-2 sm:px-5 sm:pt-4 sm:pb-3">
        <div className="flex items-center justify-between gap-2 mb-2 sm:mb-3">
          <div className="min-w-0">
            <h2 className="text-gray-900 font-bold text-base sm:text-lg leading-tight">
              <span className="sm:hidden">Checklist</span>
              <span className="hidden sm:inline">Event Checklist</span>
            </h2>
            <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: serviceTypeColor }} />
              <p className="text-gray-400 text-xs truncate">
                <span className="sm:hidden">{visDone}/{visRows.length} done · </span>
                <span className="hidden sm:inline">{serviceTypeName} · {visDone} of {visRows.length} items completed</span>
                <span className={`sm:hidden font-semibold ${pct === 100 ? 'text-emerald-600' : ''}`}>{pct}%</span>
                {lastSyncedAt && <span className="hidden sm:inline"> · Updated {formatClock(lastSyncedAt)}</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
            <span className={`hidden sm:inline text-sm font-bold ${pct === 100 ? 'text-emerald-600' : 'text-gray-400'}`}>{pct}%</span>
            {!editMode && (
              <button
                onClick={() => setHideDone(value => !value)}
                aria-pressed={hideDone}
                title={hideDone ? 'Show checked items' : 'Hide checked items'}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  hideDone ? 'bg-accent text-accent-ink hover:bg-accent-hover' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {hideDone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{hideDone ? 'Done hidden' : 'Hide done'}</span>
              </button>
            )}
            <button
              onClick={() => { void refreshAll({ showSpinner: true }) }}
              disabled={refreshing}
              title={lastSyncedAt ? `Refresh (last updated ${formatClock(lastSyncedAt)})` : 'Refresh'}
              aria-label="Refresh checklist"
              className="p-1.5 rounded-lg text-gray-500 bg-gray-100 hover:bg-gray-200 hover:text-gray-700 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            {isAdmin && (
              <>
                {editMode && (
                  <>
                    <button
                      onClick={() => {
                        setSaveTemplateName(serviceTypeName)
                        setSaveTemplateError('')
                        setShowSaveAsTemplate(true)
                      }}
                      aria-label="Save as template"
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all bg-gray-100 text-gray-600 hover:bg-gray-200"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Save as Template</span>
                    </button>
                    <button
                      onClick={() => setShowTemplates(true)}
                      aria-label="Templates"
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all bg-gray-100 text-gray-600 hover:bg-gray-200"
                    >
                      <LayoutTemplate className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Templates</span>
                    </button>
                  </>
                )}
                <button
                  onClick={() => setEditMode(value => !value)}
                  aria-label={editMode ? 'Done editing' : 'Edit checklist'}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    editMode
                      ? 'bg-amber-500 text-white hover:bg-amber-600'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  {editMode ? 'Done' : <span className="hidden sm:inline">Edit</span>}
                </button>
              </>
            )}
          </div>
        </div>

        {hasRoleScopedItems && (
          <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap gap-1.5 mb-2 sm:mb-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {ROLES.map(option => {
              const active = role === option
              return (
                <button key={option} onClick={() => setRole(option as Role)}
                  aria-pressed={active}
                  className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${active ? '' : 'bg-gray-100 text-gray-500'}`}
                  style={active
                    ? { background: option === 'All' ? 'var(--accent)' : ROLE_COLORS[option], color: option === 'All' ? 'var(--accent-ink)' : '#fff' }
                    : undefined}>
                  {option}
                </button>
              )
            })}
          </div>
        )}

        <div className="bg-gray-100 rounded-full h-1">
          <div className="bg-accent h-1 rounded-full progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="p-5 space-y-3">
        {syncError && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3">
            <p className="text-red-700 text-xs font-medium">{syncError}</p>
            <button onClick={() => { void refreshAll({ showSpinner: true }) }}
              className="text-red-700 text-xs font-semibold underline flex-shrink-0">Retry</button>
          </div>
        )}

        {!editMode && hasRoleScopedItems && roleStats.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl px-4 py-3">
            <div className="flex items-baseline justify-between mb-2.5">
              <p className="text-xs font-semibold text-gray-900">Department readiness</p>
              <p className="text-xs text-gray-500 tabular-nums">
                All: {allDone}/{eventItems.length} · <span className={`font-semibold ${allPct === 100 ? 'text-emerald-600' : 'text-gray-900'}`}>{allPct}%</span>
              </p>
            </div>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-x-4 gap-y-3">
              {roleStats.map(({ r, done, total, pct: rPct }) => (
                <button key={r} type="button" onClick={() => setRole(role === r ? 'All' : r)}
                  aria-pressed={role === r}
                  title={role === r ? 'Show all departments' : `Show only ${r}`}
                  className={`min-w-0 text-left rounded-md -m-1 p-1 transition-colors ${role === r ? 'bg-gray-100' : 'hover:bg-gray-50'}`}>
                  <div className="flex justify-between items-baseline gap-1 mb-1.5">
                    <span className="text-xs text-gray-900 font-semibold truncate">{r}</span>
                    <span className={`text-xs tabular-nums ${rPct === 100 ? 'text-emerald-600 font-semibold' : 'text-gray-500'}`}>{done}/{total}</span>
                  </div>
                  <div className="bg-gray-100 rounded-full h-1.5">
                    <div className="h-1.5 rounded-full progress-fill" style={{ width: `${Math.min(rPct, 100)}%`, background: ROLE_COLORS[r] }} />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {editMode && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5">
            <p className="text-amber-700 text-xs font-medium">
              Edit mode — drag <GripVertical className="inline w-3 h-3" /> to reorder, pencil to edit, trash to delete, or "Add item" within each section.
            </p>
          </div>
        )}


        {displaySections.length === 0 && (
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-6 text-center">
            <p className="text-gray-600 text-sm font-medium">No checklist items configured yet.</p>
            <p className="text-gray-400 text-xs mt-1">
              {isAdmin ? 'Use Edit mode to add the first checklist item.' : 'Ask an admin to add checklist items.'}
            </p>
            {isAdmin && (
              <button
                onClick={() => {
                  setEditMode(true)
                  setAddSection(null)
                  setEditEventItem(null)
                  setShowEventItemForm(true)
                }}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-accent text-accent-ink rounded-lg text-sm font-semibold hover:bg-accent-hover transition-colors">
                <Plus className="w-4 h-4" />
                Add First Item
              </button>
            )}
          </div>
        )}

        {displaySections.length > 0 && (
          <div className="space-y-3 xl:space-y-0 xl:columns-2 xl:[column-gap:0.75rem]">
            {displaySections.map(({ section, rows: sectionRows }) => {
              const secDone = sectionRows.filter(row => eventCompletions[row.uid]).length
              const isOpen = expanded[section] !== false
              const shownRows = hideDone && !editMode
                ? sectionRows.filter(row => !eventCompletions[row.uid])
                : sectionRows

              return (
                <div key={section} className="xl:inline-block xl:w-full xl:break-inside-avoid xl:mb-3">
                  <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
                    <button
                      onClick={() => setExpanded(prev => ({ ...prev, [section]: !prev[section] }))}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-gray-900 font-semibold text-sm">{section}</span>
                        {!editMode && secDone === sectionRows.length && sectionRows.length > 0 && (
                          <span className="flex items-center gap-1 text-xs bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded-full font-semibold border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />Done
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400 text-xs">{secDone}/{sectionRows.length}</span>
                        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-gray-100">
                        {shownRows.length === 0 && sectionRows.length > 0 && (
                          <p className="px-4 py-3 text-xs font-medium text-emerald-600">All done in this section.</p>
                        )}
                        <DndContext
                          sensors={sensors}
                          collisionDetection={closestCenter}
                          onDragEnd={event => handleDragEnd(event, section)}
                        >
                          <SortableContext
                            items={shownRows.map(row => row.uid)}
                            strategy={verticalListSortingStrategy}
                          >
                            {shownRows.map((row, idx) => {
                              const chk = getChk(row.uid)
                              const prevSubsection = idx > 0 ? shownRows[idx - 1].subsection : null
                              const showSubsection = row.subsection && row.subsection !== prevSubsection

                              return (
                                <Fragment key={row.uid}>
                                  {showSubsection && (
                                    <div className="px-4 py-1.5 bg-gray-50 border-t border-b border-gray-100">
                                      <p className="text-gray-400 text-xs font-semibold uppercase tracking-wider">{row.subsection}</p>
                                    </div>
                                  )}
                                  <SortableRow
                                    uid={row.uid}
                                    text={row.text}
                                    note={row.note}
                                    role={row.role}
                                    editMode={editMode}
                                    isLast={idx === shownRows.length - 1}
                                    chk={chk}
                                    expandedNote={!!expandedNotes[row.uid]}
                                    onToggleNote={() => setExpandedNotes(prev => ({ ...prev, [row.uid]: !prev[row.uid] }))}
                                    onToggleCheck={() => { void toggleItem(row.uid) }}
                                    onEdit={() => {
                                      const item = getEventItemById(row.uid)
                                      if (item) { setEditEventItem(item); setAddSection(null); setShowEventItemForm(true) }
                                    }}
                                    onDelete={() => {
                                      const item = getEventItemById(row.uid)
                                      if (item) setConfirmDeleteEvent(item)
                                    }}
                                  />
                                </Fragment>
                              )
                            })}
                          </SortableContext>
                        </DndContext>

                        {editMode && (
                          <button
                            onClick={() => {
                              setAddSection(section)
                              setEditEventItem(null)
                              setShowEventItemForm(true)
                            }}
                            className="w-full flex items-center gap-2 px-4 py-2.5 text-gray-900 hover:bg-gray-100 transition-colors border-t border-gray-100 text-xs font-medium"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add item to {section}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {undo && (
        <div
          role="status"
          className="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 z-50 flex items-center gap-3 rounded-xl bg-gray-900 text-white pl-4 pr-2 py-2 shadow-lg max-w-[calc(100%-24px)]"
        >
          <p className="text-sm truncate">Unchecked “{undo.label}”</p>
          <button
            onClick={() => { void undoUncheck() }}
            className="flex-shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-gray-500 hover:bg-white/10"
          >
            Undo
          </button>
        </div>
      )}

      {showEventItemForm && activeEventId && (
        <EventItemFormModal
          eventId={activeEventId}
          item={editEventItem || undefined}
          defaultSection={addSection || undefined}
          sectionOptions={allSections}
          subsectionsBySection={subsectionsBySection}
          onClose={() => { setShowEventItemForm(false); setEditEventItem(null); setAddSection(null) }}
          onSaved={refreshEventItems}
        />
      )}

      {showTemplates && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={event => { if (event.target === event.currentTarget) setShowTemplates(false) }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2">
                <LayoutTemplate className="w-4 h-4 text-gray-500" />
                <h2 className="text-gray-900 font-bold text-sm">Checklist Templates</h2>
              </div>
              <button
                onClick={() => setShowTemplates(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <TemplateManager
                onApply={applyTemplate}
                onRemove={removeTemplate}
                onClearAll={clearAllItems}
              />
            </div>
          </div>
        </div>
      )}

      {showSaveAsTemplate && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="text-gray-900 font-bold">Save as Template</h3>
                <p className="text-gray-400 text-xs mt-0.5">
                  Snapshots all {eventItems.length} items into a reusable template.
                </p>
              </div>
              <button onClick={() => setShowSaveAsTemplate(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Template Name *</label>
                <input
                  autoFocus
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
                  value={saveTemplateName}
                  onChange={event => setSaveTemplateName(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') void saveAsTemplate() }}
                  placeholder="e.g. Sunday 9am Standard"
                />
              </div>
              {saveTemplateError && <p className="text-red-500 text-xs">{saveTemplateError}</p>}
              <div className="flex gap-3 pt-1">
                <button onClick={() => setShowSaveAsTemplate(false)}
                  className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
                  Cancel
                </button>
                <button onClick={() => { void saveAsTemplate() }} disabled={savingTemplate}
                  className="flex-1 py-2.5 bg-accent text-accent-ink rounded-xl text-sm font-semibold hover:bg-accent-hover transition-colors disabled:opacity-60">
                  {savingTemplate ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteEvent && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-gray-900 font-bold mb-2">Delete Item</h3>
            <p className="text-gray-500 text-sm mb-4">
              Delete "<span className="font-medium text-gray-700">{confirmDeleteEvent.label}</span>"? This cannot be undone.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDeleteEvent(null)}
                className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
                Cancel
              </button>
              <button onClick={() => { void deleteEventItem(confirmDeleteEvent) }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl text-sm font-semibold hover:bg-red-700 transition-colors">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
