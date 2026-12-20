import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { useSunday } from '../context/SundayContext'
import { useAuth } from '../context/authState'
import { ApiError, fetchPcoPlanTimes, type PcoPlanTimeResult } from '../lib/adminApi'
import { initiatePCOLogin } from '../lib/pcoAuth'
import { getChurchDateString } from '../lib/churchTime'
import { Card } from '../components/ui/Card'

// Event Schedule tab: the PCO plan times for the event (call time, rehearsal,
// services), with a standard Sunday schedule when PCO has none. Moved here
// from Event Overview, which is now only the Run of Service.

interface ScheduleItem {
  id: string
  time: string
  label: string
  minuteOfDay: number | null
}

const FALLBACK_SCHEDULE: ScheduleItem[] = [
  { id: 'meeting',    time: '7:00 AM',  label: 'Production Meeting', minuteOfDay: 7 * 60 },
  { id: 'rehearsal1', time: '7:45 AM',  label: 'Rehearsal Begins',   minuteOfDay: 7 * 60 + 45 },
  { id: 'proj',       time: '8:15 AM',  label: 'Projectors On',      minuteOfDay: 8 * 60 + 15 },
  { id: 'encoders1',  time: '8:40 AM',  label: 'Encoders Start',     minuteOfDay: 8 * 60 + 40 },
  { id: 'service1',   time: '9:00 AM',  label: '1st Service',        minuteOfDay: 9 * 60 },
  { id: 'flip',       time: '10:00 AM', label: 'Flip Stage',         minuteOfDay: 10 * 60 },
  { id: 'rehearsal2', time: '10:20 AM', label: 'Rehearsal Begins',   minuteOfDay: 10 * 60 + 20 },
  { id: 'encoders2',  time: '10:40 AM', label: 'Encoders Start',     minuteOfDay: 10 * 60 + 40 },
  { id: 'service2',   time: '11:00 AM', label: '2nd Service',        minuteOfDay: 11 * 60 },
  { id: 'release',    time: '12:00 PM', label: 'Release',            minuteOfDay: 12 * 60 },
]

function getMinuteOfDay(date: Date, timezone: string): number | null {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour:     '2-digit',
    minute:   '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  const hour = Number(parts.find(part => part.type === 'hour')?.value)
  const min  = Number(parts.find(part => part.type === 'minute')?.value)
  if (Number.isNaN(hour) || Number.isNaN(min)) return null
  return hour * 60 + min
}

function formatScheduleTime(iso: string, timezone: string) {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour:     'numeric',
    minute:   '2-digit',
    timeZone: timezone,
  })
}

function formatScheduleLabel(planTime: PcoPlanTimeResult) {
  const name = planTime.name?.trim()
  if (name) return name
  if (!planTime.time_type) return 'Schedule Item'
  return planTime.time_type
    .replace(/_/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase())
}

function planTimeToScheduleItem(planTime: PcoPlanTimeResult, timezone: string): ScheduleItem {
  const startsAt = new Date(planTime.starts_at)
  return {
    id:          `pco-${planTime.id}`,
    time:        formatScheduleTime(planTime.starts_at, timezone),
    label:       formatScheduleLabel(planTime),
    minuteOfDay: getMinuteOfDay(startsAt, timezone),
  }
}

type ScheduleStatus = 'done' | 'active' | 'upcoming'

// One NOW at a time: the latest item that has started (5 min early counts),
// everything before it done. The last item stays NOW for 30 minutes.
function getScheduleStatuses(items: ScheduleItem[], eventDate: string, timezone: string): ScheduleStatus[] {
  if (eventDate) {
    const today = getChurchDateString(new Date(), timezone)
    if (eventDate < today) return items.map(() => 'done')
    if (eventDate > today) return items.map(() => 'upcoming')
  }
  const now = getMinuteOfDay(new Date(), timezone)
  if (now == null) return items.map(() => 'upcoming')
  let current = -1
  items.forEach((item, i) => {
    if (item.minuteOfDay != null && now >= item.minuteOfDay - 5) current = i
  })
  return items.map((item, i) => {
    if (current < 0 || i > current) return 'upcoming'
    if (i < current) return 'done'
    const isLast = i === items.length - 1
    return isLast && item.minuteOfDay != null && now > item.minuteOfDay + 30 ? 'done' : 'active'
  })
}

