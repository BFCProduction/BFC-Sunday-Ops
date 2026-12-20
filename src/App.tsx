import { useState, useEffect, useCallback, useRef } from 'react'
import { AuthProvider }   from './context/AuthContext'
import { useAuth }        from './context/authState'
import { triggerPcoSync } from './lib/adminApi'
import { SundayContext }  from './context/SundayContext'
import {
  loadChurchTimezone, loadAllSessions,
  getOrCreateTodayEvents, getEventById, getFirstEventForDate, supabase,
} from './lib/supabase'
import { CHURCH_TIME_ZONE } from './lib/churchTime'
import { SiteHeader }     from './components/layout/SiteHeader'
import { Sidebar }        from './components/layout/Sidebar'
import { MobileTabs }     from './components/layout/MobileTabs'
import { LoginScreen }    from './components/auth/LoginScreen'
import { Home }           from './screens/Home'
import { Dashboard }      from './screens/Dashboard'
import { RunOfShow }      from './screens/RunOfShow'
import { Schedule }       from './screens/Schedule'
import { Checklist }      from './screens/Checklist'
import { IssueLog }       from './screens/IssueLog'
import { ServiceData }    from './screens/ServiceData'
import { Settings }       from './screens/Settings'
import { EventDocs } from './screens/EventDocs'
import { Workbooks }      from './screens/Workbooks'
import type { Session }   from './types'
import { initialRoute, parseRoute, rememberRoute, routeHash, type Screen } from './lib/route'

export type { Screen }

// ── Root: provides auth context ───────────────────────────────────────────────
export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  )
}

// ── Auth gate ─────────────────────────────────────────────────────────────────
function AppShell() {
  const { user, isLoading: authLoading, login, switchAccount } = useAuth()

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--frame)' }}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto mb-3" />
          <p className="text-white/40 text-sm">Loading…</p>
        </div>
      </div>
    )
  }

  if (!user) return <LoginScreen onLogin={login} onSwitchAccount={switchAccount} />
  return <AppMain />
}

// ── Focus selection: midpoint between the last event's end and next event's start ──
// "Last event ended" is approximated as 6 PM on the event date.
// "Next event starts" uses stored event_time, Sunday service defaults, then
// end-of-day for unscheduled standalone events.
function getActiveFocusSession(sessions: Session[], now = new Date()): Session | null {
  if (sessions.length === 0) return null

  const startMs = (s: Session) => {
    const time = s.eventTime?.slice(0, 5)
      ?? (s.serviceTypeSlug === 'sunday-9am' ? '09:00' : null)
      ?? (s.serviceTypeSlug === 'sunday-11am' ? '11:00' : null)
      ?? '23:59'
    return new Date(`${s.date}T${time}:00`).getTime()
  }
  const endMs = (s: Session) => new Date(`${s.date}T18:00:00`).getTime()

  const nowMs  = now.getTime()
  const sorted = [...sessions].sort((a, b) => startMs(a) - startMs(b))
  const past   = sorted.filter(s => startMs(s) <= nowMs)
  const future = sorted.filter(s => startMs(s) >  nowMs)
  const last   = past[past.length - 1] ?? null
  const next   = future[0] ?? null

  if (!last) return next
  if (!next) return last

  return nowMs >= (endMs(last) + startMs(next)) / 2 ? next : last
}

