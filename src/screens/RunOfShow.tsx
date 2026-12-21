import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  AlertTriangle, ArrowDown, ArrowUp, Columns3, Play, SkipBack, SkipForward, Square, Eye, EyeOff, Film, Layers, ListOrdered, Lock, Music, RefreshCw, Type,
} from 'lucide-react'
import { useSunday } from '../context/SundayContext'
import { ApiError } from '../lib/adminApi'
import { useAuth } from '../context/authState'
import { initiatePCOLogin } from '../lib/pcoAuth'
import { formatCountdown, getRosLiveState, type RosCue } from '../lib/rosNow'
import {
  TITLE_KEY, changeSince, clampColumnWidth, columnWidth, formatBpm, formatLength, loadRosCells, loadRunOfShow, setRosLive,
  moveColumn, orderedViewColumns, pcoNoteFor, saveRosCell, savePcoNote as savePcoNoteByCategory, savePcoNoteCell, saveRosPrefs, withPcoNote,
  type RosCell, type RosItem, type RosLoadResult, type RosPrefs, type ViewColumn,
} from '../lib/runOfShow'

// Rundown-style Run of Service. Shown on Event Overview (embedded) and on its
// own page (#/run-of-show/<id>). Planning Center owns the items and their order;
// each role column (A1, Video, Lighting...) can be typed in by the people
// scheduled in that role on the PCO plan, and by admins. Everyone can reorder
// (drag a header), resize (drag a header's right edge) and hide (eye on
// hover) columns for themselves; that view is saved to their account.

const POLL_MS = 20_000            // other people's notes
const LIVE_POLL_MS = 3_000        // the live item, while a service is running
const PCO_RECHECK_MS = 2 * 60_000 // Planning Center order, while the page is open

const cellKey = (itemId: string, columnId: string) => `${itemId}|${columnId}`

function ItemIcon({ type }: { type: string }) {
  if (type === 'song')  return <Music className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" aria-label="Song" />
  if (type === 'media') return <Film  className="w-3.5 h-3.5 flex-shrink-0 text-gray-400" aria-label="Media" />
  return <Layers className="w-3.5 h-3.5 flex-shrink-0 text-gray-300" aria-hidden />
}

// ── Editable cell ────────────────────────────────────────────────────────────

interface CellEditorProps {
  value:    string
  label:    string
  /** startedFrom: the saved text when the person clicked in (for PCO conflict checks). */
  onSave:   (value: string, startedFrom: string) => Promise<void>
}

function CellEditor({ value, label, onSave }: CellEditorProps) {
  // draft: what's being typed (null when not focused). pending: a value just
  // sent, shown until the save comes back. Otherwise show the saved value, so
  // other people's edits appear while this cell isn't in use.
  const [draft, setDraft] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle')
  const [errorText, setErrorText] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const cancelled = useRef(false)
  const startedFrom = useRef(value)
  const shown = draft ?? pending ?? value

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [shown])

  async function commit(next: string) {
    if (next === value) return
    setPending(next)
    setStatus('saving')
    try {
      await onSave(next, startedFrom.current)
      setStatus('idle')
      setErrorText(null)
      setPending(null)
    } catch (err) {
      // Keep the typed text on screen so it isn't lost; Esc drops it.
      setStatus('error')
      setErrorText(err instanceof Error ? err.message : null)
    }
  }

  return (
    <div className="relative">
      <textarea
        ref={ref}
        rows={1}
        value={shown}
        aria-label={label}
        placeholder="Add note"
        onChange={e => setDraft(e.target.value)}
        onFocus={() => { cancelled.current = false; startedFrom.current = value; setDraft(shown) }}
        onBlur={() => {
          const next = draft
          setDraft(null)
          if (next !== null && !cancelled.current) void commit(next)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur()
          if (e.key === 'Escape') {
            cancelled.current = true
            setPending(null); setStatus('idle'); setErrorText(null)
            e.currentTarget.blur()
          }
        }}
        className={`w-full resize-none overflow-hidden rounded-md border bg-white px-2 py-1.5 text-sm leading-snug text-gray-900 placeholder:text-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-900 ${
          status === 'error' ? 'border-red-400' : 'border-gray-200'
        }`}
      />
      {status === 'saving' && <span className="absolute right-2 top-1.5 text-xs text-gray-400">Saving…</span>}
      {status === 'error' && (
        <p className="mt-0.5 text-xs text-red-600">
          {errorText ?? "Didn't save."} Tap in and save again to keep your text, or press Esc to drop it.
        </p>
      )}

    </div>
  )
}