export function Schedule() {
  const { activeEventId, eventName, serviceTypeName, sessionDate, timezone } = useSunday()
  const { sessionToken } = useAuth()
  // One result per event + timezone, so switching events never shows the
  // previous event's times; loading is "no result for this key yet".
  const key = sessionToken && activeEventId ? `${activeEventId}|${timezone}` : null
  const [result, setResult] = useState<{ key: string; items: ScheduleItem[]; authError: string | null } | null>(null)
  const current = result && result.key === key ? result : null
  const pcoSchedule = current?.items ?? []
  const pcoAuthError = current?.authError ?? null
  const loading = key !== null && current === null
  // Re-render each minute so the NOW marker moves without a reload.
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick(t => t + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!sessionToken || !activeEventId || !key) return
    const resultKey = key

    fetchPcoPlanTimes(sessionToken, activeEventId)
      .then(planTimes => {
        if (!cancelled) setResult({ key: resultKey, items: planTimes.map(pt => planTimeToScheduleItem(pt, timezone)), authError: null })
      })
      .catch(err => {
        if (cancelled) return
        if (err instanceof ApiError && err.code === 'reauth_required') {
          setResult({ key: resultKey, items: [], authError: err.message || 'Planning Center authorization expired. Sign in again with Planning Center.' })
        } else {
          console.warn('PCO schedule fetch failed (using fallback schedule):', err)
          setResult({ key: resultKey, items: [], authError: null })
        }
      })

    return () => { cancelled = true }
  }, [activeEventId, sessionToken, timezone, key])

  const scheduleItems = pcoAuthError ? [] : pcoSchedule.length > 0 ? pcoSchedule : FALLBACK_SCHEDULE
  const isPcoSchedule = pcoSchedule.length > 0
  const statuses = getScheduleStatuses(scheduleItems, sessionDate, timezone)

  return (
    <div className="fade-in">
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-gray-200 bg-white px-5 py-4">
        <Clock className="h-5 w-5 text-gray-400" />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            Schedule
            {isPcoSchedule && (
              <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-100 px-1.5 py-0.5 rounded-full font-bold">PCO</span>
            )}
          </h2>
          <p className="truncate text-xs text-gray-500">
            {eventName ?? serviceTypeName}
            {!isPcoSchedule && !pcoAuthError && !loading && ' · Standard Sunday times (no plan times in Planning Center)'}
          </p>
        </div>
      </div>

      <div className="p-3 md:p-5">
        <Card className="overflow-hidden max-w-2xl">
          {pcoAuthError ? (
            <div className="px-4 py-5">
              <p className="text-sm font-semibold text-gray-800">Planning Center unavailable</p>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">{pcoAuthError}</p>
              <button
                type="button"
                onClick={() => initiatePCOLogin()}
                className="mt-3 px-3 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover"
              >
                Sign in again with Planning Center
              </button>
            </div>
          ) : scheduleItems.map((item, i) => {
            const st = statuses[i]
            return (
              <div key={item.id} className={`flex items-center gap-3 px-4 py-3 ${i < scheduleItems.length - 1 ? 'border-b border-gray-100' : ''} ${st === 'active' ? 'bg-gray-50' : ''}`}>
                <div className={`w-2 h-2 rounded-full flex-shrink-0 ${st === 'done' ? 'bg-emerald-400' : st === 'active' ? 'bg-accent pulse' : 'bg-gray-200'}`} />
                <span className={`text-sm w-[76px] flex-shrink-0 font-mono tabular-nums ${st === 'done' ? 'text-gray-300' : st === 'active' ? 'text-gray-900 font-semibold' : 'text-gray-500'}`}>{item.time}</span>
                <span className={`text-sm flex-1 font-medium ${st === 'done' ? 'line-through text-gray-300' : st === 'active' ? 'text-gray-900' : 'text-gray-700'}`}>{item.label}</span>
                {st === 'active' && <span className="text-xs bg-gray-200 text-gray-900 border border-gray-300 px-1.5 py-0.5 rounded-full font-bold">NOW</span>}
              </div>
            )
          })}
        </Card>
      </div>
    </div>
  )
}
