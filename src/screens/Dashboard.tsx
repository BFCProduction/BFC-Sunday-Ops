import { useEffect, useState } from 'react'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useSunday } from '../context/SundayContext'
import { RunOfShow } from './RunOfShow'

type Screen = 'dashboard' | 'checklist' | 'issues' | 'data' | 'rundown' | 'schedule'

interface DashboardProps {
  setScreen: (s: Screen) => void
}

// The event's first tab: the Run of Service rundown (RunOfShow.tsx), plus a
// banner when High or Critical issues are open. The schedule has its own tab
// (Schedule.tsx) and department readiness lives on the Checklist.
export function Dashboard({ setScreen }: DashboardProps) {
  const { activeEventId } = useSunday()
  // Keyed by event so a count from the previous event never shows on this one.
  const [highIssues, setHighIssues] = useState<{ eventId: string; count: number } | null>(null)
  const highIssueCount = highIssues && highIssues.eventId === activeEventId ? highIssues.count : 0

  useEffect(() => {
    let cancelled = false
    if (!activeEventId) return
    const eventId = activeEventId
    supabase
      .from('issues')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .is('resolved_at', null)
      .in('severity', ['High', 'Critical'])
      .then(({ count, error }) => {
        if (!cancelled && !error) setHighIssues({ eventId, count: count ?? 0 })
      })
    return () => { cancelled = true }
  }, [activeEventId])

  return (
    <div className="fade-in">
      {highIssueCount > 0 && (
        <div className="px-3 pt-3 md:px-5">
          <button onClick={() => setScreen('issues')}
            className="w-full bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3 hover:bg-red-100 transition-colors">
            <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0" />
            <p className="flex-1 text-left text-red-700 font-semibold text-sm">
              {highIssueCount} high-priority issue{highIssueCount > 1 ? 's' : ''} open
            </p>
            <ChevronRight className="w-4 h-4 text-red-400" />
          </button>
        </div>
      )}
      <RunOfShow />
    </div>
  )
}
