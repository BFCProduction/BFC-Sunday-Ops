import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus } from 'lucide-react'
import { Card } from '../ui/Card'
import { useAuth } from '../../context/authState'
import { archiveRosColumn, listRosColumns, saveRosColumn, type RosAdminColumn } from '../../lib/runOfShow'

// Admin setup for Run of Service role columns: the column name and which PCO
// team positions may type in it. Admins can always edit every column.

function parsePositions(text: string) {
  return text.split(/[\n,]/).map(p => p.trim()).filter(Boolean)
}

function ColumnRow({ column, known, categories, first, last, onSaved, onMove }: {
  column: RosAdminColumn
  known: string[]
  categories: string[]
  first: boolean
  last: boolean
  onSaved: (column: RosAdminColumn) => void
  onMove: (delta: number) => void
}) {
  const [name, setName] = useState(column.name)
  const [positions, setPositions] = useState(column.pco_positions.join('\n'))
  const [category, setCategory] = useState(column.pco_note_category ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { sessionToken } = useAuth()
  const dirty = name.trim() !== column.name
    || parsePositions(positions).join('\n') !== column.pco_positions.join('\n')
    || category.trim() !== (column.pco_note_category ?? '')
  const archived = Boolean(column.archived_at)
  const unused = known.filter(position => !parsePositions(positions).includes(position))

  async function run(task: () => Promise<RosAdminColumn>) {
    setBusy(true)
    setError(null)
    try {
      onSaved(await task())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`rounded-xl border border-gray-200 p-3 ${archived ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-2">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="Column name"
          className="flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm font-semibold text-gray-900" />
        <button type="button" onClick={() => onMove(-1)} disabled={first || busy} aria-label={`Move ${column.name} left`}
          className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
        <button type="button" onClick={() => onMove(1)} disabled={last || busy} aria-label={`Move ${column.name} right`}
          className="rounded p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
      </div>
      <label className="mt-2 block text-xs font-semibold text-gray-500">PCO positions that can edit (one per line)</label>
      <textarea value={positions} onChange={e => setPositions(e.target.value)} rows={Math.max(2, parsePositions(positions).length)}
        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 font-mono text-xs text-gray-900" />
      {unused.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {unused.slice(0, 20).map(position => (
            <button key={position} type="button" onClick={() => setPositions(p => `${p.trim()}\n${position}`.trim())}
              className="rounded-full border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50">+ {position}</button>
          ))}
        </div>
      )}
      <label className="mt-3 block text-xs font-semibold text-gray-500">Linked Planning Center note category (optional)</label>
      <input value={category} onChange={e => setCategory(e.target.value)} maxLength={80} list={`ros-note-categories-${column.id}`}
        placeholder="e.g. Graphics" aria-label="Linked PCO note category"
        className="mt-1 w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm text-gray-900" />
      <datalist id={`ros-note-categories-${column.id}`}>
        {categories.map(name => <option key={name} value={name} />)}
      </datalist>
      <p className="mt-1 text-xs text-gray-500">
        Leave blank to link automatically when Planning Center has a note category with the same name as this column
        (e.g. Graphics). A linked column shows that PCO note on each item, and edits save to Planning Center with the
        editor's own PCO login (they need edit access to the plan in PCO). Changes made in PCO show up within 2 minutes.
      </p>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <div className="mt-2 flex items-center gap-2">
        <button type="button" disabled={!dirty || busy || !sessionToken}
          onClick={() => run(() => saveRosColumn(sessionToken!, {
            id: column.id, name: name.trim(), pco_positions: parsePositions(positions), pco_note_category: category.trim() || null,
          }))}
          className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button>
        <button type="button" disabled={busy || !sessionToken}
          onClick={() => run(() => archiveRosColumn(sessionToken!, column.id, !archived))}
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">
          {archived ? 'Bring back' : 'Hide column for everyone'}
        </button>
        {busy && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
      </div>
    </div>
  )
}

export function RosColumnsConfig() {
  const { sessionToken } = useAuth()
  const [columns, setColumns] = useState<RosAdminColumn[]>([])
  const [known, setKnown] = useState<string[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newName, setNewName] = useState('')

  const load = useCallback(async () => {
    if (!sessionToken) return
    try {
      const result = await listRosColumns(sessionToken)
      setColumns(result.columns)
      setKnown(result.known_positions)
      setCategories(result.known_note_categories ?? [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load columns')
    } finally {
      setLoading(false)
    }
  }, [sessionToken])

  useEffect(() => { void load() }, [load])

  function replace(column: RosAdminColumn) {
    setColumns(prev => {
      const next = prev.some(c => c.id === column.id) ? prev.map(c => c.id === column.id ? column : c) : [...prev, column]
      return next.sort((a, b) => a.sort_order - b.sort_order)
    })
  }

  async function move(index: number, delta: number) {
    if (!sessionToken) return
    const target = index + delta
    if (target < 0 || target >= columns.length) return
    const next = [...columns]
    ;[next[index], next[target]] = [next[target], next[index]]
    setColumns(next.map((c, i) => ({ ...c, sort_order: i })))
    try {
      await Promise.all([next[index], next[target]].map(c =>
        saveRosColumn(sessionToken, { id: c.id, name: c.name, pco_positions: c.pco_positions, sort_order: next.indexOf(c) })))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reorder')
      void load()
    }
  }

  async function add() {
    if (!sessionToken || !newName.trim()) return
    try {
      replace(await saveRosColumn(sessionToken, { name: newName.trim(), pco_positions: [] }))
      setNewName('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add column')
    }
  }

  return (
    <Card className="p-5">
      <p className="mb-1 text-sm font-semibold text-gray-900">Run of Service role columns</p>
      <p className="mb-4 text-xs leading-relaxed text-gray-500">
        Everyone sees every column. People scheduled on the event's Planning Center plan in one of a column's
        positions can type in it; admins can edit any column. This order is the default; each person can
        reorder and hide columns for themselves.
      </p>
      {error && <p className="mb-3 text-xs text-red-600">{error}</p>}
      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>
      ) : (
        <div className="space-y-2">
          {columns.map((column, index) => (
            <ColumnRow key={column.id} column={column} known={known} categories={categories} first={index === 0} last={index === columns.length - 1}
              onSaved={replace} onMove={delta => void move(index, delta)} />
          ))}
          <div className="flex items-center gap-2 pt-2">
            <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={40} placeholder="New column name"
              onKeyDown={e => { if (e.key === 'Enter') void add() }}
              className="flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm text-gray-900" />
            <button type="button" onClick={() => void add()} disabled={!newName.trim()}
              className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-40">
              <Plus className="h-4 w-4" />Add
            </button>
          </div>
        </div>
      )}
    </Card>
  )
}