// ── Column picker (personal) ─────────────────────────────────────────────────

function ColumnPicker({ columns, hidden, onChange, onClose }: {
  columns: ViewColumn[]
  hidden:  Set<string>
  onChange: (order: string[], hidden: string[]) => void
  onClose: () => void
}) {
  const keys = columns.map(c => c.key)
  function move(index: number, delta: number) {
    const next = [...keys]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next, [...hidden])
  }
  function toggle(key: string) {
    const next = new Set(hidden)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    onChange(keys, [...next])
  }
  return (
    <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
      <div className="flex items-center justify-between px-2 py-1.5">
        <p className="text-sm font-semibold text-gray-900">My columns</p>
        <button type="button" onClick={onClose} className="text-xs font-semibold text-gray-500 hover:text-gray-900">Done</button>
      </div>
      <p className="px-2 pb-2 text-xs text-gray-500">Only changes your view. Saved to your account.</p>
      <ul className="max-h-[60vh] overflow-y-auto">
        {columns.map((column, index) => {
          const isHidden = hidden.has(column.key)
          return (
            <li key={column.key} className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-gray-50">
              <button type="button" onClick={() => toggle(column.key)} className="flex flex-1 items-center gap-2 py-1.5 text-left" aria-pressed={!isHidden}>
                {isHidden ? <EyeOff className="h-4 w-4 text-gray-300" /> : <Eye className="h-4 w-4 text-gray-900" />}
                <span className={`text-sm ${isHidden ? 'text-gray-400' : 'text-gray-900'}`}>{column.label}</span>
                {column.column?.can_edit && <span className="text-xs font-semibold text-gray-500">· you edit</span>}
              </button>
              <button type="button" aria-label={`Move ${column.label} left`} onClick={() => move(index, -1)} disabled={index === 0}
                className="rounded p-1.5 text-gray-500 hover:bg-gray-200 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label={`Move ${column.label} right`} onClick={() => move(index, 1)} disabled={index === columns.length - 1}
                className="rounded p-1.5 text-gray-500 hover:bg-gray-200 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ── Grid headers: drag to reorder, drag the edge to resize, eye to hide ────

/** Drag handle on a header's right edge, like Google Sheets. Double-click resets. */
function ResizeHandle({ label, width, onResize, onCommit, onReset }: {
  label:    string
  width:    number
  onResize: (width: number) => void
  onCommit: (width: number) => void
  onReset:  () => void
}) {
  function start(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    // Keep the header's drag-to-reorder from starting.
    e.stopPropagation()
    e.preventDefault()
    const startX = e.clientX
    let latest = width
    const move = (ev: PointerEvent) => { latest = clampColumnWidth(width + ev.clientX - startX); onResize(latest) }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      document.body.style.removeProperty('cursor')
      document.body.style.removeProperty('user-select')
      if (latest !== width) onCommit(latest)
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      title="Drag to resize · double-click to reset"
      onPointerDown={start}
      onDoubleClick={e => { e.stopPropagation(); onReset() }}
      className="group/resize absolute -right-1 top-0 z-20 flex h-full w-2 cursor-col-resize touch-none justify-center"
    >
      <span className="h-full w-0.5 bg-transparent group-hover/resize:bg-gray-400" />
    </div>
  )
}

function SortableHeader({ column, width, onHide, onResize, onCommitWidth, onResetWidth }: {
  column:        ViewColumn
  width:         number
  onHide:        () => void
  onResize:      (width: number) => void
  onCommitWidth: (width: number) => void
  onResetWidth:  () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column.key })
  return (
    <th
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, width }}
      {...attributes}
      {...listeners}
      aria-roledescription="Draggable column"
      title="Drag to move"
      className={`group relative cursor-grab select-none overflow-hidden px-3 py-2 text-xs font-semibold text-gray-500 active:cursor-grabbing ${
        isDragging ? 'z-30 bg-gray-200 shadow-md' : 'bg-gray-50'
      }`}
    >
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate">{column.label}</span>
        {column.column?.pco_note_category && (
          <span className="flex-shrink-0 rounded bg-gray-200 px-1 text-[10px] font-bold text-gray-600" title={`Synced both ways with the Planning Center ${column.column.pco_note_category} notes`}>PCO</span>
        )}
        {column.kind === 'role' && !column.column?.can_edit && <Lock className="h-3 w-3 flex-shrink-0 text-gray-300" aria-label="View only" />}
        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
          onClick={onHide}
          aria-label={`Hide ${column.label} column`}
          title="Hide column (bring it back from Columns)"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded bg-gray-50 p-0.5 text-gray-400 opacity-0 shadow-[-6px_0_6px_var(--tw-shadow-color)] shadow-gray-50 hover:bg-gray-200 hover:text-gray-900 focus:opacity-100 group-hover:opacity-100"
        >
          <Eye className="h-3.5 w-3.5" />
        </button>
      </span>
      <ResizeHandle label={column.label} width={width} onResize={onResize} onCommit={onCommitWidth} onReset={onResetWidth} />
    </th>
  )
}

// ── Screen ───────────────────────────────────────────────────────────────────

export function RunOfShow({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeEventId, eventName, sessionDate, timezone } = useSunday()
  const { sessionToken } = useAuth()
  const [data, setData] = useState<RosLoadResult | null>(null)
  const [cells, setCells] = useState<Map<string, RosCell>>(new Map())
  const [prefs, setPrefs] = useState<RosPrefs>({ column_order: [], hidden: [], widths: {} })
  // Width while a column edge is being dragged (saved when the mouse lets go).
  const [liveWidth, setLiveWidth] = useState<{ key: string; width: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  // When this person last looked before this visit; fixed for the visit so
  // flags don't vanish on the background re-checks.
  const [since, setSince] = useState<string | null>(null)

  // The live item, set by hand. clockOffset lines this device's clock up with
  // the server's so every screen shows the same countdown.
  const [cue, setCue] = useState<RosCue | null>(null)
  const [clockOffset, setClockOffset] = useState(0)
  const [cueBusy, setCueBusy] = useState(false)
  const applyLive = useCallback((next: (RosCue & { server_now?: string }) | null | undefined) => {
    if (!next) return
    setCue({ item_id: next.item_id, started_at: next.started_at })
    if (next.server_now) {
      const server = Date.parse(next.server_now)
      if (!Number.isNaN(server)) setClockOffset(server - Date.now())
    }
  }, [])

  const applyCells = useCallback((list: RosCell[]) => {
    setCells(new Map(list.map(cell => [cellKey(cell.pco_item_id, cell.column_id), cell])))
  }, [])

  // quiet: a background re-check. Keeps the page as it is on failure and
  // doesn't touch the person's column view (they may be changing it).
  const load = useCallback(async (quiet = false) => {
    if (!sessionToken || !activeEventId) return
    if (!quiet) { setLoading(true); setError(null) }
    try {
      const result = await loadRunOfShow(sessionToken, activeEventId, !quiet)
      setData(result)
      if (!quiet) { setPrefs({ ...result.prefs, widths: result.prefs.widths ?? {} }); setSince(prev => prev ?? result.last_seen_at) }
      applyCells(result.cells)
      applyLive(result.live)
      setCheckedAt(new Date())
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Could not load the Run of Service.')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [sessionToken, activeEventId, applyCells, applyLive])

  useEffect(() => { setData(null); setCue(null); setSince(null); void load() }, [load])

  // Re-check Planning Center every 2 minutes while the page is open, and
  // whenever someone comes back to it, so a moved item shows up quickly.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load(true) }, PCO_RECHECK_MS)
    const onVisible = () => { if (!document.hidden) void load(true) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [load])

  // Pick up other people's notes (and the live item) every 20 seconds, every 3
  // while a service is running so Next shows up on every screen quickly.
  const running = Boolean(cue?.item_id)
  useEffect(() => {
    if (!sessionToken || !activeEventId) return
    const token = sessionToken
    const eventId = activeEventId
    async function poll() {
      if (document.hidden) return
      try {
        const result = await loadRosCells(token, eventId)
        applyCells(result.cells)
        applyLive(result.live)
      } catch { /* next poll will retry */ }
    }
    const id = setInterval(poll, running ? LIVE_POLL_MS : POLL_MS)
    return () => clearInterval(id)
  }, [sessionToken, activeEventId, applyCells, applyLive, running])

  const viewColumns = useMemo(
    () => data ? orderedViewColumns(data.items, data.columns, prefs) : [],
    [data, prefs],
  )
  const hidden = useMemo(() => new Set(prefs.hidden), [prefs.hidden])
  const visible = viewColumns.filter(column => !hidden.has(column.key))

  function updatePrefs(change: Partial<RosPrefs>) {
    const next = { ...prefs, ...change }
    setPrefs(next)
    if (sessionToken) void saveRosPrefs(sessionToken, next).catch(() => { /* view still works locally */ })
  }

  const widthOf = (key: string) => liveWidth?.key === key ? liveWidth.width : columnWidth(prefs.widths, key)
  function commitWidth(key: string, width: number) {
    setLiveWidth(null)
    updatePrefs({ widths: { ...prefs.widths, [key]: width } })
  }
  function resetWidth(key: string) {
    setLiveWidth(null)
    const widths = { ...prefs.widths }
    delete widths[key]
    updatePrefs({ widths })
  }
  const hideColumn = (key: string) => updatePrefs({ hidden: [...new Set([...prefs.hidden, key])] })

  const sensors = useSensors(
    // A few pixels of movement before a drag starts, so clicking the eye or a
    // header still works as a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  function onHeaderDragEnd(event: DragEndEvent) {
    const from = String(event.active.id)
    const to = event.over ? String(event.over.id) : null
    if (!to || from === to) return
    updatePrefs({ column_order: moveColumn(viewColumns.map(c => c.key), from, to) })
  }
  const tableWidth = widthOf(TITLE_KEY) + visible.reduce((sum, column) => sum + widthOf(column.key), 0)

  // columnId null: a PCO note column with no role column linked to it.
  async function savePcoNote(itemId: string, columnId: string | null, category: string, value: string, startedFrom: string) {
    if (!sessionToken || !activeEventId) return
    try {
      const note = columnId
        ? await savePcoNoteCell(sessionToken, activeEventId, itemId, columnId, value, startedFrom)
        : await savePcoNoteByCategory(sessionToken, activeEventId, itemId, category, value, startedFrom)
      setData(prev => prev && {
        ...prev,
        items: prev.items.map(item => item.pco_item_id === itemId ? withPcoNote(item, note.category || category, note.value) : item),
      })
    } catch (err) {
      // PCO changed underneath: pull the current text so it shows once they let go.
      if (err instanceof ApiError && err.code === 'pco_conflict') void load(true)
      throw err
    }
  }

  async function saveCell(itemId: string, columnId: string, value: string) {
    if (!sessionToken || !activeEventId) return
    const cell = await saveRosCell(sessionToken, activeEventId, itemId, columnId, value)
    setCells(prev => {
      const next = new Map(prev)
      if (cell) next.set(cellKey(itemId, columnId), cell)
      else next.delete(cellKey(itemId, columnId))
      return next
    })
  }

  const formatTime = (iso: string | null) => iso
    ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: timezone })
    : ''

  const liveItems = useMemo(() => data?.items.filter(item => !item.removed_at) ?? [], [data])
  const flag = (item: RosItem) => changeSince(item, since)
  // Items PCO removed since this person last looked. Their notes are kept
  // (hidden) and come back if the item is added back.
  const removedItems = (data?.items ?? []).filter(item => item.removed_at && flag(item))
  const recentChanges = liveItems.filter(item => flag(item)).length + removedItems.length

  // Section totals for PCO header rows.
  const sectionTotals = useMemo(() => {
    const totals = new Map<string, number>()
    let current: string | null = null
    for (const item of liveItems) {
      if (item.item_type === 'header') { current = item.pco_item_id; totals.set(current, 0); continue }
      if (current) totals.set(current, (totals.get(current) ?? 0) + (item.length_seconds ?? 0))
    }
    return totals
  }, [liveItems])

  // Live position, set by hand (Start / Next / Back / End). The countdown
  // ticks every second while an item is live.
  const [now, setNow] = useState(() => Date.now())
  const live = useMemo(() => getRosLiveState(liveItems.map(item => ({
    id: item.pco_item_id, item_type: item.item_type, length: item.length_seconds,
  })), cue, now + clockOffset), [liveItems, cue, now, clockOffset])
  useEffect(() => {
    if (!live.live) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [live.live])
  const canCue = Boolean(data?.can_cue)
  const titleOf = (id: string | null) => liveItems.find(item => item.pco_item_id === id)?.title ?? ''

  async function cueTo(itemId: string | null) {
    if (!sessionToken || !activeEventId || cueBusy) return
    // Show it straight away; the server's answer sets the shared start time.
    const previous = cue
    setCue({ item_id: itemId, started_at: new Date(Date.now() + clockOffset).toISOString() })
    setNow(Date.now())
    setCueBusy(true)
    try {
      applyLive(await setRosLive(sessionToken, activeEventId, itemId))
    } catch (err) {
      setCue(previous)
      setError(err instanceof Error ? err.message : 'Could not move the live item.')
    } finally {
      setCueBusy(false)
    }
  }
  const totalSeconds = liveItems.reduce((sum, item) => sum + (item.item_type === 'header' ? 0 : item.length_seconds ?? 0), 0)

  function nowLine(item: RosItem) {
    if (live.states[item.pco_item_id] !== 'now') return null
    const pct = live.length > 0 ? Math.min(100, Math.max(0, (live.elapsed / live.length) * 100)) : 0
    const over = live.length > 0 && live.remaining < 0
    return (
      <div className="mt-1.5 flex items-center gap-3">
        {live.length > 0 ? (
          <>
            <span className={`text-xl font-bold leading-none tabular-nums ${over ? 'text-red-600' : 'text-gray-900'}`}
              title={over ? 'Over its planned length' : undefined}>{formatCountdown(live.remaining)}</span>
            <div className="h-1.5 max-w-[8rem] flex-1 overflow-hidden rounded-full bg-gray-200">
              <div className={`h-full ${over ? 'bg-red-600' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : (
          <span className="text-xs text-gray-500">Now · <span className="font-bold tabular-nums text-gray-900">{formatCountdown(live.elapsed)}</span></span>
        )}
      </div>
    )
  }

  function renderValue(item: RosItem, column: ViewColumn, compact: boolean) {
    if (column.key === 'pco:start')  return <span className="whitespace-nowrap tabular-nums text-gray-500">{formatTime(item.computed_starts_at)}</span>
    if (column.key === 'pco:length') return <span className="tabular-nums text-gray-500">{formatLength(item.length_seconds)}</span>
    if (column.key === 'pco:key')    return item.key_name ? <span className="font-semibold text-gray-900">{item.key_name}</span> : null
    if (column.key === 'pco:bpm')    return item.bpm ? <span className="tabular-nums text-gray-900">{formatBpm(item.bpm)}</span> : null
    if (column.kind === 'note') {
      const category = column.category ?? ''
      const note = pcoNoteFor(item, category)
      if (data?.can_edit_pco_notes && !item.removed_at) {
        return (
          <CellEditor
            value={note}
            label={`${category} note for ${item.title}`}
            onSave={(value, startedFrom) => savePcoNote(item.pco_item_id, null, category, value, startedFrom)}
          />
        )
      }
      return note ? <span className="whitespace-pre-wrap text-gray-700">{note}</span> : null
    }
    const roleColumn = column.column!
    const category = roleColumn.pco_note_category?.trim()
    if (category) {
      // Linked to a PCO note category: the text lives in Planning Center.
      const note = pcoNoteFor(item, category)
      if (roleColumn.can_edit && !item.removed_at) {
        return (
          <CellEditor
            value={note}
            label={`${roleColumn.name} note for ${item.title}`}
            onSave={(value, startedFrom) => savePcoNote(item.pco_item_id, roleColumn.id, category, value, startedFrom)}
          />
        )
      }
      if (!note) return compact ? null : <span className="text-gray-300">—</span>
      return <span className="whitespace-pre-wrap text-gray-900">{note}</span>
    }
    const cell = cells.get(cellKey(item.pco_item_id, roleColumn.id))
    if (roleColumn.can_edit && !item.removed_at) {
      return (
        <CellEditor
          value={cell?.value ?? ''}
          label={`${roleColumn.name} note for ${item.title}`}
          onSave={value => saveCell(item.pco_item_id, roleColumn.id, value)}
        />
      )
    }
    if (!cell) return compact ? null : <span className="text-gray-300">—</span>
    return (
      <span className="whitespace-pre-wrap text-gray-900" title={cell.updated_by ? `Last edited by ${cell.updated_by}` : undefined}>
        {cell.value}
      </span>
    )
  }

  // ── States ────────────────────────────────────────────────────────────────

  const header = (
    <div className={embedded
      ? 'flex items-center gap-3'
      : 'sticky top-0 z-30 flex items-center gap-3 border-b border-gray-200 bg-white px-5 py-4'}>
      {!embedded && <ListOrdered className="h-5 w-5 text-gray-400" />}
      <div className="min-w-0 flex-1">
        <h2 className={`flex items-center gap-2 font-bold text-gray-900 ${embedded ? 'text-sm' : 'text-lg'}`}>
          Run of Service
          {live.live && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600">
              <span className="h-1.5 w-1.5 rounded-full bg-red-600 pulse" />Live
            </span>
          )}
          {totalSeconds > 0 && <span className="text-xs font-medium text-gray-400">{Math.floor(totalSeconds / 60)}m total</span>}
        </h2>
        <p className="truncate text-xs text-gray-500">
          {!embedded && (eventName || sessionDate)}
          {data?.linked && !data.sync_error && checkedAt && `${embedded ? '' : ' · '}Checked with Planning Center ${checkedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: timezone })}`}
        </p>
      </div>
      <button type="button" onClick={() => void load()} disabled={loading}
        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-40" aria-label="Refresh from Planning Center">
        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      </button>
      {data && (
        <div className="relative">
          <button type="button" onClick={() => setShowPicker(open => !open)}
            className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50">
            <Columns3 className="h-4 w-4" />Columns
          </button>
          {showPicker && (
            <ColumnPicker columns={viewColumns} hidden={hidden} onChange={(order, nextHidden) => updatePrefs({ column_order: order, hidden: nextHidden })} onClose={() => setShowPicker(false)} />
          )}
        </div>
      )}
    </div>
  )

  if (!sessionToken) {
    return <div className={embedded ? '' : 'fade-in'}>{header}<p className="p-5 text-sm text-gray-500">Sign in to see the Run of Service.</p></div>
  }

  // Start / Next / Back / End, for the people running the service.
  const cueButton = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-40'
  const cueBar = canCue && liveItems.some(item => item.item_type !== 'header') && (
    <div className="flex flex-wrap items-center gap-2">
      {live.live ? (
        <>
          <button type="button" className={cueButton} disabled={cueBusy || !live.prevId} onClick={() => void cueTo(live.prevId)}>
            <SkipBack className="h-4 w-4" />Back
          </button>
          <button type="button" disabled={cueBusy || !live.nextId} onClick={() => void cueTo(live.nextId)}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-40">
            <SkipForward className="h-4 w-4 flex-shrink-0" />
            <span className="truncate">{live.nextId ? `Next: ${titleOf(live.nextId)}` : 'Last item'}</span>
          </button>
          <button type="button" className={cueButton} disabled={cueBusy} onClick={() => void cueTo(null)}>
            <Square className="h-4 w-4" />End
          </button>
        </>
      ) : (
        <button type="button" disabled={cueBusy || !live.nextId} onClick={() => void cueTo(live.nextId)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-40">
          <Play className="h-4 w-4" />Start service
        </button>
      )}
      <span className="text-xs text-gray-400">{live.live ? 'Or press the play button on any item to jump to it.' : 'Starts the timer on the first item for everyone.'}</span>
    </div>
  )

  // Jump straight to an item (skipped or repeated items).
  const jumpButton = (item: RosItem) => canCue && live.states[item.pco_item_id] !== 'now' && (
    <button type="button" disabled={cueBusy} onClick={() => void cueTo(item.pco_item_id)}
      className="flex-shrink-0 rounded p-0.5 text-gray-300 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40"
      aria-label={`Make ${item.title} the live item`} title="Make this the live item">
      <Play className="h-3.5 w-3.5" />
    </button>
  )

  return (
    <div className={embedded ? 'space-y-3' : 'fade-in'}>
      {header}
      <div className={embedded ? 'space-y-3' : 'space-y-3 p-3 md:p-5'}>
        {cueBar}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />{error}
          </div>
        )}
        {data?.sync_error && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span className="flex-1">
              {data.reauth_required ? 'Planning Center sign-in expired, so this is the last saved copy.' : `Couldn't refresh from Planning Center (${data.sync_error}). Showing the last saved copy.`}
            </span>
            {data.reauth_required && (
              <button type="button" onClick={() => initiatePCOLogin()} className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">Sign in again</button>
            )}
          </div>
        )}
        {data && !data.linked && liveItems.length === 0 && (
          <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-500">This event isn't linked to a Planning Center plan yet.</p>
        )}
        {data && data.my_positions.length > 0 && (
          <p className="px-1 text-xs text-gray-500">
            You're scheduled as {data.my_positions.join(', ')}.{' '}
            {data.columns.some(c => c.can_edit) ? `You can edit: ${data.columns.filter(c => c.can_edit).map(c => c.name).join(', ')}.` : 'No column is set up for that position yet.'}
          </p>
        )}
        {recentChanges > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            {recentChanges === 1 ? '1 item changed' : `${recentChanges} items changed`} in Planning Center since you last looked. Look for the yellow tags.
          </div>
        )}
        {loading && !data && <p className="p-5 text-sm text-gray-400">Loading from Planning Center…</p>}

        {liveItems.length > 0 && (
          <>
            {/* Computer: wide grid, title column stays put while the rest scroll sideways.
                Each person drags headers to reorder, drags header edges to resize. */}
            <div className="hidden w-fit max-w-full overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
              <table className="border-collapse text-sm" style={{ tableLayout: 'fixed', width: tableWidth }}>
                <colgroup>
                  <col style={{ width: widthOf(TITLE_KEY) }} />
                  {visible.map(column => <col key={column.key} style={{ width: widthOf(column.key) }} />)}
                </colgroup>
                <thead>
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onHeaderDragEnd}>
                    <SortableContext items={visible.map(c => c.key)} strategy={horizontalListSortingStrategy}>
                      <tr className="border-b border-gray-200 bg-gray-50 text-left">
                        <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-500" style={{ width: widthOf(TITLE_KEY) }}>
                          Item
                          <ResizeHandle
                            label="Item" width={widthOf(TITLE_KEY)}
                            onResize={width => setLiveWidth({ key: TITLE_KEY, width })}
                            onCommit={width => commitWidth(TITLE_KEY, width)}
                            onReset={() => resetWidth(TITLE_KEY)}
                          />
                        </th>
                        {visible.map(column => (
                          <SortableHeader
                            key={column.key}
                            column={column}
                            width={widthOf(column.key)}
                            onHide={() => hideColumn(column.key)}
                            onResize={width => setLiveWidth({ key: column.key, width })}
                            onCommitWidth={width => commitWidth(column.key, width)}
                            onResetWidth={() => resetWidth(column.key)}
                          />
                        ))}
                      </tr>
                    </SortableContext>
                  </DndContext>
                </thead>
                <tbody>
                  {liveItems.map(item => item.item_type === 'header' ? (
                    <tr key={item.pco_item_id} className="border-b border-gray-200 bg-gray-100">
                      <td className="sticky left-0 z-10 bg-gray-100 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-gray-600">
                        <span className="inline-flex items-center gap-1.5"><Type className="h-3 w-3" />{item.title}</span>
                      </td>
                      <td colSpan={visible.length} className="px-3 py-1.5 text-xs text-gray-500 tabular-nums">
                        {formatLength(sectionTotals.get(item.pco_item_id) ?? 0)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={item.pco_item_id}
                      aria-current={live.states[item.pco_item_id] === 'now' ? 'step' : undefined}
                      className={`border-b border-gray-100 align-top last:border-b-0 ${live.states[item.pco_item_id] === 'done' ? 'opacity-50' : ''} ${live.states[item.pco_item_id] === 'now' ? 'bg-gray-100' : ''}`}>
                      <td className={`sticky left-0 z-10 px-3 py-2 ${live.states[item.pco_item_id] === 'now' ? 'bg-gray-100 shadow-[inset_3px_0_0_var(--accent)]' : 'bg-white'}`}>
                        <div className="flex items-start gap-2">
                          <span className="pt-1"><ItemIcon type={item.item_type} /></span>
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold leading-snug text-gray-900">{item.title}</p>
                            {item.description && <p className="mt-0.5 text-xs leading-snug text-gray-500">{item.description}</p>}
                            {flag(item) && <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{flag(item)}</span>}
                            {nowLine(item)}
                          </div>
                          {jumpButton(item)}
                        </div>
                      </td>
                      {visible.map(column => (
                        <td key={column.key} className="overflow-hidden break-words px-3 py-2">{renderValue(item, column, false)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone: one card per item, showing the person's visible columns. */}
            <div className="space-y-2 md:hidden">
              {liveItems.map(item => item.item_type === 'header' ? (
                <div key={item.pco_item_id} className="flex items-center justify-between px-1 pt-3 text-xs font-bold uppercase tracking-wide text-gray-500">
                  <span>{item.title}</span>
                  <span className="tabular-nums">{formatLength(sectionTotals.get(item.pco_item_id) ?? 0)}</span>
                </div>
              ) : (
                <div key={item.pco_item_id}
                  aria-current={live.states[item.pco_item_id] === 'now' ? 'step' : undefined}
                  className={`rounded-xl border bg-white p-3 shadow-sm ${live.states[item.pco_item_id] === 'now' ? 'border-accent ring-1 ring-accent' : 'border-gray-200'} ${live.states[item.pco_item_id] === 'done' ? 'opacity-50' : ''}`}>
                  <div className="flex items-start gap-2">
                    <span className="w-16 flex-shrink-0 pt-0.5 text-xs tabular-nums text-gray-500">{formatTime(item.computed_starts_at)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug text-gray-900">{item.title}</p>
                      {item.description && <p className="mt-0.5 text-xs leading-snug text-gray-500">{item.description}</p>}
                      {flag(item) && <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{flag(item)}</span>}
                      {nowLine(item)}
                    </div>
                    {jumpButton(item)}
                    {item.key_name && !hidden.has('pco:key') && <span className="text-xs font-semibold text-gray-900">{item.key_name}</span>}
                    {item.bpm && !hidden.has('pco:bpm') && <span className="whitespace-nowrap text-xs tabular-nums text-gray-500">{formatBpm(item.bpm)} BPM</span>}
                    <span className="text-xs tabular-nums text-gray-500">{formatLength(item.length_seconds)}</span>
                  </div>
                  {visible.filter(column => column.kind !== 'pco').map(column => {
                    const content = renderValue(item, column, true)
                    if (!content) return null
                    return (
                      <div key={column.key} className="mt-2">
                        <p className="mb-0.5 text-xs font-semibold text-gray-500">{column.label}</p>
                        <div className="text-sm">{content}</div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </>
        )}

        {removedItems.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-white p-4">
            <p className="text-sm font-semibold text-gray-900">Removed from Planning Center since you last looked</p>
            <ul className="mt-1 space-y-0.5">
              {removedItems.map(item => (
                <li key={item.pco_item_id} className="text-sm text-gray-600 line-through">{item.title}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-gray-500">Notes on these are kept and come back if the item is added back to the plan.</p>
          </div>
        )}
      </div>
    </div>
  )
}
