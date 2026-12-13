import { useEffect, useMemo, useState } from 'react'
import { BookOpen, CheckCircle2, ExternalLink, FileDown, Globe, Loader2, Monitor, Moon, Newspaper, Settings as SettingsIcon, Sun, Users } from 'lucide-react'
import { readThemePreference, setThemePreference, type ThemePreference } from '../lib/theme'
import { changelogUrl, releaseNotes } from '../lib/releaseNotes'
import { Card } from '../components/ui/Card'
import { ProductionConfig } from '../components/admin/ProductionConfig'
import { ModuleDefaultsConfig } from '../components/admin/ModuleDefaultsConfig'
import { useAdmin } from '../context/adminState'
import { fetchAppUsers, saveAppConfig, setUserAccessLevel, type AppUser } from '../lib/adminApi'
import { useSunday } from '../context/SundayContext'
import { fetchEventReportData } from '../lib/reportData'
import { generateReportHtml } from '../lib/generateReportHtml'
import { loadAllSessions } from '../lib/supabase'
import type { Session } from '../types'
import type { AppAccessLevel } from '../types'
import bfcLogo from '../assets/BFC_Production_Logo_Hor reverse.png'

async function getLogoBase64(): Promise<string> {
  try {
    const blob = await fetch(bfcLogo).then(r => r.blob())
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  } catch {
    return ''
  }
}

async function openPdf(eventId: string) {
  const [data, logoBase64] = await Promise.all([
    fetchEventReportData(eventId),
    getLogoBase64(),
  ])
  const html = generateReportHtml(data, logoBase64)
  const win = window.open('', '_blank')
  if (!win) {
    alert('Pop-up was blocked. Please allow pop-ups for this site and try again.')
    return
  }
  win.document.write(html)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 600)
}