// ── Main app ──────────────────────────────────────────────────────────────────
function AppMain() {
  const { sessionToken } = useAuth()
  // Where to open: the URL hash, else a recent route on this device, else Home.
  const [startRoute] = useState(initialRoute)
  const [screen,      setScreen]      = useState<Screen>(startRoute.screen)
  const [timezone,    setTimezone]    = useState(CHURCH_TIME_ZONE)

  // The operational Sunday date — anchor for "today" and isViewingPast
  const [todaySundayDate, setTodaySundayDate] = useState('')

  // The currently viewed session (from events table)
  const [session,     setSession]     = useState<Session | null>(null)
  const [allSessions, setAllSessions] = useState<Session[]>([])
  const [issueCount,  setIssueCount]  = useState(0)
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState('')

  // ── Issue count ─────────────────────────────────────────────────────────────
  async function refreshIssueCount(s: Session | null) {
    if (!s) {
      setIssueCount(0)
      return
    }

    const { count } = await supabase
      .from('issues')
      .select('id', { count: 'exact', head: true })
      .in('severity', ['High', 'Critical'])
      .is('resolved_at', null)
      .eq('event_id', s.id)

    setIssueCount(count ?? 0)
  }

  // ── Initial load ────────────────────────────────────────────────────────────
  useEffect(() => {
    async function init() {
      const tz = await loadChurchTimezone()
      setTimezone(tz)

      // Ensure this Sunday's 9am/11am events (and parent Sunday record) exist.
      await getOrCreateTodayEvents(tz)

      // Load all sessions, then pick focus via midpoint logic.
      const sessions = await loadAllSessions()
      setAllSessions(sessions)

      const focusSession = getActiveFocusSession(sessions) ?? sessions[0] ?? null
      setTodaySundayDate(focusSession?.date ?? '')

      // A linked or restored event wins over the focus event, if it still exists.
      const routedSession = startRoute.eventId
        ? sessions.find(s => s.id === startRoute.eventId) ?? await getEventById(startRoute.eventId)
        : null
      const openSession = routedSession ?? focusSession
      setSession(openSession)

      await refreshIssueCount(openSession)

      // Background PCO sync — fire after sessions are loaded so the UI isn't
      // blocked. PCO sync only updates names/pco_plan_id on existing events;
      // it never creates or deletes rows. We do not reload sessions afterward
      // because a stale loadAllSessions() racing with an in-progress deletion
      // would overwrite state and make the deleted event reappear.
      if (sessionToken) {
        triggerPcoSync(sessionToken)
          .catch(err => console.warn('PCO auto-sync failed (non-fatal):', err))
      }
    }

    init()
      .catch(err => { setError((err as Error).message); setLoading(false) })
      .then(() => setLoading(false))
  }, [sessionToken, startRoute])

  // ── URL sync ────────────────────────────────────────────────────────────────
  // Every screen or event change becomes a history entry, so the back button
  // and refresh work. The first sync replaces the entry instead of adding one.
  const syncedOnceRef = useRef(false)
  // Event a back/forward navigation is still loading; don't write the URL
  // until it arrives, or the old event would be pushed as a new entry.
  const pendingEventIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (loading) return
    if (pendingEventIdRef.current) {
      if (pendingEventIdRef.current !== session?.id) return
      pendingEventIdRef.current = null
    }
    const route = { screen, eventId: session?.id ?? null }
    const hash = routeHash(route)
    if (window.location.hash !== hash) {
      const url = window.location.pathname + window.location.search + hash
      if (syncedOnceRef.current) window.history.pushState(null, '', url)
      else window.history.replaceState(null, '', url)
    }
    syncedOnceRef.current = true
    rememberRoute(route)
  }, [loading, screen, session?.id])

  // ── Navigation ──────────────────────────────────────────────────────────────
  const navigateToEvent = useCallback(async (eventId: string) => {
    const found = allSessions.find(s => s.id === eventId)
      ?? await getEventById(eventId)
    if (!found) return
    setSession(found)
    void refreshIssueCount(found)
  }, [allSessions])

  // Back/forward buttons and hand-edited URLs.
  const navigateToEventRef = useRef(navigateToEvent)
  useEffect(() => { navigateToEventRef.current = navigateToEvent }, [navigateToEvent])
  const sessionIdRef = useRef<string | null>(null)
  useEffect(() => { sessionIdRef.current = session?.id ?? null }, [session?.id])
  useEffect(() => {
    function applyLocation() {
      const route = parseRoute(window.location.hash)
      if (!route) return
      setScreen(route.screen)
      if (route.eventId && route.eventId !== sessionIdRef.current) {
        const targetId = route.eventId
        pendingEventIdRef.current = targetId
        // If the event can't be loaded (e.g. deleted), stop waiting for it.
        void navigateToEventRef.current(targetId).finally(() => {
          if (pendingEventIdRef.current === targetId && sessionIdRef.current !== targetId) {
            pendingEventIdRef.current = null
          }
        })
      }
    }
    window.addEventListener('popstate', applyLocation)
    window.addEventListener('hashchange', applyLocation)
    return () => {
      window.removeEventListener('popstate', applyLocation)
      window.removeEventListener('hashchange', applyLocation)
    }
  }, [])

  const navigateSunday = useCallback(async (date: string) => {
    const found = await getFirstEventForDate(date)
    if (found) {
      setSession(found)
      void refreshIssueCount(found)
    }
  }, [])

  // ── Derived context values ──────────────────────────────────────────────────
  const activeEventId    = session?.id ?? ''
  const serviceTypeSlug  = session?.serviceTypeSlug  ?? 'sunday-9am'
  const serviceTypeName  = session?.serviceTypeName  ?? 'Sunday 9:00 AM'
  const serviceTypeColor = session?.serviceTypeColor ?? '#3b82f6'
  const sessionDate      = session?.date ?? ''
  const sundayId         = session?.legacySundayId ?? ''
  const sundayDate       = session?.legacySundayId ? session.date : ''
  const eventName        = session && !session.serviceTypeSlug.startsWith('sunday') ? session.name : null
  const isViewingPast    = !!session && session.date < todaySundayDate

  if (loading) return (
    <div className="min-h-screen bg-white flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-gray-400 text-sm">Loading Sunday Ops…</p>
      </div>
    </div>
  )

  if (error) return (
    <div className="min-h-screen bg-white flex items-center justify-center p-6">
      <div className="text-center max-w-sm">
        <p className="text-gray-900 font-semibold mb-2">Unable to connect</p>
        <p className="text-gray-400 text-sm">{error}</p>
      </div>
    </div>
  )

  return (
    <SundayContext.Provider value={{
      activeEventId, serviceTypeSlug, serviceTypeName, serviceTypeColor,
      sundayId, sundayDate, eventName,
      sessionDate,
      timezone, todaySundayDate, isViewingPast,
      navigateToEvent, navigateSunday,
    }}>
      {/* h-dvh, not h-screen: on iOS Safari 100vh includes the area behind the
          browser toolbar, which left the bottom of long pages unreachable. */}
      <div className="h-screen h-dvh flex flex-col overflow-hidden" style={{ background: 'var(--frame)' }}>
        <SiteHeader allSessions={allSessions} onGoToDashboard={() => setScreen('home')} onSessionsChange={setAllSessions} />
        <div className="flex flex-1 min-h-0">
          <Sidebar
            active={screen}
            setActive={setScreen}
            issueCount={issueCount}
            allSessions={allSessions}
            onSessionsChange={setAllSessions}
          />
          <main className="app-main flex-1 min-w-0 overflow-y-auto overscroll-contain bg-white">
            {screen === 'home'       && <Home allSessions={allSessions} onSessionsChange={setAllSessions} setScreen={setScreen} />}
            {screen === 'dashboard'  && <Dashboard   setScreen={setScreen} />}
            {screen === 'rundown'    && <RunOfShow />}
            {screen === 'schedule'   && <Schedule />}
            {screen === 'checklist'  && <Checklist />}
            {screen === 'issues'     && <IssueLog    sundayId={sundayId} eventId={activeEventId} />}
            {screen === 'data'       && <ServiceData />}
            {screen === 'settings'   && <Settings />}
            {screen === 'docs'       && <EventDocs event={session} />}
            {screen === 'workbooks'  && <Workbooks allSessions={allSessions} onSessionsChange={setAllSessions} setScreen={setScreen} />}
          </main>
        </div>
        <MobileTabs active={screen} setActive={setScreen} issueCount={issueCount} includeInAnalytics={session?.includeInAnalytics ?? true} />
      </div>
    </SundayContext.Provider>
  )
}
