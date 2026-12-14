import { useEffect, useState } from 'react'
import { LogOut, Radio, ShieldCheck, ChevronLeft, ChevronRight, Calendar, CalendarDays, Moon, Sun } from 'lucide-react'
import bfcLogo from '../../assets/BFC_Production_Logo_Hor reverse.png'
import { getServicePhase, type ServicePhase } from '../../lib/serviceStatus'
import { useSunday } from '../../context/SundayContext'
import { useAuth }   from '../../context/authState'
import { deleteEventAsAdmin } from '../../lib/adminApi'
import { loadAllSessions } from '../../lib/supabase'
import { isDarkActive, toggleTheme } from '../../lib/theme'
import { SessionPicker } from './SessionPicker'
import type { Session } from '../../types'

interface SiteHeaderProps {
  allSessions: Session[]
  onGoToDashboard: () => void
  onSessionsChange: (sessions: Session[]) => void
}

export function SiteHeader({ allSessions, onGoToDashboard, onSessionsChange }: SiteHeaderProps) {
  const {
    timezone, activeEventId, sessionDate,
    serviceTypeSlug, serviceTypeColor, eventName,
    navigateToEvent,
  } = useSunday()
  const { user, isAdmin, sessionToken, logout } = useAuth()

  const [phase, setPhase] = useState<ServicePhase | null>(() => getServicePhase(new Date(), timezone))
  const [showPicker, setShowPicker] = useState(false)
  const [dark, setDark] = useState(() => isDarkActive())

  useEffect(() => {
    const id = setInterval(() => setPhase(getServicePhase(new Date(), timezone)), 60_000)
    return () => clearInterval(id)
  }, [timezone])

  // ── Mobile event navigation ────────────────────────────────────────────────
  const currentIdx = allSessions.findIndex(s => s.id === activeEventId)
  const prevSession = currentIdx > 0 ? allSessions[currentIdx - 1] : null
  const nextSession = currentIdx >= 0 && currentIdx < allSessions.length - 1
    ? allSessions[currentIdx + 1]
    : null

  const isNamedEvent = Boolean(eventName)
  const dateFormatted = sessionDate
    ? new Date(sessionDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '—'
  const serviceTime = serviceTypeSlug === 'sunday-9am' ? '9am' : serviceTypeSlug === 'sunday-11am' ? '11am' : null
  const displayLabel = isNamedEvent && eventName
    ? eventName
    : serviceTime ? `${dateFormatted} · ${serviceTime}` : dateFormatted

  return (
    <header
      className="site-header flex-shrink-0"
      style={{ background: 'var(--frame)', borderBottom: '1px solid var(--frame-line)' }}
    >
      {/* Main header row */}
      <div className="flex items-center justify-between px-4 md:px-6 h-14">
        {/* Left: logo + app name — clicking goes to Home */}
        <button
          onClick={onGoToDashboard}
          className="flex items-center gap-3 rounded-lg px-1 py-0.5 hover:opacity-80 transition-opacity"
          title="Go to Home"
        >
          <img src={bfcLogo} alt="BFC Production" className="h-6 md:h-7 w-auto object-contain" />
          <span className="hidden md:inline text-gray-600 mx-1 text-sm">·</span>
          <span className="hidden md:inline text-gray-400 text-sm">Sunday Ops</span>
        </button>

        {/* Right: event phase + user identity */}
        <div className="flex items-center gap-3 md:gap-5">
          {phase && (
            <div className="flex items-center gap-1.5">
              {phase.pulse && <Radio className={`w-3.5 h-3.5 ${phase.text} pulse`} />}
              <span className={`${phase.text} text-xs font-medium`}>{phase.label}</span>
            </div>
          )}

          {/* Light/dark toggle: every user, saved per device */}
          <button
            type="button"
            onClick={() => setDark(toggleTheme() === 'dark')}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={dark}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:text-white hover:bg-white/[0.08] transition-colors"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user && (
            <div className="flex items-center gap-2.5">
              {/* Avatar or initials */}
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.name}
                  className="w-7 h-7 rounded-full object-cover ring-1 ring-white/10"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-neutral-700 flex items-center justify-center flex-shrink-0">
                  <span className="text-white text-xs font-bold leading-none">
                    {user.name.split(' ').map(n => n[0]).slice(0, 2).join('')}
                  </span>
                </div>
              )}

              {/* Name (hidden on small screens) */}
              <div className="hidden md:flex items-center gap-1.5">
                <span className="text-gray-300 text-xs">{user.name}</span>
                {isAdmin && (
                  <ShieldCheck className="w-3.5 h-3.5 text-gray-300" aria-label="Admin" />
                )}
              </div>

              {/* Sign out */}
              <button
                onClick={logout}
                title="Sign out"
                className="text-gray-500 hover:text-gray-300 transition-colors p-1 rounded"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile event nav strip */}
      <div className="md:hidden flex items-center gap-1 px-2 pb-2 border-t border-white/[0.05]">
        <button
          onClick={() => prevSession && navigateToEvent(prevSession.id)}
          disabled={!prevSession}
          className="p-1.5 rounded text-gray-600 hover:text-gray-300 hover:bg-white/[0.06] transition-colors flex-shrink-0 disabled:opacity-20 disabled:cursor-not-allowed"
          title={prevSession ? 'Previous event' : 'No earlier event'}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          onClick={() => setShowPicker(true)}
          className="flex-1 flex items-center justify-center gap-1.5 py-1 rounded hover:bg-white/[0.06] transition-colors min-w-0"
          title="Browse all events"
        >
          {isNamedEvent
            ? <CalendarDays className="w-3.5 h-3.5 flex-shrink-0" style={{ color: serviceTypeColor }} />
            : <Calendar className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />
          }
          <span className="text-white text-sm font-semibold truncate">{displayLabel}</span>
        </button>

        <button
          onClick={() => nextSession && navigateToEvent(nextSession.id)}
          disabled={!nextSession}
          className="p-1.5 rounded text-gray-600 hover:text-gray-300 hover:bg-white/[0.06] transition-colors flex-shrink-0 disabled:opacity-20 disabled:cursor-not-allowed"
          title={nextSession ? 'Next event' : 'No later event'}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {showPicker && (
        <SessionPicker
          allSessions={allSessions}
          activeEventId={activeEventId}
          onSelect={navigateToEvent}
          onClose={() => setShowPicker(false)}
          isAdmin={isAdmin}
          onDelete={sessionToken ? async (id) => {
            const idx = allSessions.findIndex(s => s.id === id)
            await deleteEventAsAdmin(sessionToken, id)
            const fresh = await loadAllSessions()
            onSessionsChange(fresh)
            const fallback = fresh[Math.max(0, Math.min(idx, fresh.length - 1))] ?? fresh[0]
            if (fallback) navigateToEvent(fallback.id)
          } : undefined}
        />
      )}
    </header>
  )
}
