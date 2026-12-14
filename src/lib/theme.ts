// Per-device appearance: light, dark, or follow the phone/computer setting.
// index.html applies the saved choice before React loads so the page never
// flashes white; this module keeps it in sync after that.

export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'sundayops.theme'

const media = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // Private mode or storage blocked: fall through to the default.
  }
  return 'light'
}

export function applyTheme(preference: ThemePreference = readThemePreference()) {
  const dark = preference === 'dark' || (preference === 'system' && Boolean(media?.matches))
  document.documentElement.classList.toggle('dark', dark)
}

export function setThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // Still apply it for this visit.
  }
  applyTheme(preference)
}

/** Re-apply when the device switches between light and dark (for "system"). */
export function watchSystemTheme() {
  const onChange = () => {
    if (readThemePreference() === 'system') applyTheme('system')
  }
  media?.addEventListener('change', onChange)
  return () => media?.removeEventListener('change', onChange)
}

/** True when the page is currently showing the dark theme. */
export function isDarkActive() {
  return document.documentElement.classList.contains('dark')
}

/**
 * Flip between light and dark from what is on screen now. A saved "Match device"
 * choice (from the old Settings card) becomes an explicit light or dark.
 */
export function toggleTheme(): ThemePreference {
  const next: ThemePreference = isDarkActive() ? 'light' : 'dark'
  setThemePreference(next)
  return next
}
