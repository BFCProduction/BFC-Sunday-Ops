import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Music, Type, Film, Layers } from 'lucide-react'
import { ensureEventChecklistSeeded, supabase } from '../lib/supabase'
import { CHECKLIST_ROLE_OPTIONS, ROLE_COLORS } from '../data/checklist'
import { useSunday } from '../context/SundayContext'
import { useAuth } from '../context/authState'
import { ApiError, fetchPcoPlanTimes, fetchPcoPlanItems, type PcoPlanTimeResult, type PcoPlanItemResult } from '../lib/adminApi'
import { initiatePCOLogin } from '../lib/pcoAuth'
import { getChurchDateString } from '../lib/churchTime'
import { Card } from '../components/ui/Card'
import { formatCountdown, getRosLiveState } from '../lib/rosNow'
import type { EventChecklistItem, Issue } from '../types'

type Screen = 'dashboard' | 'checklist' | 'issues' | 'data' | 'rundown'

interface DashboardProps {
  setScreen: (s: Screen) => void
}

interface ScheduleItem {
  id: string
  time: string
  label: string
  minuteOfDay: number | null
}

const SCHEDULE_OPEN_KEY = 'sundayops.overview.scheduleOpen'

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

function getScheduleStatus(
  minuteOfDay: number | null,
  eventDate: string,
  timezone: string,
): 'done' | 'active' | 'upcoming' {
  if (minuteOfDay == null) return 'upcoming'

  if (eventDate) {
    const today = getChurchDateString(new Date(), timezone)
    if (eventDate < today) return 'done'
    if (eventDate > today) return 'upcoming'
  }

  const totalMin = getMinuteOfDay(new Date(), timezone)
  if (totalMin == null) return 'upcoming'
  if (totalMin > minuteOfDay + 30) return 'done'
  if (totalMin >= minuteOfDay - 5) return 'active'
  return 'upcoming'
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${m}m`
}

function RosItemIcon({ type }: { type: string }) {
  if (type === 'song')   return <Music   className="w-3 h-3 flex-shrink-0 text-purple-400" />
  if (type === 'media')  return <Film    className="w-3 h-3 flex-shrink-0 text-gray-500" />
  if (type === 'header') return <Type    className="w-3 h-3 flex-shrink-0 text-gray-300" />
  return                        <Layers  className="w-3 h-3 flex-shrink-0 text-gray-400" />
}

function RunOfShow({ items, totalLabel, timezone, onOpen }: { items: PcoPlanItemResult[]; totalLabel: string | null; timezone: string; onOpen: () => void }) {
  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', timeZone: timezone,
    })
  }

  // Determine if any item has a computed time so we know whether to reserve the time column
  const hasTimes = items.some(i => i.computed_starts_at)

  // Live position from the clock: re-checked every second during the show
  // window, every 30 seconds otherwise.
  const [now, setNow] = useState(() => new Date())
  const live = getRosLiveState(items, now)
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), live.live ? 1000 : 30_000)
    return () => clearInterval(id)
  }, [live.live])

  // Bring the live item into view when it changes (not on every tick).
  const nowRowRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (live.nowId) nowRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [live.nowId])

  return (
    <Card className="overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between gap-3 flex-shrink-0">
        <p className="text-gray-900 text-sm font-semibold flex items-center gap-2">
          Run of Show
          {live.live && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600 pulse" />Live
            </span>
          )}
        </p>
        <div className="flex items-center gap-2">
          {totalLabel && <span className="text-xs text-gray-400 font-medium">{totalLabel}</span>}
          <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-100 px-1.5 py-0.5 rounded-full font-bold">PCO</span>
          <button type="button" onClick={onOpen}
            className="text-xs font-semibold text-gray-900 border border-gray-200 rounded-lg px-2 py-1 hover:bg-gray-50 flex items-center gap-1">
            Rundown<ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>
      <div>
        {items.map((item, i) => {
          const isHeader = item.item_type === 'header'
          if (isHeader) {
            return (
              <div key={item.id} className={`px-4 py-1.5 bg-gray-50 ${i > 0 ? 'border-t border-gray-100' : ''}`}>
                <span className="text-xs font-semibold text-gray-500">{item.title}</span>
              </div>
            )
          }
          const state = live.states[item.id]
          const isNow = state === 'now'
          const isDone = state === 'done'
          const isNext = state === 'next'
          const elapsedPct = isNow && live.length > 0
            ? Math.min(100, Math.max(0, ((live.length - live.remaining) / live.length) * 100))
            : 0
          return (
            <div
              key={item.id}
              ref={isNow ? nowRowRef : undefined}
              aria-current={isNow ? 'step' : undefined}
              className={`relative px-4 py-2.5 ${i < items.length - 1 ? 'border-b border-gray-100' : ''} ${isNow ? 'bg-gray-100' : ''} ${isDone ? 'opacity-50' : ''}`}
            >
              {isNow && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-accent" aria-hidden />}
              <div className="flex items-start gap-2.5">
                {/* Time */}
                {hasTimes && (
                  <span className={`text-xs w-[4.25rem] whitespace-nowrap flex-shrink-0 pt-0.5 tabular-nums ${isNow || isNext ? 'text-gray-900 font-bold' : 'text-gray-500'}`}>
                    {item.computed_starts_at ? formatTime(item.computed_starts_at) : ''}
                  </span>
                )}
                {/* Icon */}
                <div className="pt-1 flex-shrink-0">
                  <RosItemIcon type={item.item_type} />
                </div>
                {/* Title + description */}
                <div className="flex-1 min-w-0">
                  <span className={`text-sm font-semibold leading-snug ${isDone ? 'line-through text-gray-500' : 'text-gray-900'}`}>{item.title}</span>
                  {item.description && (
                    <p className="text-xs text-gray-500 leading-snug mt-0.5 truncate">{item.description}</p>
                  )}
                </div>
                {/* Key badge */}
                {item.key_name && (
                  <span className="text-xs bg-purple-50 text-purple-600 border border-purple-100 px-1 py-0.5 rounded font-bold flex-shrink-0 mt-0.5">{item.key_name}</span>
                )}
                {/* Duration */}
                {item.length != null && item.length > 0 && (
                  <span className="text-xs text-gray-400 tabular-nums flex-shrink-0 mt-0.5">{formatDuration(item.length)}</span>
                )}
              </div>
              {isNow && (
                <div className={`mt-1.5 flex items-center gap-3 ${hasTimes ? 'md:pl-[6.25rem]' : ''}`}>
                  {live.length > 0 ? (
                    <>
                      <span className="text-gray-900 text-2xl font-bold tabular-nums leading-none">{formatCountdown(live.remaining)}</span>
                      <div className="flex-1 max-w-xs h-1.5 rounded-full bg-gray-200 overflow-hidden">
                        <div className="h-full bg-accent" style={{ width: `${elapsedPct}%` }} />
                      </div>
                      <span className="text-xs text-gray-500 whitespace-nowrap">left of {formatCountdown(live.length)}</span>
                    </>
                  ) : (
                    <span className="text-xs text-gray-500">Now · next item in <span className="font-bold text-gray-900 tabular-nums">{formatCountdown(live.remaining)}</span></span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {live.live && (
        <p className="px-4 py-2 border-t border-gray-100 text-xs text-gray-400">Live position estimated from planned times.</p>
      )}
    </Card>
  )
}

export function Dashboard({ setScreen }: DashboardProps) {
  const {
    activeEventId, serviceTypeSlug, serviceTypeName,
    eventName, sessionDate, timezone,
  } = useSunday()
  const { sessionToken } = useAuth()

  const [items, setItems] = useState<EventChecklistItem[]>([])
  // Phones only: the Event Schedule card can collapse so the Run of Show sits
  // near the top. Starts collapsed; the choice is remembered on the device.
  const [scheduleOpen, setScheduleOpen] = useState(() => {
    try { return localStorage.getItem(SCHEDULE_OPEN_KEY) === '1' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(SCHEDULE_OPEN_KEY, scheduleOpen ? '1' : '0') } catch { /* storage unavailable */ }
  }, [scheduleOpen])
  const [completedIds, setCompletedIds] = useState<string[]>([])
  const [issues, setIssues] = useState<Issue[]>([])
  const [pcoSchedule, setPcoSchedule] = useState<ScheduleItem[]>([])
  const [rosItems, setRosItems] = useState<PcoPlanItemResult[]>([])
  const [pcoAuthError, setPcoAuthError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)

    async function load() {
      try {
        if (!activeEventId) {
          setItems([])
          setCompletedIds([])
          setIssues([])
          return
        }

        const issuePromise = activeEventId
          ? supabase
            .from('issues')
            .select('*')
            .eq('event_id', activeEventId)
            .order('created_at', { ascending: false })
            .then(result => {
              if (result.error) throw result.error
              return result.data || []
            })
          : Promise.resolve([])

        if (activeEventId && serviceTypeSlug.startsWith('sunday')) {
          await ensureEventChecklistSeeded(activeEventId, serviceTypeSlug)
        }

        const [itemRes, completionRes, issueRows] = await Promise.all([
          supabase
            .from('event_checklist_items')
            .select('*')
            .eq('event_id', activeEventId)
            .order('sort_order', { ascending: true }),
          supabase
            .from('event_checklist_completions')
            .select('item_id')
            .eq('event_id', activeEventId),
          issuePromise,
        ])

        if (cancelled) return

        if (itemRes.error) throw itemRes.error
        if (completionRes.error) throw completionRes.error

        setItems((itemRes.data ?? []) as EventChecklistItem[])
        setCompletedIds([...new Set((completionRes.data ?? []).map((r: { item_id: string }) => r.item_id))])
        setIssues(issueRows as Issue[])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
  }, [activeEventId, serviceTypeSlug])

  useEffect(() => {
    let cancelled = false
    setPcoSchedule([])
    setRosItems([])
    setPcoAuthError(null)

    if (!sessionToken || !activeEventId) return
    const token = sessionToken
    const eventId = activeEventId

    async function loadPcoData() {
      const [planTimesResult, planItemsResult] = await Promise.allSettled([
        fetchPcoPlanTimes(token, eventId),
        fetchPcoPlanItems(token, eventId),
      ])

      if (cancelled) return

      const reauthError = [planTimesResult, planItemsResult].find(result =>
        result.status === 'rejected' &&
        result.reason instanceof ApiError &&
        result.reason.code === 'reauth_required'
      )

      if (reauthError?.status === 'rejected') {
        setPcoAuthError(reauthError.reason instanceof Error
          ? reauthError.reason.message
          : 'Planning Center authorization expired. Sign in again with Planning Center.')
        return
      }

      if (planTimesResult.status === 'fulfilled') {
        setPcoSchedule(planTimesResult.value.map(pt => planTimeToScheduleItem(pt, timezone)))
      } else {
        console.warn('PCO schedule fetch failed (using fallback schedule):', planTimesResult.reason)
      }

      if (planItemsResult.status === 'fulfilled') {
        setRosItems(planItemsResult.value)
      } else {
        console.warn('PCO run of show fetch failed:', planItemsResult.reason)
      }
    }

    void loadPcoData()
    return () => { cancelled = true }
  }, [activeEventId, sessionToken, timezone])

  const total = items.length
  const done = completedIds.length
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  const roleStats = CHECKLIST_ROLE_OPTIONS.map(r => {
    const roleItems = items.filter(i => i.role === r)
    const roleDone = roleItems.filter(i => completedIds.includes(i.id)).length
    return {
      r,
      done: roleDone,
      total: roleItems.length,
      pct: roleItems.length > 0 ? Math.round((roleDone / roleItems.length) * 100) : 0,
    }
  })

  const highIssues = issues.filter(i => !i.resolved_at && (i.severity === 'High' || i.severity === 'Critical'))
  const scheduleItems = pcoAuthError ? [] : pcoSchedule.length > 0 ? pcoSchedule : FALLBACK_SCHEDULE
  // Shown in the collapsed schedule header on phones: the current item, else the next one.
  const nextScheduleItem = scheduleItems
    .map(item => ({ ...item, status: getScheduleStatus(item.minuteOfDay, sessionDate, timezone) }))
    .find(item => item.status !== 'done') ?? null
  const isPcoSchedule = pcoSchedule.length > 0
  const dashboardSubtitle = eventName ?? serviceTypeName

  const totalRosSeconds = rosItems.reduce((sum, item) => sum + (item.length ?? 0), 0)
  const rosTotalLabel = totalRosSeconds > 0
    ? `${Math.floor(totalRosSeconds / 60)}m total`
    : null

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="fade-in">
      <div className="px-6 pt-5 pb-5 border-b border-gray-100">
        <h1 className="text-gray-900 text-xl font-bold">Event Overview</h1>
        <p className="text-gray-500 text-sm mt-0.5">{dashboardSubtitle}</p>
      </div>

      <div className="p-5 space-y-5">
        {/* Readiness: overall percentage plus one labelled bar per department */}
        <Card className="px-5 py-4">
          <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
            <div className="flex items-baseline gap-3 md:block flex-shrink-0">
              <p className={`text-3xl md:text-4xl font-extrabold leading-none tabular-nums tracking-tight ${pct === 100 ? 'text-emerald-600' : 'text-gray-900'}`}>{pct}%</p>
              <p className="text-xs text-gray-500 md:mt-1.5">{done} of {total} checks</p>
            </div>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-x-4 gap-y-3 flex-1 min-w-0">
              {roleStats.map(({ r, done, total, pct: rPct }) => (
                <div key={r} className="min-w-0">
                  <div className="flex justify-between items-baseline gap-1 mb-1.5">
                    <span className="text-xs text-gray-900 font-semibold truncate">{r}</span>
                    <span className="text-xs text-gray-500 tabular-nums">{done}/{total}</span>
                  </div>
                  <div className="bg-gray-100 rounded-full h-1.5">
                    <div className="h-1.5 rounded-full progress-fill" style={{ width: `${Math.min(rPct, 100)}%`, background: ROLE_COLORS[r] }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Schedule (25%) + Run of Show (75%) — stacks on mobile */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
          <Card className={`overflow-hidden ${rosItems.length > 0 ? 'md:col-span-1' : 'md:col-span-4'}`}>
            <button
              type="button"
              onClick={() => setScheduleOpen(open => !open)}
              aria-expanded={scheduleOpen}
              className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left md:cursor-default md:border-b md:border-gray-100 ${scheduleOpen ? 'border-b border-gray-100' : ''}`}
            >
              <span className="min-w-0 flex items-baseline gap-2">
                <span className="text-gray-900 text-sm font-semibold flex-shrink-0">Event Schedule</span>
                {!scheduleOpen && nextScheduleItem && (
                  <span className="md:hidden text-xs text-gray-500 truncate">
                    {nextScheduleItem.status === 'active' ? 'Now' : 'Next'}: {nextScheduleItem.time} {nextScheduleItem.label}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2 flex-shrink-0">
                {isPcoSchedule && (
                  <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-100 px-1.5 py-0.5 rounded-full font-bold">PCO</span>
                )}
                <ChevronDown className={`md:hidden w-4 h-4 text-gray-400 transition-transform ${scheduleOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>
            <div className={`${scheduleOpen ? '' : 'hidden'} md:block`}>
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
              const st = getScheduleStatus(item.minuteOfDay, sessionDate, timezone)
              return (
                <div key={item.id} className={`flex items-center gap-3 px-4 py-2 ${i < scheduleItems.length - 1 ? 'border-b border-gray-50' : ''}`}>
                  <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${st === 'done' ? 'bg-emerald-400' : st === 'active' ? 'bg-accent pulse' : 'bg-gray-200'}`} />
                  <span className={`text-xs w-[60px] flex-shrink-0 font-mono ${st === 'done' ? 'text-gray-300' : st === 'active' ? 'text-gray-900' : 'text-gray-400'}`}>{item.time}</span>
                  <span className={`text-xs flex-1 font-medium ${st === 'done' ? 'line-through text-gray-300' : st === 'active' ? 'text-gray-900' : 'text-gray-600'}`}>{item.label}</span>
                  {st === 'active' && <span className="text-xs bg-gray-200 text-gray-900 border border-gray-300 px-1.5 py-0.5 rounded-full font-bold">NOW</span>}
                </div>
              )
            })}
            </div>
          </Card>

          {rosItems.length > 0 && (
            <div className="md:col-span-3">
              <RunOfShow items={rosItems} totalLabel={rosTotalLabel} timezone={timezone} onOpen={() => setScreen('rundown')} />
            </div>
          )}
        </div>

        {/* High priority alert */}
        {highIssues.length > 0 && (
          <button onClick={() => setScreen('issues')}
            className="w-full bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-4 hover:bg-red-100 transition-colors">
            <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <AlertTriangle className="w-5 h-5 text-red-600" />
            </div>
            <div className="flex-1 text-left">
              <p className="text-red-700 font-semibold text-sm">{highIssues.length} High-Priority Issue{highIssues.length > 1 ? 's' : ''} Active</p>
              <p className="text-red-400 text-xs mt-0.5">Tap to review and flag for follow-up</p>
            </div>
            <ChevronRight className="w-4 h-4 text-red-400" />
          </button>
        )}

      </div>
    </div>
  )
}
