import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowDown, ArrowUp, Columns3, Eye, EyeOff, Film, Layers, ListOrdered, Lock, Music, RefreshCw, Type,
} from 'lucide-react'
import { useSunday } from '../context/SundayContext'
import { useAuth } from '../context/authState'
import { initiatePCOLogin } from '../lib/pcoAuth'
import { formatCountdown, getRosLiveState } from '../lib/rosNow'
import {
  formatLength, loadRosCells, loadRunOfShow, orderedViewColumns, changeSince, saveRosCell, saveRosPrefs,
  type RosCell, type RosItem, type RosLoadResult, type RosPrefs, type ViewColumn,
} from '../lib/runOfShow'

// Rundown-style Run of Service. Shown on Event Overview (embedded) and on its
// own page (#/run-of-show/<id>). Planning Center owns the items and their order;
// each role column (A1, Video, Lighting...) can be typed in by the people
// scheduled in that role on the PCO plan, and by admins. Everyone can reorder
// and hide columns for themselves.

const POLL_MS = 20_000            // other people's notes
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
  onSave:   (value: string) => Promise<void>
}

function CellEditor({ value, label, onSave }: CellEditorProps) {
  // draft: what's being typed (null when not focused). pending: a value just
  // sent, shown until the save comes back. Otherwise show the saved value, so
  // other people's edits appear while this cell isn't in use.
  const [draft, setDraft] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle')
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const cancelled = useRef(false)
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
      await onSave(next)
      setStatus('idle')
      setPending(null)
    } catch {
      setStatus('error')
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
        onFocus={() => { cancelled.current = false; setDraft(shown) }}
        onBlur={() => {
          const next = draft
          setDraft(null)
          if (next !== null && !cancelled.current) void commit(next)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur()
          if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur() }
        }}
        className={`w-full resize-none overflow-hidden rounded-md border bg-white px-2 py-1.5 text-sm leading-snug text-gray-900 placeholder:text-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-900 ${
          status === 'error' ? 'border-red-400' : 'border-gray-200'
        }`}
      />
      {status === 'saving' && <span className="absolute right-2 top-1.5 text-xs text-gray-400">Saving…</span>}
      {status === 'error' && <p className="mt-0.5 text-xs text-red-600">Didn't save. Tap in and try again.</p>}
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

// ── Screen ───────────────────────────────────────────────────────────────────

export function RunOfShow({ embedded = false }: { embedded?: boolean } = {}) {
  const { activeEventId, eventName, sessionDate, timezone } = useSunday()
  const { sessionToken } = useAuth()
  const [data, setData] = useState<RosLoadResult | null>(null)
  const [cells, setCells] = useState<Map<string, RosCell>>(new Map())
  const [prefs, setPrefs] = useState<RosPrefs>({ column_order: [], hidden: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  // When this person last looked before this visit; fixed for the visit so
  // flags don't vanish on the background re-checks.
  const [since, setSince] = useState<string | null>(null)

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
      if (!quiet) { setPrefs(result.prefs); setSince(prev => prev ?? result.last_seen_at) }
      applyCells(result.cells)
      setCheckedAt(new Date())
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Could not load the Run of Service.')
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [sessionToken, activeEventId, applyCells])

  useEffect(() => { setData(null); setSince(null); void load() }, [load])

  // Re-check Planning Center every 2 minutes while the page is open, and
  // whenever someone comes back to it, so a moved item shows up quickly.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load(true) }, PCO_RECHECK_MS)
    const onVisible = () => { if (!document.hidden) void load(true) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [load])

  // Pick up other people's notes every 20 seconds and when the page comes back.
  useEffect(() => {
    if (!sessionToken || !activeEventId) return
    const token = sessionToken
    const eventId = activeEventId
    async function poll() {
      if (document.hidden) return
      try {
        const list = await loadRosCells(token, eventId)
        applyCells(list)
      } catch { /* next poll will retry */ }
    }
    const id = setInterval(poll, POLL_MS)
    return () => clearInterval(id)
  }, [sessionToken, activeEventId, applyCells])

  const viewColumns = useMemo(
    () => data ? orderedViewColumns(data.items, data.columns, prefs) : [],
    [data, prefs],
  )
  const hidden = useMemo(() => new Set(prefs.hidden), [prefs.hidden])
  const visible = viewColumns.filter(column => !hidden.has(column.key))

  function updatePrefs(order: string[], nextHidden: string[]) {
    const next = { column_order: order, hidden: nextHidden }
    setPrefs(next)
    if (sessionToken) void saveRosPrefs(sessionToken, next).catch(() => { /* view still works locally */ })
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

  // Live position from the clock (estimated from PCO planned times): re-checked
  // every second during the show window, every 30 seconds otherwise.
  const [now, setNow] = useState(() => new Date())
  const live = useMemo(() => getRosLiveState(liveItems.map(item => ({
    id: item.pco_item_id, item_type: item.item_type, length: item.length_seconds, computed_starts_at: item.computed_starts_at,
  })), now), [liveItems, now])
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), live.live ? 1000 : 30_000)
    return () => clearInterval(id)
  }, [live.live])
  const totalSeconds = liveItems.reduce((sum, item) => sum + (item.item_type === 'header' ? 0 : item.length_seconds ?? 0), 0)

  function nowLine(item: RosItem) {
    if (live.states[item.pco_item_id] !== 'now') return null
    const pct = live.length > 0 ? Math.min(100, Math.max(0, ((live.length - live.remaining) / live.length) * 100)) : 0
    return (
      <div className="mt-1.5 flex items-center gap-3">
        {live.length > 0 ? (
          <>
            <span className="text-xl font-bold leading-none tabular-nums text-gray-900">{formatCountdown(live.remaining)}</span>
            <div className="h-1.5 max-w-[8rem] flex-1 overflow-hidden rounded-full bg-gray-200">
              <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : (
          <span className="text-xs text-gray-500">Now · next in <span className="font-bold tabular-nums text-gray-900">{formatCountdown(live.remaining)}</span></span>
        )}
      </div>
    )
  }

  function renderValue(item: RosItem, column: ViewColumn, compact: boolean) {
    if (column.key === 'pco:start')  return <span className="whitespace-nowrap tabular-nums text-gray-500">{formatTime(item.computed_starts_at)}</span>
    if (column.key === 'pco:length') return <span className="tabular-nums text-gray-500">{formatLength(item.length_seconds)}</span>
    if (column.key === 'pco:key')    return item.key_name ? <span className="font-semibold text-gray-900">{item.key_name}</span> : null
    if (column.kind === 'note') {
      const note = item.pco_notes?.[column.category ?? '']
      return note ? <span className="whitespace-pre-wrap text-gray-700">{note}</span> : null
    }
    const roleColumn = column.column!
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
            <ColumnPicker columns={viewColumns} hidden={hidden} onChange={updatePrefs} onClose={() => setShowPicker(false)} />
          )}
        </div>
      )}
    </div>
  )

  if (!sessionToken) {
    return <div className={embedded ? '' : 'fade-in'}>{header}<p className="p-5 text-sm text-gray-500">Sign in to see the Run of Service.</p></div>
  }

  return (
    <div className={embedded ? 'space-y-3' : 'fade-in'}>
      {header}
      <div className={embedded ? 'space-y-3' : 'space-y-3 p-3 md:p-5'}>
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
            {/* Computer: wide grid, title column stays put while the rest scroll sideways. */}
            <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50 text-left">
                    <th className="sticky left-0 z-10 min-w-[16rem] bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-500">Item</th>
                    {visible.map(column => (
                      <th key={column.key} className={`px-3 py-2 text-xs font-semibold text-gray-500 ${column.kind === 'pco' ? 'w-20 whitespace-nowrap' : 'min-w-[12rem]'}`}>
                        <span className="inline-flex items-center gap-1">
                          {column.label}
                          {column.kind === 'role' && !column.column?.can_edit && <Lock className="h-3 w-3 text-gray-300" aria-label="View only" />}
                        </span>
                      </th>
                    ))}
                  </tr>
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
                          <div className="min-w-0">
                            <p className="font-semibold leading-snug text-gray-900">{item.title}</p>
                            {item.description && <p className="mt-0.5 text-xs leading-snug text-gray-500">{item.description}</p>}
                            {flag(item) && <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{flag(item)}</span>}
                            {nowLine(item)}
                          </div>
                        </div>
                      </td>
                      {visible.map(column => (
                        <td key={column.key} className="px-3 py-2">{renderValue(item, column, false)}</td>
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
                    {item.key_name && !hidden.has('pco:key') && <span className="text-xs font-semibold text-gray-900">{item.key_name}</span>}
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

        {live.live && <p className="px-1 text-xs text-gray-400">Live position estimated from planned times.</p>}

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
