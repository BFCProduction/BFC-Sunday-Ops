// URL routing for the app shell.
//
// The current screen and selected event live in the URL hash
// (e.g. #/checklist/<event-id>), so a refresh, the back button, or iOS
// reloading a background tab returns people to where they were, and a link
// can be shared. GitHub Pages serves one index.html, so the hash is the only
// part of the URL the app can own without server rewrites.

export const SCREENS = ['home', 'dashboard', 'checklist', 'issues', 'data', 'settings', 'docs', 'workbooks', 'rundown', 'schedule'] as const
export type Screen = typeof SCREENS[number]

export interface Route {
  screen: Screen
  eventId: string | null
}

// URL segment for each screen. Kept readable and stable: these appear in
// shared links, so don't rename them casually.
const SEGMENT: Record<Screen, string> = {
  home:      'home',
  dashboard: 'overview',
  checklist: 'checklist',
  issues:    'issues',
  data:      'data',
  docs:      'modules',
  workbooks: 'workbooks',
  rundown:   'run-of-show',
  schedule:  'schedule',
  settings:  'settings',
}

const SCREEN_BY_SEGMENT = Object.fromEntries(
  Object.entries(SEGMENT).map(([screen, segment]) => [segment, screen as Screen]),
) as Record<string, Screen>

/** Screens that show one event; their URL carries the event id. */
export const EVENT_SCREENS: ReadonlySet<Screen> = new Set(['dashboard', 'rundown', 'schedule', 'checklist', 'issues', 'data', 'docs'])

const EVENT_ID_PATTERN = /^[0-9a-f-]{8,64}$/i

/** Parse "#/checklist/<id>". Returns null for anything that isn't an app route (e.g. "#events"). */
export function parseRoute(hash: string): Route | null {
  if (!hash.startsWith('#/')) return null
  const [segment = '', rawId = ''] = hash.slice(2).split('/')
  const screen = SCREEN_BY_SEGMENT[segment.toLowerCase()]
  if (!screen) return null
  const eventId = EVENT_SCREENS.has(screen) && EVENT_ID_PATTERN.test(rawId) ? rawId : null
  return { screen, eventId }
}

export function routeHash(route: Route): string {
  const segment = SEGMENT[route.screen]
  return EVENT_SCREENS.has(route.screen) && route.eventId
    ? `#/${segment}/${route.eventId}`
    : `#/${segment}`
}

// ── Last route on this device ────────────────────────────────────────────────
// Opening the app from a home-screen icon starts without a hash. If the same
// person was working in the app recently, put them back where they were;
// after a long gap, start fresh on Home with the focus event.

const LAST_ROUTE_KEY = 'sundayops.lastRoute'
const LAST_ROUTE_MAX_AGE_MS = 6 * 60 * 60 * 1000

export function rememberRoute(route: Route) {
  try {
    localStorage.setItem(LAST_ROUTE_KEY, JSON.stringify({ hash: routeHash(route), at: Date.now() }))
  } catch { /* storage unavailable */ }
}

export function recallRecentRoute(now = Date.now()): Route | null {
  try {
    const raw = localStorage.getItem(LAST_ROUTE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as { hash?: unknown; at?: unknown }
    if (typeof saved.hash !== 'string' || typeof saved.at !== 'number') return null
    if (now - saved.at > LAST_ROUTE_MAX_AGE_MS) return null
    return parseRoute(saved.hash)
  } catch {
    return null
  }
}

/** The route to open with: the URL's, else a recent one from this device, else Home. */
export function initialRoute(): Route {
  return parseRoute(window.location.hash) ?? recallRecentRoute() ?? { screen: 'home', eventId: null }
}