export function Settings() {
  const { isAdmin, sessionToken, user } = useAdmin()
  const { activeEventId, timezone } = useSunday()
  const [activeSettingsTab, setActiveSettingsTab] = useState<'app' | 'reporting' | 'whatsnew' | 'workbooks' | 'people'>('app')

  // ── Timezone state ──
  const [churchTimezone, setChurchTimezone] = useState(timezone)
  const [savingTz, setSavingTz]             = useState(false)
  const [tzNotice, setTzNotice]             = useState('')

  // ── PDF Export state ──
  const [exportingReport, setExportingReport]       = useState(false)
  const [reportEvents, setReportEvents]             = useState<Session[]>([])
  const [selectedReportEventId, setSelectedReportEventId] = useState('')
  const [loadingReportEvents, setLoadingReportEvents] = useState(false)
  const [reportEventsError, setReportEventsError]   = useState('')

  // ── People & Access state ──
  const [appUsers,      setAppUsers]      = useState<AppUser[]>([])
  const [loadingUsers,  setLoadingUsers]  = useState(false)
  const [usersError,    setUsersError]    = useState('')
  const [togglingUser,  setTogglingUser]  = useState<string | null>(null)

  // Load all events for report export
  useEffect(() => {
    let active = true

    setLoadingReportEvents(true)
    setReportEventsError('')

    loadAllSessions()
      .then(events => {
        if (!active) return
        const sorted = [...events].sort((a, b) => {
          if (a.date !== b.date) return b.date.localeCompare(a.date)
          return (b.eventTime || '').localeCompare(a.eventTime || '')
        })
        setReportEvents(sorted)
        setSelectedReportEventId(prev => {
          if (prev && sorted.some(event => event.id === prev)) return prev
          if (activeEventId && sorted.some(event => event.id === activeEventId)) return activeEventId
          return sorted[0]?.id ?? ''
        })
      })
      .catch(err => {
        if (!active) return
        setReportEventsError(err instanceof Error ? err.message : 'Unable to load events for report export.')
      })
      .finally(() => {
        if (active) setLoadingReportEvents(false)
      })

    return () => { active = false }
  }, [activeEventId])

  // Load user list (admin only)
  useEffect(() => {
    if (!isAdmin || !sessionToken) return
    let active = true
    setLoadingUsers(true)
    fetchAppUsers(sessionToken)
      .then(users => { if (active) setAppUsers(users) })
      .catch(err => { if (active) setUsersError(err instanceof Error ? err.message : 'Failed to load users') })
      .finally(() => { if (active) setLoadingUsers(false) })
    return () => { active = false }
  }, [isAdmin, sessionToken])

  const updateAccessLevel = async (target: AppUser, accessLevel: AppAccessLevel) => {
    if (target.access_level === accessLevel) return
    if (!sessionToken) return
    setTogglingUser(target.id)
    setUsersError('')
    try {
      const updated = await setUserAccessLevel(sessionToken, target.id, accessLevel)
      setAppUsers(prev => prev.map(u => u.id === updated.id ? updated : u))
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Failed to update user')
    } finally {
      setTogglingUser(null)
    }
  }

  const selectedReportEvent = useMemo(
    () => reportEvents.find(event => event.id === selectedReportEventId) ?? null,
    [reportEvents, selectedReportEventId],
  )

  const exportReportPdf = async () => {
    if (!selectedReportEventId) return
    setExportingReport(true)
    try { await openPdf(selectedReportEventId) }
    catch { alert('Failed to generate report. Please try again.') }
    finally { setExportingReport(false) }
  }

  const saveTimezone = async () => {
    if (!churchTimezone.trim()) return
    setSavingTz(true)
    setTzNotice('')
    try {
      if (!sessionToken) throw new Error('Sign in again to change this setting.')
      await saveAppConfig(sessionToken, 'church_timezone', churchTimezone.trim())
      setTzNotice('Saved — reload the page for changes to take effect.')
    } catch (err) {
      setTzNotice('Failed to save: ' + (err instanceof Error ? err.message : 'unknown error'))
    } finally {
      setSavingTz(false)
    }
  }

  const formatEventDate = (dateStr: string) =>
    new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    })

  const formatEventTime = (time: string | null) => {
    if (!time) return ''
    const [hourStr, minuteStr] = time.split(':')
    const hour = parseInt(hourStr, 10)
    const minute = parseInt(minuteStr || '0', 10)
    if (Number.isNaN(hour) || Number.isNaN(minute)) return time
    const suffix = hour >= 12 ? 'PM' : 'AM'
    const displayHour = hour % 12 || 12
    return `${displayHour}:${minute.toString().padStart(2, '0')} ${suffix}`
  }

  const reportEventName = (event: Session) =>
    event.serviceTypeSlug === 'special' ? event.name : event.serviceTypeName

  const formatReportEventOption = (event: Session) => {
    const time = formatEventTime(event.eventTime)
    const pieces = [formatEventDate(event.date), time, reportEventName(event)].filter(Boolean)
    return pieces.join(' - ')
  }

  return (
    <div className="fade-in">
      <div className="sticky top-0 z-30 bg-white border-b border-gray-200 px-5 pt-4 pb-4 flex items-center gap-3">
        <SettingsIcon className="w-5 h-5 text-gray-400" />
        <h2 className="text-gray-900 font-bold text-lg">Settings</h2>
      </div>

      <div className="max-w-5xl p-5">
        <div className="mb-6 flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-gray-50 p-1">
          {[
            { id: 'app', label: 'App Settings', icon: Globe },
            { id: 'reporting', label: 'Reporting', icon: FileDown },
            { id: 'whatsnew', label: 'What\'s New', icon: Newspaper },
            ...(isAdmin
              ? [
                  { id: 'workbooks', label: 'Workbook Settings', icon: BookOpen },
                  { id: 'people', label: 'People & Access', icon: Users },
                ] as const
              : []),
          ].map(tab => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSettingsTab(tab.id as typeof activeSettingsTab)}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                  activeSettingsTab === tab.id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-gray-500 hover:bg-white/70 hover:text-gray-800'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* ── App Settings ── */}
        {activeSettingsTab === 'app' && <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-3">App Settings</p>

          <AppearanceCard />

          {/* Timezone (admins only; saved through the app-config-admin function) */}
          {isAdmin && <Card className="p-5 mb-3">
            <p className="text-gray-900 text-sm font-semibold flex items-center gap-2 mb-1">
              <Globe className="w-4 h-4 text-blue-600" />
              Church Timezone
            </p>
            <p className="text-gray-400 text-xs mb-4 leading-relaxed">
              Used for service-status display, captured-time labels, and PDF reports. Must be a valid{' '}
              <a href="https://en.wikipedia.org/wiki/List_of_tz_database_time_zones" target="_blank" rel="noopener noreferrer" className="text-blue-500 underline">IANA timezone</a>{' '}
              (e.g. <code className="bg-gray-100 px-1 rounded text-[10px]">America/Chicago</code>).
            </p>
            <div className="flex gap-3 flex-wrap items-start">
              <div className="flex-1 min-w-[200px]">
                <select
                  value={[
                    'America/New_York','America/Chicago','America/Denver','America/Phoenix',
                    'America/Los_Angeles','America/Anchorage','Pacific/Honolulu',
                    'America/Halifax','America/Toronto','America/Vancouver',
                    'Europe/London','Europe/Paris','Europe/Berlin','Europe/Amsterdam',
                    'Australia/Sydney','Australia/Melbourne','Pacific/Auckland',
                    'Asia/Tokyo','Asia/Seoul','Asia/Manila','Asia/Kolkata',
                    'Africa/Nairobi','Africa/Lagos',
                  ].includes(churchTimezone) ? churchTimezone : 'custom'}
                  onChange={e => { if (e.target.value !== 'custom') setChurchTimezone(e.target.value) }}
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-blue-500 mb-2"
                >
                  <optgroup label="United States">
                    <option value="America/New_York">Eastern — America/New_York</option>
                    <option value="America/Chicago">Central — America/Chicago</option>
                    <option value="America/Denver">Mountain — America/Denver</option>
                    <option value="America/Phoenix">Mountain (no DST) — America/Phoenix</option>
                    <option value="America/Los_Angeles">Pacific — America/Los_Angeles</option>
                    <option value="America/Anchorage">Alaska — America/Anchorage</option>
                    <option value="Pacific/Honolulu">Hawaii — Pacific/Honolulu</option>
                  </optgroup>
                  <optgroup label="Canada">
                    <option value="America/Halifax">Atlantic — America/Halifax</option>
                    <option value="America/Toronto">Eastern — America/Toronto</option>
                    <option value="America/Vancouver">Pacific — America/Vancouver</option>
                  </optgroup>
                  <optgroup label="Europe">
                    <option value="Europe/London">London — Europe/London</option>
                    <option value="Europe/Paris">Paris — Europe/Paris</option>
                    <option value="Europe/Berlin">Berlin — Europe/Berlin</option>
                    <option value="Europe/Amsterdam">Amsterdam — Europe/Amsterdam</option>
                  </optgroup>
                  <optgroup label="Pacific / Oceania">
                    <option value="Australia/Sydney">Sydney — Australia/Sydney</option>
                    <option value="Australia/Melbourne">Melbourne — Australia/Melbourne</option>
                    <option value="Pacific/Auckland">Auckland — Pacific/Auckland</option>
                  </optgroup>
                  <optgroup label="Asia">
                    <option value="Asia/Tokyo">Tokyo — Asia/Tokyo</option>
                    <option value="Asia/Seoul">Seoul — Asia/Seoul</option>
                    <option value="Asia/Manila">Manila — Asia/Manila</option>
                    <option value="Asia/Kolkata">Kolkata — Asia/Kolkata</option>
                  </optgroup>
                  <optgroup label="Africa">
                    <option value="Africa/Nairobi">Nairobi — Africa/Nairobi</option>
                    <option value="Africa/Lagos">Lagos — Africa/Lagos</option>
                  </optgroup>
                  <option value="custom">Custom (type below)…</option>
                </select>
                <input
                  value={churchTimezone}
                  onChange={e => setChurchTimezone(e.target.value)}
                  placeholder="America/Chicago"
                  className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-gray-900 text-sm font-mono placeholder-gray-400 focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={saveTimezone}
                disabled={savingTz || !churchTimezone.trim()}
                className="px-5 py-2.5 bg-accent text-accent-ink rounded-lg text-sm font-semibold hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap mt-0.5">
                {savingTz ? 'Saving…' : 'Save timezone'}
              </button>
            </div>
            {tzNotice && (
              <p className={`text-xs mt-2 ${tzNotice.startsWith('Failed') ? 'text-red-600' : 'text-emerald-700'}`}>
                {tzNotice}
              </p>
            )}
          </Card>}

        </div>}

        {/* ── Reporting ── */}
        {activeSettingsTab === 'reporting' && <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-3">Reporting</p>

          {/* Report export */}
          <Card className="p-5 mb-3">
            <p className="text-gray-900 text-sm font-semibold mb-1">Export a Report</p>
            <p className="text-gray-400 text-xs mb-4">Choose any service or special event and generate its report.</p>
            <div className="flex gap-3 items-center flex-wrap">
              <select
                value={selectedReportEventId}
                onChange={e => setSelectedReportEventId(e.target.value)}
                disabled={loadingReportEvents || reportEvents.length === 0}
                className="flex-1 min-w-[200px] bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-blue-500"
              >
                <option value="" disabled>{loadingReportEvents ? 'Loading events...' : 'Select an event...'}</option>
                {reportEvents.map(event => (
                  <option key={event.id} value={event.id}>{formatReportEventOption(event)}</option>
                ))}
              </select>
              <button
                onClick={exportReportPdf}
                disabled={exportingReport || !selectedReportEventId}
                className="flex items-center gap-2 bg-gray-900 text-white font-semibold text-sm px-4 py-2.5 rounded-lg
                  hover:bg-gray-800 active:scale-95 transition-all disabled:opacity-40 whitespace-nowrap">
                {exportingReport
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Generating…</>
                  : <><FileDown className="w-4 h-4" /> Export Report</>
                }
              </button>
            </div>
            {selectedReportEvent && (
              <p className="text-gray-500 text-xs mt-3">
                Selected: {reportEventName(selectedReportEvent)} on {formatEventDate(selectedReportEvent.date)}
                {selectedReportEvent.eventTime ? ` at ${formatEventTime(selectedReportEvent.eventTime)}` : ''}
              </p>
            )}
            {reportEventsError && <p className="text-red-600 text-xs mt-3">{reportEventsError}</p>}
          </Card>

        </div>}

        {/* ── Production Config ── */}
        {isAdmin && activeSettingsTab === 'workbooks' && (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-3 flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-blue-500" />
              Workbook Settings
            </p>
            {sessionToken && <ModuleDefaultsConfig sessionToken={sessionToken} />}
            <ProductionConfig />
          </div>
        )}

        {/* ── What's New ── */}
        {activeSettingsTab === 'whatsnew' && (
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">What&apos;s New</p>
              <a
                href={changelogUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800"
              >
                Full changelog
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {releaseNotes.map(note => (
                <article key={`${note.date}-${note.title}`} className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700">{note.label}</span>
                    <span className="text-xs font-semibold text-gray-400">{note.date}</span>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-gray-950">{note.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-gray-600">{note.summary}</p>
                  <ul className="mt-3 space-y-2">
                    {note.points.map(point => (
                      <li key={point} className="flex gap-2 text-sm leading-5 text-gray-600">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* ── People & Access ── */}
        {isAdmin && activeSettingsTab === 'people' && (
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-3 flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-blue-500" />
              People &amp; Access
            </p>

            <Card className="p-5">
              <p className="text-gray-900 text-sm font-semibold mb-1">People &amp; Access</p>
              <p className="text-gray-400 text-xs mb-4 leading-relaxed">
                Users edit live operational content. Managers can organize event and workbook modules. Admins also
                manage global configuration, financial data, and access levels. You cannot remove your own admin access.
              </p>

              {usersError && (
                <p className="text-red-600 text-xs mb-3">{usersError}</p>
              )}

              {loadingUsers ? (
                <div className="flex items-center gap-2 text-gray-400 text-sm py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading…
                </div>
              ) : appUsers.length === 0 ? (
                <div className="border border-dashed border-gray-200 rounded-xl px-4 py-6 text-center">
                  <p className="text-gray-400 text-sm">No users have logged in yet.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {appUsers.map(u => {
                    const isSelf    = u.id === user?.id
                    const toggling  = togglingUser === u.id
                    const initials  = u.name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase()
                    const lastLogin = u.last_login
                      ? new Date(u.last_login).toLocaleDateString('en-US', {
                          month: 'short', day: 'numeric', year: 'numeric',
                        })
                      : 'Never'

                    return (
                      <div key={u.id}
                        className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50">

                        {/* Avatar */}
                        {u.avatar_url ? (
                          <img src={u.avatar_url} alt={u.name}
                            className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center
                            text-xs font-bold flex-shrink-0">
                            {initials}
                          </div>
                        )}

                        {/* Name / email */}
                        <div className="flex-1 min-w-0">
                          <p className="text-gray-900 text-sm font-medium truncate">
                            {u.name}
                            {isSelf && (
                              <span className="ml-1.5 text-[10px] font-semibold text-gray-400 uppercase tracking-wide">you</span>
                            )}
                          </p>
                          <p className="text-gray-400 text-xs truncate">{u.email ?? '—'}</p>
                        </div>

                        {/* Last login */}
                        <div className="hidden sm:block text-right flex-shrink-0">
                          <p className="text-gray-400 text-[11px] uppercase tracking-wide font-semibold">Last login</p>
                          <p className="text-gray-600 text-xs">{lastLogin}</p>
                        </div>

                        {/* Access level */}
                        <select
                          value={u.access_level}
                          onChange={event => void updateAccessLevel(u, event.target.value as AppAccessLevel)}
                          disabled={toggling || isSelf}
                          title={isSelf ? 'You cannot remove your own admin access' : undefined}
                          className={`flex-shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors
                            disabled:cursor-not-allowed disabled:opacity-50
                            ${u.access_level === 'admin'
                              ? 'border-accent bg-accent text-accent-ink'
                              : u.access_level === 'manager'
                                ? 'border-violet-200 bg-violet-50 text-violet-700'
                                : 'border-gray-200 bg-gray-100 text-gray-600'
                            }`}>
                          <option value="user">User</option>
                          <option value="manager">Manager</option>
                          <option value="admin">Admin</option>
                        </select>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          </div>
        )}

      </div>
    </div>
  )
}

const THEME_OPTIONS: Array<{ id: ThemePreference, label: string, icon: typeof Sun }> = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'Match device', icon: Monitor },
]

function AppearanceCard() {
  const [theme, setTheme] = useState<ThemePreference>(() => readThemePreference())
  const choose = (next: ThemePreference) => {
    setTheme(next)
    setThemePreference(next)
  }
  return (
    <Card className="p-5 mb-3">
      <p className="text-gray-900 text-sm font-semibold flex items-center gap-2 mb-1">
        <Moon className="w-4 h-4 text-blue-600" />
        Appearance
      </p>
      <p className="text-gray-400 text-xs mb-4 leading-relaxed">
        Changes right away when you tap; there&apos;s nothing to save. It applies to this device only, and
        &quot;Match device&quot; follows your phone or computer&apos;s light/dark setting.
      </p>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Appearance">
        {THEME_OPTIONS.map(option => {
          const Icon = option.icon
          const active = theme === option.id
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(option.id)}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors ${
                active
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {option.label}
            </button>
          )
        })}
      </div>
    </Card>
  )
}
