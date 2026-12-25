import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import { useSunday } from '../../context/SundayContext'
import { Card } from '../../components/ui/Card'
import {
  combinedAttendance,
  formatHistoryInt,
  useRecentServiceHistory,
} from './historyData'
import { ServiceHistoryTable } from './history'
import { SaveBar } from './SaveBar'
import { useAutosave } from '../../lib/useAutosave'
import { saveServiceRecord } from '../../lib/serviceRecords'

export function Attendance() {
  const {
    activeEventId, serviceTypeName, serviceTypeColor,
    serviceTypeSlug, sessionDate, timezone,
  } = useSunday()

  const [count,  setCount]  = useState('')
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const {
    rows: historyRows,
    loading: historyLoading,
    error: historyError,
  } = useRecentServiceHistory(serviceTypeSlug, sessionDate)

  // ── Load ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!activeEventId) return
    let cancelled = false

    async function load() {
      const { data } = await supabase
        .from('service_records')
        .select('in_person_attendance')
        .eq('event_id', activeEventId)
        .maybeSingle()

      if (!cancelled) {
        setCount(data?.in_person_attendance?.toString() ?? '')
        setLoadedFor(activeEventId)
      }
    }

    load()
    return () => { cancelled = true }
  }, [activeEventId])

  // ── Save (automatic, plus the Submit button) ──────────────────────────────
  const autosave = useAutosave({
    recordKey: loadedFor,
    ready: loadedFor !== null && loadedFor === activeEventId,
    value: { eventId: loadedFor, count },
    save: async snapshot => {
      if (!snapshot.eventId) throw new Error('No active event is selected.')
      const parsed = snapshot.count ? parseInt(snapshot.count, 10) : null
      const attendanceCount = parsed !== null && Number.isFinite(parsed) ? parsed : null
      await saveServiceRecord(snapshot.eventId, { in_person_attendance: attendanceCount })
    },
  })

  return (
    <div className="space-y-4 fade-in">
      <Card className="p-4 space-y-3">
        <p className="text-gray-900 text-sm font-semibold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: serviceTypeColor }} />
          {serviceTypeName}
        </p>
        <div>
          <label className="block text-gray-500 text-xs font-medium mb-1.5">Attendance Count</label>
          <input
            type="number"
            inputMode="numeric"
            placeholder="e.g. 312"
            value={count}
            onChange={e => setCount(e.target.value)}
            onBlur={() => { void autosave.flush() }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-gray-900 text-sm placeholder-gray-400 focus:outline-none focus:border-accent"
          />
        </div>
      </Card>

      <SaveBar
        status={autosave.status}
        savedAt={autosave.savedAt}
        error={autosave.error}
        timezone={timezone}
        label="Submit Attendance"
        onSave={() => { void autosave.saveNow() }}
      />

      <ServiceHistoryTable
        title="Past 10 Sundays"
        subtitle={`${serviceTypeName} attendance`}
        color={serviceTypeColor}
        rows={historyRows}
        loading={historyLoading}
        error={historyError}
        columns={[
          {
            key: 'in-person',
            label: 'In-Person',
            align: 'right',
            mono: true,
            render: row => formatHistoryInt(row.in_person_attendance),
          },
          {
            key: 'combined',
            label: 'Combined',
            align: 'right',
            mono: true,
            render: row => formatHistoryInt(combinedAttendance(row)),
          },
        ]}
      />
    </div>
  )
}
